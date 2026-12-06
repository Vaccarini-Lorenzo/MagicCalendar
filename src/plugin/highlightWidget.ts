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
		const target = event.target as HTMLElement | null;
		return Boolean(target?.closest(".mc-nlp-popover"));
	}

	toDOM(_view: EditorView): HTMLElement {
		const host = document.createElement("span");
		host.addClass("mc-nlp-widget");
		host.dataset.eventUuid = this.eventDetails.uuid;

		const anchor = host.createSpan({cls: "mc-nlp-anchor", text: this.anchorText});
		anchor.setAttr("tabindex", "0");
		anchor.setAttr("title", `${this.eventDetails.title} · ${this.eventDetails.dateString}`);

		const popover = host.createDiv({cls: "mc-nlp-popover"});
		popover.setAttr("role", "dialog");
		popover.setAttr("aria-label", "Detected calendar event");

		const positionPopover = () => {
			const rect = anchor.getBoundingClientRect();
			const spaceBelow = window.innerHeight - rect.bottom;
			popover.toggleClass("is-above", spaceBelow < 160 && rect.top > 160);
			popover.toggleClass("is-align-right", window.innerWidth - rect.left < 280);
		};
		host.addEventListener("mouseenter", positionPopover);
		host.addEventListener("focusin", positionPopover);

		// Editable event title (primary visual focus)
		const titleInput = popover.createEl("input", {
			cls: "mc-nlp-title-input",
			attr: {
				type: "text",
				value: this.eventDetails.title,
				"aria-label": "Event title",
			},
		});
		titleInput.value = this.eventDetails.title;

		// Single compact schedule row: date + time / all-day
		const metaStrip = popover.createDiv({cls: "mc-nlp-meta-strip"});

		const dateChip = metaStrip.createSpan({cls: "mc-nlp-meta-item"});
		const dateIcon = dateChip.createSpan({cls: "mc-nlp-icon", attr: {"aria-hidden": "true"}});
		setIcon(dateIcon, "calendar");
		dateChip.createSpan({cls: "mc-nlp-meta", text: this.eventDetails.dateString});

		const timeChip = metaStrip.createSpan({cls: "mc-nlp-meta-item"});
		const timeIcon = timeChip.createSpan({cls: "mc-nlp-icon", attr: {"aria-hidden": "true"}});
		setIcon(timeIcon, "clock");
		timeChip.createSpan({
			cls: "mc-nlp-meta",
			text: this.eventDetails.allDay ? "All day" : this.eventDetails.timeString,
		});

		// Actions row
		const actions = popover.createDiv({cls: "mc-nlp-actions"});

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

		const syncBtn = actions.createEl("button", {
			cls: "mc-nlp-btn is-primary",
			attr: {type: "button"},
		});
		const syncIcon = syncBtn.createSpan({cls: "mc-nlp-btn-icon", attr: {"aria-hidden": "true"}});
		setIcon(syncIcon, "check");
		syncBtn.createSpan({text: "Sync"});
		syncBtn.addEventListener("mousedown", e => e.preventDefault());
		syncBtn.addEventListener("click", e => {
			e.preventDefault();
			e.stopPropagation();
			this.actionCallback(true, titleInput.value.trim() || this.eventDetails.title);
		});

		titleInput.addEventListener("keydown", e => {
			if (e.key === "Enter") {
				e.preventDefault();
				e.stopPropagation();
				this.actionCallback(true, titleInput.value.trim() || this.eventDetails.title);
			} else if (e.key === "Escape") {
				e.preventDefault();
				titleInput.blur();
			}
		});

		return host;
	}
}
