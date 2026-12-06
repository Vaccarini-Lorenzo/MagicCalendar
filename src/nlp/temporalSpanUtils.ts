import {ParsedResult} from "chrono-node";

export interface TemporalSpan {
	text: string;
	index: number;
	endIndex: number;
}

export interface DurationSpan extends TemporalSpan {
	durationMs: number;
}

const TECH_DURATION_RE = /^\d+(?:\.\d+)?\s*(?:ms|s|sec|secs|second|seconds|min|mins|m|hr|hrs|h)$/i;
const FOR_DURATION_RE = /^for\s+(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)$/i;
const VAGUE_PERIOD_RE =
	/^(?:this|next|last|in\s+a)?\s*(?:quarter|month|year|decade|century|spring|summer|autumn|fall|winter)$/i;
const VAGUE_PART_OF_DAY_RE = /^(?:morning|afternoon|evening|night)$/i;
const LEADING_PREP_RE =
	/(?:^|\s)((?:this\s+coming\s+|starting\s+at\s+|starting\s+|every\s+|before\s+|on\s+the\s+|on\s+|at\s+|by\s+|from\s+|until\s+|between\s+|the\s+))$/i;

export function isPastModifierText(text: string): boolean {
	return /\b(?:last|yesterday|ago|previous)\b/i.test(text);
}

export function hasExplicitDateComp(r: ParsedResult): boolean {
	return (
		r.start.isCertain("day") ||
		r.start.isCertain("weekday") ||
		(r.start.isCertain("month") && r.start.isCertain("year"))
	);
}

export function hasExplicitTimeComp(r: ParsedResult): boolean {
	return r.start.isCertain("hour") || (r.end?.isCertain("hour") ?? false);
}

export function parseForDuration(r: ParsedResult): DurationSpan | null {
	const match = r.text.trim().match(FOR_DURATION_RE);
	if (!match) return null;
	const amount = Number(match[1]);
	const unit = match[2].toLowerCase();
	if (!Number.isFinite(amount) || amount <= 0) return null;
	const isHours = unit.startsWith("h");
	return {
		text: r.text,
		index: r.index,
		endIndex: r.index + r.text.length,
		durationMs: amount * (isHours ? 60 : 1) * 60 * 1000,
	};
}

export function isUsableTemporalResult(r: ParsedResult): boolean {
	const trimmed = r.text.trim();
	if (TECH_DURATION_RE.test(trimmed)) return false;
	if (FOR_DURATION_RE.test(trimmed)) return false;
	if (VAGUE_PERIOD_RE.test(trimmed)) return false;
	if (VAGUE_PART_OF_DAY_RE.test(trimmed) && !hasExplicitDateComp(r)) return false;
	if (r.start.isCertain("second") && /\d{1,2}:\d{2}:\d{2}/.test(trimmed)) return false;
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

export function scoreTemporalRichness(result: ParsedResult): number {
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

export function expandSpanWithPreposition(text: string, index: number, endIndex: number): TemporalSpan {
	let startIndex = index;
	let cleanEnd = endIndex;
	while (cleanEnd > startIndex && /[,:;]/.test(text[cleanEnd - 1])) {
		cleanEnd--;
	}

	const prefixSlice = text.slice(0, startIndex);
	const prepMatch = prefixSlice.match(LEADING_PREP_RE);
	if (prepMatch) {
		const candidatePrep = prepMatch[1];
		const isBareThe = /^the\s+$/i.test(candidatePrep);
		const startsWithOrdinal =
			/^(?:\d{1,2}(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth|twenty|thirtieth|thirty)/i.test(
				text.slice(startIndex)
			);
		if (!isBareThe || startsWithOrdinal) {
			startIndex -= candidatePrep.length;
			const beforePrep = text.slice(0, startIndex);
			const onMatch = beforePrep.match(/(?:^|\s)((?:on|by|from|until|starting)\s+)$/i);
			if (onMatch) {
				startIndex -= onMatch[1].length;
			}
		}
	}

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
