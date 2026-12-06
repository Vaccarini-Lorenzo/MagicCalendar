import {CacheCheck} from "../model/cacheCheck";
import {DateRange} from "../model/dateRange";
import {CloudEvent} from "../model/events/cloudEvent";

interface CacheEntry {
	range: DateRange;
	events: CloudEvent[];
	cachedAt: number;
}

const DEFAULT_TTL_MS = 60_000;

export class CacheController {
	private entries: CacheEntry[] = [];
	private ttlMs: number;

	constructor(ttlMs = DEFAULT_TTL_MS) {
		this.ttlMs = ttlMs;
	}

	setTtlMs(ttlMs: number): void {
		this.ttlMs = ttlMs;
	}

	checkCache(dateRange: DateRange, now = Date.now()): CacheCheck {
		this.pruneExpired(now);

		const covering = this.entries.find(
			entry =>
				entry.range.start.getTime() <= dateRange.start.getTime() &&
				entry.range.end.getTime() >= dateRange.end.getTime()
		);

		if (!covering) {
			return new CacheCheck([dateRange], []);
		}

		const matchingEvents = covering.events.filter(event => {
			const start = event.cloudEventStartDate.getTime();
			const end = event.cloudEventEndDate.getTime();
			return end >= dateRange.start.getTime() && start <= dateRange.end.getTime();
		});

		return new CacheCheck([], matchingEvents);
	}

	storeRange(dateRange: DateRange, events: CloudEvent[], now = Date.now()): void {
		this.pruneExpired(now);
		const startMs = dateRange.start.getTime();
		const endMs = dateRange.end.getTime();

		this.entries = this.entries.filter(
			entry => !(entry.range.start.getTime() === startMs && entry.range.end.getTime() === endMs)
		);

		this.entries.push({
			range: new DateRange(new Date(startMs), new Date(endMs)),
			events: [...events],
			cachedAt: now,
		});
	}

	invalidate(): void {
		this.entries = [];
	}

	private pruneExpired(now: number): void {
		this.entries = this.entries.filter(entry => now - entry.cachedAt < this.ttlMs);
	}
}

const cacheController = new CacheController();
export default cacheController;
