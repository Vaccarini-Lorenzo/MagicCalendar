import {describe, expect, it} from "vitest";
import {buildIcsEvent, parseIcsEvents} from "../src/caldav/ics";
import {
	parseCalendarHomeSet,
	parseCalendarList,
	parseCalendarReportEvents,
	parseCurrentUserPrincipal,
} from "../src/caldav/calDavXml";
import {CalDavClient, CalDavRequester} from "../src/caldav/calDavClient";
import {CloudEvent} from "../src/model/events/cloudEvent";
import {DateRange} from "../src/model/dateRange";

describe("ICS parsing and serialization", () => {
	it("parses folded lines, timed UTC events, and all-day events", () => {
		const ics = [
			"BEGIN:VCALENDAR",
			"VERSION:2.0",
			"BEGIN:VEVENT",
			"UID:timed-1",
			"SUMMARY:Quarterly Review\\, Part",
			"  2",
			"DTSTART:20260512T100000Z",
			"DTEND:20260512T113000Z",
			"END:VEVENT",
			"BEGIN:VEVENT",
			"UID:allday-1",
			"SUMMARY:Company Offsite",
			"DTSTART;VALUE=DATE:20260515",
			"DTEND;VALUE=DATE:20260517",
			"END:VEVENT",
			"END:VCALENDAR",
		].join("\r\n");

		const events = parseIcsEvents(ics, "https://cal.example/1.ics", "etag-1");
		expect(events).toHaveLength(2);

		expect(events[0].cloudEventUUID).toBe("timed-1");
		expect(events[0].cloudEventTitle).toBe("Quarterly Review, Part 2");
		expect(events[0].cloudEventStartDate.toISOString()).toBe("2026-05-12T10:00:00.000Z");
		expect(events[0].cloudEventEndDate.toISOString()).toBe("2026-05-12T11:30:00.000Z");
		expect(events[0].allDay).toBe(false);
		expect(events[0].calDavHref).toBe("https://cal.example/1.ics");
		expect(events[0].calDavEtag).toBe("etag-1");

		// Exclusive DTEND 2026-05-17 => ends on 2026-05-16 23:59 local
		expect(events[1].allDay).toBe(true);
		expect(events[1].cloudEventStartDate.getDate()).toBe(15);
		expect(events[1].cloudEventEndDate.getDate()).toBe(16);
	});

	it("round-trips a CloudEvent through buildIcsEvent and parseIcsEvents", () => {
		const original = new CloudEvent();
		original.cloudEventUUID = "evt-roundtrip-1";
		original.cloudEventTitle = "Sync; Project, Alpha";
		original.cloudEventStartDate = new Date("2026-06-01T14:00:00.000Z");
		original.cloudEventEndDate = new Date("2026-06-01T15:00:00.000Z");

		const ics = buildIcsEvent(original, new Date("2026-06-01T00:00:00.000Z"));
		const parsed = parseIcsEvents(ics);

		expect(parsed).toHaveLength(1);
		expect(parsed[0].cloudEventUUID).toBe(original.cloudEventUUID);
		expect(parsed[0].cloudEventTitle).toBe(original.cloudEventTitle);
		expect(parsed[0].cloudEventStartDate.toISOString()).toBe(original.cloudEventStartDate.toISOString());
		expect(parsed[0].cloudEventEndDate.toISOString()).toBe(original.cloudEventEndDate.toISOString());
	});
});

