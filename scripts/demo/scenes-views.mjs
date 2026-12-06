import {sleep, waitFor} from "../e2e/obsidian-harness.mjs";
import {openNoteInMode, prepareObsidianStage} from "./scenes-core.mjs";

export async function recordInlineCalendarScene(cdp, director) {
	await prepareObsidianStage(cdp);
	await openNoteInMode(cdp, "Schedule Dashboard.md", "preview");
	await director.injectOverlay();

	await waitFor(
		() => director.getRect('.mc-calendar-view[data-view-mode="agenda"] .mc-agenda-item'),
		"Agenda events"
	);
	await director.showCursor(760, 220);

	await director.startRecording("inline");
	await director.setBadge("Embed live calendars with <strong>Agenda</strong>, <strong>Vertical</strong>, and <strong>Timeline</strong> views");
	await sleep(850);

	await director.clickSelector('.mc-view-btn[data-mode="vertical"]', {durationMs: 600, pauseAfterMs: 450});
	await waitFor(
		() => director.getRect('.mc-calendar-view[data-view-mode="vertical"] .mc-event-block'),
		"Vertical blocks"
	);
	await sleep(600);

	await director.setBadge("Adjust slot density with <strong>zoom controls</strong>");
	await director.clickSelector('.mc-zoom-btn[data-zoom="in"]', {durationMs: 520, pauseAfterMs: 650});

	director.cameraMove(1.10, 0.52, 0.56, 0.7);
	await sleep(500);

	await director.setBadge("<strong>Drag &amp; drop</strong> any block to reschedule on your calendar");

	const blockRect = await director.getRect('.mc-event-block[data-event-uuid="demo-3"]');
	const targetSlotRect = await director.getRect(
		'.mc-vertical-day-col[data-date="2026-05-14"] .mc-vertical-slot[data-slot-minute="660"]'
	);

	if (blockRect && targetSlotRect) {
		await director.moveTo(blockRect.cx, blockRect.cy, 560);
		await sleep(220);

		await cdp.eval(`(() => {
			const b = document.querySelector('.mc-event-block[data-event-uuid="demo-3"]');
			if (b) b.style.opacity = "0.35";
			window.__mcDirector.pressVisual(90);
			window.__mcDirector.showDragGhost("Sprint Planning · 11:00 – 12:30", ${Math.round(blockRect.left)}, ${Math.round(blockRect.top)}, ${Math.round(blockRect.width)});
		})()`);

		const steps = 26;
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
			const cy = sy + (ey - sy) * e - Math.sin(e * Math.PI) * 26;
			await cdp.eval(`(() => {
				window.__mcDirector.showCursor(${Math.round(cx)}, ${Math.round(cy)});
				window.__mcDirector.moveDragGhost(${Math.round(cx + offX)}, ${Math.round(cy + offY)});
				if (${i} >= ${steps - 4}) {
					const s = document.querySelector('.mc-vertical-day-col[data-date="2026-05-14"] .mc-vertical-slot[data-slot-minute="660"]');
					if (s) s.classList.add("is-drop-target");
				}
			})()`);
			await sleep(24);
		}
		await sleep(160);

		await cdp.eval(`(() => {
			window.__mcDirector.hideDragGhost();
			const block = document.querySelector('.mc-event-block[data-event-uuid="demo-3"]');
			const targetSlot = document.querySelector('.mc-vertical-day-col[data-date="2026-05-14"] .mc-vertical-slot[data-slot-minute="660"]');
			if (block) block.style.opacity = "";
			const dt = new DataTransfer();
			block.dispatchEvent(new DragEvent("dragstart", {bubbles: true, dataTransfer: dt}));
			targetSlot.dispatchEvent(new DragEvent("dragover", {bubbles: true, cancelable: true, dataTransfer: dt}));
			targetSlot.dispatchEvent(new DragEvent("drop", {bubbles: true, cancelable: true, dataTransfer: dt}));
			block.dispatchEvent(new DragEvent("dragend", {bubbles: true, dataTransfer: dt}));
		})()`);
		await cdp.eval(`window.__mcDirector.pressVisual(80)`);
		await sleep(950);
	}

	director.cameraMove(1.0, 0.5, 0.5, 0.65);
	await sleep(550);

	await director.setBadge("Switch anytime to compact <strong>Timeline</strong> view");
	await director.clickSelector('.mc-view-btn[data-mode="timeline"]', {durationMs: 560, pauseAfterMs: 650});
	await waitFor(
		() => director.getRect('.mc-calendar-view[data-view-mode="timeline"] .mc-timeline-event'),
		"Timeline pills"
	);
	await sleep(1100);

	const rec = await director.stopRecording();
	await director.setBadge("");
	return rec;
}

export async function recordSettingsScene(cdp, director) {
	await prepareObsidianStage(cdp);
	await openNoteInMode(cdp, "Filtering Demo.md", "source");
	await director.injectOverlay();

	await cdp.eval(`(() => {
		window.app.setting.open();
		window.app.setting.openTabById("magic-calendar");
	})()`);
	await waitFor(() => director.getRect(".mc-settings-tab .mc-pattern-input"), "Settings tab");
	await sleep(300);

	await cdp.eval(`(() => {
		const tab = document.querySelector(".mc-settings-tab");
		const input = tab?.querySelector(".mc-pattern-input");
		if (input) input.scrollIntoView({behavior: "instant", block: "center"});
	})()`);
	await sleep(250);
	await director.showCursor(520, 260);

	await director.startRecording("settings");
	await director.setBadge("Fine-tune <strong>sensitivity</strong>, <strong>custom delimiters</strong>, and <strong>banned patterns</strong>");
	await sleep(600);

	director.cameraMove(1.12, 0.54, 0.56, 0.75);
	await sleep(550);

	await director.clickSelector(".mc-pattern-input", {durationMs: 520, pauseAfterMs: 140});
	await director.typeIntoInput(".mc-pattern-input", "weekly standup", {minDelayMs: 32, maxDelayMs: 56, clearFirst: true});
	await sleep(220);

	await director.clickSelector(".mc-pattern-add-btn", {durationMs: 420, pauseAfterMs: 550});
	await waitFor(() => director.getRect(".mc-pattern-chip"), "Banned pattern chip");

	await director.clickSelector(".mc-pattern-input", {durationMs: 360, pauseAfterMs: 100});
	await director.typeIntoInput(".mc-pattern-input", "lunch break", {minDelayMs: 30, maxDelayMs: 50, clearFirst: true});
	await sleep(180);
	await director.clickSelector(".mc-pattern-add-btn", {durationMs: 340, pauseAfterMs: 550});

	await director.setBadge("<strong>Banned patterns</strong> are suppressed immediately in your notes");
	await director.clickSelector(".modal-close-button", {durationMs: 480, pauseAfterMs: 450});

	director.cameraMove(1.0, 0.5, 0.42, 0.65);
	await sleep(650);

	const remainingAnchor = await director.getRect(".mc-nlp-anchor");
	if (remainingAnchor) {
		await director.moveTo(remainingAnchor.cx, remainingAnchor.cy, 620);
		await sleep(950);
	} else {
		await sleep(800);
	}

	const rec = await director.stopRecording();
	await director.setBadge("");
	return rec;
}
