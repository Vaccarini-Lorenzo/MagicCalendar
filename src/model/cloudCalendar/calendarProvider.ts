export enum CalendarProvider {
	NOT_SELECTED,
	APPLE,
	GOOGLE,
	CALDAV,
}

export function getProviderLabel(provider: CalendarProvider): string {
	switch (provider) {
		case CalendarProvider.APPLE:
			return "Apple iCloud (CalDAV)";
		case CalendarProvider.GOOGLE:
			return "Google Calendar";
		case CalendarProvider.CALDAV:
			return "CalDAV";
		default:
			return "Not selected";
	}
}
