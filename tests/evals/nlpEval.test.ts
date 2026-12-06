import {describe, expect, it} from "vitest";
import nlpController from "../../src/controllers/nlpController";
import eventController from "../../src/controllers/eventController";
import {CloudEventFactory} from "../../src/model/events/cloudEventFactory";
import {DEFAULT_SETTINGS} from "../../src/plugin/appSetting";
import {Sentence} from "../../src/model/sentence";
import {findIgnoredDocumentLines} from "../../src/nlp/markdownLineFilter";
import {
	EVAL_REFERENCE_DATE,
	NLP_EVAL_CASES,
	NLP_VALIDATION_CASES,
	NlpEvalCase,
} from "./nlpEvalDataset";

function fmtDate(d: Date): string {
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

interface SuiteReport {
	total: number;
	totalPositive: number;
	totalNegative: number;
	tp: number;
	fp: number;
	fn: number;
	tn: number;
	exactTitlePass: number;
	completeEventPass: number;
	failures: string[];
}

function runStrictEvalSuite(cases: readonly NlpEvalCase[], prefix: string): SuiteReport {
	let tp = 0;
	let fp = 0;
	let fn = 0;
	let tn = 0;
	let exactTitlePass = 0;
	let completeEventPass = 0;
	const failures: string[] = [];

	const totalPositive = cases.filter(c => c.shouldDetect).length;
	const totalNegative = cases.length - totalPositive;

	for (const tc of cases) {
		const settings = {
			...DEFAULT_SETTINGS,
			nlpSensitivity: "balanced" as const,
			customSymbol: tc.customSymbol ?? "",
			bannedPatterns: tc.bannedPatterns ?? [],
		};
		nlpController.injectSettings(settings);
		eventController.injectCloudControllerFactory(new CloudEventFactory(settings));

		const ignoredByDoc =
			tc.docLines && tc.lineIndex !== undefined
				? findIgnoredDocumentLines(tc.docLines).has(tc.lineIndex)
				: false;

		const res = ignoredByDoc
			? null
			: nlpController.process(new Sentence(`${prefix}-${tc.id}.md`, tc.text), EVAL_REFERENCE_DATE);

		if (tc.shouldDetect) {
			if (!res) {
				fn++;
				failures.push(`[MISS] ${tc.id}: "${tc.text}" (expected "${tc.expectedTitle}")`);
				continue;
			}
			tp++;
			const ev = res.event.value;
			const diffs: string[] = [];

			const titleOk = ev.cloudEventTitle === tc.expectedTitle;
			if (titleOk) exactTitlePass++;
			else diffs.push(`title="${ev.cloudEventTitle}" != "${tc.expectedTitle}"`);

			const startDateOk = !tc.expectedStartDate || fmtDate(ev.cloudEventStartDate) === tc.expectedStartDate;
			if (!startDateOk) diffs.push(`startDate=${fmtDate(ev.cloudEventStartDate)} != ${tc.expectedStartDate}`);

			const endDateOk = !tc.expectedEndDate || fmtDate(ev.cloudEventEndDate) === tc.expectedEndDate;
			if (!endDateOk) diffs.push(`endDate=${fmtDate(ev.cloudEventEndDate)} != ${tc.expectedEndDate}`);

			const allDayOk = tc.expectedAllDay === undefined || Boolean(ev.allDay) === tc.expectedAllDay;
			if (!allDayOk) diffs.push(`allDay=${Boolean(ev.allDay)} != ${tc.expectedAllDay}`);

			const shOk =
				tc.expectedStartHour === undefined ||
				(ev.cloudEventStartDate.getHours() === tc.expectedStartHour &&
					ev.cloudEventStartDate.getMinutes() === (tc.expectedStartMinute ?? 0));
			const ehOk =
				tc.expectedEndHour === undefined ||
				(ev.cloudEventEndDate.getHours() === tc.expectedEndHour &&
					ev.cloudEventEndDate.getMinutes() === (tc.expectedEndMinute ?? 0));
			if (!shOk || !ehOk) {
				diffs.push(
					`time=${ev.cloudEventStartDate.getHours()}:${ev.cloudEventStartDate.getMinutes()}-${ev.cloudEventEndDate.getHours()}:${ev.cloudEventEndDate.getMinutes()}`
				);
			}

			if (diffs.length === 0) completeEventPass++;
			else failures.push(`[DIFF] ${tc.id}: ${diffs.join(" | ")} <-- "${tc.text}"`);
		} else if (res) {
			fp++;
			failures.push(`[FP]   ${tc.id}: "${tc.text}" -> "${res.event.value.cloudEventTitle}" (conf=${res.confidence})`);
		} else {
			tn++;
		}
	}

	return {
		total: cases.length,
		totalPositive,
		totalNegative,
		tp,
		fp,
		fn,
		tn,
		exactTitlePass,
		completeEventPass,
		failures,
	};
}

describe("NLP Strict Exact-Title Evaluation Suites", () => {
	nlpController.init();

	it("passes all 236 dev/regression cases with exact title, start/end date, time & all-day assertions", () => {
		const report = runStrictEvalSuite(NLP_EVAL_CASES, "dev");
		expect(report.failures).toEqual([]);
		expect(report.tp).toBe(report.totalPositive);
		expect(report.tn).toBe(report.totalNegative);
		expect(report.exactTitlePass).toBe(report.totalPositive);
		expect(report.completeEventPass).toBe(report.totalPositive);
	});

	it("passes all 50 frozen validation cases with exact title & complete event assertions", () => {
		const report = runStrictEvalSuite(NLP_VALIDATION_CASES, "val");
		expect(report.failures).toEqual([]);
		expect(report.tp).toBe(report.totalPositive);
		expect(report.tn).toBe(report.totalNegative);
		expect(report.exactTitlePass).toBe(report.totalPositive);
		expect(report.completeEventPass).toBe(report.totalPositive);
	});

	it("produces identical results across systematic framing, apostrophe, and date-position variations", () => {
		const settings = {...DEFAULT_SETTINGS, nlpSensitivity: "balanced" as const};
		nlpController.injectSettings(settings);
		eventController.injectCloudControllerFactory(new CloudEventFactory(settings));

		const equivalentVariants = [
			"Tomorrow I'll have a business meeting at 3 PM",
			"Tomorrow I’ll have a business meeting at 3 PM",
			"Tomorrow I will have a business meeting at 3 PM",
			"I'll have a business meeting tomorrow at 3 PM",
			"I’ll have a business meeting tomorrow at 3 PM",
			"- [ ] I'll have a business meeting tomorrow at 3 PM",
			"I have a **business meeting** tomorrow at 3 PM",
			"We'll be having a business meeting tomorrow at 3 PM",
		];

		for (const [idx, variant] of equivalentVariants.entries()) {
			const res = nlpController.process(new Sentence(`var-${idx}.md`, variant), EVAL_REFERENCE_DATE);
			expect(res, variant).not.toBeNull();
			expect(res!.event.value.cloudEventTitle, variant).toBe("Business meeting");
			expect(fmtDate(res!.event.value.cloudEventStartDate), variant).toBe("2026-05-13");
			expect(res!.event.value.cloudEventStartDate.getHours(), variant).toBe(15);
			expect(res!.event.value.cloudEventEndDate.getHours(), variant).toBe(16);
			expect(res!.event.value.allDay, variant).toBe(false);
		}
	});

	it("preserves semantic deduplication across title normalization upgrades without duplicating processed events", () => {
		const settings = {...DEFAULT_SETTINGS, nlpSensitivity: "balanced" as const};
		nlpController.injectSettings(settings);
		eventController.injectCloudControllerFactory(new CloudEventFactory(settings));

		const filePath = "upgrade-dedup.md";
		const legacySentence = new Sentence(filePath, "I'll call Dr. Patel tomorrow at 16:00");
		legacySentence.injectSemanticFields(
			new Date(2026, 4, 13, 16, 0, 0, 0),
			new Date(2026, 4, 13, 17, 0, 0, 0),
			"I'll call Dr. Patel",
			false
		);
		const legacyEvent = eventController.createNewEvent(legacySentence);
		eventController.processEvent(legacyEvent, filePath, false);

		// Slightly edited line so syntacticCheck misses, forcing semanticCheck against the legacy stored title
		const reworded = new Sentence(filePath, "I'll call Dr. Patel tomorrow at 16:00.");
		const result = nlpController.process(reworded, EVAL_REFERENCE_DATE);
		expect(result).toBeNull();
	});

	it("respects strict vs balanced vs relaxed sensitivity thresholds", () => {
		const bareFutureNounPhrase = "Annual company offsite on 2026-06-10";
		const allDayWithClearIntent = "Tomorrow I'll have a business meeting";
		const explicitTimedEvent = "Dentist appointment tomorrow at 15:30";

		const runWithSensitivity = (sensitivity: "strict" | "balanced" | "relaxed", text: string) => {
			const settings = {...DEFAULT_SETTINGS, nlpSensitivity: sensitivity};
			nlpController.injectSettings(settings);
			eventController.injectCloudControllerFactory(new CloudEventFactory(settings));
			return nlpController.process(new Sentence(`sens-${sensitivity}.md`, text), EVAL_REFERENCE_DATE);
		};

		// Strict skips bare all-day noun phrases, but detects explicit timed events AND clear all-day intent
		expect(runWithSensitivity("strict", bareFutureNounPhrase)).toBeNull();
		expect(runWithSensitivity("strict", allDayWithClearIntent)?.event.value.cloudEventTitle).toBe("Business meeting");
		expect(runWithSensitivity("strict", explicitTimedEvent)).not.toBeNull();
		expect(runWithSensitivity("balanced", bareFutureNounPhrase)).not.toBeNull();
		expect(runWithSensitivity("relaxed", bareFutureNounPhrase)).not.toBeNull();
	});

	it("stress-tests performance on a 500-line mixed Obsidian note (< 500ms total)", () => {
		const settings = {...DEFAULT_SETTINGS, nlpSensitivity: "balanced" as const};
		nlpController.injectSettings(settings);
		eventController.injectCloudControllerFactory(new CloudEventFactory(settings));

		const lines: string[] = [
			"---",
			"title: Giant Vault Stress Note",
			"created: 2026-05-12",
			"---",
		];
		for (let i = 0; i < 480; i++) {
			if (i % 40 === 0) {
				lines.push(`- [ ] Sprint review #${i} tomorrow at 14:00`);
			} else if (i % 40 === 10) {
				lines.push(`We discussed item #${i} on 2025-02-10 and closed it.`);
			} else {
				lines.push(`Regular markdown prose line ${i} talking about architecture, notes, and design decisions.`);
			}
		}

		const ignored = findIgnoredDocumentLines(lines);
		const startMs = Date.now();
		let detectedCount = 0;
		for (let i = 0; i < lines.length; i++) {
			if (ignored.has(i)) continue;
			const res = nlpController.process(new Sentence("stress-500.md", lines[i]), EVAL_REFERENCE_DATE);
			if (res) detectedCount++;
		}
		const elapsedMs = Date.now() - startMs;

		expect(detectedCount).toBe(12);
		expect(elapsedMs).toBeLessThan(500);
	});
});
