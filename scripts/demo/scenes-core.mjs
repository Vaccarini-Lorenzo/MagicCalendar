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
			"hours: 9-17",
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
	// Ensure Obsidian readableLineLength is disabled for dashboard notes (wider calendar canvas)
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
	await director.setBadge("Connect iCloud, Google, or any CalDAV server");
	await sleep(750);

	if (ribbonRect) {
		await director.clickSelector('.side-dock-ribbon-action[aria-label*="MagicCalendar"]', {
			durationMs: 750,
			pauseAfterMs: 650,
		});
	} else {
		await cdp.eval(`window.app.commands.executeCommandById("magic-calendar:open-status-modal")`);
		await sleep(650);
	}
	await waitFor(() => director.getRect(".mc-provider-row"), "provider list");

	director.cameraMove(1.08, 0.5, 0.5, 0.85);
	await sleep(800);

	await director.moveToSelector('.mc-provider-row[data-provider="apple"]', {durationMs: 560});
	await sleep(550);
	await director.moveToSelector('.mc-provider-row[data-provider="google"]', {durationMs: 460});
	await sleep(550);
	await director.clickSelector('.mc-provider-row[data-provider="caldav"]', {durationMs: 480, pauseAfterMs: 600});
	await waitFor(() => director.getRect("#mc-caldav-url"), "CalDAV form");

	await director.setBadge("Credentials stored locally in <strong>Obsidian SecretStorage</strong>");
	await director.clickSelector("#mc-caldav-url", {durationMs: 480, pauseAfterMs: 180});
	await director.typeIntoInput("#mc-caldav-url", "https://caldav.fastmail.com", {minDelayMs: 40, maxDelayMs: 62, clearFirst: true});
	await sleep(220);

	await director.clickSelector("#mc-caldav-user", {durationMs: 420, pauseAfterMs: 180});
	await director.typeIntoInput("#mc-caldav-user", username, {minDelayMs: 48, maxDelayMs: 72, clearFirst: true});
	await sleep(220);

	await director.clickSelector("#mc-caldav-pass", {durationMs: 420, pauseAfterMs: 180});
	await director.typeIntoInput("#mc-caldav-pass", password, {minDelayMs: 42, maxDelayMs: 65, clearFirst: true});
	await sleep(450);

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

	await director.clickSelector('.mc-modal-actions button[type="submit"]', {durationMs: 520, pauseAfterMs: 400});
	await waitFor(() => director.getRect(".mc-status-pill.is-connected"), "Connected state");
	await director.setBadge("<strong>Connected</strong> · Calendars discovered automatically");
	await sleep(1800);

	director.cameraMove(1.0, 0.5, 0.5, 0.75);
	await sleep(900);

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
	// Also close any leftover Obsidian Notices from prior interactions before recording
	await cdp.eval(`document.querySelectorAll(".notice-container .notice").forEach(n => n.remove())`);
	await sleep(250);
	await director.showCursor(780, 340);

	await director.startRecording("nlp");
	await director.setBadge("Write naturally — titles & dates highlight as you type");
	await sleep(750);

	director.cameraMove(1.08, 0.44, 0.32, 0.9);
	await sleep(300);

	// Line 1: natural sentence — pause generously after line finishes so the viewer clearly sees the highlight appear
	await director.typeIntoEditor("I have a roadmap kickoff on 2026-05-12 from 16:00 to 17:00.\n", {
		minDelayMs: 42,
		maxDelayMs: 68,
		newlinePauseMs: 1100,
	});
	// Line 2: task item with person + date + time
	await director.typeIntoEditor("- [ ] Dentist appointment with Dr. Priya on 2026-05-13 at 16:30\n", {
		minDelayMs: 40,
		maxDelayMs: 64,
		newlinePauseMs: 1100,
	});
	// Line 3: past-tense historical note — deliberately NOT highlighted (zero false positives)
	await director.setBadge("Past events & completed tasks are automatically ignored");
	await director.typeIntoEditor("We shipped the legacy build on 2024-01-10.\n", {
		minDelayMs: 38,
		maxDelayMs: 60,
		newlinePauseMs: 1200,
	});

	await waitFor(() => director.getRect(".mc-nlp-anchor"), "NLP highlight anchor");

	// Move cursor onto the first highlighted event title -> opens popover cleanly
	await director.setBadge("Hover a highlighted title to edit & sync in one click");
	await director.moveToSelector(".mc-nlp-anchor", {index: 0, durationMs: 720});
	await cdp.eval(`document.querySelector(".mc-nlp-anchor")?.focus()`);
	await waitFor(
		() => cdp.eval(`getComputedStyle(document.querySelector(".mc-nlp-popover")).visibility === "visible"`),
		"NLP popover visible"
	);
	await sleep(1000);

	// Click title input, edit slowly & legibly, pause so viewer reads the updated title
	await director.clickSelector(".mc-nlp-title-input", {index: 0, durationMs: 480, pauseAfterMs: 260});
	await director.typeIntoInput(".mc-nlp-title-input", "Q2 Roadmap Kickoff", {
		minDelayMs: 48,
		maxDelayMs: 74,
		clearFirst: true,
	});
	await sleep(650);

	// Click Sync button
	await director.clickSelector(".mc-nlp-btn.is-primary", {index: 0, durationMs: 500, pauseAfterMs: 850});
	await director.setBadge("Synced to calendar — remaining events stay ready");
	await sleep(1000);

	// Hover the second event briefly so viewer sees its popover too
	await director.moveToSelector(".mc-nlp-anchor", {index: 0, durationMs: 640});
	await cdp.eval(`document.querySelector(".mc-nlp-anchor")?.focus()`);
	await sleep(1200);

	director.cameraMove(1.0, 0.5, 0.5, 0.7);
	await sleep(800);

	const rec = await director.stopRecording();
	await director.setBadge("");
	return rec;
}
