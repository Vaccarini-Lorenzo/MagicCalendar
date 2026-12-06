import rawCases from "./nlpEvalCases.json";

export type EvalCategory =
	| "nominal"
	| "tasks"
	| "tricky"
	| "edge_time"
	| "false_positive_past"
	| "false_positive_markdown"
	| "false_positive_non_event";

export interface NlpEvalCase {
	id: string;
	category: EvalCategory;
	text: string;
	shouldDetect: boolean;
	expectedTitleIncludes?: string[];
	expectedTitleExcludes?: string[];
	expectedStartDate?: string;
	expectedStartHour?: number;
	expectedStartMinute?: number;
	expectedEndHour?: number;
	expectedEndMinute?: number;
	expectedAllDay?: boolean;
	customSymbol?: string;
	bannedPatterns?: string[];
	docLines?: string[];
	lineIndex?: number;
}

/**
 * Fixed reference date for deterministic evals:
 * Tuesday, May 12, 2026 at 09:00 local time.
 */
export const EVAL_REFERENCE_DATE = new Date(2026, 4, 12, 9, 0, 0, 0);

export const NLP_EVAL_CASES: NlpEvalCase[] = rawCases as NlpEvalCase[];
