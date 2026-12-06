import {CalendarScheduleModel, formatHourLabel, formatTimeRange, PositionedEvent} from "../../model/calendarSchedule";

export type EventRescheduleCallback = (cloudEventUUID: string, newStart: Date, newEnd: Date) => void;

const PIXELS_PER_HOUR = 44;
const SLOT_MINUTES = 30;
const SLOT_HEIGHT_PX = PIXELS_PER_HOUR / (60 / SLOT_MINUTES);

interface DragPayload {
	uuid: string;
	durationMs: number;
}

export function renderVerticalView(
	container: HTMLElement,
	schedule: CalendarScheduleModel,
	onReschedule: EventRescheduleCallback
): void {
	const wrapper = container.createDiv({cls: "mc-vertical-scroll"});
	const grid = wrapper.createDiv({cls: "mc-vertical-grid"});
	grid.style.setProperty("--mc-day-count", String(Math.max(1, schedule.days.length)));

	let activeDrag: DragPayload | null = null;
	const hoursCount = schedule.endHour - schedule.startHour;
	const totalSlots = hoursCount * (60 / SLOT_MINUTES);
	const bodyHeightPx = hoursCount * PIXELS_PER_HOUR;

	// Day headers row
	const headerRow = grid.createDiv({cls: "mc-vertical-header-row"});
	headerRow.createDiv({cls: "mc-vertical-gutter-header"});

	const todayKey = new Date().toDateString();
	for (const day of schedule.days) {
		const isToday = day.date.toDateString() === todayKey;
		const dayHeader = headerRow.createDiv({cls: "mc-vertical-day-header"});
		if (isToday) dayHeader.addClass("is-today");
		dayHeader.createDiv({
			cls: "mc-vertical-weekday",
			text: day.date.toLocaleDateString(undefined, {weekday: "short"}),
		});
		dayHeader.createDiv({
			cls: "mc-vertical-daynum",
			text: day.date.toLocaleDateString(undefined, {month: "short", day: "numeric"}),
		});
	}

	// All-day strip (rendered only when at least one all-day event exists)
	const hasAllDay = schedule.days.some(d => d.allDayEvents.length > 0);
	if (hasAllDay) {
		const allDayRow = grid.createDiv({cls: "mc-vertical-allday-row"});
		allDayRow.createDiv({cls: "mc-vertical-allday-label", text: "All day"});
		for (const day of schedule.days) {
			const cell = allDayRow.createDiv({cls: "mc-vertical-allday-cell"});
			day.allDayEvents.forEach((ev, idx) => {
				const chip = cell.createDiv({
					cls: `mc-event-chip mc-color-${idx % 8}`,
					text: ev.cloudEventTitle || "(No title)",
				});
				chip.dataset.eventUuid = ev.cloudEventUUID;
			});
		}
	}

	// Time grid body
	const body = grid.createDiv({cls: "mc-vertical-body"});
	const timeColumn = body.createDiv({cls: "mc-vertical-time-col"});
	timeColumn.style.height = `${bodyHeightPx}px`;

	for (let h = schedule.startHour; h < schedule.endHour; h++) {
		const label = timeColumn.createDiv({
			cls: "mc-vertical-hour-label",
			text: formatHourLabel(h),
		});
		label.style.height = `${PIXELS_PER_HOUR}px`;
	}

	const startMinuteOffset = schedule.startHour * 60;
	const endMinuteOffset = schedule.endHour * 60;

	for (const day of schedule.days) {
		const dayCol = body.createDiv({cls: "mc-vertical-day-col"});
		dayCol.style.height = `${bodyHeightPx}px`;
		dayCol.dataset.date = day.dateKey;

		// Drop-target half-hour slots
		for (let slotIdx = 0; slotIdx < totalSlots; slotIdx++) {
			const slot = dayCol.createDiv({
				cls: slotIdx % 2 === 0 ? "mc-vertical-slot is-hour" : "mc-vertical-slot is-half",
			});
			slot.style.height = `${SLOT_HEIGHT_PX}px`;
			const slotMinute = startMinuteOffset + slotIdx * SLOT_MINUTES;
			slot.dataset.slotMinute = String(slotMinute);

			slot.addEventListener("dragover", e => {
				if (!activeDrag) return;
				e.preventDefault();
				slot.addClass("is-drop-target");
			});
			slot.addEventListener("dragleave", () => {
				slot.removeClass("is-drop-target");
			});
			slot.addEventListener("drop", e => {
				e.preventDefault();
				slot.removeClass("is-drop-target");
				if (!activeDrag) return;
				const newStart = new Date(
					day.date.getFullYear(),
					day.date.getMonth(),
					day.date.getDate(),
					Math.floor(slotMinute / 60),
					slotMinute % 60,
					0,
					0
				);
				const newEnd = new Date(newStart.getTime() + activeDrag.durationMs);
				const uuid = activeDrag.uuid;
				activeDrag = null;
				onReschedule(uuid, newStart, newEnd);
			});
		}

		// Positioned events overlay
		const eventsLayer = dayCol.createDiv({cls: "mc-vertical-events-layer"});
		for (const item of day.timedEvents) {
			renderVerticalEventBlock(
				eventsLayer,
				item,
				startMinuteOffset,
				endMinuteOffset,
				payload => {
					activeDrag = payload;
				},
				() => {
					activeDrag = null;
				}
			);
		}
	}
}

function renderVerticalEventBlock(
	layer: HTMLElement,
	item: PositionedEvent,
	minMinute: number,
	maxMinute: number,
	onDragStart: (payload: DragPayload) => void,
	onDragEnd: () => void
): void {
	const clampedStart = Math.max(minMinute, item.startMinute);
	const clampedEnd = Math.min(maxMinute, item.endMinute);
	if (clampedEnd <= minMinute || clampedStart >= maxMinute) return;

	const topPx = ((clampedStart - minMinute) / 60) * PIXELS_PER_HOUR;
	const heightPx = Math.max(20, ((clampedEnd - clampedStart) / 60) * PIXELS_PER_HOUR - 2);
	const widthPct = 100 / item.laneCount;
	const leftPct = item.lane * widthPct;

	const block = layer.createDiv({cls: `mc-event-block mc-color-${item.colorIndex}`});
	block.dataset.eventUuid = item.event.cloudEventUUID;
	block.draggable = true;
	block.style.top = `${topPx}px`;
	block.style.height = `${heightPx}px`;
	block.style.left = `calc(${leftPct}% + 2px)`;
	block.style.width = `calc(${widthPct}% - 4px)`;

	const timeText = formatTimeRange(item.event.cloudEventStartDate, item.event.cloudEventEndDate, false);
	block.setAttr("title", `${item.event.cloudEventTitle} (${timeText})`);
	block.createDiv({cls: "mc-event-block-title", text: item.event.cloudEventTitle || "(No title)"});
	if (heightPx >= 34) {
		block.createDiv({cls: "mc-event-block-time", text: timeText});
	}

	const durationMs = Math.max(
		SLOT_MINUTES * 60_000,
		item.event.cloudEventEndDate.getTime() - item.event.cloudEventStartDate.getTime()
	);

	block.addEventListener("dragstart", e => {
		onDragStart({uuid: item.event.cloudEventUUID, durationMs});
		block.addClass("is-dragging");
		e.dataTransfer?.setData("text/plain", item.event.cloudEventUUID);
	});
	block.addEventListener("dragend", () => {
		block.removeClass("is-dragging");
		onDragEnd();
	});
}
