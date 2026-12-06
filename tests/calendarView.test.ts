import {describe, expect, it} from "vitest";
import {
	parseLegacyInlineSyntax,
	parseLocalDateToken,
	parseMagicCalendarBlock,
} from "../src/model/calendarViewQuery";
import {buildCalendarSchedule} from "../src/model/calendarSchedule";
import {CloudEvent} from "../src/model/events/cloudEvent";

function makeEvent(
	uuid: string,
	title: string,
	start: Date,
	end: Date,
	allDay = false
): CloudEvent {
	const ev = new CloudEvent();
	ev.cloudEventUUID = uuid;
	ev.cloudEventTitle = title;
	ev.cloudEventStartDate = start;
	ev.cloudEventEndDate = end;
	ev.allDay = allDay;
	return ev;
}

describe("calendarViewQuery parser", () => {
	const fixedNow = new Date(2026, 4, 12, 10, 30, 0); // 2026-05-12 local

	it("parses relative and ISO/slash local date tokens", () => {
		expect(parseLocalDateToken("today", fixedNow)?.getDate()).toBe(12);
		expect(parseLocalDateToken("tomorrow", fixedNow)?.getDate()).toBe(13);
		expect(parseLocalDateToken("yesterday", fixedNow)?.getDate()).toBe(11);
		expect(parseLocalDateToken("+3d", fixedNow)?.getDate()).toBe(15);
		expect(parseLocalDateToken("+1w", fixedNow)?.getDate()).toBe(19);
		expect(parseLocalDateToken("2026-05-20", fixedNow)?.getDate()).toBe(20);
		expect(parseLocalDateToken("2026/05/20", fixedNow)?.getDate()).toBe(20);
		expect(parseLocalDateToken("2026-02-31", fixedNow)).toBeNull();
	});

	it("parses YAML-style magic-calendar code block options", () => {
		const res = parseMagicCalendarBlock(
			[
				"# Weekly work view",
				"from: today",
				"to: +6d",
				"view: vertical",
				"hours: 9-18",
				"empty-days: false",
			].join("\n"),
			"agenda",
			fixedNow
		);

		expect(res.error).toBeUndefined();
		expect(res.query?.view).toBe("vertical");
		expect(res.query?.from.getDate()).toBe(12);
		expect(res.query?.to.getDate()).toBe(18);
		expect(res.query?.startHour).toBe(9);
		expect(res.query?.endHour).toBe(18);
		expect(res.query?.showEmptyDays).toBe(false);
	});

	it("defaults an empty magic-calendar block to today..+6d and configured defaultView", () => {
		const res = parseMagicCalendarBlock("", "agenda", fixedNow);
		expect(res.error).toBeUndefined();
		expect(res.query?.view).toBe("agenda");
		expect(res.query?.from.getDate()).toBe(12);
		expect(res.query?.to.getDate()).toBe(18);
	});

	it("rejects inverted date ranges and invalid hours cleanly", () => {
		const inverted = parseMagicCalendarBlock("from: 2026-05-20\nto: 2026-05-10", "agenda", fixedNow);
		expect(inverted.error).toContain("cannot be before");

		const badHours = parseMagicCalendarBlock("from: today\nhours: 18-9", "agenda", fixedNow);
		expect(badHours.error).toContain("Invalid 'hours'");
	});

	it("parses legacy `<magic> from:... to:...` inline syntax with optional view", () => {
		const legacy = parseLegacyInlineSyntax("<magic> from:2026/05/12 to:2026/05/14 view:timeline", "agenda", fixedNow);
		expect(legacy?.error).toBeUndefined();
		expect(legacy?.query?.view).toBe("timeline");
		expect(legacy?.query?.from.getDate()).toBe(12);
		expect(legacy?.query?.to.getDate()).toBe(14);
		expect(parseLegacyInlineSyntax("plain code", "agenda", fixedNow)).toBeNull();
	});
});

describe("buildCalendarSchedule", () => {
	it("groups events by local day, separates all-day events, and assigns non-overlapping lanes", () => {
		const parsed = parseMagicCalendarBlock("from: 2026-05-12\nto: 2026-05-13\nview: vertical", "vertical");
		const query = parsed.query!;

		const events = [
			makeEvent("e1", "Morning Standup", new Date(2026, 4, 12, 9, 0), new Date(2026, 4, 12, 10, 0)),
			makeEvent("e2", "Design Review", new Date(2026, 4, 12, 9, 30), new Date(2026, 4, 12, 11, 0)),
			makeEvent("e3", "Lunch", new Date(2026, 4, 12, 12, 0), new Date(2026, 4, 12, 13, 0)),
			makeEvent("e4", "Company Offsite", new Date(2026, 4, 13, 0, 0), new Date(2026, 4, 14, 0, 0), true),
		];

		const schedule = buildCalendarSchedule(query, events);
		expect(schedule.days).toHaveLength(2);

		const day1 = schedule.days[0];
		expect(day1.timedEvents).toHaveLength(3);
		const standup = day1.timedEvents.find(i => i.event.cloudEventUUID === "e1")!;
		const design = day1.timedEvents.find(i => i.event.cloudEventUUID === "e2")!;
		const lunch = day1.timedEvents.find(i => i.event.cloudEventUUID === "e3")!;

		// Standup & Design overlap -> 2 lanes; Lunch does not overlap -> 1 full-width lane
		expect(standup.laneCount).toBe(2);
		expect(design.laneCount).toBe(2);
		expect(standup.lane).not.toBe(design.lane);
		expect(lunch.laneCount).toBe(1);
		expect(lunch.lane).toBe(0);

		// Day 2 has the all-day event only
		const day2 = schedule.days[1];
		expect(day2.allDayEvents).toHaveLength(1);
		expect(day2.allDayEvents[0].cloudEventTitle).toBe("Company Offsite");

		// Auto-trimmed hours stay tightly fitted around actual events (09:00..13:00 -> 08:00..14:00)
		expect(schedule.startHour).toBe(8);
		expect(schedule.endHour).toBe(14);
	});

	it("expands auto hours when early/late events exist and respects explicit hours override", () => {
		const autoQuery = parseMagicCalendarBlock("from: 2026-05-12\nto: 2026-05-12", "vertical").query!;
		const lateEvent = makeEvent("late", "Late Deploy", new Date(2026, 4, 12, 21, 0), new Date(2026, 4, 12, 22, 0));
		const autoSchedule = buildCalendarSchedule(autoQuery, [lateEvent]);
		expect(autoSchedule.startHour).toBe(20);
		expect(autoSchedule.endHour).toBe(23);

		const fixedQuery = parseMagicCalendarBlock("from: 2026-05-12\nto: 2026-05-12\nhours: 10-16", "vertical").query!;
		const fixedSchedule = buildCalendarSchedule(fixedQuery, [lateEvent]);
		expect(fixedSchedule.startHour).toBe(10);
		expect(fixedSchedule.endHour).toBe(16);
	});
});
