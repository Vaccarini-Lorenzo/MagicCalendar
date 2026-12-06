import {Chrono, Component, ParsedComponents, ParsedResult} from "chrono-node";
import {DateRange} from "../model/dateRange";
import {createEnhancedChrono} from "../nlp/chronoCustomParsers";

export interface TemporalSpan {
	text: string;
	index: number;
	endIndex: number;
}

export interface TemporalAnchor {
	/** Primary matched span text (for backward compatibility & highlighting) */
	text: string;
	/** Start character index of the primary span */
	index: number;
	/** End character index (exclusive) of the primary span */
	endIndex: number;
	/** All temporal spans merged into this anchor (e.g. date at start + time at end of sentence) */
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

const TECH_DURATION_RE = /^\d+(?:\.\d+)?\s*(?:ms|s|sec|secs|second|seconds|min|mins|m|hr|hrs|h)$/i;
const VAGUE_PERIOD_RE =
	/^(?:this|next|last|in\s+a)?\s*(?:quarter|month|year|decade|century|spring|summer|autumn|fall|winter)$/i;
const VAGUE_PART_OF_DAY_RE = /^(?:morning|afternoon|evening|night)$/i;
const LEADING_PREP_RE =
	/(?:^|\s)((?:this\s+coming\s+|on\s+the\s+|on\s+|at\s+|by\s+|from\s+|starting\s+|until\s+|between\s+|the\s+))$/i;

function isPastModifierText(text: string): boolean {
	return /\b(?:last|yesterday|ago|previous)\b/i.test(text);
}

function hasExplicitDateComp(r: ParsedResult): boolean {
	return (
		r.start.isCertain("day") ||
		r.start.isCertain("weekday") ||
		(r.start.isCertain("month") && r.start.isCertain("year"))
	);
}

function hasExplicitTimeComp(r: ParsedResult): boolean {
	return r.start.isCertain("hour") || (r.end?.isCertain("hour") ?? false);
}

function isUsableResult(r: ParsedResult): boolean {
	const trimmed = r.text.trim();
	if (TECH_DURATION_RE.test(trimmed)) return false;
	if (VAGUE_PERIOD_RE.test(trimmed)) return false;
	if (VAGUE_PART_OF_DAY_RE.test(trimmed) && !hasExplicitDateComp(r)) return false;
	// Ignore bare month-only match with no day and no year (e.g. stray "July" when better match exists)
	if (
		r.start.isCertain("month") &&
		!r.start.isCertain("day") &&
		!r.start.isCertain("year") &&
		!r.start.isCertain("weekday") &&
		!hasExplicitTimeComp(r)
	) {
		return false;
	}
	return true;
}

function scoreResultRichness(result: ParsedResult): number {
	let score = 0;
	if (result.start.isCertain("year")) score += 3;
	if (result.start.isCertain("month")) score += 3;
	if (result.start.isCertain("day")) score += 3;
	if (result.start.isCertain("weekday")) score += 2;
	if (result.start.isCertain("hour")) score += 4;
	if (result.start.isCertain("meridiem")) score += 1;
	if (result.end) score += 3;
	if (/^(?:morning|afternoon|evening|night|noon|midnight)$/i.test(result.text.trim())) {
		score -= 4;
	}
	return score;
}

function expandSpanWithPreposition(text: string, index: number, endIndex: number): TemporalSpan {
	let startIndex = index;
	// Trim trailing comma/colon that chrono occasionally swallows (e.g. "Friday,")
	let cleanEnd = endIndex;
	while (cleanEnd > startIndex && /[,:;]/.test(text[cleanEnd - 1])) {
		cleanEnd--;
	}

	const prefixSlice = text.slice(0, startIndex);
	const prepMatch = prefixSlice.match(LEADING_PREP_RE);
	if (prepMatch) {
		const candidatePrep = prepMatch[1];
		// Only absorb bare "the " if followed by an ordinal date (e.g. "the second of october", "the 2nd of October")
		if (!/^the\s+$/i.test(candidatePrep) || /^(?:\d{1,2}(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth|twenty|thirtieth|thirty)/i.test(text.slice(startIndex))) {
			startIndex -= candidatePrep.length;
			// Also absorb "on " before "the " if present ("on the 2nd of October")
			const beforeThe = text.slice(0, startIndex);
			const onMatch = beforeThe.match(/(?:^|\s)((?:on|by|from|until)\s+)$/i);
			if (onMatch) {
				startIndex -= onMatch[1].length;
			}
		}
	}

	// Absorb enclosing parentheses around a standalone time span: "(16:00-18:00)" or "(May 31)"
	if (startIndex > 0 && cleanEnd < text.length && text[startIndex - 1] === "(" && text[cleanEnd] === ")") {
		startIndex--;
		cleanEnd++;
	}

	return {
		text: text.slice(startIndex, cleanEnd),
		index: startIndex,
		endIndex: cleanEnd,
	};
}

class SmartDateParser {
	private readonly _chrono: Chrono;

	constructor() {
		this._chrono = createEnhancedChrono();
	}

	parse(text: string, referenceDate: Date = new Date()): ParsedResult[] {
		return this._chrono.parse(text, referenceDate, {forwardDate: true});
	}

	/**
	 * Extracts a TemporalAnchor from a clause/line.
	 * Automatically merges split date + time expressions within the same sentence
	 * (e.g. "The second of october ... from 4PM to 6PM" -> Oct 2, 16:00–18:00).
	 */
	extractAnchor(text: string, referenceDate: Date = new Date()): TemporalAnchor | null {
		const forwardResults = this._chrono.parse(text, referenceDate, {forwardDate: true});
		if (forwardResults.length === 0) return null;
		const rawResults = this._chrono.parse(text, referenceDate);

		const candidates: ParsedResult[] = [];
		for (let i = 0; i < forwardResults.length; i++) {
			const fwd = forwardResults[i];
			const resolved = isPastModifierText(fwd.text) && rawResults[i] ? rawResults[i] : fwd;
			if (isUsableResult(resolved)) {
				candidates.push(resolved);
			}
		}
		if (candidates.length === 0) return null;

		// Prefer a single combined date+time match if one exists
		const combinedMatches = candidates.filter(r => hasExplicitDateComp(r) && hasExplicitTimeComp(r));
		if (combinedMatches.length > 0) {
			const best = combinedMatches.sort((a, b) => scoreResultRichness(b) - scoreResultRichness(a))[0];
			return this.buildAnchorFromSingle(text, best);
		}

		// Check if we have BOTH a date-only match AND a time-only match to merge!
		const dateOnlyMatches = candidates.filter(r => hasExplicitDateComp(r) && !hasExplicitTimeComp(r));
		const timeOnlyMatches = candidates.filter(r => !hasExplicitDateComp(r) && hasExplicitTimeComp(r));

		if (dateOnlyMatches.length > 0 && timeOnlyMatches.length > 0) {
			const bestDate = dateOnlyMatches.sort((a, b) => scoreResultRichness(b) - scoreResultRichness(a))[0];
			const bestTime = timeOnlyMatches.sort((a, b) => scoreResultRichness(b) - scoreResultRichness(a))[0];

			// Avoid merging two expressions separated by a sentence boundary (e.g. "Yesterday I wrote. Tomorrow at 15:00...")
			const first = bestDate.index < bestTime.index ? bestDate : bestTime;
			const second = bestDate.index < bestTime.index ? bestTime : bestDate;
			const gap = text.slice(first.index + first.text.length, second.index);
			const crossesSentence = /(?:[;!?]\s+|(?<!\b(?:Dr|Mr|Mrs|Ms|Prof|Sr|Jr|St|Mt|vs|etc|eg|ie|No|Fig|Vol))\.\s+(?=[A-Z0-9]))/.test(gap);

			if (!crossesSentence) {
				// Also include any redundant duplicate date span referring to the same calendar day (e.g. "End of the month (May 31)")
				const extraSpans = dateOnlyMatches.filter(
					d =>
						d !== bestDate &&
						d.start.date().toDateString() === bestDate.start.date().toDateString()
				);
				return this.buildMergedAnchor(text, bestDate, bestTime, extraSpans);
			}
		}

		// Otherwise pick the single richest candidate
		const best = candidates.sort(
			(a, b) => scoreResultRichness(b) - scoreResultRichness(a) || b.text.length - a.text.length
		)[0];
		return this.buildAnchorFromSingle(text, best);
	}

	private buildMergedAnchor(
		text: string,
		dateResult: ParsedResult,
		timeResult: ParsedResult,
		extraDateMatches: ParsedResult[]
	): TemporalAnchor {
		const d = dateResult.start.date();
		const ts = timeResult.start.date();

		const startDate = new Date(
			d.getFullYear(),
			d.getMonth(),
			d.getDate(),
			ts.getHours(),
			ts.getMinutes(),
			0,
			0
		);

		let endDate: Date;
		if (timeResult.end) {
			const te = timeResult.end.date();
			endDate = new Date(
				d.getFullYear(),
				d.getMonth(),
				d.getDate(),
				te.getHours(),
				te.getMinutes(),
				0,
				0
			);
			if (endDate.getTime() <= startDate.getTime()) {
				endDate = new Date(endDate.getTime() + DAY_MS);
			}
		} else {
			endDate = new Date(startDate.getTime() + DEFAULT_EVENT_DURATION_MS);
		}

		const rawList = [dateResult, ...extraDateMatches, timeResult];
		const spans = rawList
			.map(r => expandSpanWithPreposition(text, r.index, r.index + r.text.length))
			.sort((a, b) => a.index - b.index);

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
			hasTimeRange: Boolean(timeResult.end) && timeResult.end!.isCertain("hour"),
			hasExplicitDate: true,
			isBareColonTime: false,
			isHashPrefixed: charBeforeDate === "#",
		};
	}

	private buildAnchorFromSingle(text: string, chosen: ParsedResult): TemporalAnchor {
		const hasExplicitDate = hasExplicitDateComp(chosen);
		const hasExplicitTime = hasExplicitTimeComp(chosen);
		const hasTimeRange =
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
			} else {
				endDate = new Date(startDate.getTime() + DEFAULT_EVENT_DURATION_MS);
			}
		}

		const span = expandSpanWithPreposition(text, chosen.index, chosen.index + chosen.text.length);

		return {
			text: span.text,
			index: span.index,
			endIndex: span.endIndex,
			spans: [span],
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
