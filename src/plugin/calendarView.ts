import {MarkdownRenderChild} from "obsidian";
import {CalendarViewHTML} from "./calendarViewHTML";
import {CalendarViewData} from "../model/calendarViewData";

export type CalendarDataLoader = () => Promise<CalendarViewData | null>;

export class CalendarView extends MarkdownRenderChild {
	private calendarViewData: CalendarViewData;
	private calendarViewHTML: CalendarViewHTML | null = null;
	private readonly loadData: CalendarDataLoader;
	private readonly dropCallback: (cloudEventUUID: string, updateMap: Map<string, string>) => void;
	private readonly onMount: (view: CalendarView) => void;
	private readonly onUnmount: (view: CalendarView) => void;
	private rootEl: HTMLElement;

	constructor(
		containerEl: HTMLElement,
		initialData: CalendarViewData,
		loadData: CalendarDataLoader,
		dropCallback: (cloudEventUUID: string, updateMap: Map<string, string>) => void,
		onMount: (view: CalendarView) => void,
		onUnmount: (view: CalendarView) => void
	) {
		super(containerEl);
		this.calendarViewData = initialData;
		this.loadData = loadData;
		this.dropCallback = dropCallback;
		this.onMount = onMount;
		this.onUnmount = onUnmount;
		this.rootEl = document.createElement("div");
		this.rootEl.addClass("magicCalendarTableWrapper");
	}

	onload() {
		this.onMount(this);
		this.containerEl.replaceWith(this.rootEl);
		this.containerEl = this.rootEl;
		this.renderCurrentData();
		this.registerDomEvent(this.rootEl, "dragover", event => {
			this.calendarViewHTML?.allowDrop(event);
		});
		this.registerDomEvent(this.rootEl, "drop", event => {
			this.calendarViewHTML?.drop(event);
		});
	}

	onunload() {
		this.onUnmount(this);
	}

	async refresh(): Promise<void> {
		const updatedData = await this.loadData();
		if (!updatedData) return;
		this.calendarViewData = updatedData;
		this.renderCurrentData();
	}

	private renderCurrentData(): void {
		this.rootEl.empty();
		this.calendarViewHTML = new CalendarViewHTML(this.rootEl, this.calendarViewData, this.dropCallback);
	}
}
