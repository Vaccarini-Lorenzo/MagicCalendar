import rawDevCases from "./nlpEvalCases.json";
import rawValidationCases from "./nlpValidationCases.json";

export type EvalCategory =
	| "nominal"
	| "tasks"
	| "tricky"
	| "edge_time"
	| "grammar_framing"
	| "action_semantics"
	| "subjects_casing"
	| "false_positive_past"
	| "false_positive_markdown"
	| "false_positive_non_event"
	| "false_positive_negation_uncertainty";

export interface NlpEvalCase {
	id: string;
	category: EvalCategory;
	text: string;
	shouldDetect: boolean;
	/** Exact canonical title required when shouldDetect is true */
	expectedTitle?: string;
	expectedStartDate?: string;
	expectedEndDate?: string;
	expectedStartHour?: number;
	expectedStartMinute?: number;
	expectedEndHour?: number;
	expectedEndMinute?: number;
	expectedAllDay?: boolean;
	customSymbol?: string;
	bannedPatterns?: string[];
	docLines?: string[];
	lineIndex?: number;
	notes?: string;
}

/**
 * Fixed reference date for deterministic evals:
 * Tuesday, May 12, 2026 at 09:00 local time.
 */
export const EVAL_REFERENCE_DATE = new Date(2026, 4, 12, 9, 0, 0, 0);

export const NLP_EVAL_CASES: NlpEvalCase[] = rawDevCases as NlpEvalCase[];
export const NLP_VALIDATION_CASES: NlpEvalCase[] = rawValidationCases as NlpEvalCase[];
