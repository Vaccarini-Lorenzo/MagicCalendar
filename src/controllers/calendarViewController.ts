import {MarkdownPostProcessorContext} from "obsidian";
import eventController from "./eventController";
import {DateRange} from "../model/dateRange";
import {CalendarView} from "../plugin/calendarView";
import {CloudEvent} from "../model/events/cloudEvent";
import {CalendarViewData} from "../model/calendarViewData";
import {logger} from "../misc/logger";

interface ParsedMagicBlock {
	codeBlock: HTMLElement;
	from: string;
	to: string;
}

class CalendarViewController {
	cloudEventUUIDMap: Map<string, CloudEvent> = new Map<string, CloudEvent>();
	private readonly activeViews: Set<CalendarView> = new Set<CalendarView>();

	getMarkdownPostProcessor = async (element: HTMLElement, context: MarkdownPostProcessorContext) => {
		const codeblocks = element.querySelectorAll("code");
		const codeComponents = this.processCodeBlocks(codeblocks);
		this.removeOldNodes(element);
		if (codeComponents.length == 0) return;

		for (const codeComponent of codeComponents) {
			const calendarViewData = await this.loadViewData(codeComponent.from, codeComponent.to);
			if (!calendarViewData || !codeComponent.codeBlock) continue;

			const calendarView = new CalendarView(
				codeComponent.codeBlock,
				calendarViewData,
				() => this.loadViewData(codeComponent.from, codeComponent.to),
				this.dropCallback,
				view => this.activeViews.add(view),
				view => this.activeViews.delete(view)
			);
			context.addChild(calendarView);
		}
	};

	dropCallback = (cloudEventUUID: string, updateMap: Map<string, string>) => {
		const cloudEvent = this.cloudEventUUIDMap.get(cloudEventUUID);
		if (!cloudEvent) {
			logger.warn(`Dropped event '${cloudEventUUID}' not found in map`);
			return;
		}
		void eventController.updateCloudEvent(cloudEvent, updateMap);
	};

	processCodeBlocks(codeBlocks: NodeListOf<HTMLElement>): ParsedMagicBlock[] {
		const codeComponents: ParsedMagicBlock[] = [];
		if (codeBlocks.length == 0) return codeComponents;

		codeBlocks.forEach(codeBlock => {
			const codeText = codeBlock.innerText.replaceAll(" ", "");
			const isMagicCalendar = codeText.substring(0, 7) == "<magic>";
			if (!isMagicCalendar) return;

			let from = this.matchRegex("from:", codeText);
			if (from == undefined) return;
			from = from.replaceAll("from:", "");

			let to = this.matchRegex("to:", codeText);
			if (to == undefined) to = from;
			else to = to.replaceAll("to:", "");

			codeComponents.push({codeBlock, from, to});
		});

		return codeComponents;
	}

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

	private async loadViewData(from: string, to: string): Promise<CalendarViewData | null> {
		const eventList = await this.getEventList({from, to});
		if (!eventList) return null;
		eventList.forEach(cloudEvent => this.cloudEventUUIDMap.set(cloudEvent.cloudEventUUID, cloudEvent));
		return new CalendarViewData(new DateRange(new Date(from), new Date(to)), eventList);
	}

	private removeOldNodes(element: HTMLElement) {
		const oldNodes = Array.from(element.querySelectorAll("p").values()).filter(
			p => (p as HTMLElement).querySelectorAll("table.magicCalendarTable").length > 0
		) as HTMLElement[];
		oldNodes.forEach(oldNode => oldNode.parentNode?.removeChild(oldNode));
	}

	private matchRegex(prefix: string, text: string): string | undefined {
		const pattern = `${prefix}\\d{4}(\\/|-)\\d{1,2}(\\/|-)\\d{1,2}`;
		const matches = text.replaceAll(" ", "").match(pattern);
		if (matches == null) return undefined;
		return matches.filter(match => match.length > 4).first();
	}

	private async getEventList(codeComponents: {from: string; to: string}): Promise<CloudEvent[]> {
		const dateRange = new DateRange(new Date(codeComponents.from), new Date(codeComponents.to));
		return await eventController.getEventsFromRange(dateRange);
	}
}

const calendarViewController = new CalendarViewController();
export default calendarViewController;
