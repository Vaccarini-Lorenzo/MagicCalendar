import {
	CalendarScheduleModel,
	formatHourLabel,
	formatTimeRange,
	isSameLocalDay,
} from "../../model/calendarSchedule";
import {EventRescheduleCallback} from "./verticalViewRenderer";

export const TIMELINE_SLOT_WIDTHS = [44, 72, 108, 148] as const;
export const DEFAULT_TIMELINE_SCALE_INDEX = 1; // 72px per 30-min slot -> 144px per hour

const SLOT_MINUTES = 30;
const LANE_HEIGHT_PX = 36;
const ALLDAY_BAND_HEIGHT_PX = 28;

interface DragPayload {
	uuid: string;
	durationMs: number;
}

export function renderTimelineView(
	container: HTMLElement,
	schedule: CalendarScheduleModel,
	onReschedule: EventRescheduleCallback,
	slotWidthPx: number = TIMELINE_SLOT_WIDTHS[DEFAULT_TIMELINE_SCALE_INDEX]
): void {
	const wrapper = container.createDiv({cls: "mc-timeline-scroll"});

	const hoursCount = Math.max(1, schedule.endHour - schedule.startHour);
	const totalSlots = hoursCount * (60 / SLOT_MINUTES);
	const startMinuteOffset = schedule.startHour * 60;
	const endMinuteOffset = schedule.endHour * 60;
	const trackWidthPx = totalSlots * slotWidthPx;
	const now = new Date();
	const nowMinutes = now.getHours() * 60 + now.getMinutes();
	let activeDrag: DragPayload | null = null;

	const board = wrapper.createDiv({cls: "mc-timeline-board"});
	board.style.setProperty("--mc-track-width", `${trackWidthPx}px`);
	board.style.setProperty("--mc-slot-count", String(totalSlots));
	board.style.setProperty("--mc-hour-count", String(hoursCount));

	const header = board.createDiv({cls: "mc-timeline-header"});
	header.createDiv({cls: "mc-timeline-day-head", text: "Day"});

	const hoursStrip = header.createDiv({cls: "mc-timeline-hours-strip"});
	for (let h = schedule.startHour; h < schedule.endHour; h++) {
		hoursStrip.createDiv({
			cls: "mc-timeline-hour-cell",
			text: formatHourLabel(h),
		});
	}

	const body = board.createDiv({cls: "mc-timeline-body"});

	for (const day of schedule.days) {
		const isToday = isSameLocalDay(day.date, now);
		const maxLane = day.timedEvents.reduce((acc, ev) => Math.max(acc, ev.lane), -1);
		const laneCount = Math.max(1, maxLane + 1);
		const allDayCount = day.allDayEvents.length;
		const allDayOffsetPx = allDayCount > 0 ? allDayCount * ALLDAY_BAND_HEIGHT_PX + 4 : 0;
		const trackHeightPx = allDayOffsetPx + laneCount * LANE_HEIGHT_PX + 10;

		const row = body.createDiv({cls: isToday ? "mc-timeline-row is-today" : "mc-timeline-row"});
		row.dataset.date = day.dateKey;

		// Sticky Day rail
		const dayCell = row.createDiv({cls: "mc-timeline-day-cell"});
		const labelWrap = dayCell.createDiv({cls: "mc-timeline-day-label"});
		labelWrap.createSpan({
			cls: "mc-timeline-day-num",
			text: String(day.date.getDate()).padStart(2, "0"),
		});
		const metaWrap = labelWrap.createDiv({cls: "mc-timeline-day-meta-stack"});
		metaWrap.createSpan({
			cls: "mc-timeline-weekday",
			text: day.date.toLocaleDateString(undefined, {weekday: "short"}),
		});
		metaWrap.createSpan({
			cls: "mc-timeline-month",
			text: day.date.toLocaleDateString(undefined, {month: "short"}),
		});

		const track = row.createDiv({cls: "mc-timeline-track"});
		track.style.minHeight = `${trackHeightPx}px`;

		const slotsGrid = track.createDiv({cls: "mc-timeline-slots-grid"});
		for (let s = 0; s < totalSlots; s++) {
			const slotMinute = startMinuteOffset + s * SLOT_MINUTES;
			const slot = slotsGrid.createDiv({
				cls: s % 2 === 0 ? "mc-timeline-slot is-hour" : "mc-timeline-slot is-half",
			});
			slot.dataset.slotMinute = String(slotMinute);
			slot.addEventListener("dragover", e => {
				if (!activeDrag) return;
				e.preventDefault();
				slot.addClass("is-drop-target");
			});
			slot.addEventListener("dragleave", () => slot.removeClass("is-drop-target"));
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
			const leftPct = ((nowMinutes - startMinuteOffset) / (endMinuteOffset - startMinuteOffset)) * 100;
			const needle = track.createDiv({cls: "mc-timeline-now-needle", attr: {"aria-hidden": "true"}});
			needle.style.left = `${leftPct}%`;
		}

		const eventsLayer = track.createDiv({cls: "mc-timeline-events-layer"});

		day.allDayEvents.forEach((ev, idx) => {
			const banner = eventsLayer.createDiv({
				cls: `mc-timeline-allday-banner mc-tone-${(idx + 4) % 6}`,
			});
			banner.dataset.eventUuid = ev.cloudEventUUID;
			banner.style.top = `${5 + idx * ALLDAY_BAND_HEIGHT_PX}px`;
			banner.style.height = `${ALLDAY_BAND_HEIGHT_PX - 4}px`;
			banner.setAttr("title", `${ev.cloudEventTitle || "(No title)"} · All day`);

			const inner = banner.createDiv({cls: "mc-timeline-allday-sticky"});
			inner.createSpan({cls: "mc-event-dot", attr: {"aria-hidden": "true"}});
			inner.createSpan({cls: "mc-timeline-allday-tag", text: "All day"});
			inner.createSpan({cls: "mc-timeline-event-title", text: ev.cloudEventTitle || "(No title)"});
		});

		const totalMinutes = endMinuteOffset - startMinuteOffset;

		// Sort events within each lane so we can compute available room before the next event
		const eventsByLane = new Map<number, typeof day.timedEvents>();
		for (const item of day.timedEvents) {
			const list = eventsByLane.get(item.lane) ?? [];
			list.push(item);
			eventsByLane.set(item.lane, list);
		}

		for (const laneItems of eventsByLane.values()) {
			laneItems.sort((a, b) => a.startMinute - b.startMinute);

			for (let idx = 0; idx < laneItems.length; idx++) {
				const item = laneItems[idx];
				const clampedStart = Math.max(startMinuteOffset, item.startMinute);
				const clampedEnd = Math.min(endMinuteOffset, item.endMinute);
				if (clampedEnd <= startMinuteOffset || clampedStart >= endMinuteOffset) continue;

				const leftPct = ((clampedStart - startMinuteOffset) / totalMinutes) * 100;
				const proportionalPct = ((clampedEnd - clampedStart) / totalMinutes) * 100;
				const nextItem = laneItems[idx + 1];
				const nextStartMin = nextItem ? Math.min(endMinuteOffset, nextItem.startMinute) : endMinuteOffset;
				const maxRightPct = ((nextStartMin - clampedStart) / totalMinutes) * 100;

				const topPx = 5 + allDayOffsetPx + item.lane * LANE_HEIGHT_PX;
				const pill = eventsLayer.createDiv({cls: `mc-timeline-event-pill mc-tone-${item.colorIndex}`});
				pill.dataset.eventUuid = item.event.cloudEventUUID;
				pill.draggable = true;
				pill.style.left = `calc(${leftPct}% + 2px)`;
				pill.style.width = "max-content";
				pill.style.minWidth = `calc(${proportionalPct}% - 4px)`;
				pill.style.maxWidth = `calc(${maxRightPct}% - 4px)`;
				pill.style.top = `${topPx}px`;
				pill.style.height = `${LANE_HEIGHT_PX - 6}px`;

				const titleText = item.event.cloudEventTitle || "(No title)";
				const timeText = formatTimeRange(item.event.cloudEventStartDate, item.event.cloudEventEndDate, false);
				pill.setAttr("title", `${titleText} · ${timeText} (drag to reschedule)`);
				pill.createSpan({cls: "mc-event-dot", attr: {"aria-hidden": "true"}});
				pill.createSpan({cls: "mc-timeline-event-title", text: titleText});

				const durationMs = Math.max(
					SLOT_MINUTES * 60_000,
					item.event.cloudEventEndDate.getTime() - item.event.cloudEventStartDate.getTime()
				);
				pill.addEventListener("dragstart", e => {
					activeDrag = {uuid: item.event.cloudEventUUID, durationMs};
					pill.addClass("is-dragging");
					e.dataTransfer?.setData("text/plain", item.event.cloudEventUUID);
				});
				pill.addEventListener("dragend", () => {
					pill.removeClass("is-dragging");
					activeDrag = null;
				});
			}
		}
	}
}
