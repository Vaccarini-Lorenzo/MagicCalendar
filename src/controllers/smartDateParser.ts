import {Chrono, Component, ParsedComponents, ParsedResult} from "chrono-node";
import {DateRange} from "../model/dateRange";
import {createEnhancedChrono} from "../nlp/chronoCustomParsers";
import {
	DurationSpan,
	TemporalSpan,
	expandSpanWithPreposition,
	hasExplicitDateComp,
	hasExplicitTimeComp,
	isPastModifierText,
	isUsableTemporalResult,
	parseForDuration,
	scoreTemporalRichness,
} from "../nlp/temporalSpanUtils";

export type {TemporalSpan};

export interface TemporalAnchor {
	text: string;
	index: number;
	endIndex: number;
	/** All temporal spans merged into this anchor (e.g. date at start + time at end + duration) */
	spans: TemporalSpan[];
	startDate: Date;
	endDate: Date;
	allDay: boolean;
	hasExplicitTime: boolean;
	hasTimeRange: boolean;
	hasExplicitDate: boolean;
	isBareColonTime: boolean;
	isHashPrefixed: boolean;
}

const DEFAULT_EVENT_DURATION_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

class SmartDateParser {
	private readonly _chrono: Chrono;

	constructor() {
		this._chrono = createEnhancedChrono();
	}

	parse(text: string, referenceDate: Date = new Date()): ParsedResult[] {
		return this._chrono.parse(text, referenceDate, {forwardDate: true});
	}

	extractAnchor(text: string, referenceDate: Date = new Date()): TemporalAnchor | null {
		const forwardResults = this._chrono.parse(text, referenceDate, {forwardDate: true});
		if (forwardResults.length === 0) return null;
		const rawResults = this._chrono.parse(text, referenceDate);

		const candidates: ParsedResult[] = [];
		const durations: DurationSpan[] = [];
		for (let i = 0; i < forwardResults.length; i++) {
			const fwd = forwardResults[i];
			const resolved = isPastModifierText(fwd.text) && rawResults[i] ? rawResults[i] : fwd;
			const dur = parseForDuration(resolved);
			if (dur) {
				durations.push(dur);
				continue;
			}
			if (isUsableTemporalResult(resolved)) {
				candidates.push(resolved);
			}
		}
		if (candidates.length === 0) return null;

		const duration = durations[0] ?? null;

		// 1. Prefer a single combined date+time match if one exists (on equal richness, prefer earliest in sentence)
		const combinedMatches = candidates.filter(r => hasExplicitDateComp(r) && hasExplicitTimeComp(r));
		if (combinedMatches.length > 0) {
			const best = combinedMatches.sort(
				(a, b) => scoreTemporalRichness(b) - scoreTemporalRichness(a) || a.index - b.index
			)[0];
			return this.buildAnchorFromSingle(text, best, duration);
		}

		// 2. Merge split date-only + time-only expressions in the same sentence
		const dateOnlyMatches = candidates.filter(r => hasExplicitDateComp(r) && !hasExplicitTimeComp(r));
		const timeOnlyMatches = candidates.filter(r => !hasExplicitDateComp(r) && hasExplicitTimeComp(r));

		if (dateOnlyMatches.length > 0 && timeOnlyMatches.length > 0) {
			const bestDate = dateOnlyMatches.sort((a, b) => scoreTemporalRichness(b) - scoreTemporalRichness(a))[0];
			const bestTime = timeOnlyMatches.sort((a, b) => scoreTemporalRichness(b) - scoreTemporalRichness(a))[0];

			const first = bestDate.index < bestTime.index ? bestDate : bestTime;
			const second = bestDate.index < bestTime.index ? bestTime : bestDate;
			const gap = text.slice(first.index + first.text.length, second.index);
			const crossesSentence =
				/(?:[;!?]\s+|(?<!\b(?:Dr|Mr|Mrs|Ms|Prof|Sr|Jr|St|Mt|vs|etc|eg|ie|No|Fig|Vol))\.\s+(?=[A-Z0-9]))/.test(gap);

			if (!crossesSentence) {
				const extraSpans = dateOnlyMatches.filter(
					d => d !== bestDate && d.start.date().toDateString() === bestDate.start.date().toDateString()
				);
				return this.buildMergedAnchor(text, bestDate, bestTime, extraSpans, duration);
			}
		}

		// 3. Otherwise pick the single richest candidate
		const best = candidates.sort(
			(a, b) => scoreTemporalRichness(b) - scoreTemporalRichness(a) || b.text.length - a.text.length
		)[0];
		return this.buildAnchorFromSingle(text, best, duration);
	}

