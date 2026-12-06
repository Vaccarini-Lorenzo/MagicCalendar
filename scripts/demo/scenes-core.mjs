import fs from "fs";
import path from "path";
import {sleep, waitFor} from "../e2e/obsidian-harness.mjs";

export function seedDemoCalendarEvents(caldav, username = "alex.chen") {
	caldav.events.clear();
	const items = [
		{uid: "demo-1", summary: "Product Design Critique", start: "20260512T093000Z", end: "20260512T103000Z"},
		{uid: "demo-2", summary: "Architecture Sync w/ Priya", start: "20260512T133000Z", end: "20260512T150000Z"},
		{uid: "demo-3", summary: "Sprint Planning", start: "20260513T100000Z", end: "20260513T113000Z"},
		{uid: "demo-4", summary: "Coffee with Marco", start: "20260513T150000Z", end: "20260513T160000Z"},
		{uid: "demo-5", summary: "Release v2 Readiness", start: "20260514T090000Z", end: "20260514T103000Z"},
		{uid: "demo-6", summary: "Customer Demo Call", start: "20260514T140000Z", end: "20260514T150000Z"},
	];

	for (const ev of items) {
		const href = `/calendars/${username}/personal/${ev.uid}.ics`;
		caldav.events.set(href, {
			href,
			etag: `etag-${ev.uid}`,
			ics: [
				"BEGIN:VCALENDAR",
				"VERSION:2.0",
				"PRODID:-//MagicCalendarDemo//EN",
				"BEGIN:VEVENT",
				`UID:${ev.uid}`,
				"DTSTAMP:20260501T000000Z",
				`DTSTART:${ev.start}`,
				`DTEND:${ev.end}`,
				`SUMMARY:${ev.summary}`,
				"END:VEVENT",
				"END:VCALENDAR",
				"",
			].join("\r\n"),
		});
	}
}

export function createDemoNotes(vaultDir) {
	fs.writeFileSync(
		path.join(vaultDir, "Weekly Planning.md"),
		["Quick notes from this morning's standup:", "", ""].join("\n")
	);

	fs.writeFileSync(
		path.join(vaultDir, "Schedule Dashboard.md"),
		[
			"```magic-calendar",
			"from: 2026-05-12",
			"to: 2026-05-14",
			"view: agenda",
			"hours: 8-18",
			"```",
			"",
		].join("\n")
	);

	fs.writeFileSync(
		path.join(vaultDir, "Filtering Demo.md"),
		[
			"Weekly standup on 2026-05-14 at 10:00",
			"Design review with Elena tomorrow from 2PM to 3:30PM",
			"",
		].join("\n")
	);
}

export async function closeAllModals(cdp) {
	await cdp.eval(`(() => {
		const plugin = window.app.plugins.plugins["magic-calendar"];
		if (plugin?._statusModal) {
			try { plugin._statusModal.close(); } catch {}
		}
		if (window.app.setting?.activeTab) {
			try { window.app.setting.close(); } catch {}
		}
		document.querySelectorAll(".modal-container .modal-close-button").forEach(btn => btn.click());
	})()`);
	await waitFor(() => cdp.eval(`document.querySelectorAll(".modal-container").length === 0`), "modals closed", 5000, 100);
	await sleep(180);
}

export async function prepareObsidianStage(cdp) {
	await cdp.eval(`(() => {
		if (window.activeWindow && window.activeWindow !== window) {
			try { window.activeWindow.close(); } catch {}
		}
		window.focus();
		if (window.app.workspace.leftSplit && !window.app.workspace.leftSplit.collapsed) {
			window.app.workspace.leftSplit.collapse();
		}
		if (window.app.workspace.rightSplit && !window.app.workspace.rightSplit.collapsed) {
			window.app.workspace.rightSplit.collapse();
		}
	})()`);
	await closeAllModals(cdp);
	await sleep(180);
}

export async function openNoteInMode(cdp, filePath, mode) {
	await cdp.eval(`(async () => {
		const file = window.app.vault.getAbstractFileByPath(${JSON.stringify(filePath)});
		const leaf = window.app.workspace.getLeaf(false);
		await leaf.openFile(file, {state: {mode: ${JSON.stringify(mode)}}});
		await leaf.setViewState({type: "markdown", state: {...leaf.getViewState().state, mode: ${JSON.stringify(mode)}}});
	})()`);
	await sleep(350);
}

