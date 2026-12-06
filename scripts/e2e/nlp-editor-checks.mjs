import fs from "fs";
import path from "path";
import {assert, waitFor} from "./obsidian-harness.mjs";

export async function verifyNlpEditorAndSync(cdp, caldav, pluginDir, record) {
	await cdp.eval(`(async () => {
		const leaf = window.app.workspace.activeLeaf;
		await leaf.setViewState({type: "markdown", state: {...leaf.getViewState().state, mode: "source"}});
	})()`);

	// 6. Verify ALL 3 valid events (including split date + time sentence) render widgets while false positives do NOT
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
		`Expected exactly 3 widgets (no false positives from frontmatter/past-tense/completed-task/code-blocks), got ${widgetsInfo.length}: ${JSON.stringify(widgetsInfo)}`
	);
	assert(
		widgetsInfo[0].title.toLowerCase().includes("team meeting"),
		`First widget unexpected title: ${JSON.stringify(widgetsInfo[0])}`
	);
	assert(
		widgetsInfo[1].title.toLowerCase().includes("riccardo") &&
			widgetsInfo[1].title.toLowerCase().includes("maria") &&
			widgetsInfo[1].meta.some(m => m.includes("16:00") && m.includes("18:00")),
		`Second widget (split date+time) unexpected result: ${JSON.stringify(widgetsInfo[1])}`
	);
	assert(
		widgetsInfo[2].title.toLowerCase().includes("dentist appointment") &&
			widgetsInfo[2].title.toLowerCase().includes("priya"),
		`Third widget unexpected title: ${JSON.stringify(widgetsInfo[2])}`
	);
	record(
		"6. Multi-line NLP detects 3 valid events (incl. split date+time) & rejects false positives",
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
		highlightCheck.anchorTexts.some(t => t.toLowerCase().includes("team meeting")) &&
			highlightCheck.anchorTexts.some(t => t.toLowerCase().includes("riccardo")) &&
			highlightCheck.temporalMarks.some(t => t.toLowerCase().includes("second of october")) &&
			highlightCheck.temporalMarks.some(t => t.toLowerCase().includes("4pm")),
		`Expected event titles as prominent anchors and dates/times as secondary temporal marks, got: ${JSON.stringify(highlightCheck)}`
	);

	// 7. Edit title inline on widget #1 -> click Sync -> verify exact edited title hits CalDAV PUT & widget #2 remains intact
	const eventsBeforePut = caldav.events.size;
	await cdp.eval(`(() => {
		const firstWidget = document.querySelectorAll(".mc-nlp-widget")[0];
		const input = firstWidget.querySelector(".mc-nlp-title-input");
		input.value = "Weekly Team Sync";
		input.dispatchEvent(new Event("input", {bubbles: true}));
		firstWidget.querySelector(".mc-nlp-btn.is-primary").click();
	})()`);

	await waitFor(() => caldav.events.size > eventsBeforePut, "CalDAV PUT request for synced NLP event");

	const processedPath = path.join(pluginDir, "processed-events.json");
	const processedData = await waitFor(() => {
		if (!fs.existsSync(processedPath)) return null;
		try {
			const raw = fs.readFileSync(processedPath, "utf8");
			return raw.trim() ? JSON.parse(raw) : null;
		} catch {
			return null;
		}
	}, "processed-events.json written via vault.adapter");

	assert(processedData.events.length === 1, `Expected 1 processed event, got ${processedData.events.length}`);
	assert(
		processedData.events[0].eventNoun === "Weekly Team Sync",
		`Expected edited title "Weekly Team Sync", got "${processedData.events[0].eventNoun}"`
	);

	// Verify only widget #1 disappeared via StateEffect (2 remaining widgets still present!)
	const remainingWidgets = await waitFor(
		() =>
			cdp.eval(`(() => {
				const widgets = [...document.querySelectorAll(".mc-nlp-widget")];
				return widgets.length === 2
					? widgets.map(w => w.querySelector(".mc-nlp-title-input")?.value)
					: null;
			})()`),
		"Remaining two widgets after syncing first"
	);
	assert(
		remainingWidgets.some(t => t.toLowerCase().includes("riccardo")) &&
			remainingWidgets.some(t => t.toLowerCase().includes("priya")),
		`Expected remaining 2 widgets, got ${JSON.stringify(remainingWidgets)}`
	);

	record(
		"7. Inline title edit + Sync sends real CalDAV PUT & preserves remaining widgets",
		true,
		`synced="${processedData.events[0].eventNoun}", remaining=${JSON.stringify(remainingWidgets)}`
	);
}
