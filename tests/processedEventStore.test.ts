import {describe, expect, it} from "vitest";
import {ProcessedEventStore, StorageAdapter, StoredProcessedEvent} from "../src/controllers/processedEventStore";

function createMemoryAdapter(): StorageAdapter & {files: Map<string, string>} {
	const files = new Map<string, string>();
	return {
		files,
		async exists(path: string): Promise<boolean> {
			return files.has(path);
		},
		async read(path: string): Promise<string> {
			const content = files.get(path);
			if (content === undefined) throw new Error(`File not found: ${path}`);
			return content;
		},
		async write(path: string, data: string): Promise<void> {
			files.set(path, data);
		},
	};
}

describe("ProcessedEventStore", () => {
	const storePath = ".obsidian/plugins/magic-calendar/processed-events.json";

	it("returns an empty array when the backing file does not exist", async () => {
		const adapter = createMemoryAdapter();
		const store = new ProcessedEventStore(adapter, storePath);

		expect(await store.load()).toEqual([]);
	});

	it("persists and reloads events including file paths with quotes and backslashes", async () => {
		const adapter = createMemoryAdapter();
		const store = new ProcessedEventStore(adapter, storePath);

		const entry: StoredProcessedEvent = {
			uuid: "evt-1",
			filePath: "Notes\\2026\\\"Project\" Planning.md",
			sentenceValue: "Team meeting tomorrow at 10:00",
			eventNoun: "team meeting",
			startDateIso: "2026-05-12T10:00:00.000Z",
			endDateIso: "2026-05-12T11:00:00.000Z",
		};

		await store.append(entry);

		const reloadedStore = new ProcessedEventStore(adapter, storePath);
		const loaded = await reloadedStore.load();
		expect(loaded).toEqual([entry]);
	});

	it("deduplicates entries by uuid when appended again", async () => {
		const adapter = createMemoryAdapter();
		const store = new ProcessedEventStore(adapter, storePath);

		const first: StoredProcessedEvent = {
			uuid: "evt-1",
			filePath: "Daily/2026-05-12.md",
			sentenceValue: "Call Bob tomorrow",
			eventNoun: "call Bob",
			startDateIso: "2026-05-12T09:00:00.000Z",
			endDateIso: "2026-05-12T10:00:00.000Z",
		};
		const updated: StoredProcessedEvent = {
			...first,
			sentenceValue: "Call Bob tomorrow at 9am",
		};

		await store.append(first);
		await store.append(updated);

		const reloaded = new ProcessedEventStore(adapter, storePath);
		expect(await reloaded.load()).toEqual([updated]);
	});

	it("handles malformed JSON gracefully", async () => {
		const adapter = createMemoryAdapter();
		adapter.files.set(storePath, "{not valid json");
		const store = new ProcessedEventStore(adapter, storePath);

		expect(await store.load()).toEqual([]);
	});
});
