import {sleep, waitFor} from "../e2e/obsidian-harness.mjs";
import {openNoteInMode, prepareObsidianStage} from "./scenes-core.mjs";

export async function recordInlineCalendarScene(cdp, director) {
	await prepareObsidianStage(cdp);
	await openNoteInMode(cdp, "Schedule Dashboard.md", "preview");
	await director.injectOverlay();

	// Give the embedded calendar generous horizontal room so all 3 day columns + toolbar breathe cleanly
	await cdp.eval(`(() => {
		const preview = document.querySelector(".markdown-preview-view");
		if (preview) {
			preview.style.setProperty("--file-line-width", "1040px");
			preview.scrollTop = 0;
		}
	})()`);
	await waitFor(
		() => director.getRect('.markdown-preview-view .mc-calendar-view[data-view-mode="agenda"] .mc-agenda-item'),
		"Agenda events"
	);
	await director.showCursor(860, 210);

	await director.startRecording("inline");
	await director.setBadge("Embed live calendars — Agenda, Vertical, and Timeline views");
	await sleep(1400);

	await director.clickSelector('.markdown-preview-view .mc-view-btn[data-mode="vertical"]', {
		durationMs: 700,
		pauseAfterMs: 650,
	});
	await waitFor(
		() => director.getRect('.markdown-preview-view .mc-calendar-view[data-view-mode="vertical"] .mc-event-block'),
		"Vertical blocks"
	);
	await sleep(1000);

	await director.setBadge("Adjust slot density with zoom controls");
	await director.clickSelector('.markdown-preview-view .mc-zoom-btn[data-zoom="in"]', {
		durationMs: 600,
		pauseAfterMs: 950,
	});

	// Keep zoom at 1.0x so the entire vertical grid & toolbar remain 100% uncropped!
	await director.setBadge("Drag & drop any block to reschedule directly on your calendar");

	const blockSel = '.markdown-preview-view .mc-event-block[data-event-uuid="demo-3"]';
	const slotSel = '.markdown-preview-view .mc-vertical-day-col[data-date="2026-05-14"] .mc-vertical-slot[data-slot-minute="780"]';
	// Ensure both source block and target slot are scrolled inside the visible viewport
	await cdp.eval(`(() => {
		const el = document.querySelector(${JSON.stringify(blockSel)});
		if (el) el.scrollIntoView({behavior: "instant", block: "center"});
	})()`);
	await sleep(180);

	const blockRect = await director.getRect(blockSel);
	const targetSlotRect = await director.getRect(slotSel);

	if (blockRect && targetSlotRect) {
		await director.moveTo(blockRect.cx, blockRect.cy, 680);
		await sleep(360);

		await cdp.eval(`(() => {
			const b = document.querySelector(${JSON.stringify(blockSel)});
			if (b) b.style.opacity = "0.35";
			window.__mcDirector.pressVisual(110);
			window.__mcDirector.showDragGhost("Sprint Planning · 13:00 – 14:30", ${Math.round(blockRect.left)}, ${Math.round(blockRect.top)}, ${Math.round(blockRect.width)});
		})()`);

		const steps = 30;
		const sx = blockRect.cx;
		const sy = blockRect.cy;
		const ex = targetSlotRect.cx;
		const ey = targetSlotRect.cy;
		const offX = blockRect.left - sx;
		const offY = blockRect.top - sy;

		for (let i = 1; i <= steps; i++) {
			const raw = i / steps;
			const e = raw < 0.5 ? 4 * raw * raw * raw : 1 - Math.pow(-2 * raw + 2, 3) / 2;
			const cx = sx + (ex - sx) * e;
			const cy = sy + (ey - sy) * e - Math.sin(e * Math.PI) * 28;
			await cdp.eval(`(() => {
				window.__mcDirector.showCursor(${Math.round(cx)}, ${Math.round(cy)});
				window.__mcDirector.moveDragGhost(${Math.round(cx + offX)}, ${Math.round(cy + offY)});
				if (${i} >= ${steps - 5}) {
					const s = document.querySelector(${JSON.stringify(slotSel)});
					if (s) s.classList.add("is-drop-target");
				}
			})()`);
			await sleep(28);
		}
		await sleep(260);

		await cdp.eval(`(() => {
			window.__mcDirector.hideDragGhost();
			const block = document.querySelector(${JSON.stringify(blockSel)});
			const targetSlot = document.querySelector(${JSON.stringify(slotSel)});
			if (block) block.style.opacity = "";
			const dt = new DataTransfer();
			block.dispatchEvent(new DragEvent("dragstart", {bubbles: true, dataTransfer: dt}));
			targetSlot.dispatchEvent(new DragEvent("dragover", {bubbles: true, cancelable: true, dataTransfer: dt}));
			targetSlot.dispatchEvent(new DragEvent("drop", {bubbles: true, cancelable: true, dataTransfer: dt}));
			block.dispatchEvent(new DragEvent("dragend", {bubbles: true, dataTransfer: dt}));
		})()`);
		await cdp.eval(`window.__mcDirector.pressVisual(90)`);
		await sleep(1300);
	}

	await director.setBadge("Switch anytime to compact Timeline view");
	await cdp.eval(`(() => {
		const preview = document.querySelector(".markdown-preview-view");
		if (preview) preview.scrollTop = 0;
	})()`);
	await sleep(220);
	await director.clickSelector('.markdown-preview-view .mc-view-btn[data-mode="timeline"]', {
		durationMs: 650,
		pauseAfterMs: 850,
	});
	await waitFor(
		() => director.getRect('.markdown-preview-view .mc-calendar-view[data-view-mode="timeline"] .mc-timeline-event-pill'),
		"Timeline pills"
	);
	await sleep(1700);

	const rec = await director.stopRecording();
	await director.setBadge("");
	return rec;
}

