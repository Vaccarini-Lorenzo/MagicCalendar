import {DateRange} from "../model/dateRange";
import {formatIcsUtcDateTime} from "./ics";

export interface DavResponseBlock {
	href: string;
	xml: string;
}

export interface CalDavCalendarCollection {
	url: string;
	name: string;
}

export interface CalDavEventResource {
	href: string;
	etag: string;
	calendarData: string;
}

export function decodeXmlEntities(text: string): string {
	return text
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, "\"")
		.replace(/&apos;/g, "'")
		.replace(/&amp;/g, "&");
}

function extractTagContent(xml: string, localTagName: string): string | null {
	const regex = new RegExp(
		`<(?:[a-zA-Z0-9_-]+:)?${localTagName}\\b[^>]*>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${localTagName}>`,
		"i"
	);
	const match = regex.exec(xml);
	if (!match) return null;
	const raw = match[1].trim();
	const cdata = /^<!\[CDATA\[([\s\S]*?)\]\]>$/.exec(raw);
	return cdata ? cdata[1] : decodeXmlEntities(raw);
}

function hasTag(xml: string, localTagName: string): boolean {
	const regex = new RegExp(`<(?:[a-zA-Z0-9_-]+:)?${localTagName}\\b[^>]*(?:\\/?>)`, "i");
	return regex.test(xml);
}

export function extractDavResponses(xml: string): DavResponseBlock[] {
	const regex = /<(?:[a-zA-Z0-9_-]+:)?response\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?response>/gi;
	const blocks: DavResponseBlock[] = [];
	let match: RegExpExecArray | null;
	while ((match = regex.exec(xml)) !== null) {
		const blockXml = match[1];
		const href = extractTagContent(blockXml, "href") ?? "";
		blocks.push({href, xml: blockXml});
	}
	return blocks;
}

export function resolveDavUrl(baseUrl: string, href: string): string {
	return new URL(href, baseUrl).toString();
}

export function parseCurrentUserPrincipal(xml: string, baseUrl: string): string | null {
	const principalBlock = extractTagContent(xml, "current-user-principal");
	if (!principalBlock) return null;
	const href = extractTagContent(principalBlock, "href");
	if (!href) return null;
	return resolveDavUrl(baseUrl, href);
}

export function parseCalendarHomeSet(xml: string, baseUrl: string): string | null {
	const homeBlock = extractTagContent(xml, "calendar-home-set");
	if (!homeBlock) return null;
	const href = extractTagContent(homeBlock, "href");
	if (!href) return null;
	return resolveDavUrl(baseUrl, href);
}

export function parseCalendarList(xml: string, baseUrl: string): CalDavCalendarCollection[] {
	const responses = extractDavResponses(xml);
	const calendars: CalDavCalendarCollection[] = [];

	for (const block of responses) {
		const resourceType = extractTagContent(block.xml, "resourcetype") ?? "";
		if (!hasTag(resourceType, "calendar")) continue;
		// Skip inbox/outbox scheduling collections
		if (hasTag(resourceType, "schedule-inbox") || hasTag(resourceType, "schedule-outbox")) continue;

		// If server reports supported-calendar-component-set, ensure VEVENT is supported
		const compSet = extractTagContent(block.xml, "supported-calendar-component-set");
		if (compSet && !/name\s*=\s*["']VEVENT["']/i.test(compSet)) continue;

		const displayName = extractTagContent(block.xml, "displayname")?.trim() || "";
		if (!block.href) continue;

		const url = resolveDavUrl(baseUrl, block.href);
		const fallbackName = decodeURIComponent(
			url.replace(/\/+$/, "").split("/").pop() || "Calendar"
		);
		calendars.push({
			url,
			name: displayName || fallbackName,
		});
	}

	return calendars;
}

export function parseCalendarReportEvents(xml: string, baseUrl: string): CalDavEventResource[] {
	const responses = extractDavResponses(xml);
	const results: CalDavEventResource[] = [];

	for (const block of responses) {
		const calendarData = extractTagContent(block.xml, "calendar-data");
		if (!calendarData || !block.href) continue;
		const etag = (extractTagContent(block.xml, "getetag") ?? "").replace(/^"|"$/g, "");
		results.push({
			href: resolveDavUrl(baseUrl, block.href),
			etag,
			calendarData,
		});
	}

	return results;
}

export const PROPFIND_PRINCIPAL_BODY = `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:">
  <d:prop>
    <d:current-user-principal/>
  </d:prop>
</d:propfind>`;

export const PROPFIND_CALENDAR_HOME_BODY = `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop>
    <c:calendar-home-set/>
  </d:prop>
</d:propfind>`;

export const PROPFIND_CALENDARS_BODY = `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop>
    <d:resourcetype/>
    <d:displayname/>
    <c:supported-calendar-component-set/>
  </d:prop>
</d:propfind>`;

export function buildCalendarQueryBody(range: DateRange): string {
	const startUtc = formatIcsUtcDateTime(range.start);
	const endUtc = formatIcsUtcDateTime(range.end);
	return `<?xml version="1.0" encoding="utf-8"?>
<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop>
    <d:getetag/>
    <c:calendar-data/>
  </d:prop>
  <c:filter>
    <c:comp-filter name="VCALENDAR">
      <c:comp-filter name="VEVENT">
        <c:time-range start="${startUtc}" end="${endUtc}"/>
      </c:comp-filter>
    </c:comp-filter>
  </c:filter>
</c:calendar-query>`;
}
