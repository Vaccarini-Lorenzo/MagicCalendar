import {App} from "obsidian";
import {CloudEvent} from "../model/events/cloudEvent";
import * as net from "net";

export class Misc {
	static app: App;
	static dragEvent: any;

	static sleep(ms: number): Promise<void> {
		return new Promise(resolve => {
			setTimeout(resolve, ms);
		});
	}

	static isLowerCase(str: string): boolean {
		return str === str.toLowerCase() && str !== str.toUpperCase();
	}

	static fromSingleToDoubleDigit(num: number): string {
		return num < 10 ? `0${num}` : num.toString();
	}

	static getCurrentFilePath(): string {
		const activeFile = Misc.app.workspace.getActiveFile();
		return activeFile == undefined ? "none" : activeFile.path;
	}

	static sortCloudEventList(events: CloudEvent[]): CloudEvent[] {
		return events.sort((a, b) => a.cloudEventStartDate.getTime() - b.cloudEventEndDate.getTime());
	}

	static generateUUID(): string {
		if (typeof globalThis.crypto?.randomUUID === "function") {
			return globalThis.crypto.randomUUID();
		}
		return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => {
			const r = (Math.random() * 16) | 0;
			const v = c === "x" ? r : (r & 0x3) | 0x8;
			return v.toString(16);
		});
	}

	static generateCellID(dateString: string, i: number): string {
		const millisInHalfHour = 1800000;
		const milliSurplus = millisInHalfHour * i;
		const cellDate = new Date(dateString.replace(/ - \d+/, ""));
		cellDate.setTime(cellDate.getTime() + milliSurplus);
		return cellDate.toISOString();
	}

	static cellIndexFromID(id: string, offset?: number): number {
		const cellDate = new Date(id);
		let minutes = cellDate.getMinutes() + cellDate.getHours() * 60;
		if (offset) minutes += offset * 30;
		return Math.round(minutes / 30);
	}

	static getStartDateFromCellID(id: string): Date {
		return new Date(id);
	}

	static getTimeFromColSpan(dragColSpan: string): number {
		const millisInHalfHour = 1800000;
		return Number(dragColSpan) * millisInHalfHour;
	}

	static async getPortFree(): Promise<number> {
		return new Promise((resolve, reject) => {
			const srv = net.createServer();
			srv.on("error", reject);
			srv.listen(0, "127.0.0.1", () => {
				const address = srv.address() as net.AddressInfo;
				const port = address.port;
				srv.close(() => resolve(port));
			});
		});
	}
}
