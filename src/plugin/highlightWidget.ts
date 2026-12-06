import {setIcon} from "obsidian";
import {EditorView, WidgetType} from "@codemirror/view";

export interface HighlightEventDetails {
	uuid: string;
	title: string;
	dateString: string;
	timeString: string;
	allDay: boolean;
}

export type HighlightActionCallback = (sync: boolean, editedTitle: string) => void;

export class HighlightWidget extends WidgetType {
	readonly anchorText: string;
	readonly eventDetails: HighlightEventDetails;
	private readonly actionCallback: HighlightActionCallback;

	constructor(
		anchorText: string,
		eventDetails: HighlightEventDetails,
		actionCallback: HighlightActionCallback
	) {
		super();
		this.anchorText = anchorText;
		this.eventDetails = eventDetails;
		this.actionCallback = actionCallback;
	}

	eq(other: HighlightWidget): boolean {
		return (
			this.anchorText === other.anchorText &&
			this.eventDetails.title === other.eventDetails.title &&
			this.eventDetails.dateString === other.eventDetails.dateString &&
			this.eventDetails.timeString === other.eventDetails.timeString &&
			this.eventDetails.allDay === other.eventDetails.allDay
		);
	}

	ignoreEvent(event: Event): boolean {
		// Allow clicks, typing inside the editable title input, and hover inside the popover
		const target = event.target as HTMLElement | null;
		return Boolean(target?.closest(".mc-nlp-popover"));
	}

	toDOM(_view: EditorView): HTMLElement {
		const host = document.createElement("span");
		host.addClass("mc-nlp-widget");
		host.dataset.eventUuid = this.eventDetails.uuid;

		const pill = host.createSpan({
			cls: "mc-nlp-anchor",
			text: this.anchorText,
		});
		pill.setAttr("title", `${this.eventDetails.title} (${this.eventDetails.dateString})`);

		const popover = host.createDiv({cls: "mc-nlp-popover"});
		popover.setAttr("role", "dialog");
		popover.setAttr("aria-label", "Detected calendar event");

		// Editable title row
		const titleRow = popover.createDiv({cls: "mc-nlp-row mc-nlp-title-row"});
		const titleIcon = titleRow.createSpan({cls: "mc-nlp-icon"});
		setIcon(titleIcon, "calendar-plus");

		const titleInput = titleRow.createEl("input", {
			cls: "mc-nlp-title-input",
			attr: {
				type: "text",
				value: this.eventDetails.title,
				"aria-label": "Event title",
			},
		});
		titleInput.value = this.eventDetails.title;

		// Date row
		const dateRow = popover.createDiv({cls: "mc-nlp-row"});
		const dateIcon = dateRow.createSpan({cls: "mc-nlp-icon"});
		setIcon(dateIcon, "calendar");
		dateRow.createSpan({cls: "mc-nlp-meta", text: this.eventDetails.dateString});

		// Time or All-day row
		const timeRow = popover.createDiv({cls: "mc-nlp-row"});
		const timeIcon = timeRow.createSpan({cls: "mc-nlp-icon"});
		setIcon(timeIcon, "clock");
		timeRow.createSpan({
			cls: "mc-nlp-meta",
			text: this.eventDetails.allDay ? "All day" : this.eventDetails.timeString,
		});

		// Actions row
		const actions = popover.createDiv({cls: "mc-nlp-actions"});

		const syncBtn = actions.createEl("button", {
			cls: "mc-nlp-btn is-primary",
			text: "Sync",
			attr: {type: "button"},
		});
		syncBtn.addEventListener("mousedown", e => e.preventDefault());
		syncBtn.addEventListener("click", e => {
			e.preventDefault();
			e.stopPropagation();
			this.actionCallback(true, titleInput.value.trim() || this.eventDetails.title);
		});

		const ignoreBtn = actions.createEl("button", {
			cls: "mc-nlp-btn",
			text: "Ignore",
			attr: {type: "button"},
		});
		ignoreBtn.addEventListener("mousedown", e => e.preventDefault());
		ignoreBtn.addEventListener("click", e => {
			e.preventDefault();
			e.stopPropagation();
			this.actionCallback(false, titleInput.value.trim() || this.eventDetails.title);
		});

		titleInput.addEventListener("keydown", e => {
			if (e.key === "Enter") {
				e.preventDefault();
				e.stopPropagation();
				this.actionCallback(true, titleInput.value.trim() || this.eventDetails.title);
			}
		});

		return host;
	}
}
