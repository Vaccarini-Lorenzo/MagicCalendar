import {CalendarInfo, CloudController} from "./cloudController";
import {DateRange} from "../model/dateRange";
import {CloudEvent} from "../model/events/cloudEvent";
import {CloudStatus} from "../model/cloudCalendar/cloudStatus";
import {SettingInterface} from "../plugin/appSetting";
import {CalDavClient, ICLOUD_CALDAV_URL} from "../caldav/calDavClient";
import {CalDavCalendarCollection} from "../caldav/calDavXml";
import safeController from "./safeController";
import cacheController from "./cacheController";
import calendarViewController from "./calendarViewController";
import {logger} from "../misc/logger";

export class CalDavCalendarController implements CloudController {
	private _client: CalDavClient | null = null;
	private _calendars: CalDavCalendarCollection[] = [];
	private _settings: SettingInterface | undefined;
	private _currentCalendar: CalDavCalendarCollection | null = null;
	private _lastError: string | null = null;
	private _pollTimer: ReturnType<typeof setInterval> | null = null;
	private readonly _defaultServerUrl: string;

	constructor(defaultServerUrl = ICLOUD_CALDAV_URL) {
		this._defaultServerUrl = defaultServerUrl;
	}

	getLastError(): string | null {
		return this._lastError;
	}

	injectSettings(settings: SettingInterface): void {
		this._settings = settings;
		this.syncSelectedCalendar();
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

	async tryAuthentication(auth: Map<string, string> | null): Promise<CloudStatus> {
		this._lastError = null;
		const serverUrl = (auth?.get("caldavServerUrl") || this._defaultServerUrl).trim();
		const username = auth?.get("caldavUsername")?.trim() ?? "";
		const password = auth?.get("caldavPassword") ?? "";

		if (!serverUrl || !username || !password) {
			this._lastError = "Server URL, username, and password are required.";
			return CloudStatus.ERROR;
		}

		try {
			const client = new CalDavClient({serverUrl, username, password});
			await client.discoverCalendarHome();
			this._client = client;

			safeController.storeCredentials(
				new Map<string, string>([
					["caldavServerUrl", serverUrl],
					["caldavUsername", username],
					["caldavPassword", password],
				])
			);
			return CloudStatus.LOGGED;
		} catch (e) {
			const message = e instanceof Error ? e.message : String(e);
			this._lastError = message;
			logger.error("CalDAV authentication failed", e);
			return CloudStatus.ERROR;
		}
	}

	async preloadData(): Promise<void> {
		if (!this._client) {
			throw new Error("CalDAV client is not authenticated.");
		}
		this._calendars = await this._client.listCalendars();
		this.syncSelectedCalendar();
	}

	getCalendars(): CalendarInfo[] {
		return this._calendars.map(c => ({id: c.url, name: c.name}));
	}

	getCalendarNames(): string[] {
		return this._calendars.map(c => c.name);
	}

	async getEvents(dateRange: DateRange): Promise<CloudEvent[]> {
		if (!this._client) return [];
		const calendar = this.resolveActiveCalendar();
		if (!calendar) return [];
		return await this._client.fetchEvents(calendar.url, dateRange);
	}

	async pushEvent(cloudEvent: CloudEvent): Promise<boolean> {
		if (!this._client) return false;
		const calendar = this.resolveActiveCalendar();
		if (!calendar) return false;
		const ok = await this._client.upsertEvent(calendar.url, cloudEvent);
		if (ok) cacheController.invalidate();
		return ok;
	}

	async updateEvent(cloudEvent: CloudEvent): Promise<boolean> {
		const ok = await this.pushEvent(cloudEvent);
		if (ok) {
			void calendarViewController.postProcessorUpdate();
		}
		return ok;
	}

	async deleteEvent(cloudEvent: CloudEvent): Promise<boolean> {
		if (!this._client) return false;
		const ok = await this._client.deleteEvent(cloudEvent);
		if (ok) {
			cacheController.invalidate();
			void calendarViewController.postProcessorUpdate();
		}
		return ok;
	}

	private resolveActiveCalendar(): CalDavCalendarCollection | null {
		if (this._currentCalendar) return this._currentCalendar;
		return this._calendars[0] ?? null;
	}

	private syncSelectedCalendar(): void {
		if (this._calendars.length === 0) return;
		const configured = this._settings?.calendar;
		const match =
			this._calendars.find(c => c.url === configured || c.name === configured) ??
			this._calendars[0];
		this._currentCalendar = match ?? null;
	}
}
