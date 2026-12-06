import {requestUrl} from "obsidian";
import {DateRange} from "../model/dateRange";
import {CloudEvent} from "../model/events/cloudEvent";
import {
	buildCalendarQueryBody,
	CalDavCalendarCollection,
	parseCalendarHomeSet,
	parseCalendarList,
	parseCalendarReportEvents,
	parseCurrentUserPrincipal,
	PROPFIND_CALENDAR_HOME_BODY,
	PROPFIND_CALENDARS_BODY,
	PROPFIND_PRINCIPAL_BODY,
} from "./calDavXml";
import {buildIcsEvent, parseIcsEvents} from "./ics";
import {logger} from "../misc/logger";

export const ICLOUD_CALDAV_URL = "https://caldav.icloud.com";

export interface CalDavConfig {
	serverUrl: string;
	username: string;
	password: string;
}

export interface CalDavHttpResponse {
	status: number;
	text: string;
	headers: Record<string, string>;
}

export type CalDavRequester = (params: {
	url: string;
	method: string;
	headers: Record<string, string>;
	body?: string;
}) => Promise<CalDavHttpResponse>;

function encodeBasicAuth(username: string, password: string): string {
	const raw = `${username}:${password}`;
	if (typeof Buffer !== "undefined") {
		return `Basic ${Buffer.from(raw, "utf8").toString("base64")}`;
	}
	return `Basic ${btoa(raw)}`;
}

async function defaultObsidianRequester(params: {
	url: string;
	method: string;
	headers: Record<string, string>;
	body?: string;
}): Promise<CalDavHttpResponse> {
	const response = await requestUrl({
		url: params.url,
		method: params.method,
		headers: params.headers,
		body: params.body,
		throw: false,
	});
	return {
		status: response.status,
		text: response.text,
		headers: response.headers,
	};
}

export class CalDavClient {
	private readonly serverUrl: string;
	private readonly authHeader: string;
	private readonly requester: CalDavRequester;
	private calendarHomeUrl: string | null = null;

	constructor(config: CalDavConfig, requester: CalDavRequester = defaultObsidianRequester) {
		this.serverUrl = config.serverUrl.trim().replace(/\/+$/, "");
		this.authHeader = encodeBasicAuth(config.username.trim(), config.password);
		this.requester = requester;
	}

	private async davRequest(
		url: string,
		method: string,
		body?: string,
		extraHeaders?: Record<string, string>
	): Promise<CalDavHttpResponse> {
		const headers: Record<string, string> = {
			Authorization: this.authHeader,
			...extraHeaders,
		};
		if (body !== undefined && !headers["Content-Type"]) {
			headers["Content-Type"] = "application/xml; charset=utf-8";
		}

		logger.debug(`CalDAV ${method} ${url}`);
		return await this.requester({url, method, headers, body});
	}

	async discoverCalendarHome(): Promise<string> {
		if (this.calendarHomeUrl) return this.calendarHomeUrl;

		// Step 1: Discover current-user-principal from root server URL (or .well-known/caldav)
		let principalUrl: string | null = null;
		const rootResp = await this.davRequest(this.serverUrl, "PROPFIND", PROPFIND_PRINCIPAL_BODY, {Depth: "0"});

		if (rootResp.status === 401 || rootResp.status === 403) {
			throw new Error("CalDAV authentication failed. Verify your username and app-specific password.");
		}
		if (rootResp.status >= 200 && rootResp.status < 300) {
			principalUrl = parseCurrentUserPrincipal(rootResp.text, this.serverUrl);
		}

		if (!principalUrl) {
			const wellKnownUrl = new URL("/.well-known/caldav", this.serverUrl).toString();
			const wkResp = await this.davRequest(wellKnownUrl, "PROPFIND", PROPFIND_PRINCIPAL_BODY, {Depth: "0"});
			if (wkResp.status === 401 || wkResp.status === 403) {
				throw new Error("CalDAV authentication failed. Verify your username and app-specific password.");
			}
			if (wkResp.status >= 200 && wkResp.status < 300) {
				principalUrl = parseCurrentUserPrincipal(wkResp.text, wellKnownUrl);
			}
		}

		if (!principalUrl) {
			throw new Error(`Could not discover CalDAV principal at ${this.serverUrl}.`);
		}

		// Step 2: Discover calendar-home-set from principal URL
		const homeResp = await this.davRequest(principalUrl, "PROPFIND", PROPFIND_CALENDAR_HOME_BODY, {Depth: "0"});
		if (homeResp.status < 200 || homeResp.status >= 300) {
			throw new Error(`Failed to fetch CalDAV calendar-home-set (HTTP ${homeResp.status}).`);
		}

		const homeUrl = parseCalendarHomeSet(homeResp.text, principalUrl);
		if (!homeUrl) {
			throw new Error("CalDAV server did not return a calendar-home-set.");
		}

		this.calendarHomeUrl = homeUrl;
		return homeUrl;
	}

	async listCalendars(): Promise<CalDavCalendarCollection[]> {
		const homeUrl = await this.discoverCalendarHome();
		const resp = await this.davRequest(homeUrl, "PROPFIND", PROPFIND_CALENDARS_BODY, {Depth: "1"});
		if (resp.status < 200 || resp.status >= 300) {
			throw new Error(`Failed to list CalDAV calendars (HTTP ${resp.status}).`);
		}
		return parseCalendarList(resp.text, homeUrl);
	}

	async fetchEvents(calendarUrl: string, range: DateRange): Promise<CloudEvent[]> {
		const body = buildCalendarQueryBody(range);
		const resp = await this.davRequest(calendarUrl, "REPORT", body, {Depth: "1"});
		if (resp.status < 200 || resp.status >= 300) {
			logger.warn(`CalDAV REPORT failed on ${calendarUrl} (HTTP ${resp.status})`);
			return [];
		}

		const resources = parseCalendarReportEvents(resp.text, calendarUrl);
		const events: CloudEvent[] = [];
		for (const resource of resources) {
			const parsed = parseIcsEvents(resource.calendarData, resource.href, resource.etag);
			events.push(...parsed);
		}
		return events;
	}

	async upsertEvent(calendarUrl: string, event: CloudEvent): Promise<boolean> {
		const targetUrl =
			event.calDavHref ||
			`${calendarUrl.replace(/\/+$/, "")}/${encodeURIComponent(event.cloudEventUUID)}.ics`;
		const ics = buildIcsEvent(event);
		const headers: Record<string, string> = {
			"Content-Type": "text/calendar; charset=utf-8",
		};
		if (event.calDavEtag) {
			headers["If-Match"] = `"${event.calDavEtag}"`;
		}

		const resp = await this.davRequest(targetUrl, "PUT", ics, headers);
		if (resp.status >= 200 && resp.status < 300) {
			event.calDavHref = targetUrl;
			const newEtag = resp.headers["etag"] ?? resp.headers["ETag"];
			if (newEtag) event.calDavEtag = newEtag.replace(/^"|"$/g, "");
			return true;
		}
		logger.warn(`CalDAV PUT failed on ${targetUrl} (HTTP ${resp.status})`, resp.text);
		return false;
	}

	async deleteEvent(event: CloudEvent): Promise<boolean> {
		if (!event.calDavHref) return false;
		const resp = await this.davRequest(event.calDavHref, "DELETE");
		return resp.status >= 200 && resp.status < 300;
	}
}
