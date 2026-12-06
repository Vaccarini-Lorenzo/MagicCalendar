import {CalendarInfo, CloudController} from "./cloudController";
import {DateRange} from "../model/dateRange";
import {CloudEvent} from "../model/events/cloudEvent";
import {CloudStatus} from "../model/cloudCalendar/cloudStatus";
import safeController from "./safeController";
import {GoogleCalendar} from "../model/cloudCalendar/googleCalendar";
import {GoogleCalendarEvent} from "../model/events/googleCalendarEvent";
import {SettingInterface} from "../plugin/appSetting";
import {GoogleAuthenticator, refreshGoogleAccessToken} from "./googleAuthenticator";
import calendarViewController from "./calendarViewController";
import cacheController from "./cacheController";
import {logger} from "../misc/logger";
import {
	GOOGLE_TOKEN_EXPIRY_BUFFER_MS,
	googleApiRequest,
	GoogleAuthState,
	parseGoogleEventDates,
	toGoogleEventPayload,
} from "../google/googleApi";

export {parseGoogleEventDates};

export class GoogleCalendarController implements CloudController {
	private readonly _scopes: string[];
	private _authState: GoogleAuthState | null = null;
	private _calendars: GoogleCalendar[] = [];
	private _currentCalendarId = "";
	private _settings: SettingInterface | undefined;
	private _lastError: string | null = null;
	private _pollTimer: ReturnType<typeof setInterval> | null = null;

	constructor() {
		this._scopes = [
			"https://www.googleapis.com/auth/calendar.readonly",
			"https://www.googleapis.com/auth/calendar.events",
		];
	}

	getLastError(): string | null {
		return this._lastError;
	}

	startPolling(onUpdate: () => void, intervalMs: number): void {
		this.stopPolling();
		if (intervalMs <= 0) return;
		this._pollTimer = setInterval(() => {
			cacheController.invalidate();
			onUpdate();
		}, intervalMs);
	}

	stopPolling(): void {
		if (this._pollTimer !== null) {
			clearInterval(this._pollTimer);
			this._pollTimer = null;
		}
	}

	private requireAuthState(): GoogleAuthState {
		if (!this._authState) {
			throw new Error("Google Calendar client is not authenticated.");
		}
		return this._authState;
	}

	private resolveActiveCalendarId(): string {
		if (this._currentCalendarId) return this._currentCalendarId;
		const primary = this._calendars.find(c => c.primary) ?? this._calendars[0];
		return primary?.id ?? "primary";
	}

	private resolveTimeZone(): string {
		return this._settings?.tz || Intl.DateTimeFormat().resolvedOptions().timeZone;
	}

	async pushEvent(cloudEvent: CloudEvent): Promise<boolean> {
		const calendarId = encodeURIComponent(this.resolveActiveCalendarId());
		const payload = toGoogleEventPayload(cloudEvent, this.resolveTimeZone());
		const response = await googleApiRequest(this.requireAuthState(), `/calendars/${calendarId}/events`, "POST", payload);
		if (response.status >= 200 && response.status < 300) {
			cacheController.invalidate();
			return true;
		}
		return false;
	}

	async updateEvent(cloudEvent: CloudEvent): Promise<boolean> {
		const calendarId = encodeURIComponent(this.resolveActiveCalendarId());
		const eventId = encodeURIComponent((cloudEvent as GoogleCalendarEvent).id || cloudEvent.cloudEventUUID);
		const payload = toGoogleEventPayload(cloudEvent, this.resolveTimeZone());
		const response = await googleApiRequest(
			this.requireAuthState(),
			`/calendars/${calendarId}/events/${eventId}`,
			"PATCH",
			payload
		);
		if (response.status >= 200 && response.status < 300) {
			cacheController.invalidate();
			void calendarViewController.postProcessorUpdate();
			return true;
		}
		return false;
	}

	async deleteEvent(cloudEvent: CloudEvent): Promise<boolean> {
		const calendarId = encodeURIComponent(this.resolveActiveCalendarId());
		const eventId = encodeURIComponent((cloudEvent as GoogleCalendarEvent).id || cloudEvent.cloudEventUUID);
		const response = await googleApiRequest(
			this.requireAuthState(),
			`/calendars/${calendarId}/events/${eventId}`,
			"DELETE"
		);
		if (response.status >= 200 && response.status < 300) {
			cacheController.invalidate();
			return true;
		}
		return false;
	}

	async getEvents(dateRange: DateRange): Promise<CloudEvent[]> {
		const calendarId = encodeURIComponent(this.resolveActiveCalendarId());
		const params = new URLSearchParams({
			orderBy: "startTime",
			singleEvents: "true",
			timeMax: dateRange.end.toISOString(),
			timeMin: dateRange.start.toISOString(),
		});

		const response = await googleApiRequest<{items?: GoogleCalendarEvent[]}>(
			this.requireAuthState(),
			`/calendars/${calendarId}/events?${params.toString()}`
		);
		if (response.status < 200 || response.status >= 300) {
			return [];
		}

		const googleEvents = response.data.items ?? [];
		for (const googleEvent of googleEvents) {
			const parsed = parseGoogleEventDates(googleEvent);
			googleEvent.cloudEventUUID = googleEvent.id;
			googleEvent.cloudEventTitle = googleEvent.summary || "(Untitled)";
			googleEvent.cloudEventStartDate = parsed.start;
			googleEvent.cloudEventEndDate = parsed.end;
			googleEvent.allDay = parsed.allDay;
		}
		return googleEvents;
	}

