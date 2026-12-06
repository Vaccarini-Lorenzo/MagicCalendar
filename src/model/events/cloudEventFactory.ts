import {Sentence} from "../sentence";
import {CloudEvent} from "./cloudEvent";
import {CalendarProvider} from "../cloudCalendar/calendarProvider";
import {GoogleCalendarEvent} from "./googleCalendarEvent";
import {SettingInterface} from "../../plugin/appSetting";
import {Misc} from "../../misc/misc";

export class CloudEventFactory {
	settings: SettingInterface;

	constructor(settings: SettingInterface) {
		this.settings = settings;
	}

	createNewCloudEvent(sentence: Sentence): CloudEvent {
		if (this.settings.calendarProvider === CalendarProvider.GOOGLE) {
			return this.createGoogleCalendarEvent(sentence);
		}
		return this.createGenericCalendarEvent(sentence);
	}

	updateCloudEvent(cloudEvent: CloudEvent, updateMap: Map<string, string>): void {
		this.updateCloudEventComponents(cloudEvent, updateMap);
		if (this.settings.calendarProvider === CalendarProvider.GOOGLE) {
			this.updateGoogleCalendarEvent(cloudEvent);
		}
	}

	private createGoogleCalendarEvent(sentence: Sentence): GoogleCalendarEvent {
		const cloudUUID = Misc.generateUUID();
		const startDateTime = sentence.startDate.toISOString();
		const endDateTime = sentence.endDate.toISOString();

		return {
			cloudEventUUID: cloudUUID,
			cloudEventTitle: sentence.eventNoun,
			cloudEventStartDate: sentence.startDate,
			cloudEventEndDate: sentence.endDate,
			allDay: sentence.allDay,
			summary: sentence.eventNoun,
			start: {dateTime: startDateTime, timeZone: this.settings.tz},
			end: {dateTime: endDateTime, timeZone: this.settings.tz},
			reminders: {useDefault: true},
		} as GoogleCalendarEvent;
	}

	private createGenericCalendarEvent(sentence: Sentence): CloudEvent {
		return {
			cloudEventUUID: Misc.generateUUID(),
			cloudEventTitle: sentence.eventNoun,
			cloudEventStartDate: sentence.startDate,
			cloudEventEndDate: sentence.endDate,
			allDay: sentence.allDay,
		};
	}

	private updateCloudEventComponents(cloudEvent: CloudEvent, updateMap: Map<string, string>): void {
		for (const [propertyName, newValue] of updateMap.entries()) {
			switch (propertyName) {
				case "cloudEventStartDate":
					cloudEvent.cloudEventStartDate = new Date(newValue);
					break;
				case "cloudEventEndDate":
					cloudEvent.cloudEventEndDate = new Date(newValue);
					break;
				case "cloudEventTitle":
					cloudEvent.cloudEventTitle = newValue;
					break;
			}
		}
	}

	private updateGoogleCalendarEvent(cloudEvent: CloudEvent): void {
		const googleCalendarEvent = cloudEvent as GoogleCalendarEvent;
		googleCalendarEvent.start = {
			dateTime: cloudEvent.cloudEventStartDate.toISOString(),
			timeZone: this.settings.tz,
		};
		googleCalendarEvent.end = {
			dateTime: cloudEvent.cloudEventEndDate.toISOString(),
			timeZone: this.settings.tz,
		};
		googleCalendarEvent.summary = cloudEvent.cloudEventTitle;
	}

	injectSettings(settings: SettingInterface): void {
		this.settings = settings;
	}
}
