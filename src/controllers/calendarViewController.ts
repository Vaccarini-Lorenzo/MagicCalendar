import {MarkdownPostProcessorContext} from "obsidian";
import eventController from "./eventController";
import cacheController from "./cacheController";
import {DateRange} from "../model/dateRange";
import {CalendarView, CalendarViewLoadResult} from "../plugin/calendarView";
import {CloudEvent} from "../model/events/cloudEvent";
import {
	CalendarViewMode,
	CalendarViewQuery,
	parseLegacyInlineSyntax,
	parseMagicCalendarBlock,
} from "../model/calendarViewQuery";
import {logger} from "../misc/logger";

class CalendarViewController {
	cloudEventUUIDMap: Map<string, CloudEvent> = new Map<string, CloudEvent>();
	private readonly activeViews: Set<CalendarView> = new Set<CalendarView>();
	private defaultView: CalendarViewMode = "agenda";

	setDefaultView(mode: CalendarViewMode): void {
		this.defaultView = mode;
	}

	/**
	 * Fenced code block processor:
	 * ```magic-calendar
	 * from: today
	 * to: +6d
	 * view: agenda | vertical | timeline
	 * hours: 8-20
	 * ```
	 */
	processMagicCalendarCodeBlock = (
		source: string,
		el: HTMLElement,
		context: MarkdownPostProcessorContext
	): void => {
		const parsed = parseMagicCalendarBlock(source, this.defaultView);
		if (parsed.error || !parsed.query) {
			this.renderSyntaxError(el, parsed.error ?? "Invalid magic-calendar block.");
			return;
		}
		this.mountView(el, parsed.query, context, false);
	};

	/**
	 * Backward-compatible inline code processor:
	 * `<magic> from:2026/05/12 to:2026/05/18`
	 * Also supports optional `view:agenda|vertical|timeline` and `hours:8-20`.
	 */
	getMarkdownPostProcessor = (element: HTMLElement, context: MarkdownPostProcessorContext): void => {
		const codeElements = element.querySelectorAll("code");
		if (codeElements.length === 0) return;

		codeElements.forEach(codeEl => {
			// Skip fenced code blocks handled by registerMarkdownCodeBlockProcessor
			if (codeEl.parentElement?.tagName === "PRE") return;
			const parsed = parseLegacyInlineSyntax(codeEl.textContent ?? "", this.defaultView);
			if (!parsed) return;

			if (parsed.error || !parsed.query) {
				const errBox = document.createElement("div");
				this.renderSyntaxError(errBox, parsed.error ?? "Invalid <magic> syntax.");
				codeEl.replaceWith(errBox);
				return;
			}
			this.mountView(codeEl, parsed.query, context, true);
		});
	};

	async postProcessorUpdate(): Promise<void> {
		logger.debug(`Refreshing ${this.activeViews.size} mounted calendar view(s)`);
		const refreshTasks = Array.from(this.activeViews).map(view =>
			view.refresh().catch(err => logger.error("Failed refreshing calendar view", err))
		);
		await Promise.all(refreshTasks);
	}

	clearActiveViews(): void {
		this.activeViews.clear();
	}

	private mountView(
		containerEl: HTMLElement,
		query: CalendarViewQuery,
		context: MarkdownPostProcessorContext,
		replaceContainer: boolean
	): void {
		const view = new CalendarView(
			containerEl,
			query,
			() => this.loadEventsForQuery(query),
			this.handleReschedule,
			mounted => this.activeViews.add(mounted),
			unmounted => this.activeViews.delete(unmounted),
			replaceContainer
		);
		context.addChild(view);
	}

	private async loadEventsForQuery(query: CalendarViewQuery): Promise<CalendarViewLoadResult> {
		if (!eventController.hasCloudController()) {
			return {connected: false, events: []};
		}
		const dateRange = new DateRange(query.from, query.to);
		const events = await eventController.getEventsFromRange(dateRange);
		events.forEach(ev => this.cloudEventUUIDMap.set(ev.cloudEventUUID, ev));
		return {connected: true, events};
	}

	private handleReschedule = (cloudEventUUID: string, newStart: Date, newEnd: Date): void => {
		const cloudEvent = this.cloudEventUUIDMap.get(cloudEventUUID);
		if (!cloudEvent) {
			logger.warn(`Dropped event '${cloudEventUUID}' not found in map`);
			return;
		}
		const updateMap = new Map<string, string>();
		updateMap.set("cloudEventStartDate", newStart.toISOString());
		updateMap.set("cloudEventEndDate", newEnd.toISOString());
		void eventController.updateCloudEvent(cloudEvent, updateMap).then(ok => {
			if (ok) {
				cacheController.invalidate();
				void this.postProcessorUpdate();
			}
		});
	};

	private renderSyntaxError(container: HTMLElement, message: string): void {
		container.empty();
		container.addClass("mc-calendar-view");
		container.createDiv({
			cls: "mc-status-notice is-error",
			text: `MagicCalendar syntax error: ${message}`,
		});
	}
}

const calendarViewController = new CalendarViewController();
export default calendarViewController;
