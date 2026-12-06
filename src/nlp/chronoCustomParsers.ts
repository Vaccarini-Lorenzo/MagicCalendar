import {Chrono, ParsingComponents, ParsingResult, casual} from "chrono-node";

const MONTH_MAP: Record<string, number> = {
	jan: 1, january: 1,
	feb: 2, february: 2,
	mar: 3, march: 3,
	apr: 4, april: 4,
	may: 5,
	jun: 6, june: 6,
	jul: 7, july: 7,
	aug: 8, august: 8,
	sep: 9, sept: 9, september: 9,
	oct: 10, october: 10,
	nov: 11, november: 11,
	dec: 12, december: 12,
};

const WEEKDAY_MAP: Record<string, number> = {
	sun: 0, sunday: 0,
	mon: 1, monday: 1,
	tue: 2, tues: 2, tuesday: 2,
	wed: 3, wednesday: 3,
	thu: 4, thur: 4, thurs: 4, thursday: 4,
	fri: 5, friday: 5,
	sat: 6, saturday: 6,
};

const ORDINAL_WORD_MAP: Record<string, number> = {
	first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7,
	eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12, thirteenth: 13,
	fourteenth: 14, fifteenth: 15, sixteenth: 16, seventeenth: 17, eighteenth: 18,
	nineteenth: 19, twentieth: 20, "twenty-first": 21, "twenty first": 21,
	"twenty-second": 22, "twenty second": 22, "twenty-third": 23, "twenty third": 23,
	"twenty-fourth": 24, "twenty fourth": 24, "twenty-fifth": 25, "twenty fifth": 25,
	"twenty-sixth": 26, "twenty sixth": 26, "twenty-seventh": 27, "twenty seventh": 27,
	"twenty-eighth": 28, "twenty eighth": 28, "twenty-ninth": 29, "twenty ninth": 29,
	thirtieth: 30, "thirty-first": 31, "thirty first": 31,
};

const MONTH_PATTERN = Object.keys(MONTH_MAP).join("|");
const WEEKDAY_PATTERN = Object.keys(WEEKDAY_MAP).join("|");
const ORDINAL_WORDS_PATTERN = Object.keys(ORDINAL_WORD_MAP)
	.sort((a, b) => b.length - a.length)
	.join("|");

const MONTH_THE_ORDINAL_RE = new RegExp(
	`\\b(${MONTH_PATTERN})\\s+the\\s+(?:(\\d{1,2})(?:st|nd|rd|th)|(${ORDINAL_WORDS_PATTERN}))(?:\\s*,?\\s*(\\d{4}))?\\b`,
	"i"
);

const NEXT_WEEK_ON_WEEKDAY_RE = new RegExp(
	`\\bnext\\s+week(?:\\s+on)?\\s+(${WEEKDAY_PATTERN})\\b`,
	"i"
);

const SPOKEN_CLOCK_RE =
	/\b(half\s+past|quarter\s+past|quarter\s+to)\s+(\d{1,2})(?:\s*(am|pm))?\b/i;

function assignForwardYear(
	comp: ParsingComponents,
	refDate: Date,
	month: number,
	day: number,
	explicitYear?: number
): void {
	if (explicitYear !== undefined) {
		comp.assign("year", explicitYear);
		return;
	}
	const candidate = new Date(refDate.getFullYear(), month - 1, day, 23, 59, 59, 999);
	const year = candidate.getTime() < refDate.getTime() ? refDate.getFullYear() + 1 : refDate.getFullYear();
	comp.imply("year", year);
}

/**
 * Computes the calendar date for a weekday in the ISO/Monday-first "next week" relative to refDate.
 */
function resolveWeekdayNextWeek(refDate: Date, targetWeekday: number): Date {
	// Monday = 1 .. Sunday = 7
	const refIso = refDate.getDay() === 0 ? 7 : refDate.getDay();
	const targetIso = targetWeekday === 0 ? 7 : targetWeekday;
	const daysToNextMonday = 8 - refIso;
	const offsetDays = daysToNextMonday + (targetIso - 1);
	return new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate() + offsetDays);
}

