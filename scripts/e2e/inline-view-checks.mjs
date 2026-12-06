import {assert, waitFor} from "./obsidian-harness.mjs";

export async function verifyInlineViewsAndDragDrop(cdp, caldav, record) {
	await cdp.eval(`(async () => {
		const file = window.app.vault.getAbstractFileByPath("TestNote.md");
		const leaf = window.app.workspace.getLeaf(false);
		await leaf.openFile(file, {state: {mode: "preview"}});
		await leaf.setViewState({type: "markdown", state: {...leaf.getViewState().state, mode: "preview"}});
	})()`);

	await waitFor(
		() =>
			cdp.eval(`(() => {
				const leaf = window.app.workspace.activeLeaf;
				return leaf?.getViewState?.()?.state?.mode === "preview";
			})()`),
		"Reading view mode active"
	);

	const viewsInfo = await waitFor(
		() =>
			cdp.eval(`(() => {
				const preview = window.app.workspace.activeLeaf?.view?.containerEl?.querySelector(".markdown-preview-view");
				if (!preview) return null;
				const agendaView = preview.querySelector('.mc-calendar-view[data-view-mode="agenda"]');
				const timelineView = preview.querySelector('.mc-calendar-view[data-view-mode="timeline"]');
				if (!agendaView || !timelineView) return null;
				const agendaTitles = [...agendaView.querySelectorAll(".mc-agenda-title")].map(el => el.textContent.trim());
				const timelineTitles = [...timelineView.querySelectorAll(".mc-timeline-event-title")].map(el => el.textContent.trim());
				const hourHeaders = [...timelineView.querySelectorAll(".mc-timeline-hour-cell")].length;
				return agendaTitles.length > 0 && timelineTitles.length > 0
					? {agendaTitles, timelineTitles, hourHeaders}
					: null;
			})()`),
		"Fenced magic-calendar (agenda) & legacy <magic> (compact timeline) views",
		20000
	);
	assert(viewsInfo.agendaTitles.includes("Morning Standup"), `Agenda missing event: ${JSON.stringify(viewsInfo)}`);
	assert(viewsInfo.timelineTitles.includes("Morning Standup"), `Timeline missing event: ${JSON.stringify(viewsInfo)}`);
	assert(viewsInfo.hourHeaders < 24, `Timeline was not compact (had ${viewsInfo.hourHeaders} hours)`);
	record(
		"5. Inline views render fenced Agenda & compact legacy Timeline",
		true,
		`agenda=[${viewsInfo.agendaTitles}], timelineHours=${viewsInfo.hourHeaders}`
	);

	const agendaOverlap = await cdp.eval(`(() => {
		const preview = window.app.workspace.activeLeaf?.view?.containerEl?.querySelector(".markdown-preview-view");
		const items = [...preview.querySelectorAll('.mc-calendar-view[data-view-mode="agenda"] .mc-agenda-item')];
		return items.map(item => {
			const timeRect = item.querySelector(".mc-agenda-time").getBoundingClientRect();
			const titleRect = item.querySelector(".mc-agenda-title").getBoundingClientRect();
			return {gapPx: Math.round(titleRect.left - timeRect.right)};
		});
	})()`);
	assert(
		agendaOverlap.every(m => m.gapPx >= 8),
		`Agenda time overlapped title: ${JSON.stringify(agendaOverlap)}`
	);

	// Switch fenced view to Vertical grid -> verify compact layout, slot zoom (+/-), & drag-and-drop reschedule via CalDAV PUT
	await cdp.eval(`(() => {
		const preview = window.app.workspace.activeLeaf.view.containerEl.querySelector(".markdown-preview-view");
		const agendaView = preview.querySelector('.mc-calendar-view[data-view-mode="agenda"]');
		agendaView.querySelector('.mc-view-btn[data-mode="vertical"]').click();
	})()`);
	const verticalCheck = await waitFor(
		() =>
			cdp.eval(`(() => {
				const preview = window.app.workspace.activeLeaf.view.containerEl.querySelector(".markdown-preview-view");
				const verticalView = preview.querySelector('.mc-calendar-view[data-view-mode="vertical"]');
				if (!verticalView) return null;
				const blocks = [...verticalView.querySelectorAll(".mc-event-block")];
				const hours = [...verticalView.querySelectorAll(".mc-vertical-hour-label")].length;
				const firstHourH = Math.round(verticalView.querySelector(".mc-vertical-hour-label").getBoundingClientRect().height);
				return blocks.length > 0 ? {titles: blocks.map(b => b.querySelector(".mc-event-block-title")?.textContent), hours, firstHourH} : null;
			})()`),
		"Vertical grid layout after view toggle"
	);
	assert(verticalCheck.titles.includes("Morning Standup"), `Vertical missing event: ${JSON.stringify(verticalCheck)}`);
	assert(verticalCheck.hours === 12, `Expected 12 hours (8-20), got ${verticalCheck.hours}`);

	// Verify + zoom button actually expands vertical slot height
	await cdp.eval(`(() => {
		const preview = window.app.workspace.activeLeaf.view.containerEl.querySelector(".markdown-preview-view");
		preview.querySelector('.mc-calendar-view[data-view-mode="vertical"] .mc-zoom-btn[data-zoom="in"]').click();
	})()`);
	const zoomedHourH = await waitFor(
		() =>
			cdp.eval(`(() => {
				const preview = window.app.workspace.activeLeaf.view.containerEl.querySelector(".markdown-preview-view");
				const el = preview.querySelector('.mc-calendar-view[data-view-mode="vertical"] .mc-vertical-hour-label');
				const h = el ? Math.round(el.getBoundingClientRect().height) : 0;
				return h > ${verticalCheck.firstHourH} ? h : null;
			})()`),
		"Vertical slot height expansion via + zoom button"
	);
	assert(zoomedHourH > verticalCheck.firstHourH, `Expected zoomed height > ${verticalCheck.firstHourH}, got ${zoomedHourH}`);

	const putsBeforeDrag = caldav.requests.filter(r => r.method === "PUT").length;
	await cdp.eval(`(() => {
		const preview = window.app.workspace.activeLeaf.view.containerEl.querySelector(".markdown-preview-view");
		const verticalView = preview.querySelector('.mc-calendar-view[data-view-mode="vertical"]');
		const block = verticalView.querySelector('.mc-event-block[data-event-uuid="seed-1"]');
		const targetSlot = verticalView.querySelector('.mc-vertical-day-col[data-date="2026-05-13"] .mc-vertical-slot[data-slot-minute="660"]');
		const dt = new DataTransfer();
		block.dispatchEvent(new DragEvent("dragstart", {bubbles: true, dataTransfer: dt}));
		targetSlot.dispatchEvent(new DragEvent("dragover", {bubbles: true, cancelable: true, dataTransfer: dt}));
		targetSlot.dispatchEvent(new DragEvent("drop", {bubbles: true, cancelable: true, dataTransfer: dt}));
		block.dispatchEvent(new DragEvent("dragend", {bubbles: true, dataTransfer: dt}));
	})()`);
	await waitFor(
		() => caldav.requests.filter(r => r.method === "PUT").length > putsBeforeDrag,
		"CalDAV PUT after drag-and-drop reschedule"
	);
	const updatedSeedIcs = caldav.events.get(`/calendars/${caldav.username}/personal/seed-1.ics`)?.ics ?? "";
	assert(updatedSeedIcs.includes("20260513"), `Expected rescheduled event on 2026-05-13, got: ${updatedSeedIcs}`);
	record("5b. Vertical view toggle + slot zoom + drag-and-drop reschedules via CalDAV PUT", true, `hours=${verticalCheck.hours}, hourH=${verticalCheck.firstHourH}->${zoomedHourH}px, moved to 2026-05-13`);
}
