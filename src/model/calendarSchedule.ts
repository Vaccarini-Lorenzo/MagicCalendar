import {CloudEvent} from "./events/cloudEvent";
import {CalendarViewQuery, startOfDay} from "./calendarViewQuery";

export interface PositionedEvent {
	event: CloudEvent;
	startMinute: number;
	endMinute: number;
	lane: number;
	laneCount: number;
	colorIndex: number;
}

export interface DaySchedule {
	date: Date;
	dateKey: string;
	allDayEvents: CloudEvent[];
	timedEvents: PositionedEvent[];
}

export interface CalendarScheduleModel {
	days: DaySchedule[];
	startHour: number;
	endHour: number;
	totalEvents: number;
}

const DEFAULT_START_HOUR = 8;
const DEFAULT_END_HOUR = 19;
const MIN_DURATION_MINUTES = 30;
const PALETTE_COUNT = 6;

export function formatDateKey(date: Date): string {
	const y = date.getFullYear();
	const m = String(date.getMonth() + 1).padStart(2, "0");
	const d = String(date.getDate()).padStart(2, "0");
	return `${y}-${m}-${d}`;
}

export function isSameLocalDay(a: Date, b: Date): boolean {
	return (
		a.getFullYear() === b.getFullYear() &&
		a.getMonth() === b.getMonth() &&
		a.getDate() === b.getDate()
	);
}

export function isAllDayEvent(event: CloudEvent): boolean {
	if (event.allDay) return true;
	const start = event.cloudEventStartDate;
	const end = event.cloudEventEndDate;
	const durationMs = end.getTime() - start.getTime();
	return (
		durationMs >= 23 * 60 * 60 * 1000 &&
		start.getHours() === 0 &&
		start.getMinutes() === 0
	);
}

export function formatHourLabel(hour: number): string {
	return `${String(hour).padStart(2, "0")}:00`;
}

