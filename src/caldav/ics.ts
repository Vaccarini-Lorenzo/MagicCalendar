import {CloudEvent} from "../model/events/cloudEvent";

function pad2(n: number): string {
	return n < 10 ? `0${n}` : String(n);
}

export function formatIcsUtcDateTime(date: Date): string {
	return (
		`${date.getUTCFullYear()}` +
		`${pad2(date.getUTCMonth() + 1)}` +
		`${pad2(date.getUTCDate())}T` +
		`${pad2(date.getUTCHours())}` +
		`${pad2(date.getUTCMinutes())}` +
		`${pad2(date.getUTCSeconds())}Z`
	);
}

export function escapeIcsText(value: string): string {
	return value
		.replace(/\\/g, "\\\\")
		.replace(/;/g, "\\;")
		.replace(/,/g, "\\,")
		.replace(/\r?\n/g, "\\n");
}

export function unescapeIcsText(value: string): string {
	return value
		.replace(/\\n/gi, "\n")
		.replace(/\\,/g, ",")
		.replace(/\\;/g, ";")
		.replace(/\\\\/g, "\\");
}

export function unfoldIcsLines(ics: string): string[] {
	const normalized = ics.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
	const rawLines = normalized.split("\n");
	const unfolded: string[] = [];

	for (const line of rawLines) {
		if ((line.startsWith(" ") || line.startsWith("\t")) && unfolded.length > 0) {
			unfolded[unfolded.length - 1] += line.slice(1);
		} else if (line.length > 0) {
			unfolded.push(line);
		}
	}
	return unfolded;
}

export function parseIcsDate(rawValue: string, params: string): {date: Date; allDay: boolean} | null {
	const value = rawValue.trim();
	const isDateOnly = params.toUpperCase().includes("VALUE=DATE") || /^\d{8}$/.test(value);

	if (isDateOnly && /^\d{8}$/.test(value)) {
		const year = Number(value.slice(0, 4));
		const month = Number(value.slice(4, 6)) - 1;
		const day = Number(value.slice(6, 8));
		return {date: new Date(year, month, day, 0, 0, 0, 0), allDay: true};
	}

	const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/.exec(value);
	if (!match) return null;

	const [, y, m, d, hh, mm, ss, isUtc] = match;
	if (isUtc) {
		return {
			date: new Date(Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss))),
			allDay: false,
		};
	}

	return {
		date: new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss)),
		allDay: false,
	};
}

export function parseIcsDurationMs(rawDuration: string): number | null {
	const match = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(
		rawDuration.trim()
	);
	if (!match) return null;

	const sign = match[1] === "-" ? -1 : 1;
	const weeks = Number(match[2] ?? 0);
	const days = Number(match[3] ?? 0);
	const hours = Number(match[4] ?? 0);
	const minutes = Number(match[5] ?? 0);
	const seconds = Number(match[6] ?? 0);

	const totalSeconds = ((((weeks * 7 + days) * 24 + hours) * 60 + minutes) * 60) + seconds;
	return sign * totalSeconds * 1000;
}

export function parseIcsEvents(icsText: string, href?: string, etag?: string): CloudEvent[] {
	const lines = unfoldIcsLines(icsText);
	const events: CloudEvent[] = [];

	let inEvent = false;
	let uid = "";
	let summary = "";
	let dtStart: {date: Date; allDay: boolean} | null = null;
	let dtEnd: {date: Date; allDay: boolean} | null = null;
	let durationMs: number | null = null;

	const reset = () => {
		uid = "";
		summary = "";
		dtStart = null;
		dtEnd = null;
		durationMs = null;
	};

	for (const line of lines) {
		const upper = line.toUpperCase();
		if (upper === "BEGIN:VEVENT") {
			inEvent = true;
			reset();
			continue;
		}
		if (upper === "END:VEVENT") {
			if (inEvent && dtStart) {
				let endDate: Date;
				if (dtEnd) {
					endDate = new Date(dtEnd.date.getTime());
					if (dtStart.allDay && dtEnd.allDay && endDate.getTime() > dtStart.date.getTime()) {
						// iCalendar DTEND for VALUE=DATE is exclusive
						endDate.setDate(endDate.getDate() - 1);
						endDate.setHours(23, 59, 0, 0);
					}
				} else if (durationMs !== null) {
					endDate = new Date(dtStart.date.getTime() + durationMs);
				} else if (dtStart.allDay) {
					endDate = new Date(dtStart.date.getTime());
					endDate.setHours(23, 59, 0, 0);
				} else {
					endDate = new Date(dtStart.date.getTime() + 60 * 60 * 1000);
				}

				const event = new CloudEvent();
				event.cloudEventUUID = uid || `${dtStart.date.toISOString()}-${summary}`;
				event.cloudEventTitle = unescapeIcsText(summary || "(Untitled)");
				event.cloudEventStartDate = dtStart.date;
				event.cloudEventEndDate = endDate;
				event.allDay = dtStart.allDay;
				event.calDavHref = href;
				event.calDavEtag = etag;
				events.push(event);
			}
			inEvent = false;
			reset();
			continue;
		}

		if (!inEvent) continue;

		const colonIndex = line.indexOf(":");
		if (colonIndex <= 0) continue;

		const left = line.slice(0, colonIndex);
		const value = line.slice(colonIndex + 1);
		const semiIndex = left.indexOf(";");
		const propName = (semiIndex >= 0 ? left.slice(0, semiIndex) : left).toUpperCase();
		const params = semiIndex >= 0 ? left.slice(semiIndex + 1) : "";

		switch (propName) {
			case "UID":
				uid = value.trim();
				break;
			case "SUMMARY":
				summary = value;
				break;
			case "DTSTART":
				dtStart = parseIcsDate(value, params);
				break;
			case "DTEND":
				dtEnd = parseIcsDate(value, params);
				break;
			case "DURATION":
				durationMs = parseIcsDurationMs(value);
				break;
		}
	}

	return events;
}

export function buildIcsEvent(event: CloudEvent, now = new Date()): string {
	const uid = event.cloudEventUUID;
	const dtStamp = formatIcsUtcDateTime(now);
	const dtStart = formatIcsUtcDateTime(event.cloudEventStartDate);
	const dtEnd = formatIcsUtcDateTime(event.cloudEventEndDate);
	const summary = escapeIcsText(event.cloudEventTitle || "(Untitled)");

	return [
		"BEGIN:VCALENDAR",
		"VERSION:2.0",
		"PRODID:-//MagicCalendar//Obsidian Plugin//EN",
		"BEGIN:VEVENT",
		`UID:${uid}`,
		`DTSTAMP:${dtStamp}`,
		`DTSTART:${dtStart}`,
		`DTEND:${dtEnd}`,
		`SUMMARY:${summary}`,
		"END:VEVENT",
		"END:VCALENDAR",
		"",
	].join("\r\n");
}
