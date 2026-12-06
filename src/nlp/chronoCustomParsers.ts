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
const ORDINAL_WORDS_PATTERN = Object.keys(ORDINAL_WORD_MAP)
	.sort((a, b) => b.length - a.length)
	.join("|");

const MONTH_THE_ORDINAL_RE = new RegExp(
	`\\b(${MONTH_PATTERN})\\s+the\\s+(?:(\\d{1,2})(?:st|nd|rd|th)|(${ORDINAL_WORDS_PATTERN}))(?:\\s*,?\\s*(\\d{4}))?\\b`,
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

	// 2. "half past 3", "quarter past 10", "quarter to 5 pm"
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

	// 3. Refiner: merge "between <timeA> and <timeB>" into a single start..end time range
	chrono.refiners.push({
		refine: (context, results: ParsingResult[]) => {
			if (results.length < 2) return results;
			const merged: ParsingResult[] = [];

			for (let i = 0; i < results.length; i++) {
				const curr = results[i];
				const next = results[i + 1];
				if (
					next &&
					!curr.end &&
					!next.end &&
					curr.start.isCertain("hour") &&
					next.start.isCertain("hour")
				) {
					const betweenSlice = context.text.slice(curr.index + curr.text.length, next.index);
					const prefixSlice = context.text.slice(0, curr.index);
					if (/^\s+and\s+$/i.test(betweenSlice) && /\bbetween\s+$/i.test(prefixSlice)) {
						const startIdx = curr.index - prefixSlice.match(/\bbetween\s+$/i)![0].length;
						const endIdx = next.index + next.text.length;
						const combined = context.createParsingResult(
							startIdx,
							context.text.slice(startIdx, endIdx),
							curr.start.clone(),
							next.start.clone()
						);
						merged.push(combined);
						i++; // skip consumed next
						continue;
					}
				}
				merged.push(curr);
			}
			return merged;
		},
	});

	return chrono;
}
