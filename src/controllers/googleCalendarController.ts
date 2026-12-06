import {requestUrl} from "obsidian";
import {CloudController} from "./cloudController";
import {DateRange} from "../model/dateRange";
import {CloudEvent} from "../model/events/cloudEvent";
import {CloudStatus} from "../model/cloudCalendar/cloudStatus";
import safeController from "./safeController";
import {GoogleCalendar} from "../model/cloudCalendar/googleCalendar";
import {GoogleCalendarEvent} from "../model/events/googleCalendarEvent";
import {SettingInterface} from "../plugin/appSetting";
import {GoogleAuthenticator, refreshGoogleAccessToken} from "./googleAuthenticator";
import {Misc} from "../misc/misc";
import calendarViewController from "./calendarViewController";

const GOOGLE_CALENDAR_API_BASE = "https://www.googleapis.com/calendar/v3";

interface GoogleAuthState {
	clientId: string;
	clientSecret: string;
	refreshToken: string;
	accessToken: string;
}

export class GoogleCalendarController implements CloudController {
	private _pluginPath: string;
	private readonly _scopes: string[];
	private _authState: GoogleAuthState | null;
	private _calendars: GoogleCalendar[];
	private _currentCalendarName: string;
	private _currentCalendarId: string;
	private _settings: SettingInterface;
	private _channelId: string;

	constructor() {
		this._scopes = [
			"https://www.googleapis.com/auth/calendar.readonly",
			"https://www.googleapis.com/auth/calendar.events",
		];
		this._authState = null;
		this._calendars = [];
		this._channelId = Misc.generateGoogleCloudUUID();
	}

	async managePushNotifications() {
		// Push notifications require an HTTPS webhook server (not supported locally)
	}

	private async apiRequest<T>(path: string, method = "GET", body?: unknown): Promise<{status: number; data: T}> {
		if (!this._authState) {
			throw new Error("Google Calendar client is not authenticated");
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

		let response = await send(this._authState.accessToken);

		if (response.status === 401 && this._authState.refreshToken) {
			const refreshed = await refreshGoogleAccessToken(
				this._authState.clientId,
				this._authState.clientSecret,
				this._authState.refreshToken
			);
			this._authState.accessToken = refreshed.access_token;
			response = await send(this._authState.accessToken);
		}

		return {status: response.status, data: response.json as T};
	}

	async pushEvent(cloudEvent: CloudEvent): Promise<boolean> {
		const calendarId = encodeURIComponent(this._currentCalendarId || this._currentCalendarName);
		const response = await this.apiRequest(
			`/calendars/${calendarId}/events`,
			"POST",
			cloudEvent as GoogleCalendarEvent
		);
		return response.status === 200;
	}

	async updateEvent(cloudEvent: CloudEvent): Promise<boolean> {
		const calendarId = encodeURIComponent(this._currentCalendarId || this._currentCalendarName);
		const eventId = encodeURIComponent((cloudEvent as GoogleCalendarEvent).id);
		const response = await this.apiRequest(
			`/calendars/${calendarId}/events/${eventId}`,
			"PATCH",
			cloudEvent as GoogleCalendarEvent
		);
		calendarViewController.postProcessorUpdate();
		return response.status === 200;
	}

	async getEvents(missedDateRange: DateRange): Promise<CloudEvent[]> {
		const calendarId = encodeURIComponent(this._currentCalendarId || this._currentCalendarName);
		const params = new URLSearchParams({
			orderBy: "startTime",
			singleEvents: "true",
			timeMax: missedDateRange.end.toISOString(),
			timeMin: missedDateRange.start.toISOString(),
		});

		const response = await this.apiRequest<{items?: GoogleCalendarEvent[]}>(
			`/calendars/${calendarId}/events?${params.toString()}`
		);
		const googleEvents = response.data.items ?? [];

		googleEvents.forEach(googleEvent => {
			const cloudEventStartDate = googleEvent.start.dateTime
				? new Date(googleEvent.start.dateTime)
				: new Date(`${googleEvent.start.date} 00:00`);
			const cloudEventEndDate = googleEvent.end.dateTime
				? new Date(googleEvent.end.dateTime)
				: new Date(`${googleEvent.end.date} 23:59`);

			googleEvent.cloudEventUUID = googleEvent.id;
			googleEvent.cloudEventTitle = googleEvent.summary;
			googleEvent.cloudEventStartDate = cloudEventStartDate;
			googleEvent.cloudEventEndDate = cloudEventEndDate;
		});

		return googleEvents;
	}

	injectPath(pluginPath: string) {
		this._pluginPath = pluginPath;
	}

	injectSettings(settings: SettingInterface) {
		this._settings = settings;
		if (this._calendars.length === 0) {
			this._currentCalendarName = this._settings.calendar;
			return;
		}
		const currentCalendar = this._calendars.find(calendar => calendar.summary === this._settings.calendar);
		if (currentCalendar) {
			this._currentCalendarName = currentCalendar.summary;
			this._currentCalendarId = currentCalendar.id;
		} else {
			console.warn("Could not inject settings: Current calendar not found");
		}
	}

	async tryAuthentication(auth: Map<string, string>): Promise<CloudStatus> {
		if (auth) {
			return await this.manageTokenValidity(auth);
		}
		const googleAuthenticator = new GoogleAuthenticator(this._scopes);
		const result = await googleAuthenticator.authenticate();
		if (result.tokens?.access_token) {
			const credentialMap = new Map<string, string>();
			credentialMap.set("clientId", result.clientId);
			credentialMap.set("clientSecret", result.clientSecret);
			credentialMap.set("refreshToken", result.tokens.refresh_token ?? "");
			credentialMap.set("tokenType", "authorized_user");
			credentialMap.set("accessToken", result.tokens.access_token);

			safeController.storeCredentials(credentialMap);
			this._authState = {
				clientId: result.clientId,
				clientSecret: result.clientSecret,
				refreshToken: result.tokens.refresh_token ?? "",
				accessToken: result.tokens.access_token,
			};
			return CloudStatus.LOGGED;
		}
		return CloudStatus.ERROR;
	}

	async preloadData() {
		const response = await this.apiRequest<{items?: GoogleCalendar[]}>("/users/me/calendarList");
		this._calendars = response.data.items ?? [];
		if (!this._currentCalendarName) return;
		const currentCalendar = this._calendars.find(calendar => calendar.summary === this._currentCalendarName);
		if (currentCalendar) this._currentCalendarId = currentCalendar.id;
		else console.warn("Couldn't find current calendar");
	}

	getCalendarNames() {
		return this._calendars.map(calendar => calendar.summary);
	}

	private async manageTokenValidity(auth: Map<string, string>): Promise<CloudStatus> {
		const clientId = auth.get("clientId") ?? "";
		const clientSecret = auth.get("clientSecret") ?? "";
		const refreshToken = auth.get("refreshToken") ?? "";
		const accessToken = auth.get("accessToken") ?? "";
		try {
			if (!clientId || !clientSecret || !refreshToken) {
				return CloudStatus.ERROR;
			}
			const refreshed = await refreshGoogleAccessToken(clientId, clientSecret, refreshToken);
			this._authState = {
				clientId,
				clientSecret,
				refreshToken,
				accessToken: refreshed.access_token || accessToken,
			};
			return this._authState.accessToken ? CloudStatus.LOGGED : CloudStatus.ERROR;
		} catch (e) {
			console.warn("Error refreshing the token", e);
			return CloudStatus.ERROR;
		}
	}
}
