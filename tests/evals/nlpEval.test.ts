import {describe, expect, it} from "vitest";
import nlpController from "../../src/controllers/nlpController";
import eventController from "../../src/controllers/eventController";
import {CloudEventFactory} from "../../src/model/events/cloudEventFactory";
import {DEFAULT_SETTINGS} from "../../src/plugin/appSetting";
import {Sentence} from "../../src/model/sentence";
import {findIgnoredDocumentLines} from "../../src/nlp/markdownLineFilter";
import {EVAL_REFERENCE_DATE, NLP_EVAL_CASES} from "./nlpEvalDataset";

function fmtDate(d: Date): string {
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

describe("NLP Event Recognition Evaluation Suite (136 cases)", () => {
	nlpController.init();

	it("achieves high precision, recall, title, date, time, and all-day accuracy across all eval categories", () => {
		let tp = 0;
		let fp = 0;
		let fn = 0;
		let tn = 0;
		let titlePass = 0;
		let titleTotal = 0;
		let datePass = 0;
		let dateTotal = 0;
		let timePass = 0;
		let timeTotal = 0;
		let allDayPass = 0;
		let allDayTotal = 0;
		const failures: string[] = [];

		for (const tc of NLP_EVAL_CASES) {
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
				: nlpController.process(new Sentence(`eval-${tc.id}.md`, tc.text), EVAL_REFERENCE_DATE);

			if (tc.shouldDetect && res) {
				tp++;
				const title = res.event.value.cloudEventTitle;
				const start = res.event.value.cloudEventStartDate;
				const end = res.event.value.cloudEventEndDate;
				const allDay = Boolean(res.event.value.allDay);

				if (tc.expectedTitleIncludes) {
					titleTotal++;
					const incOk = tc.expectedTitleIncludes.every(sub =>
						title.toLowerCase().includes(sub.toLowerCase())
					);
					const excOk = (tc.expectedTitleExcludes ?? []).every(
						sub => !title.toLowerCase().includes(sub.toLowerCase())
					);
					if (incOk && excOk) titlePass++;
					else failures.push(`[TITLE] ${tc.id}: got "${title}"`);
				}
				if (tc.expectedStartDate) {
					dateTotal++;
					if (fmtDate(start) === tc.expectedStartDate) datePass++;
					else failures.push(`[DATE] ${tc.id}: got ${fmtDate(start)} != ${tc.expectedStartDate}`);
				}
				if (tc.expectedStartHour !== undefined) {
					timeTotal++;
					const shOk =
						start.getHours() === tc.expectedStartHour &&
						(tc.expectedStartMinute === undefined || start.getMinutes() === tc.expectedStartMinute);
					const ehOk =
						tc.expectedEndHour === undefined ||
						(end.getHours() === tc.expectedEndHour &&
							(tc.expectedEndMinute === undefined || end.getMinutes() === tc.expectedEndMinute));
					if (shOk && ehOk) timePass++;
					else failures.push(`[TIME] ${tc.id}: got ${start.getHours()}:${start.getMinutes()}-${end.getHours()}:${end.getMinutes()}`);
				}
				if (tc.expectedAllDay !== undefined) {
					allDayTotal++;
					if (allDay === tc.expectedAllDay) allDayPass++;
					else failures.push(`[ALLDAY] ${tc.id}: got ${allDay} != ${tc.expectedAllDay}`);
				}
			} else if (tc.shouldDetect && !res) {
				fn++;
				failures.push(`[MISS] ${tc.id}: "${tc.text}"`);
			} else if (!tc.shouldDetect && res) {
				fp++;
				failures.push(`[FP] ${tc.id}: "${tc.text}" -> "${res.event.value.cloudEventTitle}" (conf=${res.confidence})`);
			} else {
				tn++;
			}
		}

		const precision = tp / Math.max(1, tp + fp);
		const recall = tp / Math.max(1, tp + fn);

		expect(failures).toEqual([]);
		expect(precision).toBeGreaterThanOrEqual(0.95);
		expect(recall).toBeGreaterThanOrEqual(0.95);
		expect(titlePass).toBe(titleTotal);
		expect(datePass).toBe(dateTotal);
		expect(timePass).toBe(timeTotal);
		expect(allDayPass).toBe(allDayTotal);
		expect(tn).toBeGreaterThan(40);
	});

	it("respects strict vs balanced vs relaxed sensitivity thresholds", () => {
		const bareFutureNounPhrase = "Annual company offsite on 2026-06-10";
		const explicitTimedEvent = "Dentist appointment tomorrow at 15:30";

		const runWithSensitivity = (sensitivity: "strict" | "balanced" | "relaxed", text: string) => {
			const settings = {...DEFAULT_SETTINGS, nlpSensitivity: sensitivity};
			nlpController.injectSettings(settings);
			eventController.injectCloudControllerFactory(new CloudEventFactory(settings));
			return nlpController.process(new Sentence(`sens-${sensitivity}.md`, text), EVAL_REFERENCE_DATE);
		};

		// Strict skips low-signal all-day bare noun phrases, but keeps explicit timed events
		expect(runWithSensitivity("strict", bareFutureNounPhrase)).toBeNull();
		expect(runWithSensitivity("strict", explicitTimedEvent)).not.toBeNull();

		// Balanced & relaxed catch both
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
