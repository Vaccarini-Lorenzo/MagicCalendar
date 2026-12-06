export class Setting {
	containerEl: HTMLElement;
	constructor(containerEl: HTMLElement) {
		this.containerEl = containerEl;
	}
}

export class PluginSettingTab {
	app: unknown;
	plugin: unknown;
	containerEl!: HTMLElement;
	constructor(app: unknown, plugin: unknown) {
		this.app = app;
		this.plugin = plugin;
	}
}

export function setIcon(): void {}

// Obsidian patches Array.prototype with .first()/.last()/.contains()/.remove() at runtime
const proto = Array.prototype as unknown as Record<string, unknown>;
if (!proto.first) {
	proto.first = function (this: unknown[]) {
		return this[0];
	};
}
if (!proto.last) {
	proto.last = function (this: unknown[]) {
		return this[this.length - 1];
	};
}
if (!proto.contains) {
	proto.contains = function (this: unknown[], target: unknown) {
		return this.includes(target);
	};
}
if (!proto.remove) {
	proto.remove = function (this: unknown[], target: unknown) {
		const idx = this.indexOf(target);
		if (idx !== -1) this.splice(idx, 1);
	};
}

export class Notice {
	message: string;
	constructor(message: string) {
		this.message = message;
	}
}

export class MarkdownRenderChild {
	containerEl: HTMLElement;
	constructor(containerEl: HTMLElement) {
		this.containerEl = containerEl;
	}
	onload(): void {}
	onunload(): void {}
	registerDomEvent(): void {}
}

export async function requestUrl(): Promise<never> {
	throw new Error("requestUrl is not mocked in this unit test.");
}

export function normalizePath(path: string): string {
	return path.replace(/\\/g, "/").replace(/\/+/g, "/");
}
