export class Sentence {
	filePath: string;
	value: string;
	startDate: Date;
	endDate: Date;
	duration: number;
	eventNoun: string;
	allDay: boolean;
	static pathSeparator = " - ";

	constructor(filePath: string, value: string) {
		this.filePath = filePath;
		this.value = value;
		this.allDay = false;
	}

	injectSemanticFields(startDate: Date, endDate: Date, eventNoun: string, allDay = false): void {
		this.startDate = startDate;
		this.endDate = endDate;
		this.eventNoun = eventNoun;
		this.allDay = allDay;
		this.computeDuration();
	}

	private computeDuration(): void {
		const diffMilli = this.endDate.getTime() - this.startDate.getTime();
		let diffMins = diffMilli / (1000 * 60);
		if (!this.allDay && diffMins <= 0) {
			diffMins = 60;
			this.endDate = new Date(this.startDate.getTime() + 60 * 60 * 1000);
		}
		this.duration = Math.max(0, diffMins);
	}

	toString(): string {
		return this.filePath + Sentence.pathSeparator + this.value;
	}
}
