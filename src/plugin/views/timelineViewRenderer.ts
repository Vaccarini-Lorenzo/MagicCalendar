import {CalendarScheduleModel, formatHourLabel, formatTimeRange} from "../../model/calendarSchedule";
import {EventRescheduleCallback} from "./verticalViewRenderer";

const SLOT_MINUTES = 30;

interface DragPayload {
	uuid: string;
	durationMs: number;
}

export function renderTimelineView(
	container: HTMLElement,
	schedule: CalendarScheduleModel,
	onReschedule: EventRescheduleCallback
): void {
	const wrapper = container.createDiv({cls: "mc-timeline-scroll"});
	const table = wrapper.createEl("table", {cls: "mc-timeline-table"});

	const hoursCount = schedule.endHour - schedule.startHour;
	const totalSlots = hoursCount * (60 / SLOT_MINUTES);
	const startMinuteOffset = schedule.startHour * 60;
	let activeDrag: DragPayload | null = null;

	// Header row with only visible hours (auto-trimmed instead of forced 00:00–24:00)
	const thead = table.createEl("thead");
	const headRow = thead.createEl("tr");
	headRow.createEl("th", {cls: "mc-timeline-day-th", text: "Day"});
	for (let h = schedule.startHour; h < schedule.endHour; h++) {
		const th = headRow.createEl("th", {cls: "mc-timeline-hour-th", text: formatHourLabel(h)});
		th.setAttr("colspan", "2");
	}

	const tbody = table.createEl("tbody");
	for (const day of schedule.days) {
		const maxLane = day.timedEvents.reduce((acc, ev) => Math.max(acc, ev.lane), -1);
		const rowCount = Math.max(1, maxLane + 1);

		for (let laneIdx = 0; laneIdx < rowCount; laneIdx++) {
			const row = tbody.createEl("tr", {cls: "mc-timeline-row"});
			if (laneIdx === 0) {
				const dayLabel = day.date.toLocaleDateString(undefined, {
					weekday: "short",
					month: "short",
					day: "numeric",
				});
				const labelTd = row.createEl("td", {cls: "mc-timeline-day-td", text: dayLabel});
				if (rowCount > 1) labelTd.setAttr("rowspan", String(rowCount));
				if (day.allDayEvents.length > 0) {
					const badges = labelTd.createDiv({cls: "mc-timeline-allday-badges"});
					day.allDayEvents.forEach((ev, idx) => {
						badges.createSpan({
							cls: `mc-event-chip mc-color-${idx % 8}`,
							text: ev.cloudEventTitle || "(No title)",
						});
					});
				}
			}

			const laneEvents = day.timedEvents
				.filter(ev => ev.lane === laneIdx)
				.sort((a, b) => a.startMinute - b.startMinute);

			let slotCursor = 0;
			for (const item of laneEvents) {
				const fromSlot = Math.max(0, Math.floor((item.startMinute - startMinuteOffset) / SLOT_MINUTES));
				const toSlot = Math.min(totalSlots, Math.max(fromSlot + 1, Math.ceil((item.endMinute - startMinuteOffset) / SLOT_MINUTES)));
				if (fromSlot >= totalSlots || toSlot <= 0) continue;

				const clampedFrom = Math.max(slotCursor, fromSlot);
				const clampedTo = Math.max(clampedFrom + 1, Math.min(totalSlots, toSlot));

				for (let s = slotCursor; s < clampedFrom; s++) {
					createDropSlotCell(row, day.date, startMinuteOffset + s * SLOT_MINUTES, s % 2 === 0, () => activeDrag, () => {
						activeDrag = null;
					}, onReschedule);
				}

				const eventTd = row.createEl("td", {
					cls: `mc-timeline-event-td mc-color-${item.colorIndex}`,
					text: item.event.cloudEventTitle || "(No title)",
				});
				eventTd.setAttr("colspan", String(clampedTo - clampedFrom));
				eventTd.dataset.eventUuid = item.event.cloudEventUUID;
				eventTd.draggable = true;
				const timeText = formatTimeRange(item.event.cloudEventStartDate, item.event.cloudEventEndDate, false);
				eventTd.setAttr("title", `${item.event.cloudEventTitle} (${timeText})`);

				const durationMs = Math.max(
					SLOT_MINUTES * 60_000,
					item.event.cloudEventEndDate.getTime() - item.event.cloudEventStartDate.getTime()
				);
				eventTd.addEventListener("dragstart", e => {
					activeDrag = {uuid: item.event.cloudEventUUID, durationMs};
					eventTd.addClass("is-dragging");
					e.dataTransfer?.setData("text/plain", item.event.cloudEventUUID);
				});
				eventTd.addEventListener("dragend", () => {
					eventTd.removeClass("is-dragging");
					activeDrag = null;
				});

				slotCursor = clampedTo;
			}

			for (let s = slotCursor; s < totalSlots; s++) {
				createDropSlotCell(row, day.date, startMinuteOffset + s * SLOT_MINUTES, s % 2 === 0, () => activeDrag, () => {
					activeDrag = null;
				}, onReschedule);
			}
		}
	}
}

function createDropSlotCell(
	row: HTMLTableRowElement,
	dayDate: Date,
	slotMinute: number,
	isHourStart: boolean,
	getDrag: () => DragPayload | null,
	clearDrag: () => void,
	onReschedule: EventRescheduleCallback
): void {
	const td = row.createEl("td", {
		cls: isHourStart ? "mc-timeline-slot-td is-hour" : "mc-timeline-slot-td is-half",
	});
	td.dataset.slotMinute = String(slotMinute);
	td.addEventListener("dragover", e => {
		if (!getDrag()) return;
		e.preventDefault();
		td.addClass("is-drop-target");
	});
	td.addEventListener("dragleave", () => td.removeClass("is-drop-target"));
	td.addEventListener("drop", e => {
		e.preventDefault();
		td.removeClass("is-drop-target");
		const drag = getDrag();
		if (!drag) return;
		const newStart = new Date(
			dayDate.getFullYear(),
			dayDate.getMonth(),
			dayDate.getDate(),
			Math.floor(slotMinute / 60),
			slotMinute % 60,
			0,
			0
		);
		const newEnd = new Date(newStart.getTime() + drag.durationMs);
		clearDrag();
		onReschedule(drag.uuid, newStart, newEnd);
	});
}
