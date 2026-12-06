import {RangeSetBuilder, StateEffect} from "@codemirror/state";
import {
	Decoration,
	DecorationSet,
	EditorView,
	PluginSpec,
	PluginValue,
	ViewPlugin,
	ViewUpdate,
} from "@codemirror/view";
import nlpController, {NlpProcessResult} from "../controllers/nlpController";
import eventController from "../controllers/eventController";
import {HighlightEventDetails, HighlightWidget} from "./highlightWidget";
import {Sentence} from "../model/sentence";
import Event from "../model/event";
import {Misc} from "../misc/misc";
import {findIgnoredDocumentLines} from "../nlp/markdownLineFilter";

export const refreshNlpDecorationsEffect = StateEffect.define<void>();

interface CachedLineEval {
	version: number;
	filePath: string;
	lineText: string;
	result: NlpProcessResult | null;
}

const MAX_LINE_CACHE_ENTRIES = 500;

class NLPPlugin implements PluginValue {
	decorations: DecorationSet;
	private readonly lineCache = new Map<string, CachedLineEval>();
	private cacheEpoch = 0;

	constructor(view: EditorView) {
		this.decorations = this.buildDecorations(view);
	}

	update(update: ViewUpdate): void {
		const hasRefreshEffect = update.transactions.some(tr =>
			tr.effects.some(eff => eff.is(refreshNlpDecorationsEffect))
		);
		if (hasRefreshEffect) {
			this.lineCache.clear();
			this.cacheEpoch++;
		}
		if (
			hasRefreshEffect ||
			update.docChanged ||
			update.viewportChanged ||
			update.selectionSet
		) {
			this.decorations = this.buildDecorations(update.view);
		}
	}

	buildDecorations(view: EditorView): DecorationSet {
		const filePath = Misc.getCurrentFilePath();
		const builder = new RangeSetBuilder<Decoration>();
		const doc = view.state.doc;
		const settingsVersion = nlpController.getSettingsVersion() + this.cacheEpoch * 10000;

		// Identify frontmatter & fenced code-block lines across the document up to viewport end
		const endLineNum = doc.lineAt(view.viewport.to).number;
		const allLinesUpToViewport: string[] = [];
		for (let ln = 1; ln <= endLineNum; ln++) {
			allLinesUpToViewport.push(doc.line(ln).text);
		}
		const ignoredLines = findIgnoredDocumentLines(allLinesUpToViewport);

		const startLineNum = doc.lineAt(view.viewport.from).number;
		const selection = view.state.selection.main;

		for (let ln = startLineNum; ln <= endLineNum; ln++) {
			// Skip frontmatter and fenced code blocks (0-based index)
			if (ignoredLines.has(ln - 1)) continue;

			const line = doc.line(ln);
			if (!line.text.trim()) continue;

			const matched = this.evaluateLineCached(filePath, line.text, settingsVersion);
			if (!matched || matched.event.processed) continue;

			const details = this.formatEventDetails(matched.event);

			for (const range of matched.selection) {
				const from = line.from + range.index;
				const to = line.from + range.endIndex;
				if (from < 0 || to > doc.length || from >= to) continue;

				// Cursor-aware Live Preview: when cursor is inside/touching the anchor, show underline instead of replacing text
				const cursorOverlaps =
					(selection.from >= from && selection.from <= to) ||
					(selection.to >= from && selection.to <= to) ||
					(selection.from <= from && selection.to >= to);

				if (range.type === "title") {
					builder.add(
						from,
						to,
						Decoration.mark({
							class: cursorOverlaps ? "mc-nlp-title-mark is-editing" : "mc-nlp-title-mark",
						})
					);
				} else if (range.type === "temporal" || cursorOverlaps) {
					builder.add(
						from,
						to,
						Decoration.mark({
							class: range.type === "anchor" ? "mc-nlp-editing-mark" : "mc-nlp-temporal-mark",
						})
					);
				} else {
					const matchedEvent = matched.event;
					const widget = new HighlightWidget(
						range.value,
						details,
						(sync, editedTitle) => {
							eventController.processEvent(matchedEvent, filePath, sync, editedTitle);
							this.lineCache.clear();
							this.cacheEpoch++;
							view.dispatch({effects: refreshNlpDecorationsEffect.of()});
						}
					);
					builder.add(from, to, Decoration.replace({widget}));
				}
			}
		}

		return builder.finish();
	}

	destroy(): void {
		this.lineCache.clear();
	}

	private evaluateLineCached(
		filePath: string,
		lineText: string,
		version: number
	): NlpProcessResult | null {
		const key = `${version}::${filePath}::${lineText}`;
		const cached = this.lineCache.get(key);
		if (cached) return cached.result;

		const result = nlpController.process(new Sentence(filePath, lineText));
		if (this.lineCache.size >= MAX_LINE_CACHE_ENTRIES) {
			this.lineCache.clear();
		}
		this.lineCache.set(key, {version, filePath, lineText, result});
		return result;
	}

	private formatEventDetails(event: Event): HighlightEventDetails {
		const title = event.value.cloudEventTitle;
		const start = event.value.cloudEventStartDate;
		const end = event.value.cloudEventEndDate;
		const allDay = Boolean(event.value.allDay || event.sentence.allDay);

		const fmtDate = (d: Date) =>
			`${d.getFullYear()}/${Misc.fromSingleToDoubleDigit(d.getMonth() + 1)}/${Misc.fromSingleToDoubleDigit(d.getDate())}`;
		const fmtTime = (d: Date) =>
			`${Misc.fromSingleToDoubleDigit(d.getHours())}:${Misc.fromSingleToDoubleDigit(d.getMinutes())}`;

		const startDateStr = fmtDate(start);
		// For exclusive all-day end midnight, subtract 1 day for human display
		const displayEnd = allDay ? new Date(end.getTime() - 1) : end;
		const endDateStr = fmtDate(displayEnd);

		const dateString = startDateStr === endDateStr ? startDateStr : `${startDateStr} – ${endDateStr}`;
		const timeString = `${fmtTime(start)} – ${fmtTime(end)}`;

		return {
			uuid: event.value.cloudEventUUID,
			title,
			dateString,
			timeString,
			allDay,
		};
	}
}

const pluginSpec: PluginSpec<NLPPlugin> = {
	decorations: (value: NLPPlugin) => value.decorations,
};

const nlpPlugin = ViewPlugin.fromClass(NLPPlugin, pluginSpec);

export default nlpPlugin;
