import {logger} from "../misc/logger";

export interface StorageAdapter {
	exists(normalizedPath: string): Promise<boolean>;
	read(normalizedPath: string): Promise<string>;
	write(normalizedPath: string, data: string): Promise<void>;
}

export interface StoredProcessedEvent {
	uuid: string;
	filePath: string;
	sentenceValue: string;
	eventNoun: string;
	startDateIso: string;
	endDateIso: string;
}

interface ProcessedEventFileData {
	version: number;
	events: StoredProcessedEvent[];
}

const CURRENT_SCHEMA_VERSION = 1;

export class ProcessedEventStore {
	private readonly adapter: StorageAdapter;
	private readonly filePath: string;
	private events: StoredProcessedEvent[] = [];

	constructor(adapter: StorageAdapter, filePath: string) {
		this.adapter = adapter;
		this.filePath = filePath;
	}

	async load(): Promise<StoredProcessedEvent[]> {
		try {
			const exists = await this.adapter.exists(this.filePath);
			if (!exists) {
				this.events = [];
				return [];
			}
			const raw = await this.adapter.read(this.filePath);
			if (!raw.trim()) {
				this.events = [];
				return [];
			}
			const parsed = JSON.parse(raw) as Partial<ProcessedEventFileData>;
			if (!Array.isArray(parsed.events)) {
				this.events = [];
				return [];
			}
			this.events = parsed.events.filter(
				(item): item is StoredProcessedEvent =>
					Boolean(
						item &&
						typeof item.uuid === "string" &&
						typeof item.filePath === "string" &&
						typeof item.sentenceValue === "string" &&
						typeof item.eventNoun === "string" &&
						typeof item.startDateIso === "string" &&
						typeof item.endDateIso === "string"
					)
			);
			return [...this.events];
		} catch (e) {
			logger.error("Failed loading processed events store", e);
			this.events = [];
			return [];
		}
	}

	async append(entry: StoredProcessedEvent): Promise<void> {
		const existingIndex = this.events.findIndex(e => e.uuid === entry.uuid);
		if (existingIndex >= 0) {
			this.events[existingIndex] = entry;
		} else {
			this.events.push(entry);
		}
		await this.save();
	}

	private async save(): Promise<void> {
		const payload: ProcessedEventFileData = {
			version: CURRENT_SCHEMA_VERSION,
			events: this.events,
		};
		try {
			await this.adapter.write(this.filePath, JSON.stringify(payload, null, 2));
		} catch (e) {
			logger.error("Failed saving processed events store", e);
		}
	}
}
