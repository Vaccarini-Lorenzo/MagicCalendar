import {stripMarkdownFormatting} from "./markdownLineFilter";
import {
	AUX_HEAD_WORDS,
	BOOKING_COMMITMENT_VERBS,
	CARRIER_VERBS,
	FIRST_PERSON_POSSESSIVES,
	FIRST_PERSON_SUBJECTS,
	FRAMING_ADVERBS,
	INFINITIVE_FRAMING_VERBS,
	PRESENT_PLAN_VERBS,
	SuppressionReason,
	analyzeExpandedTokens,
	detectClauseSuppression,
	formatInitialCapitalization,
	renderTokenSlice,
} from "./grammarPolicy";

export interface TitleReductionResult {
	title: string;
	suppressedReason?: SuppressionReason;
	hasPlanningFraming: boolean;
	isBookingCommitment: boolean;
	hasNarrativePast: boolean;
	hasActionOrFutureVerb: boolean;
	isNominalOrCopulaOnly: boolean;
}

const PREFIX_LABEL_RE = /^(?:reminder|note|todo|action|event|schedule)\s*[:–-]\s*/i;
const REMINDER_TO_RE = /^(?:reminder|note)\s+to\s+/i;
const PLEASE_RE = /^please\s+/i;
const TRAILING_COPULA_RE = /\s+(?:is|are|was|will\s+be|takes\s+place|starts|begins)$/i;

function emptySuppressed(
	suppressedReason: SuppressionReason,
	hasPlanningFraming = false,
	isBookingCommitment = false
): TitleReductionResult {
	return {
		title: "",
		suppressedReason,
		hasPlanningFraming,
		isBookingCommitment,
		hasNarrativePast: false,
		hasActionOrFutureVerb: false,
		isNominalOrCopulaOnly: false,
	};
}

/**
 * Grammar-guided title reducer using compromise contraction expansion + POS/head-structure analysis.
 * Keeps original text intact outside justified framing reductions and preserves meaning-bearing verbs.
 */
