import Event from "../model/event";
import {Sentence} from "../model/sentence";
import {Notice} from "obsidian";
import {DateRange} from "../model/dateRange";
import cacheController from "./cacheController";
import {CloudController} from "./cloudController";
import {CloudEvent} from "../model/events/cloudEvent";
import {CloudEventFactory} from "../model/events/cloudEventFactory";
import {ProcessedEventStore, StorageAdapter, StoredProcessedEvent} from "./processedEventStore";
import {logger} from "../misc/logger";

class EventController {
	private readonly _pathEventMap: Map<string, Event[]>;
	private readonly _uuidEventMap: Map<string, Event>;
	private _store: ProcessedEventStore | null = null;
	private _cloudController: CloudController | undefined;
	private _cloudEventFactory: CloudEventFactory;
	private _onEventSynced: (() => Promise<void>) | null = null;

	constructor() {
		this._pathEventMap = new Map<string, Event[]>();
		this._uuidEventMap = new Map<string, Event>();
	}

	injectStorage(adapter: StorageAdapter, storagePath: string) {
		this._store = new ProcessedEventStore(adapter, storagePath);
	}

	injectCloudController(cloudController: CloudController | undefined) {
		this._cloudController = cloudController;
	}

	hasCloudController(): boolean {
		return this._cloudController !== undefined;
	}

	injectCloudControllerFactory(cloudEventFactory: CloudEventFactory) {
		this._cloudEventFactory = cloudEventFactory;
	}

	setOnEventSyncedCallback(cb: () => Promise<void>) {
		this._onEventSynced = cb;
	}

	async init(): Promise<void> {
		this._pathEventMap.clear();
		this._uuidEventMap.clear();
		if (!this._store) return;

		const storedEvents = await this._store.load();
		for (const item of storedEvents) {
			const event = this.hydrateStoredEvent(item);
			const existing = this._pathEventMap.get(item.filePath);
			if (existing) {
				existing.push(event);
			} else {
				this._pathEventMap.set(item.filePath, [event]);
			}
			this._uuidEventMap.set(item.uuid, event);
		}
		logger.debug(`Loaded ${storedEvents.length} processed events from storage`);
	}

	private hydrateStoredEvent(item: StoredProcessedEvent): Event {
		const sentence = new Sentence(item.filePath, item.sentenceValue);
		sentence.injectSemanticFields(
			new Date(item.startDateIso),
			new Date(item.endDateIso),
			item.eventNoun
		);
		const cloudEvent = this._cloudEventFactory.createNewCloudEvent(sentence);
		cloudEvent.cloudEventUUID = item.uuid;
		const event = new Event(cloudEvent, sentence);
		event.processed = true;
		return event;
	}

	// First bland check on whole sentence (if nobody modified it, this should match)
	syntacticCheck(sentence: Sentence): Event | null {
		const events = this._pathEventMap.get(sentence.filePath);
		if (events == undefined) return null;
		const filteredEvents = events.filter(event => event.sentence.value == sentence.value);
		if (filteredEvents.length == 0) return null;
		return filteredEvents[0];
	}

	// Second check: Check the semantic value of the sentence (event noun and dates).
	// Keeps existing processed events matched across title-normalization upgrades or minor phrasing tweaks
	// while still distinguishing unrelated events on the same time slot.
	semanticCheck(sentence: Sentence): Event | null {
		const events = this._pathEventMap.get(sentence.filePath);
		if (events == undefined) return null;
		const normalizedIncoming = this.normalizeForMatch(sentence.eventNoun);
		const filteredEvents = events.filter(event => {
			if (
				sentence.startDate.getTime() !== event.sentence.startDate.getTime() ||
				sentence.endDate.getTime() !== event.sentence.endDate.getTime()
			) {
				return false;
			}
			const normalizedExisting = this.normalizeForMatch(event.sentence.eventNoun);
			if (normalizedIncoming === normalizedExisting) return true;
			// Backward-compatible upgrade match: e.g. legacy stored "I'll call Dr. Patel" vs upgraded "Call Dr. Patel"
			return (
				normalizedExisting.endsWith(normalizedIncoming) ||
				normalizedIncoming.endsWith(normalizedExisting)
			);
		});
		if (filteredEvents.length == 0) return null;
		filteredEvents[0].sentence.value = sentence.value;
		return filteredEvents[0];
	}

