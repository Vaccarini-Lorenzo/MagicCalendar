import {
	CalendarScheduleModel,
	DaySchedule,
	formatDurationLabel,
	formatTimeRange,
	isSameLocalDay,
} from "../../model/calendarSchedule";
import {CalendarViewQuery} from "../../model/calendarViewQuery";
import {CloudEvent} from "../../model/events/cloudEvent";

export function renderAgendaView(
	container: HTMLElement,
	schedule: CalendarScheduleModel,
	query: CalendarViewQuery
): void {
	const list = container.createDiv({cls: "mc-agenda", attr: {role: "list"}});
	const today = new Date();
	let renderedDays = 0;

	for (const day of schedule.days) {
		const hasEvents = day.allDayEvents.length > 0 || day.timedEvents.length > 0;
		if (!hasEvents && !query.showEmptyDays) continue;
		renderedDays++;
		renderAgendaDayRow(list, day, isSameLocalDay(day.date, today));
	}

	if (renderedDays === 0) {
		list.createDiv({
			cls: "mc-empty-state",
			text: "No events in this date window. Adjust `from:` / `to:` or set `empty-days: true` to show open days.",
		});
	}
}

function renderAgendaDayRow(parent: HTMLElement, day: DaySchedule, isToday: boolean): void {
	const totalDayEvents = day.allDayEvents.length + day.timedEvents.length;
	const row = parent.createDiv({
		cls: totalDayEvents === 0 ? "mc-agenda-day is-empty" : "mc-agenda-day",
		attr: {role: "listitem"},
	});
	row.dataset.date = day.dateKey;
	if (isToday) row.addClass("is-today");

	// Left architectural Day Index rail
	const rail = row.createDiv({cls: "mc-agenda-date-rail"});
	const dayNum = rail.createDiv({
		cls: "mc-agenda-day-num",
		text: String(day.date.getDate()).padStart(2, "0"),
	});
	if (isToday) dayNum.addClass("is-today");

	const meta = rail.createDiv({cls: "mc-agenda-day-meta"});
	meta.createSpan({
		cls: "mc-agenda-weekday",
		text: day.date.toLocaleDateString(undefined, {weekday: "short"}),
	});
	meta.createSpan({
		cls: "mc-agenda-month",
		text: day.date.toLocaleDateString(undefined, {month: "short"}),
	});

	if (isToday) {
		rail.createSpan({cls: "mc-today-pill", text: "Today"});
	}

	// Right event ledger
	const itemsCol = row.createDiv({cls: "mc-agenda-items"});

	if (totalDayEvents === 0) {
		itemsCol.createDiv({cls: "mc-agenda-empty-day", text: "Clear day"});
		return;
	}

	day.allDayEvents.forEach((event, idx) => {
		renderAgendaEvent(itemsCol, event, true, (idx + 4) % 6);
	});

	day.timedEvents.forEach(item => {
		renderAgendaEvent(itemsCol, item.event, false, item.colorIndex);
	});
}

function renderAgendaEvent(
	parent: HTMLElement,
	event: CloudEvent,
	allDay: boolean,
	colorIndex: number
): void {
	const item = parent.createDiv({cls: `mc-agenda-item mc-tone-${colorIndex}`});
	item.dataset.eventUuid = event.cloudEventUUID;

	item.createSpan({cls: "mc-event-dot", attr: {"aria-hidden": "true"}});

	item.createSpan({
		cls: allDay ? "mc-agenda-time is-allday" : "mc-agenda-time",
		text: formatTimeRange(event.cloudEventStartDate, event.cloudEventEndDate, allDay),
	});

	const titleEl = item.createSpan({
		cls: "mc-agenda-title",
		text: event.cloudEventTitle || "(No title)",
	});
	titleEl.setAttr("title", event.cloudEventTitle || "(No title)");

	if (!allDay) {
		item.createSpan({
			cls: "mc-agenda-duration",
			text: formatDurationLabel(event.cloudEventStartDate, event.cloudEventEndDate, false),
		});
	}
}
