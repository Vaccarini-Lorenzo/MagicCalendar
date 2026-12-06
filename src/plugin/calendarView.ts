import {MarkdownRenderChild, setIcon} from "obsidian";
import {CalendarViewMode, CalendarViewQuery} from "../model/calendarViewQuery";
import {buildCalendarSchedule} from "../model/calendarSchedule";
import {CloudEvent} from "../model/events/cloudEvent";
import {renderAgendaView} from "./views/agendaViewRenderer";
import {EventRescheduleCallback, renderVerticalView} from "./views/verticalViewRenderer";
import {renderTimelineView} from "./views/timelineViewRenderer";

export interface CalendarViewLoadResult {
	connected: boolean;
	events: CloudEvent[];
	error?: string;
}

export type CalendarEventsLoader = () => Promise<CalendarViewLoadResult>;

const VIEW_MODES: ReadonlyArray<{mode: CalendarViewMode; label: string}> = [
	{mode: "agenda", label: "Agenda"},
	{mode: "vertical", label: "Vertical"},
	{mode: "timeline", label: "Timeline"},
];

export class CalendarView extends MarkdownRenderChild {
	private readonly query: CalendarViewQuery;
	private activeMode: CalendarViewMode;
	private readonly loadEvents: CalendarEventsLoader;
	private readonly onReschedule: EventRescheduleCallback;
	private readonly onMount: (view: CalendarView) => void;
	private readonly onUnmount: (view: CalendarView) => void;
	private readonly replaceContainer: boolean;
	private rootEl: HTMLElement;
	private lastResult: CalendarViewLoadResult | null = null;
	private loading = false;

	constructor(
		containerEl: HTMLElement,
		query: CalendarViewQuery,
		loadEvents: CalendarEventsLoader,
		onReschedule: EventRescheduleCallback,
		onMount: (view: CalendarView) => void,
		onUnmount: (view: CalendarView) => void,
		replaceContainer = false
	) {
		super(containerEl);
		this.query = query;
		this.activeMode = query.view;
		this.loadEvents = loadEvents;
		this.onReschedule = onReschedule;
		this.onMount = onMount;
		this.onUnmount = onUnmount;
		this.replaceContainer = replaceContainer;
		this.rootEl = document.createElement("div");
		this.rootEl.addClass("mc-calendar-view");
	}

	onload() {
		this.onMount(this);
		if (this.replaceContainer) {
			this.containerEl.replaceWith(this.rootEl);
			this.containerEl = this.rootEl;
		} else {
			this.containerEl.empty();
			this.containerEl.appendChild(this.rootEl);
		}
		void this.refresh();
	}

	onunload() {
		this.onUnmount(this);
	}

	async refresh(): Promise<void> {
		this.loading = true;
		if (!this.lastResult) {
			this.render();
		}
		try {
			this.lastResult = await this.loadEvents();
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err);
			this.lastResult = {connected: true, events: [], error: msg};
		} finally {
			this.loading = false;
			this.render();
		}
	}

	private render(): void {
		this.rootEl.empty();
		this.rootEl.dataset.viewMode = this.activeMode;

		this.renderToolbar();

		const content = this.rootEl.createDiv({cls: "mc-calendar-body"});

		if (!this.lastResult && this.loading) {
			content.createDiv({cls: "mc-status-notice", text: "Loading calendar events..."});
			return;
		}

		if (!this.lastResult) return;

		if (!this.lastResult.connected) {
			content.createDiv({
				cls: "mc-status-notice",
				text: "No calendar provider connected. Open MagicCalendar status to connect iCloud, Google, or CalDAV.",
			});
			return;
		}

		if (this.lastResult.error) {
			content.createDiv({
				cls: "mc-status-notice is-error",
				text: `Could not load calendar events: ${this.lastResult.error}`,
			});
			return;
		}

		const schedule = buildCalendarSchedule(this.query, this.lastResult.events);

		if (this.activeMode === "agenda") {
			renderAgendaView(content, schedule, this.query);
		} else if (this.activeMode === "vertical") {
			renderVerticalView(content, schedule, this.handleReschedule);
		} else {
			renderTimelineView(content, schedule, this.handleReschedule);
		}
	}

	private renderToolbar(): void {
		const toolbar = this.rootEl.createDiv({cls: "mc-toolbar"});

		const rangeLabel = this.formatRangeTitle(this.query.from, this.query.to);
		toolbar.createDiv({cls: "mc-toolbar-title", text: rangeLabel});

		const controls = toolbar.createDiv({cls: "mc-toolbar-controls"});

		const switcher = controls.createDiv({cls: "mc-view-switcher"});
		for (const item of VIEW_MODES) {
			const btn = switcher.createEl("button", {
				cls: "mc-view-btn",
				text: item.label,
				attr: {type: "button"},
			});
			btn.dataset.mode = item.mode;
			if (item.mode === this.activeMode) btn.addClass("is-active");
			btn.addEventListener("click", () => {
				if (this.activeMode === item.mode) return;
				this.activeMode = item.mode;
				this.render();
			});
		}

		const refreshBtn = controls.createEl("button", {
			cls: "mc-refresh-btn clickable-icon",
			attr: {type: "button", "aria-label": "Refresh calendar"},
		});
		setIcon(refreshBtn, "refresh-cw");
		refreshBtn.addEventListener("click", () => {
			void this.refresh();
		});
	}

	private formatRangeTitle(from: Date, to: Date): string {
		const fmt = (d: Date) =>
			d.toLocaleDateString(undefined, {month: "short", day: "numeric", year: "numeric"});
		const sameDay =
			from.getFullYear() === to.getFullYear() &&
			from.getMonth() === to.getMonth() &&
			from.getDate() === to.getDate();
		return sameDay ? fmt(from) : `${fmt(from)} – ${fmt(to)}`;
	}

	private handleReschedule: EventRescheduleCallback = (uuid, newStart, newEnd) => {
		this.onReschedule(uuid, newStart, newEnd);
	};
}
