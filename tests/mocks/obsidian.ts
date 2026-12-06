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
