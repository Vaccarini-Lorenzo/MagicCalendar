import fs from "fs";
import path from "path";
import {assert, waitFor} from "./obsidian-harness.mjs";

export async function verifyNlpEditorAndSync(cdp, caldav, pluginDir, record) {
	await cdp.eval(`(async () => {
		const leaf = window.app.workspace.activeLeaf;
		await leaf.setViewState({type: "markdown", state: {...leaf.getViewState().state, mode: "source"}});
	})()`);

	// 6. Verify BOTH valid events render widgets while frontmatter, past-tense, completed task, and magic-calendar code blocks do NOT
	const widgetsInfo = await waitFor(
		() =>
			cdp.eval(`(() => {
				const widgets = [...document.querySelectorAll(".mc-nlp-widget")];
				if (widgets.length < 2) return null;
				return widgets.map(w => ({
					anchor: w.querySelector(".mc-nlp-anchor")?.textContent?.trim(),
					title: w.querySelector(".mc-nlp-title-input")?.value,
					meta: [...w.querySelectorAll(".mc-nlp-meta")].map(m => m.textContent?.trim()),
				}));
			})()`),
		"Multiple NLP highlight widgets in CodeMirror 6 editor"
	);

	assert(
		widgetsInfo.length === 2,
		`Expected exactly 2 widgets (no false positives from frontmatter/past-tense/completed-task/code-blocks), got ${widgetsInfo.length}: ${JSON.stringify(widgetsInfo)}`
	);
	assert(
		widgetsInfo[0].title.toLowerCase().includes("team meeting"),
		`First widget unexpected title: ${JSON.stringify(widgetsInfo[0])}`
	);
	assert(
		widgetsInfo[1].title.toLowerCase().includes("dentist appointment") &&
			widgetsInfo[1].title.toLowerCase().includes("priya"),
		`Second widget unexpected title: ${JSON.stringify(widgetsInfo[1])}`
	);
	record(
		"6. Multi-line NLP detects 2 valid events & rejects 4 false positives",
		true,
		widgetsInfo.map(w => `"${w.title}" (${w.meta.join(" ")})`).join(" ; ")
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

	// Verify only widget #1 disappeared via StateEffect (widget #2 still present!)
	const remainingWidgets = await waitFor(
		() =>
			cdp.eval(`(() => {
				const widgets = [...document.querySelectorAll(".mc-nlp-widget")];
				return widgets.length === 1
					? widgets.map(w => w.querySelector(".mc-nlp-title-input")?.value)
					: null;
			})()`),
		"Remaining second widget after syncing first"
	);
	assert(
		remainingWidgets[0].toLowerCase().includes("priya"),
		`Expected second widget to remain, got ${JSON.stringify(remainingWidgets)}`
	);

	record(
		"7. Inline title edit + Sync sends real CalDAV PUT & preserves remaining widget",
		true,
		`synced="${processedData.events[0].eventNoun}", remaining="${remainingWidgets[0]}"`
	);
}