	injectSettings(settings: SettingInterface): void {
		this._settings = settings;
		this.syncSelectedCalendar();
	}

	async tryAuthentication(auth: Map<string, string> | null): Promise<CloudStatus> {
		this._lastError = null;
		if (auth && auth.get("refreshToken")) {
			return await this.manageTokenValidity(auth);
		}

		const clientId = auth?.get("clientId")?.trim() || safeController.getSecret("clientId")?.trim() || "";
		const clientSecret = auth?.get("clientSecret")?.trim() || safeController.getSecret("clientSecret")?.trim() || "";
		if (!clientId || !clientSecret) {
			this._lastError = "Enter your Google OAuth Client ID and Client Secret first.";
			return CloudStatus.ERROR;
		}

		try {
			const authenticator = new GoogleAuthenticator(this._scopes, {clientId, clientSecret});
			const result = await authenticator.authenticate();

			if (!result.tokens.refresh_token) {
				this._lastError =
					"Google did not return a refresh token. Remove MagicCalendar from your Google Account permissions and try again.";
				return CloudStatus.ERROR;
			}

			const credentialMap = new Map<string, string>([
				["clientId", result.clientId],
				["clientSecret", result.clientSecret],
				["refreshToken", result.tokens.refresh_token],
				["tokenType", "authorized_user"],
				["accessToken", result.tokens.access_token],
				["expiresAt", String(result.expiresAt)],
			]);
			safeController.storeCredentials(credentialMap);

			this._authState = {
				clientId: result.clientId,
				clientSecret: result.clientSecret,
				refreshToken: result.tokens.refresh_token,
				accessToken: result.tokens.access_token,
				expiresAt: result.expiresAt,
			};
			return CloudStatus.LOGGED;
		} catch (e) {
			const message = e instanceof Error ? e.message : String(e);
			this._lastError = message;
			logger.error("Google OAuth login failed", e);
			return CloudStatus.ERROR;
		}
	}

	async preloadData(): Promise<void> {
		const response = await googleApiRequest<{items?: GoogleCalendar[]}>(
			this.requireAuthState(),
			"/users/me/calendarList"
		);
		if (response.status < 200 || response.status >= 300) {
			throw new Error(`Failed to fetch Google calendars (HTTP ${response.status}).`);
		}
		this._calendars = response.data.items ?? [];
		this.syncSelectedCalendar();
	}

	getCalendars(): CalendarInfo[] {
		return this._calendars.map(calendar => ({
			id: calendar.id,
			name: calendar.summary,
			primary: calendar.primary,
		}));
	}

	getCalendarNames(): string[] {
		return this._calendars.map(calendar => calendar.summary);
	}

	private syncSelectedCalendar(): void {
		if (!this._settings || this._calendars.length === 0) return;
		const match =
			this._calendars.find(c => c.id === this._settings?.calendar || c.summary === this._settings?.calendar) ??
			this._calendars.find(c => c.primary) ??
			this._calendars[0];

		if (match) {
			this._currentCalendarId = match.id;
		}
	}

	private async manageTokenValidity(auth: Map<string, string>): Promise<CloudStatus> {
		const clientId = auth.get("clientId") ?? "";
		const clientSecret = auth.get("clientSecret") ?? "";
		const refreshToken = auth.get("refreshToken") ?? "";
		const accessToken = auth.get("accessToken") ?? "";
		const expiresAt = Number(auth.get("expiresAt") ?? "0");

		if (!clientId || !clientSecret || !refreshToken) {
			this._lastError = "Missing saved Google OAuth credentials.";
			return CloudStatus.ERROR;
		}

		try {
			if (accessToken && expiresAt > Date.now() + GOOGLE_TOKEN_EXPIRY_BUFFER_MS) {
				this._authState = {clientId, clientSecret, refreshToken, accessToken, expiresAt};
				return CloudStatus.LOGGED;
			}
			const {tokens, expiresAt: refreshedExpiresAt} = await refreshGoogleAccessToken(
				clientId,
				clientSecret,
				refreshToken
			);
			safeController.setSecret("accessToken", tokens.access_token);
			safeController.setSecret("expiresAt", String(refreshedExpiresAt));
			this._authState = {
				clientId,
				clientSecret,
				refreshToken,
				accessToken: tokens.access_token,
				expiresAt: refreshedExpiresAt,
			};
			return CloudStatus.LOGGED;
		} catch (e) {
			const message = e instanceof Error ? e.message : String(e);
			this._lastError = message;
			logger.warn("Error refreshing Google OAuth token", e);
			return CloudStatus.ERROR;
		}
	}
}
