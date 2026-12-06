import {describe, expect, it} from "vitest";
import {CacheController} from "../src/controllers/cacheController";
import {DateRange} from "../src/model/dateRange";
import {CloudEvent} from "../src/model/events/cloudEvent";
import {buildGoogleAuthUrl, createPkcePair} from "../src/controllers/googleAuthenticator";
import {parseGoogleEventDates} from "../src/controllers/googleCalendarController";

function makeEvent(id: string, startIso: string, endIso: string): CloudEvent {
	const evt = new CloudEvent();
	evt.cloudEventUUID = id;
	evt.cloudEventTitle = `Event ${id}`;
	evt.cloudEventStartDate = new Date(startIso);
	evt.cloudEventEndDate = new Date(endIso);
	return evt;
}

describe("CacheController", () => {
	it("serves covered date ranges from cache and expires entries after TTL", () => {
		const cache = new CacheController(10_000);
		const fullRange = new DateRange(new Date("2026-05-01T00:00:00Z"), new Date("2026-05-31T23:59:59Z"));
		const subRange = new DateRange(new Date("2026-05-10T00:00:00Z"), new Date("2026-05-15T23:59:59Z"));

		const e1 = makeEvent("1", "2026-05-05T10:00:00Z", "2026-05-05T11:00:00Z");
		const e2 = makeEvent("2", "2026-05-12T10:00:00Z", "2026-05-12T11:00:00Z");

		cache.storeRange(fullRange, [e1, e2], 1000);

		const hit = cache.checkCache(subRange, 5000);
		expect(hit.missedDateRanges).toHaveLength(0);
		expect(hit.cachedCloudEvents.map(e => e.cloudEventUUID)).toEqual(["2"]);

		const expired = cache.checkCache(subRange, 12_000);
		expect(expired.missedDateRanges).toHaveLength(1);
		expect(expired.cachedCloudEvents).toHaveLength(0);
	});

	it("clears entries on invalidate()", () => {
		const cache = new CacheController(60_000);
		const range = new DateRange(new Date("2026-05-01T00:00:00Z"), new Date("2026-05-10T00:00:00Z"));
		cache.storeRange(range, [makeEvent("1", "2026-05-02T10:00:00Z", "2026-05-02T11:00:00Z")], 1000);
		cache.invalidate();

		const after = cache.checkCache(range, 2000);
		expect(after.missedDateRanges).toHaveLength(1);
	});
});

describe("Google OAuth & date helpers", () => {
	it("builds a PKCE S256 consent URL with offline access and prompt=consent", () => {
		const pkce = createPkcePair();
		expect(pkce.verifier.length).toBeGreaterThan(20);
		expect(pkce.challenge.length).toBeGreaterThan(20);

		const url = new URL(
			buildGoogleAuthUrl({
				clientId: "my-client-id",
				redirectUri: "http://127.0.0.1:54321",
				scopes: ["scope-a", "scope-b"],
				state: "state-xyz",
				codeChallenge: pkce.challenge,
			})
		);

		expect(url.searchParams.get("client_id")).toBe("my-client-id");
		expect(url.searchParams.get("access_type")).toBe("offline");
		expect(url.searchParams.get("prompt")).toBe("consent");
		expect(url.searchParams.get("code_challenge_method")).toBe("S256");
		expect(url.searchParams.get("state")).toBe("state-xyz");
	});

	it("handles Google all-day events with exclusive end dates accurately", () => {
		const singleDay = parseGoogleEventDates({
			start: {date: "2026-05-12", timeZone: "UTC"},
			end: {date: "2026-05-13", timeZone: "UTC"},
		});
		expect(singleDay.allDay).toBe(true);
		expect(singleDay.start.getDate()).toBe(12);
		expect(singleDay.end.getDate()).toBe(12);
		expect(singleDay.end.getHours()).toBe(23);
		expect(singleDay.end.getMinutes()).toBe(59);

		const timed = parseGoogleEventDates({
			start: {dateTime: "2026-05-12T10:00:00Z", timeZone: "UTC"},
			end: {dateTime: "2026-05-12T11:00:00Z", timeZone: "UTC"},
		});
		expect(timed.allDay).toBe(false);
		expect(timed.start.toISOString()).toBe("2026-05-12T10:00:00.000Z");
		expect(timed.end.toISOString()).toBe("2026-05-12T11:00:00.000Z");
	});
});
