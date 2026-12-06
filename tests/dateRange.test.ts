import {describe, expect, it} from "vitest";
import {DateRange} from "../src/model/dateRange";

describe("DateRange", () => {
	it("computes day differences between start and end dates", () => {
		const range = new DateRange(
			new Date(2026, 0, 10, 0, 0),
			new Date(2026, 0, 15, 0, 0)
		);
		expect(range.getDayDifference()).toBe(5);
	});

	it("detects overlapping ranges", () => {
		const base = new DateRange(
			new Date(2026, 0, 10, 10, 0),
			new Date(2026, 0, 10, 12, 0)
		);
		const overlapping = new DateRange(
			new Date(2026, 0, 10, 11, 0),
			new Date(2026, 0, 10, 13, 0)
		);
		const disjoint = new DateRange(
			new Date(2026, 0, 10, 13, 0),
			new Date(2026, 0, 10, 14, 0)
		);

		expect(base.overlaps(overlapping)).toBe(true);
		expect(base.overlaps(disjoint)).toBe(false);
	});
});
