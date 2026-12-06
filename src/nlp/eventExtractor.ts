import nlp from "compromise";
import {TemporalAnchor} from "../controllers/smartDateParser";
import {stripMarkdownFormatting} from "./markdownLineFilter";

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
}

const SENSITIVITY_THRESHOLD: Record<DetectionSensitivity, number> = {
	strict: 4,
	balanced: 2,
	relaxed: 1,
};

/**
 * Conversational framing prefixes stripped cleanly from the start of a calendar event title.
 */
const LEADING_FILLER_PATTERNS: readonly RegExp[] = [
	/^(?:reminder|note|todo|action|event|schedule)\s*[:–-]\s*/i,
	/^(?:please\s+)?remember\s+to\s+/i,
	/^(?:don['’]t|do\s+not)\s+forget\s+to\s+/i,
	/^(?:i|we)\s+(?:still\s+)?(?:need|have|want|plan|intend)\s+to\s+/i,
	/^(?:need|have)\s+to\s+/i,
	/^(?:i['’]m|i\s+am|we['’]re|we\s+are)\s+(?:going\s+to|gonna|planning\s+to|scheduled\s+to)\s+/i,
	/^(?:i['’]m|i\s+am|we['’]re|we\s+are)\s+having\s+(?:a|an|the)?\s*/i,
	/^(?:i|we)\s+(?:will|['’]ll)\s+have\s+(?:a|an|the)?\s*/i,
	/^(?:i|we)\s+(?:will|['’]ll)\s+/i,
	/^(?:i|we)\s+have\s+(?:a|an|the)\s+/i,
	/^(?:i|we)\s+have\s+(?=[A-Za-z])/i,
	/^(?:there\s+is|there['’]s)\s+(?:a|an|the)\s+/i,
];

/**
 * Splits a multi-clause line into clauses and returns the single clause containing the temporal anchor.
 * Avoids splitting on common title abbreviations (Dr., Mr., Mrs., Ms., Prof., St., vs., e.g., i.e.).
 */
export function isolateAnchorClause(text: string, anchor: TemporalAnchor): ClauseSpan {
	const splitRegex =
		/(?:[;!?]\s+|(?<!\b(?:Dr|Mr|Mrs|Ms|Prof|Sr|Jr|St|Mt|vs|etc|eg|ie|No|Fig|Vol))\.\s+(?=[A-Z0-9])|,\s+(?:and|but|so|then|while|however)\s+)/g;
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

/**
 * Subtracts ALL temporal spans belonging to this anchor (e.g. both date at start AND time range at end)
 * from the isolated clause, then returns the raw remainder before conversational cleanup.
 */
function subtractAnchorSpans(clause: ClauseSpan, anchor: TemporalAnchor): string {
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
		if (span.start > cursor) {
			pieces.push(clause.text.slice(cursor, span.start));
		}
		cursor = Math.max(cursor, span.end);
	}
	if (cursor < clause.text.length) {
		pieces.push(clause.text.slice(cursor));
	}

	return pieces
		.map(p => p.replace(/^[,:;–—-]\s*/, "").replace(/\s*[,:;–—-]$/, "").trim())
		.filter(Boolean)
		.join(" ")
		.trim();
}

/**
 * Extracts a clean event title from the anchor's clause using multi-span clause subtraction.
 */
export function extractClauseTitle(clause: ClauseSpan, anchor: TemporalAnchor): string {
	const raw = subtractAnchorSpans(clause, anchor);

	// Clean Markdown inline formatting ([[wikilinks]], **bold**, [label](url))
	let title = stripMarkdownFormatting(raw);

	// Remove empty brackets/parens left over if a parenthetical date was subtracted
	title = title.replace(/\(\s*\)|\[\s*\]/g, " ");

	// Remove trailing sentence punctuation
	title = title.replace(/[.!?]+$/, "").trim();

	// Iteratively strip conversational framing prefixes ("I have a", "Remember to", "We need to")
	let changed = true;
	let guard = 0;
	while (changed && guard < 4) {
		changed = false;
		guard++;
		for (const pattern of LEADING_FILLER_PATTERNS) {
			const next = title.replace(pattern, "").trim();
			if (next !== title && next.length > 0) {
				title = next;
				changed = true;
			}
		}
	}

	// Trim stray leading/trailing prepositions or punctuation left behind when spans were removed
	title = title
		.replace(/^(?:on|at|by|from|in|for|until|till|before|after)\s+(?=[,.:;-]|$)/i, "")
		.replace(/\s+(?:on|at|by|from|for|until|till|between)$/i, "")
		.replace(/^[,:;–—-]\s*/, "")
		.replace(/\s*[,:;–—-]$/, "")
		.replace(/\s+/g, " ")
		.trim();

	// Remove leading indefinite article ("a " / "an ") left after stripping "I have a ..."
	title = title.replace(/^(?:a|an)\s+/i, "").trim();

	// Capitalize first letter while preserving internal capitalization & acronyms (Q3, OKR, PR, Priya)
	if (title.length > 0 && /^[a-z]/.test(title)) {
		title = title[0].toUpperCase() + title.slice(1);
	}

	return title;
}

/**
 * Scores whether a clause with a temporal anchor represents an actionable/planned calendar event
 * using `compromise` grammatical tense analysis plus temporal & Markdown context signals.
 */
export function scoreEventConfidence(
	clauseText: string,
	clauseWithoutDates: string,
	title: string,
	anchor: TemporalAnchor,
	isOpenTask: boolean,
	referenceDate: Date
): number {
	// Hard rejections
	if (!title || title.length < 2) return -10;
	if (!/[a-zA-Z0-9]/.test(title)) return -10;
	if (anchor.isBareColonTime) return -10;
	if (anchor.isHashPrefixed) return -10;

	let score = 0;

	// 1. Temporal signals
	if (anchor.hasTimeRange) {
		score += 4;
	} else if (anchor.hasExplicitTime) {
		score += 3;
	}

	const startOfToday = new Date(
		referenceDate.getFullYear(),
		referenceDate.getMonth(),
		referenceDate.getDate(),
		0,
		0,
		0,
		0
	).getTime();
	const eventDayMs = new Date(
		anchor.startDate.getFullYear(),
		anchor.startDate.getMonth(),
		anchor.startDate.getDate(),
		0,
		0,
		0,
		0
	).getTime();
	const daysFromToday = Math.round((eventDayMs - startOfToday) / (24 * 60 * 60 * 1000));

	if (daysFromToday >= 0) {
		score += 1;
	} else if (daysFromToday < -30) {
		score -= 3;
	} else if (daysFromToday < 0) {
		score -= 2;
	}

	// 2. Obsidian task signal
	if (isOpenTask) {
		score += 2;
	}

	// 3. Grammatical analysis via `compromise` on the non-date portion of the clause
	// (so date-first phrases like "The second of october I have a..." still detect "I have a" cleanly!)
	const textForGrammar = clauseWithoutDates.trim() || clauseText.trim();
	const doc = nlp(textForGrammar);
	const hasPastTense = doc.has("#PastTense");
	const hasFutureOrModal = doc.has("(#FutureTense|#Modal)");
	const hasImperative = doc.verbs().isImperative().length > 0;
	const hasFraming = LEADING_FILLER_PATTERNS.some(p => p.test(textForGrammar));
	const hasPresentPlanVerb = /^(?:i|we)\s+(?:meet|have|visit|fly|leave|start|present|host|attend|see|call|join|go)\b/i.test(
		textForGrammar
	);

	if (hasPastTense && !hasFutureOrModal && !isOpenTask) {
		score -= 4;
	}

	if (hasFutureOrModal || hasImperative || hasFraming || hasPresentPlanVerb) {
		score += 2;
	}

	// Nominal noun-phrase event on a future date (e.g. "Annual company offsite on 2026-06-10")
	const hasVerbs = doc.verbs().length > 0;
	if (!hasVerbs && !hasPastTense && daysFromToday >= 0 && anchor.hasExplicitDate) {
		score += 1;
	}

	// Penalize currency / invoice / accounting lines without time (e.g. "Invoice ... $450.00")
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
	if (!title) return null;
	return {title, index: first};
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
			return {
				title: custom.title,
				confidence: 10,
				clauseStart: custom.index,
				clauseEnd: custom.index + custom.title.length + customSymbol.length * 2,
			};
		}
	}

	const clause = isolateAnchorClause(cleanText, anchor);
	const clauseWithoutDates = subtractAnchorSpans(clause, anchor);
	const title = extractClauseTitle(clause, anchor);
	const confidence = scoreEventConfidence(
		clause.text,
		clauseWithoutDates,
		title,
		anchor,
		isOpenTask,
		referenceDate
	);

	if (confidence < SENSITIVITY_THRESHOLD[sensitivity]) {
		return null;
	}

	return {
		title,
		confidence,
		clauseStart: clause.startOffset,
		clauseEnd: clause.endOffset,
	};
}
