import {TemporalAnchor} from "../controllers/smartDateParser";
import {reduceTitleWithGrammar, TitleReductionResult} from "./titleReducer";

export type DetectionSensitivity = "strict" | "balanced" | "relaxed";

export interface ClauseSpan {
	text: string;
	startOffset: number;
	endOffset: number;
}

export interface EventExtractionResult {
	title: string;
	confidence: number;
	clauseStart: number;
	clauseEnd: number;
	titleSpans: Array<{index: number; endIndex: number}>;
}

const SENSITIVITY_THRESHOLD: Record<DetectionSensitivity, number> = {
	strict: 3,
	balanced: 2,
	relaxed: 1,
};

/**
 * Non-event static/cancelled clause patterns (kept narrow and semantic).
 * Note: imperative "Cancel the meeting tomorrow at 10:00" is intentionally NOT blocked here;
 * passive/adjectival "is cancelled" / "was canceled" / "cancel it" IS blocked.
 */
const NON_EVENT_CLAUSE_RE =
	/\b(?:used\s+to|is\s+open|are\s+open|open\s+daily|opening\s+hours|business\s+hours|store\s+hours|cancel\s+it|(?:is|was|has\s+been|been|got)\s+cancell?ed)\b/i;

export function isolateAnchorClause(text: string, anchor: TemporalAnchor): ClauseSpan {
	const splitRegex =
		/(?:[;!?]\s+|(?<!\b(?:Dr|Mr|Mrs|Ms|Prof|Sr|Jr|St|Mt|vs|etc|eg|ie|No|Fig|Vol))\.\s+(?=[A-Z0-9])|,\s+(?:but|so|then|while|however)\s+|,\s+and\s+(?=(?:i|we|he|she|they|there|it|you|on|at|tomorrow|next|this)\b))/gi;
	const spans: ClauseSpan[] = [];
	let cursor = 0;
	let match: RegExpExecArray | null;

	while ((match = splitRegex.exec(text)) !== null) {
		spans.push({text: text.slice(cursor, match.index), startOffset: cursor, endOffset: match.index});
		cursor = match.index + match[0].length;
	}
	spans.push({text: text.slice(cursor), startOffset: cursor, endOffset: text.length});

	for (const span of spans) {
		if (anchor.index >= span.startOffset && anchor.index < span.endOffset) {
			return span;
		}
	}

	return {text, startOffset: 0, endOffset: text.length};
}

export function subtractAnchorSpans(clause: ClauseSpan, anchor: TemporalAnchor): string {
	const localSpans = anchor.spans
		.map(s => ({
			start: Math.max(0, s.index - clause.startOffset),
			end: Math.min(clause.text.length, s.endIndex - clause.startOffset),
		}))
		.filter(s => s.start < s.end)
		.sort((a, b) => a.start - b.start);

	if (localSpans.length === 0) return clause.text.trim();

	const pieces: string[] = [];
	let cursor = 0;
	for (const span of localSpans) {
		if (span.start > cursor) pieces.push(clause.text.slice(cursor, span.start));
		cursor = Math.max(cursor, span.end);
	}
	if (cursor < clause.text.length) pieces.push(clause.text.slice(cursor));

	return pieces
		.map(p => p.replace(/^[,:;–—-]\s*/, "").replace(/\s*[,:;–—-]$/, "").trim())
		.filter(Boolean)
		.join(" ")
		.trim();
}

export function extractClauseTitle(clause: ClauseSpan, anchor: TemporalAnchor): string {
	const withoutDates = subtractAnchorSpans(clause, anchor);
	return reduceTitleWithGrammar(withoutDates, clause.text).title;
}

export function scoreEventConfidence(
	clauseText: string,
	reduction: TitleReductionResult,
	anchor: TemporalAnchor,
	isOpenTask: boolean,
	referenceDate: Date
): number {
	if (reduction.suppressedReason) return -10;
	if (!reduction.title || reduction.title.length < 2 || !/[a-zA-Z0-9]/.test(reduction.title)) return -10;
	if (anchor.isBareColonTime || anchor.isHashPrefixed) return -10;
	if (NON_EVENT_CLAUSE_RE.test(clauseText) && !isOpenTask) return -10;

	let score = 0;
	if (anchor.hasTimeRange) score += 4;
	else if (anchor.hasExplicitTime) score += 3;

	const startOfToday = new Date(
		referenceDate.getFullYear(),
		referenceDate.getMonth(),
		referenceDate.getDate()
	).getTime();
	const eventDayMs = new Date(
		anchor.startDate.getFullYear(),
		anchor.startDate.getMonth(),
		anchor.startDate.getDate()
	).getTime();
	const daysFromToday = Math.round((eventDayMs - startOfToday) / (24 * 60 * 60 * 1000));

	if (daysFromToday >= 0) score += 1;
	else if (daysFromToday < -30) score -= 3;
	else score -= 2;

	if (isOpenTask) score += 2;

	// If a booking verb refers to a past date ("I booked a hotel last month"), treat as narrative past instead
	const effectiveNarrativePast =
		reduction.hasNarrativePast || (reduction.isBookingCommitment && daysFromToday < 0);

	if (effectiveNarrativePast && !isOpenTask) {
		score -= 4;
	} else if (reduction.hasActionOrFutureVerb) {
		score += 2;
	}

	if (reduction.isNominalOrCopulaOnly && !effectiveNarrativePast && daysFromToday >= 0 && anchor.hasExplicitDate) {
		score += 1;
	}

	// Suppress completed build/backup/job log lines ("Build #42 completed at 14:05", "Backup #108 finished at 02:30")
	if (/\b(?:build|backup|deploy|job|pipeline)\s*#?\d*\s+(?:completed|finished|succeeded|failed)\b/i.test(clauseText)) {
		score -= 6;
	}

	if (
		/\$\d|\b(?:invoice|receipt|total|copyright|version\s+\d)\b/i.test(clauseText) &&
		!anchor.hasExplicitTime &&
		!isOpenTask
	) {
		score -= 3;
	}

	return score;
}

