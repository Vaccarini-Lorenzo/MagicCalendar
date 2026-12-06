import nlp from "compromise";

export interface AnalyzedToken {
	text: string;
	normal: string;
	pre: string;
	post: string;
	tags: Set<string>;
}

export type SuppressionReason =
	| "negated"
	| "uncertain"
	| "question"
	| "conditional"
	| "incomplete";

export const FIRST_PERSON_SUBJECTS = new Set(["i", "we"]);
export const FIRST_PERSON_POSSESSIVES = new Set(["my", "our"]);

export const AUX_HEAD_WORDS = new Set([
	"will",
	"shall",
	"should",
	"must",
	"would",
	"am",
	"are",
	"be",
	"have",
]);

export const FRAMING_ADVERBS = new Set([
	"just",
	"really",
	"definitely",
	"probably",
	"still",
	"also",
	"actually",
	"certainly",
	"surely",
	"finally",
]);

export const INFINITIVE_FRAMING_VERBS = new Set([
	"need",
	"have",
	"want",
	"plan",
	"planning",
	"intend",
	"intending",
	"going",
	"supposed",
	"scheduled",
	"like",
	"got",
	"remember",
	"forget",
	"try",
	"trying",
]);

export const CARRIER_VERBS = new Set(["have", "having", "got"]);

export const BOOKING_COMMITMENT_VERBS = new Set([
	"scheduled",
	"booked",
	"reserved",
	"arranged",
]);

export const PRESENT_PLAN_VERBS = new Set([
	"meet",
	"have",
	"visit",
	"fly",
	"leave",
	"start",
	"present",
	"host",
	"attend",
	"see",
	"call",
	"join",
	"go",
]);

const UNCERTAIN_WORDS = new Set([
	"might",
	"may",
	"maybe",
	"perhaps",
	"possibly",
	"hopefully",
	"wish",
]);

export function analyzeExpandedTokens(text: string): {
	tokens: AnalyzedToken[];
	doc: ReturnType<typeof nlp>;
} {
	const doc = nlp(text);
	doc.contractions().expand();
	const tokens: AnalyzedToken[] = doc.termList().map(t => ({
		text: t.text,
		normal: (t.normal || t.text.toLowerCase()).toLowerCase(),
		pre: t.pre ?? "",
		post: t.post ?? "",
		tags: new Set<string>(t.tags ?? []),
	}));
	return {tokens, doc};
}

/**
 * Checks whether a clause carries negation, uncertainty, question, or conditional intent
 * while preserving positive reminders ("Don't forget to call Maria").
 */
export function detectClauseSuppression(
	rawClauseText: string,
	tokens: readonly AnalyzedToken[],
	doc: ReturnType<typeof nlp>
): SuppressionReason | undefined {
	const trimmedRaw = rawClauseText.trim();

	if (trimmedRaw.endsWith("?")) {
		return "question";
	}

	if (/^(?:if|whether|unless)\b/i.test(trimmedRaw) || /\bnot\s+sure\s+(?:if|whether)\b/i.test(trimmedRaw)) {
		return "conditional";
	}

	const normals = tokens.map(t => t.normal);
	if (normals.some(w => UNCERTAIN_WORDS.has(w))) {
		return "uncertain";
	}
	if (normals[0] && FIRST_PERSON_SUBJECTS.has(normals[0]) && normals[1] === "could") {
		return "uncertain";
	}

	const isPositiveDontForget =
		(normals[0] === "do" && normals[1] === "not" && normals[2] === "forget" && normals[3] === "to") ||
		(normals[0] === "please" &&
			normals[1] === "do" &&
			normals[2] === "not" &&
			normals[3] === "forget" &&
			normals[4] === "to");

	if (!isPositiveDontForget) {
		if (
			normals.includes("not") ||
			normals.includes("never") ||
			normals[0] === "no" ||
			doc.has("#Negative")
		) {
			return "negated";
		}
		for (let i = 0; i < normals.length - 1; i++) {
			if ((normals[i] === "have" || normals[i] === "are" || normals[i] === "is") && normals[i + 1] === "no") {
				return "negated";
			}
		}
	}

	return undefined;
}

export function renderTokenSlice(tokens: readonly AnalyzedToken[], startIndex: number): string {
	let out = "";
	for (let i = startIndex; i < tokens.length; i++) {
		const t = tokens[i];
		const pre = i === startIndex ? t.pre.replace(/^\s+/, "") : t.pre;
		out += pre + t.text + t.post;
	}
	return out.trim();
}

export function formatInitialCapitalization(title: string): string {
	if (!title) return title;
	const firstWord = title.split(/\s+/)[0] ?? "";
	// Preserve camelCase brand/tech identifiers (iOS, iPad, eBay, macOS, gRPC)
	if (/^[a-z]+[A-Z]/.test(firstWord)) return title;
	if (/^[a-z]/.test(title)) {
		return title[0].toUpperCase() + title.slice(1);
	}
	return title;
}
