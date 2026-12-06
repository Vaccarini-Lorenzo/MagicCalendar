import {CalendarScheduleModel, DaySchedule, formatTimeRange} from "../../model/calendarSchedule";
import {CalendarViewQuery} from "../../model/calendarViewQuery";
import {CloudEvent} from "../../model/events/cloudEvent";

function formatDayHeading(date: Date): {weekday: string; dateText: string; isToday: boolean} {
	const now = new Date();
	const isToday =
		date.getFullYear() === now.getFullYear() &&
		date.getMonth() === now.getMonth() &&
		date.getDate() === now.getDate();

	const weekday = date.toLocaleDateString(undefined, {weekday: "short"});
	const dateText = date.toLocaleDateString(undefined, {month: "short", day: "numeric"});
	return {weekday, dateText, isToday};
}

export function renderAgendaView(
	container: HTMLElement,
	schedule: CalendarScheduleModel,
	query: CalendarViewQuery
): void {
	const list = container.createDiv({cls: "mc-agenda"});
	let renderedDays = 0;

	for (const day of schedule.days) {
		const hasEvents = day.allDayEvents.length > 0 || day.timedEvents.length > 0;
		if (!hasEvents && !query.showEmptyDays) continue;

		renderedDays++;
		renderAgendaDay(list, day);
	}

	if (renderedDays === 0 || schedule.totalEvents === 0) {
		if (renderedDays === 0) {
			list.createDiv({
				cls: "mc-empty-state",
				text: "No events scheduled for this date range.",
			});
		}
	}
}

function renderAgendaDay(parent: HTMLElement, day: DaySchedule): void {
	const {weekday, dateText, isToday} = formatDayHeading(day.date);
	const section = parent.createDiv({cls: "mc-agenda-day"});
	section.dataset.date = day.dateKey;
	if (isToday) section.addClass("is-today");

	const header = section.createDiv({cls: "mc-agenda-day-header"});
	header.createSpan({cls: "mc-agenda-weekday", text: weekday});
	header.createSpan({cls: "mc-agenda-date", text: dateText});
	if (isToday) {
		header.createSpan({cls: "mc-today-badge", text: "Today"});
	}

	const itemsContainer = section.createDiv({cls: "mc-agenda-items"});

	const hasAny = day.allDayEvents.length > 0 || day.timedEvents.length > 0;
	if (!hasAny) {
		itemsContainer.createDiv({cls: "mc-agenda-empty-day", text: "No events"});
		return;
	}

	day.allDayEvents.forEach((event, idx) => {
		renderAgendaEventRow(itemsContainer, event, true, idx % 8);
	});

	day.timedEvents.forEach(item => {
		renderAgendaEventRow(itemsContainer, item.event, false, item.colorIndex);
	});
}

function renderAgendaEventRow(
	parent: HTMLElement,
	event: CloudEvent,
	allDay: boolean,
	colorIndex: number
): void {
	const row = parent.createDiv({cls: `mc-agenda-item mc-color-${colorIndex}`});
	row.dataset.eventUuid = event.cloudEventUUID;

	row.createSpan({cls: "mc-agenda-dot"});
	row.createSpan({
		cls: "mc-agenda-time",
		text: formatTimeRange(event.cloudEventStartDate, event.cloudEventEndDate, allDay),
	});
	row.createSpan({
		cls: "mc-agenda-title",
		text: event.cloudEventTitle || "(No title)",
	});
}