export function extractCustomSymbolTitle(text: string, customSymbol: string): {title: string; index: number} | null {
	if (!customSymbol) return null;
	const first = text.indexOf(customSymbol);
	if (first === -1) return null;
	const second = text.indexOf(customSymbol, first + customSymbol.length);
	if (second === -1) return null;

	const title = text.slice(first + customSymbol.length, second).trim();
	return title ? {title, index: first} : null;
}

function findTitleSpansInClause(
	clause: ClauseSpan,
	anchor: TemporalAnchor,
	title: string
): Array<{index: number; endIndex: number}> {
	const localAnchors = anchor.spans
		.map(s => ({
			start: Math.max(0, s.index - clause.startOffset),
			end: Math.min(clause.text.length, s.endIndex - clause.startOffset),
		}))
		.filter(s => s.start < s.end)
		.sort((a, b) => a.start - b.start);
	const overlapsAnchor = (start: number, end: number) =>
		localAnchors.some(a => start < a.end && end > a.start);

	const lowerTitle = title.toLowerCase();
	if (lowerTitle.length >= 2) {
		const idx = clause.text.toLowerCase().indexOf(lowerTitle);
		if (idx !== -1 && !overlapsAnchor(idx, idx + lowerTitle.length)) {
			return [{index: clause.startOffset + idx, endIndex: clause.startOffset + idx + lowerTitle.length}];
		}
	}

	const words = lowerTitle.match(/[a-z0-9\u00C0-\u024F'’:-]+/gi) ?? [];
	const hits: Array<{start: number; end: number}> = [];
	let searchFrom = 0;
	for (const word of words) {
		const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
		const re = new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, "gi");
		re.lastIndex = searchFrom;
		let m: RegExpExecArray | null;
		while ((m = re.exec(clause.text)) !== null) {
			if (!overlapsAnchor(m.index, m.index + m[0].length)) {
				hits.push({start: m.index, end: m.index + m[0].length});
				searchFrom = m.index + m[0].length;
				break;
			}
		}
	}
	if (hits.length === 0) return [];

	const merged = [hits[0]];
	for (let i = 1; i < hits.length; i++) {
		const prev = merged[merged.length - 1];
		const gap = clause.text.slice(prev.end, hits[i].start);
		if (!overlapsAnchor(prev.end, hits[i].start) && /^[\s,.:;\-–—'"()[\]*_~|]+$/.test(gap)) {
			prev.end = hits[i].end;
		} else {
			merged.push({...hits[i]});
		}
	}
	return merged.map(m => ({index: clause.startOffset + m.start, endIndex: clause.startOffset + m.end}));
}

export function extractEventFromClause(
	cleanText: string,
	anchor: TemporalAnchor,
	isOpenTask: boolean,
	sensitivity: DetectionSensitivity,
	referenceDate: Date,
	customSymbol = ""
): EventExtractionResult | null {
	if (customSymbol) {
		const custom = extractCustomSymbolTitle(cleanText, customSymbol);
		if (custom) {
			const titleStart = custom.index + customSymbol.length;
			return {
				title: custom.title,
				confidence: 10,
				clauseStart: custom.index,
				clauseEnd: custom.index + custom.title.length + customSymbol.length * 2,
				titleSpans: [{index: titleStart, endIndex: titleStart + custom.title.length}],
			};
		}
	}

	const clause = isolateAnchorClause(cleanText, anchor);
	const clauseWithoutDates = subtractAnchorSpans(clause, anchor);
	const reduction = reduceTitleWithGrammar(clauseWithoutDates, clause.text);
	const confidence = scoreEventConfidence(
		clause.text,
		reduction,
		anchor,
		isOpenTask,
		referenceDate
	);

	if (confidence < SENSITIVITY_THRESHOLD[sensitivity]) return null;

	return {
		title: reduction.title,
		confidence,
		clauseStart: clause.startOffset,
		clauseEnd: clause.endOffset,
		titleSpans: findTitleSpansInClause(clause, anchor, reduction.title),
	};
}