export function reduceTitleWithGrammar(
	clauseWithoutDates: string,
	rawClauseText: string
): TitleReductionResult {
	let cleaned = stripMarkdownFormatting(clauseWithoutDates)
		.replace(/\(\s*\)|\[\s*\]/g, " ")
		.replace(/[.!]+$/, "")
		.trim();

	let hasPlanningFraming = false;

	if (PREFIX_LABEL_RE.test(cleaned)) {
		cleaned = cleaned.replace(PREFIX_LABEL_RE, "").trim();
		hasPlanningFraming = true;
	}
	if (REMINDER_TO_RE.test(cleaned)) {
		cleaned = cleaned.replace(REMINDER_TO_RE, "").trim();
		hasPlanningFraming = true;
	}

	const hadTrailingCopula = TRAILING_COPULA_RE.test(cleaned);
	const cleanForAnalysis = cleaned.replace(TRAILING_COPULA_RE, "").replace(/[,:;–—-]+$/, "").trim();
	const {tokens, doc} = analyzeExpandedTokens(cleanForAnalysis);

	const suppressedReason = detectClauseSuppression(rawClauseText, tokens, doc);
	if (suppressedReason) {
		return emptySuppressed(suppressedReason);
	}

	let idx = 0;
	let isBookingCommitment = false;
	let strippedFirstPersonHead = false;

	if (tokens[idx]?.normal === "please" && PLEASE_RE.test(cleanForAnalysis)) {
		idx++;
	}

	// Positive reminder framing ("Remember to ...", "Do not forget to ...")
	if (tokens[idx]?.normal === "remember" && tokens[idx + 1]?.normal === "to") {
		idx += 2;
		hasPlanningFraming = true;
	} else if (
		tokens[idx]?.normal === "do" &&
		tokens[idx + 1]?.normal === "not" &&
		tokens[idx + 2]?.normal === "forget" &&
		tokens[idx + 3]?.normal === "to"
	) {
		idx += 4;
		hasPlanningFraming = true;
	}

	// Existential framing ("There is a town hall", "There's a product demo")
	if (idx === 0 && tokens[0]?.normal === "there" && (tokens[1]?.normal === "is" || tokens[1]?.normal === "are")) {
		idx = 2;
		hasPlanningFraming = true;
		if (tokens[idx]?.normal === "a" || tokens[idx]?.normal === "an") idx++;
	}

	// Leading first-person possessive on nominal event ("My dentist appointment", "Our quarterly review")
	if (idx === 0 && tokens[0] && FIRST_PERSON_POSSESSIVES.has(tokens[0].normal) && tokens.length > 1) {
		idx = 1;
	}

	// Subjectless obligation / booking framing ("Need to renew...", "Gotta finish...", "Scheduled a call...")
	if (idx === 0 && tokens[0]) {
		const w0 = tokens[0].normal;
		if ((w0 === "need" || w0 === "have") && tokens[1]?.normal === "to") {
			idx = 2;
			hasPlanningFraming = true;
		} else if (w0 === "have" && tokens[1]?.normal === "got" && tokens[2]?.normal === "to") {
			idx = 3;
			hasPlanningFraming = true;
		} else if (BOOKING_COMMITMENT_VERBS.has(w0)) {
			idx = 1;
			isBookingCommitment = true;
			hasPlanningFraming = true;
			if (tokens[idx]?.normal === "a" || tokens[idx]?.normal === "an") idx++;
		}
	}

	// First-person subject + modal/auxiliary/adverb/infinitive-framing head ("I'll have a...", "We'll be having...", "I've just booked...")
	if (idx < tokens.length && FIRST_PERSON_SUBJECTS.has(tokens[idx].normal)) {
		let cursor = idx + 1;
		let progressed = true;

		for (let guard = 0; progressed && cursor < tokens.length && guard < 12; guard++) {
			progressed = false;
			const curr = tokens[cursor];
			const next = tokens[cursor + 1];

			if (FRAMING_ADVERBS.has(curr.normal)) {
				cursor++;
				progressed = true;
			} else if (INFINITIVE_FRAMING_VERBS.has(curr.normal) && next?.normal === "to") {
				cursor += 2;
				hasPlanningFraming = true;
				progressed = true;
			} else if (
				AUX_HEAD_WORDS.has(curr.normal) &&
				!(curr.normal === "have" && next && !next.tags.has("Verb") && !FRAMING_ADVERBS.has(next.normal))
			) {
				cursor++;
				hasPlanningFraming = true;
				progressed = true;
			}
		}

		if (cursor < tokens.length && CARRIER_VERBS.has(tokens[cursor].normal) && cursor + 1 < tokens.length) {
			cursor++;
			hasPlanningFraming = true;
			if (
				cursor < tokens.length &&
				(tokens[cursor].normal === "a" || tokens[cursor].normal === "an" || tokens[cursor].normal === "the")
			) {
				cursor++;
			}
		} else if (
			cursor < tokens.length &&
			BOOKING_COMMITMENT_VERBS.has(tokens[cursor].normal) &&
			cursor + 1 < tokens.length
		) {
			cursor++;
			isBookingCommitment = true;
			hasPlanningFraming = true;
			if (tokens[cursor]?.normal === "a" || tokens[cursor]?.normal === "an") cursor++;
		}

		if (cursor > idx + 1) {
			idx = cursor;
			strippedFirstPersonHead = true;
		} else if (
			cursor === idx + 1 &&
			tokens[cursor] &&
			PRESENT_PLAN_VERBS.has(tokens[cursor].normal) &&
			cursor + 1 < tokens.length
		) {
			idx = cursor;
			strippedFirstPersonHead = true;
		}
	}

	if (idx >= tokens.length) {
		return emptySuppressed("incomplete", hasPlanningFraming, isBookingCommitment);
	}

	let title = renderTokenSlice(tokens, idx)
		.replace(/^(?:on|at|by|from|in|for|until|till|before|after)\s+(?=[,.:;-]|$)/i, "")
		.replace(/\s+(?:on|at|by|from|for|until|till|between|before|after)$/i, "")
		.replace(/^[,:;–—-]\s*/, "")
		.replace(/\s*[,:;–—-]$/, "")
		.replace(/\s+/g, " ")
		.trim();

	if (strippedFirstPersonHead) {
		title = title.replace(/^(?:a|an)\s+/i, "").trim();
	}

	if (!title || /^(?:a|an|the|to|be|have|will|i|we)$/i.test(title)) {
		return emptySuppressed("incomplete", hasPlanningFraming, isBookingCommitment);
	}

	title = formatInitialCapitalization(title);

	const hasFutureOrModal = doc.has("(#FutureTense|#Modal)");
	const hasImperative = doc.verbs().isImperative().length > 0;
	const hasPresentPlan =
		tokens.length >= 2 &&
		FIRST_PERSON_SUBJECTS.has(tokens[0].normal) &&
		PRESENT_PLAN_VERBS.has(tokens[1].normal);

	const hasNarrativePast =
		!isBookingCommitment &&
		!hasPlanningFraming &&
		tokens.some(t => t.tags.has("PastTense"));

	return {
		title,
		hasPlanningFraming,
		isBookingCommitment,
		hasNarrativePast,
		hasActionOrFutureVerb:
			hasFutureOrModal || hasImperative || hasPlanningFraming || hasPresentPlan || isBookingCommitment,
		isNominalOrCopulaOnly: doc.verbs().length === 0 || hadTrailingCopula,
	};
}
