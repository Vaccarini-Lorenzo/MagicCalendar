import {setIcon} from "obsidian";

export class settingListHTML {
	private readonly containerEl: HTMLElement;
	private readonly elements: string[];
	private readonly listContainer: HTMLElement;
	private readonly maxLength?: number;
	private readonly deleteCallback: (pattern: string) => void;

	constructor(
		containerEl: HTMLElement,
		deleteCallback: (pattern: string) => void,
		elements: string[],
		maxLength?: number
	) {
		this.containerEl = containerEl;
		this.elements = elements;
		this.deleteCallback = deleteCallback;
		this.maxLength = maxLength;
		this.listContainer = this.containerEl.createDiv({cls: "mc-pattern-list"});
	}

	build(): void {
		this.listContainer.empty();
		if (!this.elements || this.elements.length === 0) {
			this.listContainer.createDiv({
				cls: "mc-pattern-empty",
				text: "No banned patterns configured.",
			});
			return;
		}

		for (const pattern of this.elements) {
			this.createChip(pattern);
		}
	}

	private createChip(pattern: string): void {
		const chip = this.listContainer.createDiv({cls: "mc-pattern-chip"});
		chip.createSpan({cls: "mc-pattern-chip-text", text: pattern});

		const removeBtn = chip.createEl("button", {
			cls: "mc-pattern-chip-remove clickable-icon",
			attr: {
				type: "button",
				"aria-label": `Remove pattern ${pattern}`,
				title: `Remove "${pattern}"`,
			},
		});
		setIcon(removeBtn, "x");
		removeBtn.addEventListener("click", () => {
			this.elements.remove(pattern);
			this.build();
			this.deleteCallback(pattern);
		});
	}

	append(bannedPattern: string): void {
		if (this.elements.includes(bannedPattern)) return;
		if (this.maxLength && this.elements.length >= this.maxLength) this.elements.pop();
		this.elements.unshift(bannedPattern);
		this.build();
	}
}
