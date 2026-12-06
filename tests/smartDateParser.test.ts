import {describe, expect, it} from "vitest";
import smartDateParser from "../src/controllers/smartDateParser";

describe("SmartDateParser", () => {
	it("parses an explicit date and time range", () => {
		const parsed = smartDateParser.parse("2026/05/12 from 10:00 to 12:30");
		const range = smartDateParser.getDates(parsed);

		expect(range).toBeDefined();
		expect(range.start.getFullYear()).toBe(2026);
		expect(range.start.getMonth()).toBe(4);
		expect(range.start.getDate()).toBe(12);
		expect(range.start.getHours()).toBe(10);
		expect(range.start.getMinutes()).toBe(0);
		expect(range.end.getHours()).toBe(12);
		expect(range.end.getMinutes()).toBe(30);
	});

	it("returns undefined for text without dates", () => {
		const parsed = smartDateParser.parse("just a plain note");
		expect(smartDateParser.getDates(parsed)).toBeUndefined();
	});
});
