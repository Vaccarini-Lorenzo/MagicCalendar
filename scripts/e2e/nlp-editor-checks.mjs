import fs from "fs";
import path from "path";
import {assert, waitFor} from "./obsidian-harness.mjs";

export async function verifyNlpEditorAndSync(cdp, caldav, pluginDir, record) {
	await cdp.eval(`(async () => {
		const leaf = window.app.workspace.activeLeaf;
		await leaf.setViewState({type: "markdown", state: {...leaf.getViewState().state, mode: "source"}});
	})()`);

	// 6. Verify ALL 3 valid events render exact titles while negation, uncertainty, past-tense, completed task, frontmatter & code blocks do NOT
	const widgetsInfo = await waitFor(
		() =>
			cdp.eval(`(() => {
				const widgets = [...document.querySelectorAll(".mc-nlp-widget")];
				if (widgets.length < 3) return null;
				return widgets.map(w => ({
					anchor: w.querySelector(".mc-nlp-anchor")?.textContent?.trim(),
					title: w.querySelector(".mc-nlp-title-input")?.value,
					meta: [...w.querySelectorAll(".mc-nlp-meta")].map(m => m.textContent?.trim()),
				}));
			})()`),
		"Multiple NLP highlight widgets in CodeMirror 6 editor"
	);

	assert(
		widgetsInfo.length === 3,
		`Expected exactly 3 widgets (rejecting negation/uncertainty/past-tense/completed-task/frontmatter/code), got ${widgetsInfo.length}: ${JSON.stringify(widgetsInfo)}`
	);
	assert(
		widgetsInfo[0].title === "Business meeting" &&
			widgetsInfo[0].meta.some(m => m.includes("15:00") && m.includes("16:00")),
		`First widget (screenshot regression) expected exact "Business meeting" (15:00-16:00), got: ${JSON.stringify(widgetsInfo[0])}`
	);
	assert(
		widgetsInfo[1].title === "Meeting with Riccardo and with Maria" &&
			widgetsInfo[1].meta.some(m => m.includes("16:00") && m.includes("18:00")),
		`Second widget (split date+time) expected exact "Meeting with Riccardo and with Maria" (16:00-18:00), got: ${JSON.stringify(widgetsInfo[1])}`
	);
	assert(
		widgetsInfo[2].title === "Dentist appointment with Dr. Priya",
		`Third widget expected exact "Dentist appointment with Dr. Priya", got: ${JSON.stringify(widgetsInfo[2])}`
	);
	record(
		"6. Grammar NLP detects 3 exact titles & rejects negation/uncertainty/past/code FPs",
		true,
		widgetsInfo.map(w => `"${w.title}" (${w.meta.join(" ")})`).join(" ; ")
	);

	// Verify event title is the prominent interactive anchor, temporal spans get subtle marks, and baseline alignment is exact
	const highlightCheck = await cdp.eval(`(() => {
		const anchors = [...document.querySelectorAll(".mc-nlp-anchor")];
		const anchor = anchors[0];
		const temporalMarks = [...document.querySelectorAll(".mc-nlp-temporal-mark")].map(el => el.textContent.trim());
		if (!anchor) return null;
		const line = anchor.closest(".cm-line");
		const anchorRange = document.createRange();
		anchorRange.selectNodeContents(anchor);
		const anchorRect = anchorRange.getBoundingClientRect();
		let siblingRect = null;
		for (const node of line.childNodes) {
			if (node.nodeType === Node.TEXT_NODE && node.textContent.trim().length > 2) {
				const r = document.createRange();
				r.selectNodeContents(node);
				siblingRect = r.getBoundingClientRect();
				break;
			}
		}
		return {
			anchorTexts: anchors.map(a => a.textContent.trim()),
			temporalMarks,
			deltaTop: siblingRect ? Math.abs(anchorRect.top - siblingRect.top) : null,
			deltaBottom: siblingRect ? Math.abs(anchorRect.bottom - siblingRect.bottom) : null,
		};
	})()`);
	assert(
		highlightCheck && highlightCheck.deltaTop <= 1 && highlightCheck.deltaBottom <= 1,
		`Inline highlight drifted vertically from surrounding text: ${JSON.stringify(highlightCheck)}`
	);
	assert(
		highlightCheck.anchorTexts[0] === "business meeting" &&
			highlightCheck.anchorTexts.some(t => t.toLowerCase().includes("riccardo")) &&
			highlightCheck.temporalMarks.some(t => t.toLowerCase().includes("tomorrow")) &&
			highlightCheck.temporalMarks.some(t => t.toLowerCase().includes("3 pm")),
		`Expected exact title anchors and secondary temporal marks, got: ${JSON.stringify(highlightCheck)}`
	);

	// 7a. Sync widget #1 WITHOUT editing -> verify exact generated title "Business meeting" hits CalDAV PUT!
	const eventsBeforeFirstPut = caldav.events.size;
	await cdp.eval(`document.querySelectorAll(".mc-nlp-widget")[0].querySelector(".mc-nlp-btn.is-primary").click()`);
	await waitFor(() => caldav.events.size > eventsBeforeFirstPut, "CalDAV PUT for unedited NLP event");

	const processedPath = path.join(pluginDir, "processed-events.json");
	const processedAfterFirst = await waitFor(() => {
		if (!fs.existsSync(processedPath)) return null;
		try {
			const raw = fs.readFileSync(processedPath, "utf8");
			const parsed = raw.trim() ? JSON.parse(raw) : null;
			return parsed?.events?.length >= 1 ? parsed : null;
		} catch {
			return null;
		}
	}, "processed-events.json written after unedited sync");

	assert(
		processedAfterFirst.events[0].eventNoun === "Business meeting",
		`Unedited sync must send exact "Business meeting", got "${processedAfterFirst.events[0].eventNoun}"`
	);

	// Verify only widget #1 disappeared via StateEffect (2 remaining widgets still present!)
	await waitFor(
		() => cdp.eval(`document.querySelectorAll(".mc-nlp-widget").length === 2`),
		"Remaining two widgets after syncing first"
	);

	// 7b. Edit title inline on remaining widget #1 -> Sync -> verify user edit overrides generated title cleanly
	const eventsBeforeSecondPut = caldav.events.size;
	await cdp.eval(`(() => {
		const widget = document.querySelectorAll(".mc-nlp-widget")[0];
		const input = widget.querySelector(".mc-nlp-title-input");
		input.value = "Riccardo & Maria Sync";
		input.dispatchEvent(new Event("input", {bubbles: true}));
		widget.querySelector(".mc-nlp-btn.is-primary").click();
	})()`);
	await waitFor(() => caldav.events.size > eventsBeforeSecondPut, "CalDAV PUT for user-edited NLP event");

	const processedAfterSecond = await waitFor(() => {
		try {
			const raw = fs.readFileSync(processedPath, "utf8");
			const parsed = raw.trim() ? JSON.parse(raw) : null;
			return parsed?.events?.length >= 2 ? parsed : null;
		} catch {
			return null;
		}
	}, "processed-events.json updated after edited sync");

	assert(
		processedAfterSecond.events[1].eventNoun === "Riccardo & Maria Sync",
		`Edited sync expected "Riccardo & Maria Sync", got "${processedAfterSecond.events[1].eventNoun}"`
	);

	const finalRemaining = await waitFor(
		() =>
			cdp.eval(`(() => {
				const widgets = [...document.querySelectorAll(".mc-nlp-widget")];
				return widgets.length === 1
					? widgets.map(w => w.querySelector(".mc-nlp-title-input")?.value)
					: null;
			})()`),
		"Single remaining widget after two syncs"
	);
	assert(
		finalRemaining[0] === "Dentist appointment with Dr. Priya",
		`Expected final remaining widget to be Dentist appointment with Dr. Priya, got ${JSON.stringify(finalRemaining)}`
	);

	record(
		"7. Unedited sync sends exact 'Business meeting' + edited sync overrides + preserves 3rd widget",
		true,
		`synced1="${processedAfterSecond.events[0].eventNoun}", synced2="${processedAfterSecond.events[1].eventNoun}", remaining="${finalRemaining[0]}"`
	);
}
