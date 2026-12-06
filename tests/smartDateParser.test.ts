import {describe, expect, it} from "vitest";
import smartDateParser from "../src/controllers/smartDateParser";

describe("SmartDateParser", () => {
	const refDate = new Date(2026, 4, 12, 9, 0, 0, 0); // Tue 2026-05-12 09:00

	it("parses an explicit date and time range via legacy parse + getDates", () => {
		const parsed = smartDateParser.parse("2026/05/12 from 10:00 to 12:30", refDate);
		const range = smartDateParser.getDates(parsed);

		expect(range).toBeDefined();
		expect(range!.start.getFullYear()).toBe(2026);
		expect(range!.start.getMonth()).toBe(4);
		expect(range!.start.getDate()).toBe(12);
		expect(range!.start.getHours()).toBe(10);
		expect(range!.start.getMinutes()).toBe(0);
		expect(range!.end.getHours()).toBe(12);
		expect(range!.end.getMinutes()).toBe(30);
	});

	it("returns undefined for text without dates", () => {
		const parsed = smartDateParser.parse("just a plain note", refDate);
		expect(smartDateParser.getDates(parsed)).toBeUndefined();
	});

	it("extracts timed anchors, overnight ranges, and all-day anchors cleanly", () => {
		const overnight = smartDateParser.extractAnchor("Cutover on 2026-05-14 from 22:00 to 01:00", refDate);
		expect(overnight).not.toBeNull();
		expect(overnight!.allDay).toBe(false);
		expect(overnight!.startDate.getDate()).toBe(14);
		expect(overnight!.startDate.getHours()).toBe(22);
		expect(overnight!.endDate.getDate()).toBe(15);
		expect(overnight!.endDate.getHours()).toBe(1);

		const allDay = smartDateParser.extractAnchor("Offsite from May 20 to May 22", refDate);
		expect(allDay).not.toBeNull();
		expect(allDay!.allDay).toBe(true);
		expect(allDay!.startDate.getDate()).toBe(20);
		expect(allDay!.endDate.getDate()).toBe(23); // exclusive end midnight
	});

	it("ignores technical durations and vague period words", () => {
		expect(smartDateParser.extractAnchor("Increase timeout to 500ms or 2s", refDate)).toBeNull();
		expect(smartDateParser.extractAnchor("Maybe next quarter", refDate)).toBeNull();
	});
});
