import {MarkdownRenderChild, setIcon} from "obsidian";
import {CalendarViewMode, CalendarViewQuery} from "../model/calendarViewQuery";
import {buildCalendarSchedule} from "../model/calendarSchedule";
import {CloudEvent} from "../model/events/cloudEvent";
import {renderAgendaView} from "./views/agendaViewRenderer";
import {
	DEFAULT_VERTICAL_SCALE_INDEX,
	EventRescheduleCallback,
	renderVerticalView,
	VERTICAL_DENSITY_SCALES,
} from "./views/verticalViewRenderer";
import {
	DEFAULT_TIMELINE_SCALE_INDEX,
	renderTimelineView,
	TIMELINE_SLOT_WIDTHS,
} from "./views/timelineViewRenderer";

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
	private verticalScaleIndex = DEFAULT_VERTICAL_SCALE_INDEX;
	private timelineScaleIndex = DEFAULT_TIMELINE_SCALE_INDEX;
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
		this.render();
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
			this.renderSkeleton(content);
			return;
		}

		if (!this.lastResult) return;

		if (!this.lastResult.connected) {
			this.renderStateMessage(
				content,
				"Calendar not connected",
				"Open the MagicCalendar ribbon icon or Settings to link Google Calendar, Apple iCloud, or CalDAV.",
				false
			);
			return;
		}

		if (this.lastResult.error) {
			this.renderStateMessage(
				content,
				"Could not load calendar events",
				this.lastResult.error,
				true
			);
			return;
		}

		const schedule = buildCalendarSchedule(this.query, this.lastResult.events);

		if (this.activeMode === "agenda") {
			renderAgendaView(content, schedule, this.query);
		} else if (this.activeMode === "vertical") {
			renderVerticalView(
				content,
				schedule,
				this.handleReschedule,
				VERTICAL_DENSITY_SCALES[this.verticalScaleIndex]
			);
		} else {
			renderTimelineView(
				content,
				schedule,
				this.handleReschedule,
				TIMELINE_SLOT_WIDTHS[this.timelineScaleIndex]
			);
		}
	}

	private renderToolbar(): void {
		const toolbar = this.rootEl.createDiv({cls: "mc-toolbar"});
		const headingGroup = toolbar.createDiv({cls: "mc-toolbar-heading"});
		headingGroup.createDiv({
			cls: "mc-toolbar-title",
			text: this.formatRangeTitle(this.query.from, this.query.to),
		});

		if (this.lastResult?.connected && !this.lastResult.error) {
			const count = this.lastResult.events.length;
			headingGroup.createSpan({
				cls: "mc-toolbar-count",
				text: count === 1 ? "1 event" : `${count} events`,
			});
		}

		const controls = toolbar.createDiv({cls: "mc-toolbar-controls"});
		if (this.activeMode !== "agenda") this.renderZoomControls(controls);

		const switcher = controls.createDiv({
			cls: "mc-view-switcher",
			attr: {role: "tablist", "aria-label": "Calendar view mode"},
		});

		for (const item of VIEW_MODES) {
			const isActive = item.mode === this.activeMode;
			const btn = switcher.createEl("button", {
				cls: isActive ? "mc-view-btn is-active" : "mc-view-btn",
				text: item.label,
				attr: {type: "button", role: "tab", "aria-selected": String(isActive)},
			});
			btn.dataset.mode = item.mode;
			btn.addEventListener("click", () => {
				if (this.activeMode === item.mode) return;
				this.activeMode = item.mode;
				this.render();
			});
		}

		const refreshBtn = controls.createEl("button", {
			cls: this.loading ? "mc-refresh-btn clickable-icon is-loading" : "mc-refresh-btn clickable-icon",
			attr: {type: "button", "aria-label": "Refresh calendar", title: "Refresh calendar"},
		});
		refreshBtn.disabled = this.loading;
		setIcon(refreshBtn, "refresh-cw");
		refreshBtn.addEventListener("click", () => void this.refresh());
	}

	private renderZoomControls(controls: HTMLElement): void {
		const isVertical = this.activeMode === "vertical";
		const index = isVertical ? this.verticalScaleIndex : this.timelineScaleIndex;
		const maxIndex = (isVertical ? VERTICAL_DENSITY_SCALES.length : TIMELINE_SLOT_WIDTHS.length) - 1;
		const group = controls.createDiv({cls: "mc-zoom-group", attr: {role: "group", "aria-label": "Slot scale"}});

		const addZoomBtn = (zoom: "out" | "in", icon: string, label: string, disabled: boolean, delta: number) => {
			const btn = group.createEl("button", {
				cls: "mc-zoom-btn clickable-icon",
				attr: {type: "button", "aria-label": label, title: label},
			});
			btn.dataset.zoom = zoom;
			btn.disabled = disabled;
			setIcon(btn, icon);
			btn.addEventListener("click", () => {
				if (isVertical) this.verticalScaleIndex = Math.max(0, Math.min(maxIndex, this.verticalScaleIndex + delta));
				else this.timelineScaleIndex = Math.max(0, Math.min(maxIndex, this.timelineScaleIndex + delta));
				this.render();
			});
		};

		addZoomBtn("out", "minus", "Compact slots", index <= 0, -1);
		addZoomBtn("in", "plus", "Expand slots", index >= maxIndex, 1);
	}

	private renderSkeleton(container: HTMLElement): void {
		const skeleton = container.createDiv({
			cls: "mc-skeleton",
			attr: {"aria-label": "Loading calendar events", role: "status"},
		});
		for (let i = 0; i < 3; i++) {
			const row = skeleton.createDiv({cls: "mc-skeleton-row"});
			row.createDiv({cls: "mc-skeleton-date"});
			const bars = row.createDiv({cls: "mc-skeleton-bars"});
			bars.createDiv({cls: "mc-skeleton-bar"});
			if (i !== 1) bars.createDiv({cls: "mc-skeleton-bar is-short"});
		}
	}

	private renderStateMessage(
		container: HTMLElement,
		title: string,
		detail: string,
		isError: boolean
	): void {
		const box = container.createDiv({
			cls: isError ? "mc-status-notice is-error" : "mc-status-notice",
			attr: {role: isError ? "alert" : "status"},
		});
		box.createDiv({cls: "mc-status-title", text: title});
		box.createDiv({cls: "mc-status-detail", text: detail});
	}

	private formatRangeTitle(from: Date, to: Date): string {
		const sameYear = from.getFullYear() === to.getFullYear();
		const sameMonth = sameYear && from.getMonth() === to.getMonth();
		const sameDay = sameMonth && from.getDate() === to.getDate();

		if (sameDay) {
			return from.toLocaleDateString(undefined, {
				weekday: "short",
				month: "short",
				day: "numeric",
				year: "numeric",
			});
		}
		if (sameMonth) {
			const monthYear = from.toLocaleDateString(undefined, {month: "short", year: "numeric"});
			return `${from.getDate()} – ${to.getDate()} ${monthYear}`;
		}
		if (sameYear) {
			const left = from.toLocaleDateString(undefined, {month: "short", day: "numeric"});
			const right = to.toLocaleDateString(undefined, {month: "short", day: "numeric", year: "numeric"});
			return `${left} – ${right}`;
		}
		const full = (d: Date) =>
			d.toLocaleDateString(undefined, {month: "short", day: "numeric", year: "numeric"});
		return `${full(from)} – ${full(to)}`;
	}

	private handleReschedule: EventRescheduleCallback = (uuid, newStart, newEnd) => {
		this.onReschedule(uuid, newStart, newEnd);
	};
}