	private normalizeForMatch(title: string): string {
		return title.trim().toLowerCase().replace(/\s+/g, " ");
	}

	createNewEvent(sentence: Sentence): Event {
		const cloudEvent = this._cloudEventFactory.createNewCloudEvent(sentence);
		return new Event(cloudEvent, sentence);
	}

	processEvent(event: Event, filePath: string, sync: boolean, editedTitle?: string): void {
		if (sync && this._cloudController == undefined) {
			new Notice("Please select your calendar provider first!");
			return;
		}
		if (editedTitle !== undefined && editedTitle.trim().length > 0) {
			const cleanTitle = editedTitle.trim();
			event.sentence.eventNoun = cleanTitle;
			event.value.cloudEventTitle = cleanTitle;
			if ("summary" in event.value) {
				(event.value as {summary?: string}).summary = cleanTitle;
			}
		}

		const fileEvents = this._pathEventMap.get(filePath);
		if (fileEvents == undefined) {
			this._pathEventMap.set(filePath, [event]);
		} else {
			fileEvents.push(event);
			this._pathEventMap.set(filePath, fileEvents);
		}
		this._uuidEventMap.set(event.value.cloudEventUUID, event);
		event.processed = true;

		void this.persistProcessedEvent(filePath, event);

		if (!sync || !this._cloudController) return;
		this._cloudController
			.pushEvent(event.value)
			.then(status => {
				if (status) {
					new Notice("The event has been synchronized.");
					cacheController.invalidate();
					if (this._onEventSynced) void this._onEventSynced();
				} else {
					new Notice("Could not synchronize the event. Enable debug mode in settings for details.");
				}
			})
			.catch(err => {
				logger.error("Error pushing event to calendar provider", err);
				new Notice("Could not synchronize the event. Enable debug mode in settings for details.");
			});
	}

	private async persistProcessedEvent(filePath: string, event: Event): Promise<void> {
		if (!this._store) return;
		await this._store.append({
			uuid: event.value.cloudEventUUID,
			filePath,
			sentenceValue: event.sentence.value,
			eventNoun: event.sentence.eventNoun,
			startDateIso: event.sentence.startDate.toISOString(),
			endDateIso: event.sentence.endDate.toISOString(),
		});
	}

	async getEventsFromRange(dateRange: DateRange): Promise<CloudEvent[]> {
		if (!this._cloudController) {
			logger.debug("Skipping getEventsFromRange: no calendar provider connected");
			return [];
		}
		const cacheCheck = cacheController.checkCache(dateRange);
		if (cacheCheck.missedDateRanges.length == 0) return cacheCheck.cachedCloudEvents;
		const cloudEvents = [...cacheCheck.cachedCloudEvents];
		for (const missedDateRange of cacheCheck.missedDateRanges) {
			const fetchedCloudEvents = await this._cloudController.getEvents(missedDateRange);
			cacheController.storeRange(missedDateRange, fetchedCloudEvents);
			fetchedCloudEvents.forEach(cloudEvent => cloudEvents.push(cloudEvent));
		}
		return cloudEvents;
	}

	async updateCloudEvent(cloudEvent: CloudEvent, updateMap: Map<string, string>): Promise<boolean> {
		if (!this._cloudController) {
			new Notice("Please select your calendar provider first!");
			return false;
		}
		this._cloudEventFactory.updateCloudEvent(cloudEvent, updateMap);
		try {
			const status = await this._cloudController.updateEvent(cloudEvent);
			if (status) {
				new Notice("The event has been synchronized.");
				return true;
			}
			new Notice("Could not update the event. Enable debug mode in settings for details.");
			return false;
		} catch (err) {
			logger.error("Error updating event in calendar provider", err);
			new Notice("Could not update the event. Enable debug mode in settings for details.");
			return false;
		}
	}
}

const eventController = new EventController();
export default eventController;