export function createEnhancedChrono(): Chrono {
	const chrono = casual.clone();

	// 1. "July the third", "May the 4th", "October the 21st 2027"
	chrono.parsers.push({
		pattern: () => MONTH_THE_ORDINAL_RE,
		extract: (context, match) => {
			const month = MONTH_MAP[match[1].toLowerCase()];
			const day = match[2] ? Number(match[2]) : ORDINAL_WORD_MAP[match[3].toLowerCase()];
			if (!month || !day || day < 1 || day > 31) return null;

			const comp = context.createParsingComponents();
			comp.assign("month", month);
			comp.assign("day", day);
			const explicitYear = match[4] ? Number(match[4]) : undefined;
			assignForwardYear(comp, context.refDate, month, day, explicitYear);
			return comp;
		},
	});

	// 2. "next week on Thursday" / "next week Tuesday" -> Thursday of next week (not +7d from today)
	chrono.parsers.push({
		pattern: () => NEXT_WEEK_ON_WEEKDAY_RE,
		extract: (context, match) => {
			const weekday = WEEKDAY_MAP[match[1].toLowerCase()];
			if (weekday === undefined) return null;
			const resolved = resolveWeekdayNextWeek(context.refDate, weekday);
			const comp = context.createParsingComponents();
			comp.assign("year", resolved.getFullYear());
			comp.assign("month", resolved.getMonth() + 1);
			comp.assign("day", resolved.getDate());
			comp.assign("weekday", weekday);
			return comp;
		},
	});

	// 3. "half past 3", "quarter past 10", "quarter to 5 pm"
	chrono.parsers.push({
		pattern: () => SPOKEN_CLOCK_RE,
		extract: (context, match) => {
			const phrase = match[1].toLowerCase().replace(/\s+/g, " ");
			let hour = Number(match[2]);
			if (hour < 1 || hour > 23) return null;
			const meridiem = match[3]?.toLowerCase();

			let minute = 0;
			if (phrase === "half past") {
				minute = 30;
			} else if (phrase === "quarter past") {
				minute = 15;
			} else if (phrase === "quarter to") {
				minute = 45;
				hour = hour === 1 ? 12 : hour - 1;
			}

			if (meridiem === "pm" && hour < 12) hour += 12;
			else if (meridiem === "am" && hour === 12) hour = 0;

			const comp = context.createParsingComponents();
			comp.assign("hour", hour);
			comp.assign("minute", minute);
			if (meridiem) comp.assign("meridiem", meridiem === "pm" ? 1 : 0);
			return comp;
		},
	});

	// 4. Refiner: merge "between <timeA> and <timeB>" & "in the afternoon/evening/morning" meridiem
	chrono.refiners.push({
		refine: (context, results: ParsingResult[]) => {
			const out: ParsingResult[] = [];

			for (let i = 0; i < results.length; i++) {
				const curr = results[i];
				const next = results[i + 1];

				// 4a. "between 2pm and 3:30pm"
				if (
					next &&
					!curr.end &&
					!next.end &&
					curr.start.isCertain("hour") &&
					next.start.isCertain("hour")
				) {
					const betweenSlice = context.text.slice(curr.index + curr.text.length, next.index);
					const prefixSlice = context.text.slice(0, curr.index);
					const betweenPrefix = prefixSlice.match(/\bbetween\s+$/i);
					if (/^\s+and\s+$/i.test(betweenSlice) && betweenPrefix) {
						const startIdx = curr.index - betweenPrefix[0].length;
						const endIdx = next.index + next.text.length;
						out.push(
							context.createParsingResult(
								startIdx,
								context.text.slice(startIdx, endIdx),
								curr.start.clone(),
								next.start.clone()
							)
						);
						i++;
						continue;
					}
				}

				// 4b. "<time> in the afternoon / evening / morning" (e.g. "tomorrow at 3 o'clock in the afternoon" -> 15:00)
				if (curr.start.isCertain("hour") && !curr.start.isCertain("meridiem")) {
					const afterText = context.text.slice(curr.index + curr.text.length);
					const podMatch = afterText.match(/^\s+in\s+the\s+(morning|afternoon|evening)\b/i);
					if (podMatch) {
						const pod = podMatch[1].toLowerCase();
						const updatedStart = curr.start.clone();
						const hr = updatedStart.get("hour") ?? 0;
						if ((pod === "afternoon" || pod === "evening") && hr >= 1 && hr < 12) {
							updatedStart.assign("hour", hr + 12);
							updatedStart.assign("meridiem", 1);
						} else if (pod === "morning") {
							updatedStart.assign("meridiem", 0);
						}
						const newEndIdx = curr.index + curr.text.length + podMatch[0].length;
						const refined = context.createParsingResult(
							curr.index,
							context.text.slice(curr.index, newEndIdx),
							updatedStart,
							curr.end?.clone()
						);
						out.push(refined);
						// Skip subsequent chrono result if it was just the consumed "afternoon"/"evening"/"morning" token
						if (next && next.index < newEndIdx) {
							i++;
						}
						continue;
					}
				}

				out.push(curr);
			}
			return out;
		},
	});

	return chrono;
}