	private buildMergedAnchor(
		text: string,
		dateResult: ParsedResult,
		timeResult: ParsedResult,
		extraDateMatches: ParsedResult[],
		duration: DurationSpan | null
	): TemporalAnchor {
		const d = dateResult.start.date();
		const ts = timeResult.start.date();
		const startDate = new Date(d.getFullYear(), d.getMonth(), d.getDate(), ts.getHours(), ts.getMinutes(), 0, 0);

		let endDate: Date;
		let hasTimeRange = false;
		if (timeResult.end) {
			const te = timeResult.end.date();
			endDate = new Date(d.getFullYear(), d.getMonth(), d.getDate(), te.getHours(), te.getMinutes(), 0, 0);
			if (endDate.getTime() <= startDate.getTime()) {
				endDate = new Date(endDate.getTime() + DAY_MS);
			}
			hasTimeRange = timeResult.end.isCertain("hour");
		} else if (duration) {
			endDate = new Date(startDate.getTime() + duration.durationMs);
			hasTimeRange = true;
		} else {
			endDate = new Date(startDate.getTime() + DEFAULT_EVENT_DURATION_MS);
		}

		const spans = [dateResult, ...extraDateMatches, timeResult].map(r =>
			expandSpanWithPreposition(text, r.index, r.index + r.text.length)
		);
		if (duration && !timeResult.end) {
			spans.push({text: duration.text, index: duration.index, endIndex: duration.endIndex});
		}
		spans.sort((a, b) => a.index - b.index);

		const primarySpan = spans[0];
		const charBeforeDate = dateResult.index > 0 ? text[dateResult.index - 1] : "";

		return {
			text: primarySpan.text,
			index: primarySpan.index,
			endIndex: primarySpan.endIndex,
			spans,
			startDate,
			endDate,
			allDay: false,
			hasExplicitTime: true,
			hasTimeRange,
			hasExplicitDate: true,
			isBareColonTime: false,
			isHashPrefixed: charBeforeDate === "#",
		};
	}

	private buildAnchorFromSingle(
		text: string,
		chosen: ParsedResult,
		duration: DurationSpan | null
	): TemporalAnchor {
		const hasExplicitDate = hasExplicitDateComp(chosen);
		const hasExplicitTime = hasExplicitTimeComp(chosen);
		let hasTimeRange =
			Boolean(chosen.end) && chosen.start.isCertain("hour") && chosen.end!.isCertain("hour");

		const charBefore = chosen.index > 0 ? text[chosen.index - 1] : "";
		const isHashPrefixed = charBefore === "#";
		const isBareColonTime =
			!hasExplicitDate &&
			/^\d{1,2}:\d{2}$/.test(chosen.text.trim()) &&
			!/(?:\bat\b|\bfrom\b|\bby\b|\btill\b|\buntil\b)\s*$/i.test(text.slice(0, chosen.index));

		let startDate: Date;
		let endDate: Date;
		const allDay = !hasExplicitTime;
		const spans = [expandSpanWithPreposition(text, chosen.index, chosen.index + chosen.text.length)];

		if (allDay) {
			const s = chosen.start.date();
			startDate = new Date(s.getFullYear(), s.getMonth(), s.getDate(), 0, 0, 0, 0);
			if (chosen.end) {
				const e = chosen.end.date();
				endDate = new Date(e.getFullYear(), e.getMonth(), e.getDate() + 1, 0, 0, 0, 0);
			} else {
				endDate = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + 1, 0, 0, 0, 0);
			}
		} else {
			startDate = chosen.start.date();
			startDate.setSeconds(0, 0);
			if (chosen.end) {
				endDate = chosen.end.date();
				endDate.setSeconds(0, 0);
				if (endDate.getTime() <= startDate.getTime()) {
					endDate = new Date(endDate.getTime() + DAY_MS);
				}
			} else if (duration) {
				endDate = new Date(startDate.getTime() + duration.durationMs);
				hasTimeRange = true;
				spans.push({text: duration.text, index: duration.index, endIndex: duration.endIndex});
				spans.sort((a, b) => a.index - b.index);
			} else {
				endDate = new Date(startDate.getTime() + DEFAULT_EVENT_DURATION_MS);
			}
		}

		return {
			text: spans[0].text,
			index: spans[0].index,
			endIndex: spans[0].endIndex,
			spans,
			startDate,
			endDate,
			allDay,
			hasExplicitTime,
			hasTimeRange,
			hasExplicitDate,
			isBareColonTime,
			isHashPrefixed,
		};
	}

	getDates(parsed: ParsedResult[]): DateRange | undefined {
		if (parsed.length === 0) return undefined;
		const first = parsed[0];
		const start = first.start.date();
		if (!first.start.isCertain("hour")) {
			const s = new Date(start.getFullYear(), start.getMonth(), start.getDate(), 0, 0, 0, 0);
			const e = first.end
				? new Date(first.end.date().getFullYear(), first.end.date().getMonth(), first.end.date().getDate() + 1, 0, 0, 0, 0)
				: new Date(s.getFullYear(), s.getMonth(), s.getDate() + 1, 0, 0, 0, 0);
			return new DateRange(s, e);
		}
		start.setSeconds(0, 0);
		let end = first.end ? first.end.date() : new Date(start.getTime() + DEFAULT_EVENT_DURATION_MS);
		end.setSeconds(0, 0);
		if (end.getTime() <= start.getTime()) {
			end = new Date(end.getTime() + DAY_MS);
		}
		return new DateRange(start, end);
	}

	getOnlyIfCertain(parsedComponent: ParsedComponents, component: Component): number | null {
		return parsedComponent.isCertain(component) ? parsedComponent.get(component) : null;
	}
}

const smartDateParser = new SmartDateParser();
export default smartDateParser;
