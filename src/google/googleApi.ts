import {requestUrl} from "obsidian";
import {GoogleCalendarEvent} from "../model/events/googleCalendarEvent";
import {CloudEvent} from "../model/events/cloudEvent";
import {refreshGoogleAccessToken} from "../controllers/googleAuthenticator";
import safeController from "../controllers/safeController";
import {logger} from "../misc/logger";

const GOOGLE_CALENDAR_API_BASE = "https://www.googleapis.com/calendar/v3";
export const GOOGLE_TOKEN_EXPIRY_BUFFER_MS = 60_000;

export interface GoogleAuthState {
	clientId: string;
	clientSecret: string;
	refreshToken: string;
	accessToken: string;
	expiresAt: number;
}

export function parseGoogleEventDates(event: Pick<GoogleCalendarEvent, "start" | "end">): {
	start: Date;
	end: Date;
	allDay: boolean;
} {
	if (event.start.dateTime) {
		const start = new Date(event.start.dateTime);
		const end = event.end.dateTime
			? new Date(event.end.dateTime)
			: new Date(start.getTime() + 60 * 60 * 1000);
		return {start, end, allDay: false};
	}

	// Google all-day events use YYYY-MM-DD with an EXCLUSIVE end date.
	const parseLocalDate = (ymd: string, hours: number, minutes: number): Date => {
		const [y, m, d] = ymd.split("-").map(Number);
		return new Date(y, m - 1, d, hours, minutes, 0, 0);
	};

	const start = parseLocalDate(event.start.date ?? "1970-01-01", 0, 0);
	let end = parseLocalDate(event.end.date ?? event.start.date ?? "1970-01-01", 23, 59);
	if (event.end.date && event.start.date && event.end.date > event.start.date) {
		end = parseLocalDate(event.end.date, 23, 59);
		end.setDate(end.getDate() - 1);
	}
	return {start, end, allDay: true};
}

export function toGoogleEventPayload(cloudEvent: CloudEvent, timeZone: string): Record<string, unknown> {
	return {
		summary: cloudEvent.cloudEventTitle,
		start: {dateTime: cloudEvent.cloudEventStartDate.toISOString(), timeZone},
		end: {dateTime: cloudEvent.cloudEventEndDate.toISOString(), timeZone},
		reminders: {useDefault: true},
	};
}

export async function googleApiRequest<T>(
	authState: GoogleAuthState,
	path: string,
	method = "GET",
	body?: unknown
): Promise<{status: number; data: T}> {
	const needsRefresh =
		!authState.accessToken || Date.now() + GOOGLE_TOKEN_EXPIRY_BUFFER_MS >= authState.expiresAt;

	if (needsRefresh && authState.refreshToken) {
		const {tokens, expiresAt} = await refreshGoogleAccessToken(
			authState.clientId,
			authState.clientSecret,
			authState.refreshToken
		);
		authState.accessToken = tokens.access_token;
		authState.expiresAt = expiresAt;
		safeController.setSecret("accessToken", tokens.access_token);
		safeController.setSecret("expiresAt", String(expiresAt));
	}

	const send = (accessToken: string) =>
		requestUrl({
			url: `${GOOGLE_CALENDAR_API_BASE}${path}`,
			method,
			headers: {
				Authorization: `Bearer ${accessToken}`,
			},
			contentType: body !== undefined ? "application/json" : undefined,
			body: body !== undefined ? JSON.stringify(body) : undefined,
			throw: false,
		});

	let response = await send(authState.accessToken);

	if (response.status === 401 && authState.refreshToken) {
		const {tokens, expiresAt} = await refreshGoogleAccessToken(
			authState.clientId,
			authState.clientSecret,
			authState.refreshToken
		);
		authState.accessToken = tokens.access_token;
		authState.expiresAt = expiresAt;
		safeController.setSecret("accessToken", tokens.access_token);
		safeController.setSecret("expiresAt", String(expiresAt));
		response = await send(authState.accessToken);
	}

	if (response.status < 200 || response.status >= 300) {
		logger.warn(`Google Calendar API ${method} ${path} failed with ${response.status}`, response.text);
	}

	return {status: response.status, data: (response.text ? response.json : {}) as T};
}
