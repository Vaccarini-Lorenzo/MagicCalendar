import {
	CalendarScheduleModel,
	formatHourLabel,
	formatTimeRange,
	isSameLocalDay,
	PositionedEvent,
} from "../../model/calendarSchedule";

export type EventRescheduleCallback = (cloudEventUUID: string, newStart: Date, newEnd: Date) => void;

export interface VerticalScalePreset {
	pixelsPerHour: number;
	minColWidthPx: number;
}

export const VERTICAL_DENSITY_SCALES: readonly VerticalScalePreset[] = [
	{pixelsPerHour: 52, minColWidthPx: 128},
	{pixelsPerHour: 76, minColWidthPx: 164},
	{pixelsPerHour: 104, minColWidthPx: 204},
	{pixelsPerHour: 140, minColWidthPx: 248},
] as const;

export const DEFAULT_VERTICAL_SCALE_INDEX = 1;

const SLOT_MINUTES = 30;

interface DragPayload {
	uuid: string;
	durationMs: number;
}

export function renderVerticalView(
	container: HTMLElement,
	schedule: CalendarScheduleModel,
	onReschedule: EventRescheduleCallback,
	scale: VerticalScalePreset = VERTICAL_DENSITY_SCALES[DEFAULT_VERTICAL_SCALE_INDEX]
): void {
	const {pixelsPerHour, minColWidthPx} = scale;
	const wrapper = container.createDiv({cls: "mc-vertical-scroll"});
	const grid = wrapper.createDiv({cls: "mc-vertical-grid"});
	grid.style.setProperty("--mc-day-count", String(Math.max(1, schedule.days.length)));
	grid.style.setProperty("--mc-col-min", `${minColWidthPx}px`);

	let activeDrag: DragPayload | null = null;
	const slotHeightPx = pixelsPerHour / (60 / SLOT_MINUTES);
	const hoursCount = schedule.endHour - schedule.startHour;
	const totalSlots = hoursCount * (60 / SLOT_MINUTES);
	const bodyHeightPx = hoursCount * pixelsPerHour;
	const now = new Date();
	const nowMinutes = now.getHours() * 60 + now.getMinutes();
	const startMinuteOffset = schedule.startHour * 60;
	const endMinuteOffset = schedule.endHour * 60;

	const headerRow = grid.createDiv({cls: "mc-vertical-header-row"});
	headerRow.createDiv({cls: "mc-vertical-gutter-header"});

	for (const day of schedule.days) {
		const isToday = isSameLocalDay(day.date, now);
		const dayHeader = headerRow.createDiv({cls: "mc-vertical-day-header"});
		if (isToday) dayHeader.addClass("is-today");

		dayHeader.createSpan({
			cls: "mc-vertical-weekday",
			text: day.date.toLocaleDateString(undefined, {weekday: "short"}),
		});

		const dateBadge = dayHeader.createSpan({
			cls: "mc-vertical-daynum",
			text: String(day.date.getDate()),
		});
		if (isToday) dateBadge.addClass("is-today");

		dayHeader.createSpan({
			cls: "mc-vertical-month",
			text: day.date.toLocaleDateString(undefined, {month: "short"}),
		});
	}

	const hasAllDay = schedule.days.some(d => d.allDayEvents.length > 0);
	if (hasAllDay) {
		const allDayRow = grid.createDiv({cls: "mc-vertical-allday-row"});
		allDayRow.createDiv({cls: "mc-vertical-allday-label", text: "All day"});
		for (const day of schedule.days) {
			const cell = allDayRow.createDiv({cls: "mc-vertical-allday-cell"});
			day.allDayEvents.forEach((ev, idx) => {
				const chip = cell.createDiv({cls: `mc-event-chip mc-tone-${(idx + 4) % 6}`});
				chip.dataset.eventUuid = ev.cloudEventUUID;
				chip.setAttr("title", `${ev.cloudEventTitle || "(No title)"} · All day`);
				chip.createSpan({cls: "mc-event-dot", attr: {"aria-hidden": "true"}});
				chip.createSpan({cls: "mc-event-chip-text", text: ev.cloudEventTitle || "(No title)"});
			});
		}
	}

	const body = grid.createDiv({cls: "mc-vertical-body"});
	const timeColumn = body.createDiv({cls: "mc-vertical-time-col"});
	timeColumn.style.height = `${bodyHeightPx}px`;

	for (let h = schedule.startHour; h < schedule.endHour; h++) {
		const label = timeColumn.createDiv({
			cls: "mc-vertical-hour-label",
			text: formatHourLabel(h),
		});
		label.style.height = `${pixelsPerHour}px`;
	}

	for (const day of schedule.days) {
		const isToday = isSameLocalDay(day.date, now);
		const dayCol = body.createDiv({cls: "mc-vertical-day-col"});
		if (isToday) dayCol.addClass("is-today");
		dayCol.style.height = `${bodyHeightPx}px`;
		dayCol.dataset.date = day.dateKey;

		for (let slotIdx = 0; slotIdx < totalSlots; slotIdx++) {
			const slot = dayCol.createDiv({
				cls: slotIdx % 2 === 0 ? "mc-vertical-slot is-hour" : "mc-vertical-slot is-half",
			});
			slot.style.height = `${slotHeightPx}px`;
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

		if (isToday && nowMinutes >= startMinuteOffset && nowMinutes <= endMinuteOffset) {
			const needleTop = ((nowMinutes - startMinuteOffset) / 60) * pixelsPerHour;
			const needle = dayCol.createDiv({cls: "mc-now-needle", attr: {"aria-hidden": "true"}});
			needle.style.top = `${needleTop}px`;
		}

		const eventsLayer = dayCol.createDiv({cls: "mc-vertical-events-layer"});
		for (const item of day.timedEvents) {
			renderVerticalEventBlock(
				eventsLayer,
				item,
				startMinuteOffset,
				endMinuteOffset,
				pixelsPerHour,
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
	pixelsPerHour: number,
	onDragStart: (payload: DragPayload) => void,
	onDragEnd: () => void
): void {
	const clampedStart = Math.max(minMinute, item.startMinute);
	const clampedEnd = Math.min(maxMinute, item.endMinute);
	if (clampedEnd <= minMinute || clampedStart >= maxMinute) return;

	const rawHeightPx = ((clampedEnd - clampedStart) / 60) * pixelsPerHour - 3;
	const heightPx = Math.max(28, rawHeightPx);
	const topPx = ((clampedStart - minMinute) / 60) * pixelsPerHour + 1;
	const widthPct = 100 / item.laneCount;
	const leftPct = item.lane * widthPct;

	const block = layer.createDiv({cls: `mc-event-block mc-tone-${item.colorIndex}`});
	block.dataset.eventUuid = item.event.cloudEventUUID;
	block.draggable = true;
	block.style.top = `${topPx}px`;
	block.style.height = `${heightPx}px`;
	block.style.left = `calc(${leftPct}% + 3px)`;
	block.style.width = `calc(${widthPct}% - 6px)`;

	const titleText = item.event.cloudEventTitle || "(No title)";
	const timeText = formatTimeRange(item.event.cloudEventStartDate, item.event.cloudEventEndDate, false);
	const startOnly = `${String(item.event.cloudEventStartDate.getHours()).padStart(2, "0")}:${String(
		item.event.cloudEventStartDate.getMinutes()
	).padStart(2, "0")}`;
	block.setAttr("title", `${titleText} · ${timeText} (drag to reschedule)`);

	if (item.laneCount > 1) block.addClass("is-narrow");
	if (heightPx < 34) block.addClass("is-compact");
	else block.addClass("is-tall");

	const titleRow = block.createDiv({cls: "mc-event-block-header"});
	titleRow.createSpan({cls: "mc-event-dot", attr: {"aria-hidden": "true"}});
	titleRow.createSpan({cls: "mc-event-block-title", text: titleText});

	if (heightPx >= 50) {
		block.createDiv({
			cls: "mc-event-block-time",
			text: item.laneCount > 1 ? startOnly : timeText,
		});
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