describe("CalDAV XML discovery & client workflow", () => {
	it("parses principal, calendar-home-set, calendar collections, and REPORT events", () => {
		const principalXml = `<?xml version="1.0"?>
			<multistatus xmlns="DAV:">
				<response>
					<href>/</href>
					<propstat><prop><current-user-principal><href>/12345/principal/</href></current-user-principal></prop></propstat>
				</response>
			</multistatus>`;
		expect(parseCurrentUserPrincipal(principalXml, "https://caldav.icloud.com")).toBe(
			"https://caldav.icloud.com/12345/principal/"
		);

		const homeXml = `<?xml version="1.0"?>
			<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
				<d:response>
					<d:href>/12345/principal/</d:href>
					<d:propstat><d:prop><c:calendar-home-set><d:href>https://p42-caldav.icloud.com/12345/calendars/</d:href></c:calendar-home-set></d:prop></d:propstat>
				</d:response>
			</d:multistatus>`;
		expect(parseCalendarHomeSet(homeXml, "https://caldav.icloud.com/12345/principal/")).toBe(
			"https://p42-caldav.icloud.com/12345/calendars/"
		);

		const listXml = `<?xml version="1.0"?>
			<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
				<d:response>
					<d:href>/12345/calendars/work/</d:href>
					<d:propstat><d:prop>
						<d:resourcetype><d:collection/><c:calendar/></d:resourcetype>
						<d:displayname>Work</d:displayname>
						<c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set>
					</d:prop></d:propstat>
				</d:response>
				<d:response>
					<d:href>/12345/calendars/tasks/</d:href>
					<d:propstat><d:prop>
						<d:resourcetype><d:collection/><c:calendar/></d:resourcetype>
						<d:displayname>Reminders</d:displayname>
						<c:supported-calendar-component-set><c:comp name="VTODO"/></c:supported-calendar-component-set>
					</d:prop></d:propstat>
				</d:response>
			</d:multistatus>`;
		const calendars = parseCalendarList(listXml, "https://p42-caldav.icloud.com/12345/calendars/");
		expect(calendars).toEqual([
			{url: "https://p42-caldav.icloud.com/12345/calendars/work/", name: "Work"},
		]);

		const reportXml = `<?xml version="1.0"?>
			<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
				<d:response>
					<d:href>/12345/calendars/work/e1.ics</d:href>
					<d:propstat><d:prop>
						<d:getetag>"abc123"</d:getetag>
						<c:calendar-data>BEGIN:VCALENDAR&#10;BEGIN:VEVENT&#10;UID:e1&#10;SUMMARY:Demo&#10;DTSTART:20260512T090000Z&#10;DTEND:20260512T100000Z&#10;END:VEVENT&#10;END:VCALENDAR</c:calendar-data>
					</d:prop></d:propstat>
				</d:response>
			</d:multistatus>`;
		const resources = parseCalendarReportEvents(reportXml, "https://p42-caldav.icloud.com/12345/calendars/work/");
		expect(resources).toHaveLength(1);
		expect(resources[0].etag).toBe("abc123");
		expect(resources[0].href).toBe("https://p42-caldav.icloud.com/12345/calendars/work/e1.ics");
	});

	it("discovers calendars, fetches events, and upserts via CalDavClient", async () => {
		const requests: Array<{method: string; url: string}> = [];
		const requester: CalDavRequester = async ({url, method}) => {
			requests.push({method, url});
			if (method === "PROPFIND" && url === "https://caldav.icloud.com") {
				return {
					status: 207,
					headers: {},
					text: `<multistatus xmlns="DAV:"><response><href>/</href><propstat><prop><current-user-principal><href>/u/principal/</href></current-user-principal></prop></propstat></response></multistatus>`,
				};
			}
			if (method === "PROPFIND" && url === "https://caldav.icloud.com/u/principal/") {
				return {
					status: 207,
					headers: {},
					text: `<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:href>/u/principal/</d:href><d:propstat><d:prop><c:calendar-home-set><d:href>/u/cals/</d:href></c:calendar-home-set></d:prop></d:propstat></d:response></d:multistatus>`,
				};
			}
			if (method === "PROPFIND" && url === "https://caldav.icloud.com/u/cals/") {
				return {
					status: 207,
					headers: {},
					text: `<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:href>/u/cals/home/</d:href><d:propstat><d:prop><d:resourcetype><c:calendar/></d:resourcetype><d:displayname>Home</d:displayname></d:prop></d:propstat></d:response></d:multistatus>`,
				};
			}
			if (method === "REPORT") {
				return {
					status: 207,
					headers: {},
					text: `<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:href>/u/cals/home/1.ics</d:href><d:propstat><d:prop><d:getetag>"v1"</d:getetag><c:calendar-data>BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:1\nSUMMARY:Dentist\nDTSTART:20260512T100000Z\nDTEND:20260512T110000Z\nEND:VEVENT\nEND:VCALENDAR</c:calendar-data></d:prop></d:propstat></d:response></d:multistatus>`,
				};
			}
			if (method === "PUT") {
				return {status: 201, headers: {etag: "\"v2\""}, text: ""};
			}
			return {status: 404, headers: {}, text: ""};
		};

		const client = new CalDavClient(
			{serverUrl: "https://caldav.icloud.com", username: "a@icloud.com", password: "app-pw"},
			requester
		);

		const calendars = await client.listCalendars();
		expect(calendars).toEqual([{url: "https://caldav.icloud.com/u/cals/home/", name: "Home"}]);

		const events = await client.fetchEvents(
			calendars[0].url,
			new DateRange(new Date("2026-05-01T00:00:00Z"), new Date("2026-05-31T23:59:59Z"))
		);
		expect(events).toHaveLength(1);
		expect(events[0].cloudEventTitle).toBe("Dentist");

		const ok = await client.upsertEvent(calendars[0].url, events[0]);
		expect(ok).toBe(true);
		expect(events[0].calDavEtag).toBe("v2");
		expect(requests.map(r => r.method)).toEqual(["PROPFIND", "PROPFIND", "PROPFIND", "REPORT", "PUT"]);
	});
});
