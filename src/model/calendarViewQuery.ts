export type CalendarViewMode = "agenda" | "vertical" | "timeline";

export interface CalendarViewQuery {
	from: Date;
	to: Date;
	view: CalendarViewMode;
	startHour?: number;
	endHour?: number;
	showEmptyDays: boolean;
}

export interface CalendarViewParseResult {
	query?: CalendarViewQuery;
	error?: string;
}

const VALID_VIEWS: readonly CalendarViewMode[] = ["agenda", "vertical", "timeline"];

export function parseLocalDateToken(token: string, now: Date = new Date()): Date | null {
	const normalized = token.trim().toLowerCase();
	const baseToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);

	if (normalized === "today") return baseToday;
	if (normalized === "tomorrow") {
		baseToday.setDate(baseToday.getDate() + 1);
		return baseToday;
	}
	if (normalized === "yesterday") {
		baseToday.setDate(baseToday.getDate() - 1);
		return baseToday;
	}

	const relativeMatch = normalized.match(/^([+-]\d+)([dw])$/);
	if (relativeMatch) {
		const amount = Number(relativeMatch[1]);
		const multiplier = relativeMatch[2] === "w" ? 7 : 1;
		baseToday.setDate(baseToday.getDate() + amount * multiplier);
		return baseToday;
	}

	const dateMatch = normalized.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
	if (!dateMatch) return null;

	const year = Number(dateMatch[1]);
	const month = Number(dateMatch[2]);
	const day = Number(dateMatch[3]);
	const parsed = new Date(year, month - 1, day, 0, 0, 0, 0);
	if (parsed.getFullYear() !== year || parsed.getMonth() !== month - 1 || parsed.getDate() !== day) {
		return null;
	}
	return parsed;
}

export function startOfDay(date: Date): Date {
	return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
}

export function endOfDay(date: Date): Date {
	return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999);
}

function parseHoursOption(raw: string): {startHour: number; endHour: number} | null {
	const match = raw.trim().match(/^(\d{1,2})\s*-\s*(\d{1,2})$/);
	if (!match) return null;
	const startHour = Number(match[1]);
	const endHour = Number(match[2]);
	if (startHour < 0 || startHour > 23 || endHour < 1 || endHour > 24 || startHour >= endHour) {
		return null;
	}
	return {startHour, endHour};
}

function normalizeViewMode(raw: string | undefined, fallback: CalendarViewMode): CalendarViewMode | null {
	if (!raw) return fallback;
	const lower = raw.trim().toLowerCase();
	if (lower === "horizontal") return "timeline";
	if (lower === "list") return "agenda";
	if (lower === "grid") return "vertical";
	return (VALID_VIEWS as readonly string[]).includes(lower) ? (lower as CalendarViewMode) : null;
}

function buildQueryFromOptions(
	options: Map<string, string>,
	defaultView: CalendarViewMode,
	now: Date
): CalendarViewParseResult {
	const fromToken = options.get("from") ?? "today";
	const fromParsed = parseLocalDateToken(fromToken, now);
	if (!fromParsed) {
		return {error: `Invalid 'from' date: "${fromToken}". Use YYYY-MM-DD, YYYY/MM/DD, today, or +7d.`};
	}

	const toToken = options.get("to") ?? (options.has("from") ? fromToken : "+6d");
	const toParsed = parseLocalDateToken(toToken, now);
	if (!toParsed) {
		return {error: `Invalid 'to' date: "${toToken}". Use YYYY-MM-DD, YYYY/MM/DD, today, or +7d.`};
	}

	const fromDate = startOfDay(fromParsed);
	const toDate = endOfDay(toParsed);
	if (toDate.getTime() < fromDate.getTime()) {
		return {error: `'to' date (${toToken}) cannot be before 'from' date (${fromToken}).`};
	}

	const view = normalizeViewMode(options.get("view"), defaultView);
	if (!view) {
		return {error: `Invalid 'view' value: "${options.get("view")}". Use agenda, vertical, or timeline.`};
	}

	let startHour: number | undefined;
	let endHour: number | undefined;
	const hoursToken = options.get("hours");
	if (hoursToken && hoursToken.trim().toLowerCase() !== "auto") {
		const parsedHours = parseHoursOption(hoursToken);
		if (!parsedHours) {
			return {error: `Invalid 'hours' range: "${hoursToken}". Use HH-HH (e.g. 8-20) or auto.`};
		}
		startHour = parsedHours.startHour;
		endHour = parsedHours.endHour;
	}

	const emptyDaysRaw = options.get("empty-days") ?? options.get("emptydays");
	const showEmptyDays = emptyDaysRaw ? emptyDaysRaw.toLowerCase() !== "false" : true;

	return {
		query: {
			from: fromDate,
			to: toDate,
			view,
			startHour,
			endHour,
			showEmptyDays,
		},
	};
}

export function parseMagicCalendarBlock(
	source: string,
	defaultView: CalendarViewMode = "agenda",
	now: Date = new Date()
): CalendarViewParseResult {
	const options = new Map<string, string>();
	const lines = source.split(/\r?\n/);

	for (const rawLine of lines) {
		const trimmed = rawLine.trim();
		if (!trimmed || trimmed.startsWith("#")) continue;

		// Support either YAML-like "key: value" lines or space-separated "from:... to:..."
		if (/^[a-zA-Z-]+\s*:/.test(trimmed) && !/\s+[a-zA-Z-]+\s*:/.test(trimmed)) {
			const colonIdx = trimmed.indexOf(":");
			const key = trimmed.slice(0, colonIdx).trim().toLowerCase();
			const value = trimmed.slice(colonIdx + 1).trim();
			if (key && value) options.set(key, value);
			continue;
		}

		const pairRegex = /([a-zA-Z-]+)\s*:\s*([^\s]+)/g;
		let match: RegExpExecArray | null;
		while ((match = pairRegex.exec(trimmed)) !== null) {
			options.set(match[1].toLowerCase(), match[2]);
		}
	}

	return buildQueryFromOptions(options, defaultView, now);
}

export function parseLegacyInlineSyntax(
	text: string,
	defaultView: CalendarViewMode = "agenda",
	now: Date = new Date()
): CalendarViewParseResult | null {
	const trimmed = text.trim();
	if (!trimmed.toLowerCase().startsWith("<magic>")) return null;

	const rest = trimmed.slice(7).trim();
	const options = new Map<string, string>();
	const pairRegex = /([a-zA-Z-]+)\s*:\s*([^\s]+)/g;
	let match: RegExpExecArray | null;
	while ((match = pairRegex.exec(rest)) !== null) {
		options.set(match[1].toLowerCase(), match[2]);
	}

	if (!options.has("from")) {
		return {error: "Missing 'from:' date in <magic> tag. Example: <magic> from:2026/05/12 to:2026/05/18"};
	}

	return buildQueryFromOptions(options, defaultView, now);
}
