export class CloudEvent {
	cloudEventUUID: string;
	cloudEventTitle: string;
	cloudEventStartDate: Date;
	cloudEventEndDate: Date;
	allDay?: boolean;
	calDavHref?: string;
	calDavEtag?: string;
}
