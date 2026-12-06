import eventController from "./eventController";
import smartDateParser from "./smartDateParser";
import {Sentence} from "../model/sentence";
import Event from "../model/event";
import {DEFAULT_SETTINGS, SettingInterface} from "../plugin/appSetting";
import {analyzeMarkdownLine} from "../nlp/markdownLineFilter";
import {DetectionSensitivity, extractEventFromClause} from "../nlp/eventExtractor";
import {logger} from "../misc/logger";

export interface SelectionRange {
	value: string;
	/** 0-based start character index inside the raw line */
	index: number;
	/** 0-based end character index (exclusive) inside the raw line */
	endIndex: number;
	type: "anchor" | "temporal" | "title";
}

export interface NlpProcessResult {
	selection: SelectionRange[];
	event: Event;
	confidence: number;
}

class NlpController {
	private _setting: SettingInterface = DEFAULT_SETTINGS;
	private _ready = true;
	private _settingsVersion = 0;

	injectSettings(setting: SettingInterface): void {
		this._setting = setting;
		this._settingsVersion++;
	}

	getSettingsVersion(): number {
		return this._settingsVersion;
	}

	init(): void {
		this._ready = true;
	}

	process(sentence: Sentence, referenceDate: Date = new Date()): NlpProcessResult | null {
		if (!this._ready) {
			logger.warn("Not able to process: NLP module not ready");
			return null;
		}

		// 1. Markdown & banned-pattern filter
		const lineCtx = analyzeMarkdownLine(sentence.value, this._setting.bannedPatterns ?? []);
		if (lineCtx.skip) return null;

		// 2. Fast syntactic deduplication check (already processed exact sentence)
		const syntacticMatch = eventController.syntacticCheck(sentence);
		if (syntacticMatch && syntacticMatch.processed) return null;

		// 3. Temporal-anchor extraction via chrono-node (95%+ of prose lines stop here)
		const anchor = smartDateParser.extractAnchor(lineCtx.cleanText, referenceDate);
		if (!anchor) return null;

		// 4. Clause isolation, title extraction & grammatical confidence scoring via compromise
		const sensitivity: DetectionSensitivity = this._setting.nlpSensitivity ?? "balanced";
		const extraction = extractEventFromClause(
			lineCtx.cleanText,
			anchor,
			lineCtx.isOpenTask,
			sensitivity,
			referenceDate,
			this._setting.customSymbol ?? ""
		);
		if (!extraction) return null;

		// 5. Populate semantic fields & run semantic deduplication check
		sentence.injectSemanticFields(
			anchor.startDate,
			anchor.endDate,
			extraction.title,
			anchor.allDay
		);

		const semanticMatch = eventController.semanticCheck(sentence);
		if (semanticMatch && semanticMatch.processed) return null;

		const event = semanticMatch ?? eventController.createNewEvent(sentence);

		// Compute exact non-overlapping raw-line character offsets for CodeMirror decorations:
		// - "title": extracted event title (primary interactive highlight + popover trigger when present)
		// - "temporal": date/time span(s) (secondary subtle dotted underline; first becomes anchor only if no title span matched)
		const selection: SelectionRange[] = [];

		for (const span of extraction.titleSpans) {
			const start = lineCtx.contentOffset + span.index;
			const end = lineCtx.contentOffset + span.endIndex;
			if (end > start) {
				selection.push({
					value: sentence.value.slice(start, end),
					index: start,
					endIndex: end,
					type: selection.length === 0 ? "anchor" : "title",
				});
			}
		}

		const hasTitleAnchor = selection.length > 0;
		anchor.spans.forEach((span, idx) => {
			const start = lineCtx.contentOffset + span.index;
			const end = lineCtx.contentOffset + span.endIndex;
			const overlaps = selection.some(existing => start < existing.endIndex && end > existing.index);
			if (!overlaps && end > start) {
				selection.push({
					value: sentence.value.slice(start, end),
					index: start,
					endIndex: end,
					type: !hasTitleAnchor && idx === 0 ? "anchor" : "temporal",
				});
			}
		});

		// RangeSetBuilder requires decorations strictly ordered by start offset
		selection.sort((a, b) => a.index - b.index);

		return {
			selection,
			event,
			confidence: extraction.confidence,
		};
	}
}

const nlpController = new NlpController();
export default nlpController;