export async function recordConnectScene(cdp, director, caldavUrl, username, password) {
	await prepareObsidianStage(cdp);
	await openNoteInMode(cdp, "Weekly Planning.md", "source");
	await director.injectOverlay();

	const ribbonRect = await director.getRect('.side-dock-ribbon-action[aria-label*="MagicCalendar"]');
	await director.showCursor(ribbonRect ? ribbonRect.cx + 220 : 280, ribbonRect ? ribbonRect.cy + 140 : 240);

	await director.startRecording("connect");
	await director.setBadge("Connect <strong>iCloud</strong>, <strong>Google</strong>, or <strong>CalDAV</strong>");
	await sleep(450);

	if (ribbonRect) {
		await director.clickSelector('.side-dock-ribbon-action[aria-label*="MagicCalendar"]', {
			durationMs: 650,
			pauseAfterMs: 420,
		});
	} else {
		await cdp.eval(`window.app.commands.executeCommandById("magic-calendar:open-status-modal")`);
		await sleep(420);
	}
	await waitFor(() => director.getRect(".mc-provider-row"), "provider list");

	// Gentle framing zoom that keeps the bottom badge comfortably visible
	director.cameraMove(1.12, 0.5, 0.56, 0.75);
	await sleep(600);

	await director.moveToSelector('.mc-provider-row[data-provider="apple"]', {durationMs: 460});
	await sleep(360);
	await director.moveToSelector('.mc-provider-row[data-provider="google"]', {durationMs: 360});
	await sleep(360);
	await director.clickSelector('.mc-provider-row[data-provider="caldav"]', {durationMs: 380, pauseAfterMs: 380});
	await waitFor(() => director.getRect("#mc-caldav-url"), "CalDAV form");

	await director.setBadge("Credentials stored locally in <strong>Obsidian SecretStorage</strong>");
	await director.clickSelector("#mc-caldav-url", {durationMs: 400, pauseAfterMs: 120});
	await director.typeIntoInput("#mc-caldav-url", "https://caldav.fastmail.com", {minDelayMs: 22, maxDelayMs: 36, clearFirst: true});

	await director.clickSelector("#mc-caldav-user", {durationMs: 340, pauseAfterMs: 120});
	await director.typeIntoInput("#mc-caldav-user", username, {minDelayMs: 26, maxDelayMs: 45, clearFirst: true});

	await director.clickSelector("#mc-caldav-pass", {durationMs: 340, pauseAfterMs: 120});
	await director.typeIntoInput("#mc-caldav-pass", password, {minDelayMs: 24, maxDelayMs: 42, clearFirst: true});
	await sleep(220);

	// Route the friendly Fastmail demo URL to the local mock CalDAV server invisibly so real auth succeeds
	await cdp.eval(`(() => {
		const plugin = window.app.plugins.plugins["magic-calendar"];
		const ctrl = plugin._cloudController;
		const origTryAuth = ctrl.tryAuthentication.bind(ctrl);
		ctrl.tryAuthentication = async (auth) => {
			if (auth && auth.get("caldavServerUrl") === "https://caldav.fastmail.com") {
				auth.set("caldavServerUrl", ${JSON.stringify(caldavUrl)});
			}
			ctrl.tryAuthentication = origTryAuth;
			return origTryAuth(auth);
		};
	})()`);

	await director.clickSelector('.mc-modal-actions button[type="submit"]', {durationMs: 420, pauseAfterMs: 300});
	await waitFor(() => director.getRect(".mc-status-pill.is-connected"), "Connected state");
	await director.setBadge("<strong>Connected</strong> · Calendars discovered automatically");
	await sleep(1250);

	director.cameraMove(1.0, 0.5, 0.5, 0.65);
	await sleep(750);

	const rec = await director.stopRecording();
	await director.setBadge("");
	await closeAllModals(cdp);
	return rec;
}

export async function recordNlpSyncScene(cdp, director) {
	await prepareObsidianStage(cdp);
	await openNoteInMode(cdp, "Weekly Planning.md", "source");
	await director.injectOverlay();

	await cdp.eval(`(() => {
		const cm = document.querySelector(".cm-content");
		if (cm) cm.focus();
		const editor = window.app.workspace.activeEditor?.editor;
		if (editor) {
			const lastLine = editor.lastLine();
			editor.setCursor({line: lastLine, ch: editor.getLine(lastLine).length});
		}
	})()`);
	await sleep(250);
	await director.showCursor(760, 320);

	await director.startRecording("nlp");
	await director.setBadge("Write naturally — <strong>titles</strong> &amp; <strong>dates</strong> highlight automatically");
	await sleep(400);

	director.cameraMove(1.14, 0.48, 0.46, 0.85);

	await director.typeIntoEditor("I have a roadmap kickoff on 2026-05-12 from 16:00 to 17:00.\n", {minDelayMs: 24, maxDelayMs: 42});
	await sleep(600);
	await director.typeIntoEditor("- [ ] Dentist appointment with Dr. Priya on 2026-05-13 at 16:30\n", {minDelayMs: 22, maxDelayMs: 38});
	await sleep(550);
	await director.typeIntoEditor("We shipped the legacy build on 2024-01-10.\n", {minDelayMs: 20, maxDelayMs: 36});
	await sleep(650);

	await waitFor(() => director.getRect(".mc-nlp-anchor"), "NLP highlight anchor");

	await director.setBadge("Hover any highlighted title to <strong>edit</strong> &amp; <strong>sync in one click</strong>");
	await director.moveToSelector(".mc-nlp-anchor", {index: 0, durationMs: 650});
	await cdp.eval(`document.querySelector(".mc-nlp-anchor")?.focus()`);
	await waitFor(
		() => cdp.eval(`getComputedStyle(document.querySelector(".mc-nlp-popover")).visibility === "visible"`),
		"NLP popover visible"
	);
	await sleep(500);

	// Click inside title input (focus-within keeps the popover open reliably while typing)
	await director.clickSelector(".mc-nlp-title-input", {index: 0, durationMs: 420, pauseAfterMs: 180});
	await director.typeIntoInput(".mc-nlp-title-input", "Q2 Roadmap Kickoff", {minDelayMs: 30, maxDelayMs: 52, clearFirst: true});
	await sleep(360);

	await director.clickSelector(".mc-nlp-btn.is-primary", {index: 0, durationMs: 440, pauseAfterMs: 550});
	await director.setBadge("<strong>Synced to calendar</strong> — remaining events stay ready");
	await sleep(750);

	await director.moveToSelector(".mc-nlp-anchor", {index: 0, durationMs: 580});
	await cdp.eval(`document.querySelector(".mc-nlp-anchor")?.focus()`);
	await sleep(750);

	director.cameraMove(1.0, 0.5, 0.5, 0.65);
	await sleep(750);

	const rec = await director.stopRecording();
	await director.setBadge("");
	return rec;
}
