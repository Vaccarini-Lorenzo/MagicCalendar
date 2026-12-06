import {DateRange} from "../model/dateRange";
import {CloudEvent} from "../model/events/cloudEvent";
import {SettingInterface} from "../plugin/appSetting";
import {CloudStatus} from "../model/cloudCalendar/cloudStatus";

export interface CalendarInfo {
	id: string;
	name: string;
	primary?: boolean;
}

export interface CloudController {
	pushEvent(cloudEvent: CloudEvent): Promise<boolean>;

	updateEvent(cloudEvent: CloudEvent): Promise<boolean>;

	deleteEvent?(cloudEvent: CloudEvent): Promise<boolean>;

	getEvents(dateRange: DateRange): Promise<CloudEvent[]>;

	injectSettings?(settings: SettingInterface): void;

	tryAuthentication(auth: Map<string, string> | null): Promise<CloudStatus>;

	preloadData(): Promise<void>;

	getCalendars(): CalendarInfo[];

	getCalendarNames(): string[];

	getLastError(): string | null;

	startPolling?(onUpdate: () => void, intervalMs: number): void;

	stopPolling?(): void;
}