export function formatTimeRange(start: Date, end: Date, allDay: boolean): string {
	if (allDay) return "All day";
	const fmt = (d: Date) =>
		`${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
	return `${fmt(start)} – ${fmt(end)}`;
}

export function formatDurationLabel(start: Date, end: Date, allDay: boolean): string {
	if (allDay) return "All day";
	const mins = Math.max(0, Math.round((end.getTime() - start.getTime()) / 60_000));
	if (mins < 60) return `${mins}m`;
	const hrs = Math.floor(mins / 60);
	const rem = mins % 60;
	return rem === 0 ? `${hrs}h` : `${hrs}h ${rem}m`;
}

export function buildCalendarSchedule(
	query: CalendarViewQuery,
	events: CloudEvent[]
): CalendarScheduleModel {
	const days: DaySchedule[] = [];
	const dayMap = new Map<string, DaySchedule>();

	const cursor = startOfDay(query.from);
	const lastDay = startOfDay(query.to);
	while (cursor.getTime() <= lastDay.getTime()) {
		const dayDate = new Date(cursor);
		const key = formatDateKey(dayDate);
		const entry: DaySchedule = {
			date: dayDate,
			dateKey: key,
			allDayEvents: [],
			timedEvents: [],
		};
		days.push(entry);
		dayMap.set(key, entry);
		cursor.setDate(cursor.getDate() + 1);
	}

	const sortedEvents = [...events].sort(
		(a, b) => a.cloudEventStartDate.getTime() - b.cloudEventStartDate.getTime()
	);

	const colorById = new Map<string, number>();
	let nextColor = 0;
	const getColor = (uuid: string): number => {
		const existing = colorById.get(uuid);
		if (existing !== undefined) return existing;
		const assigned = nextColor % PALETTE_COUNT;
		nextColor++;
		colorById.set(uuid, assigned);
		return assigned;
	};

	const timedByDay = new Map<string, Array<{event: CloudEvent; startMinute: number; endMinute: number}>>();

	for (const event of sortedEvents) {
		const allDay = isAllDayEvent(event);
		const eventStartDay = startOfDay(event.cloudEventStartDate);
		const rawEnd = event.cloudEventEndDate;
		const adjustedEnd =
			rawEnd.getTime() > event.cloudEventStartDate.getTime() &&
			rawEnd.getHours() === 0 &&
			rawEnd.getMinutes() === 0 &&
			rawEnd.getSeconds() === 0
				? new Date(rawEnd.getTime() - 1)
				: rawEnd;
		const eventEndDay = startOfDay(adjustedEnd);

		const walk = new Date(Math.max(eventStartDay.getTime(), startOfDay(query.from).getTime()));
		const stop = new Date(Math.min(eventEndDay.getTime(), lastDay.getTime()));

		while (walk.getTime() <= stop.getTime()) {
			const key = formatDateKey(walk);
			const bucket = dayMap.get(key);
			if (bucket) {
				if (allDay) {
					bucket.allDayEvents.push(event);
				} else {
					const isStartDay = walk.getTime() === eventStartDay.getTime();
					const isEndDay = walk.getTime() === eventEndDay.getTime();
					const startMinute = isStartDay
						? event.cloudEventStartDate.getHours() * 60 + event.cloudEventStartDate.getMinutes()
						: 0;
					let endMinute = isEndDay
						? event.cloudEventEndDate.getHours() * 60 + event.cloudEventEndDate.getMinutes()
						: 24 * 60;
					if (isEndDay && endMinute === 0 && event.cloudEventEndDate.getTime() > event.cloudEventStartDate.getTime()) {
						endMinute = 24 * 60;
					}
					if (endMinute - startMinute < MIN_DURATION_MINUTES) {
						endMinute = Math.min(24 * 60, startMinute + MIN_DURATION_MINUTES);
					}
					const list = timedByDay.get(key) ?? [];
					list.push({event, startMinute, endMinute});
					timedByDay.set(key, list);
				}
			}
			walk.setDate(walk.getDate() + 1);
		}
	}

	let earliestMinute = Infinity;
	let latestMinute = -Infinity;

	for (const day of days) {
		const dayTimed = timedByDay.get(day.dateKey) ?? [];
		day.timedEvents = assignOverlapLanes(dayTimed, getColor);
		for (const item of day.timedEvents) {
			if (item.startMinute < earliestMinute) earliestMinute = item.startMinute;
			if (item.endMinute > latestMinute) latestMinute = item.endMinute;
		}
	}

	const {startHour, endHour} = computeVisibleHours(query, earliestMinute, latestMinute);

	return {
		days,
		startHour,
		endHour,
		totalEvents: sortedEvents.length,
	};
}

function assignOverlapLanes(
	items: Array<{event: CloudEvent; startMinute: number; endMinute: number}>,
	getColor: (uuid: string) => number
): PositionedEvent[] {
	if (items.length === 0) return [];
	const sorted = [...items].sort((a, b) => a.startMinute - b.startMinute || b.endMinute - a.endMinute);

	const clusters: Array<typeof sorted> = [];
	let currentCluster: typeof sorted = [];
	let clusterEnd = -1;

	for (const item of sorted) {
		if (currentCluster.length === 0 || item.startMinute < clusterEnd) {
			currentCluster.push(item);
			clusterEnd = Math.max(clusterEnd, item.endMinute);
		} else {
			clusters.push(currentCluster);
			currentCluster = [item];
			clusterEnd = item.endMinute;
		}
	}
	if (currentCluster.length > 0) clusters.push(currentCluster);

	const positioned: PositionedEvent[] = [];

	for (const cluster of clusters) {
		const laneEndTimes: number[] = [];
		const assigned: Array<{item: (typeof cluster)[number]; lane: number}> = [];

		for (const item of cluster) {
			let laneIdx = laneEndTimes.findIndex(endMin => endMin <= item.startMinute);
			if (laneIdx === -1) {
				laneIdx = laneEndTimes.length;
				laneEndTimes.push(item.endMinute);
			} else {
				laneEndTimes[laneIdx] = item.endMinute;
			}
			assigned.push({item, lane: laneIdx});
		}

		const laneCount = Math.max(1, laneEndTimes.length);
		for (const entry of assigned) {
			positioned.push({
				event: entry.item.event,
				startMinute: entry.item.startMinute,
				endMinute: entry.item.endMinute,
				lane: entry.lane,
				laneCount,
				colorIndex: getColor(entry.item.event.cloudEventUUID),
			});
		}
	}

	return positioned;
}

function computeVisibleHours(
	query: CalendarViewQuery,
	earliestMinute: number,
	latestMinute: number
): {startHour: number; endHour: number} {
	if (query.startHour !== undefined && query.endHour !== undefined) {
		return {startHour: query.startHour, endHour: query.endHour};
	}

	if (!Number.isFinite(earliestMinute) || !Number.isFinite(latestMinute)) {
		return {startHour: DEFAULT_START_HOUR, endHour: DEFAULT_END_HOUR};
	}

	const startHour = Math.max(0, Math.floor(earliestMinute / 60) - 1);
	const endHour = Math.min(24, Math.ceil(latestMinute / 60) + 1);
	return {startHour, endHour: Math.max(startHour + 2, Math.min(24, endHour))};
}