export async function recordSettingsScene(cdp, director) {
	await prepareObsidianStage(cdp);
	await openNoteInMode(cdp, "Filtering Demo.md", "source");
	await director.injectOverlay();

	// Render the real MagicCalendar AppSetting tab inside a native centered Obsidian Modal
	// in the main window (Obsidian 1.15 opens Settings in a separate Electron popout window).
	await cdp.eval(`(() => {
		const plugin = window.app.plugins.plugins["magic-calendar"];
		const modal = new plugin._statusModal.constructor.prototype.__proto__.constructor(window.app);
		modal.modalEl.style.width = "760px";
		modal.modalEl.style.maxWidth = "90vw";
		modal.modalEl.style.maxHeight = "82vh";
		modal.titleEl.setText("MagicCalendar — Settings");
		const origContainer = plugin._appSetting.containerEl;
		plugin._appSetting.containerEl = modal.contentEl;
		plugin._appSetting.display();
		window.__mcDemoSettingsModal = {
			modal,
			restore: () => {
				plugin._appSetting.containerEl = origContainer;
			},
		};
		modal.open();
	})()`);

	const inputSel = '.mc-settings-tab input[placeholder="Banned pattern"]';
	const addBtnSel = '.mc-settings-tab button[aria-label="Add banned pattern"]';
	await waitFor(() => director.getRect(inputSel), "Banned pattern input in Settings");
	await sleep(300);

	await cdp.eval(`(() => {
		const el = document.querySelector(${JSON.stringify(inputSel)});
		if (el) el.scrollIntoView({behavior: "instant", block: "center"});
	})()`);
	await sleep(300);
	await director.showCursor(520, 260);

	await director.startRecording("settings");
	await director.setBadge("Fine-tune sensitivity, custom delimiters, and banned patterns");
	await sleep(1050);

	director.cameraMove(1.06, 0.52, 0.52, 0.75);
	await sleep(500);

	await director.clickSelector(inputSel, {durationMs: 620, pauseAfterMs: 240});
	await director.typeIntoInput(inputSel, "weekly standup", {minDelayMs: 52, maxDelayMs: 82, clearFirst: true});
	await sleep(380);

	await director.clickSelector(addBtnSel, {durationMs: 480, pauseAfterMs: 800});
	await waitFor(() => director.getRect(".mc-pattern-chip"), "Banned pattern chip");

	await director.clickSelector(inputSel, {durationMs: 440, pauseAfterMs: 180});
	await director.typeIntoInput(inputSel, "lunch break", {minDelayMs: 50, maxDelayMs: 78, clearFirst: true});
	await sleep(340);
	await director.clickSelector(addBtnSel, {durationMs: 440, pauseAfterMs: 900});

	await director.setBadge("Banned patterns are suppressed immediately in your notes");
	const closeRect = await director.getRect(".modal-close-button");
	if (closeRect) {
		await director.clickSelector(".modal-close-button", {durationMs: 580, pauseAfterMs: 650});
	} else {
		await cdp.eval(`window.__mcDemoSettingsModal?.modal?.close?.()`);
		await sleep(600);
	}
	await cdp.eval(`(() => {
		window.__mcDemoSettingsModal?.restore?.();
		delete window.__mcDemoSettingsModal;
		// Force CodeMirror editor to refresh NLP decorations with updated banned patterns
		const cm = document.querySelector(".cm-content");
		if (cm) cm.focus();
		const editor = window.app.workspace.activeEditor?.editor;
		if (editor) {
			editor.setCursor({line: 0, ch: 0});
			editor.setCursor({line: editor.lastLine(), ch: 0});
		}
	})()`);

	director.cameraMove(1.0, 0.5, 0.44, 0.75);
	await sleep(850);

	const remainingAnchor = await director.getRect(".mc-nlp-anchor");
	if (remainingAnchor) {
		await director.moveTo(remainingAnchor.cx, remainingAnchor.cy, 720);
		await cdp.eval(`document.querySelector(".mc-nlp-anchor")?.focus()`);
		await sleep(1500);
	} else {
		await sleep(1100);
	}

	const rec = await director.stopRecording();
	await director.setBadge("");
	return rec;
}
