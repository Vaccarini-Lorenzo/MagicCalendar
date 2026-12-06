import {describe, expect, it} from "vitest";
import {reduceTitleWithGrammar} from "../../src/nlp/titleReducer";

describe("Grammar-driven title reducer (isolated from Chrono)", () => {
	const cases: Array<{input: string; expected: string; suppressed?: string}> = [
		// Contractions & auxiliaries (straight + curly apostrophes)
		{input: "I'll have a business meeting", expected: "Business meeting"},
		{input: "I’ll have a business meeting", expected: "Business meeting"},
		{input: "I will have a business meeting", expected: "Business meeting"},
		{input: "We'll be having a design review with Maria", expected: "Design review with Maria"},
		{input: "I've got a dentist appointment", expected: "Dentist appointment"},
		{input: "I'll have to review PR #142", expected: "Review PR #142"},
		{input: "I should really submit the expense report", expected: "Submit the expense report"},
		{input: "I'd like to grab coffee with Marco", expected: "Grab coffee with Marco"},
		{input: "We're definitely going to have a launch party", expected: "Launch party"},
		{input: "I'm supposed to meet Alex", expected: "Meet Alex"},
		{input: "I've got to finish the migration report", expected: "Finish the migration report"},
		{input: "There's a town hall", expected: "Town hall"},
		{input: "Please don't forget to call Maria", expected: "Call Maria"},
		{input: "Remember to submit tax return", expected: "Submit tax return"},
		{input: "Gotta finish the slides", expected: "Finish the slides"},

		// Meaning-preserving action verbs vs already-booked commitments
		{input: "I'll attend a safety briefing", expected: "Attend a safety briefing"},
		{input: "I'll hold a workshop for new hires", expected: "Hold a workshop for new hires"},
		{input: "I'll book a flight to Rome", expected: "Book a flight to Rome"},
		{input: "I've booked a flight to Rome", expected: "Flight to Rome"},
		{input: "I just scheduled a call with HR", expected: "Call with HR"},
		{input: "Booked a table at Osteria Francescana", expected: "Table at Osteria Francescana"},
		{input: "Cancel the meeting", expected: "Cancel the meeting"},
		{input: "I'll pick up Mom from the airport", expected: "Pick up Mom from the airport"},

		// Subjects, possessives, quoted titles & brand casing
		{input: "Sarah is presenting Q3 results", expected: "Sarah is presenting Q3 results"},
		{input: "My dentist appointment is", expected: "Dentist appointment"},
		{input: "Our quarterly review is", expected: "Quarterly review"},
		{input: "Sarah's birthday party is", expected: "Sarah's birthday party"},
		{input: "I'll watch My Fair Lady", expected: "Watch My Fair Lady"},
		{input: "I'll read 'I, Robot'", expected: "Read 'I, Robot'"},
		{input: "iOS release review", expected: "iOS release review"},
		{input: "eBay seller call", expected: "eBay seller call"},
		{input: "macOS installer demo", expected: "macOS installer demo"},
		{input: "I'll have a gRPC migration sync", expected: "gRPC migration sync"},

		// Suppressions (negation, uncertainty, questions, conditionals, incomplete)
		{input: "I won't attend the meeting", expected: "", suppressed: "negated"},
		{input: "Don't call Maria", expected: "", suppressed: "negated"},
		{input: "I must not call Maria", expected: "", suppressed: "negated"},
		{input: "We have no class", expected: "", suppressed: "negated"},
		{input: "I might have a business meeting", expected: "", suppressed: "uncertain"},
		{input: "Maybe I'll meet Alex", expected: "", suppressed: "uncertain"},
		{input: "Should we meet?", expected: "", suppressed: "question"},
		{input: "If it rains we will stay home", expected: "", suppressed: "conditional"},
		{input: "I'll have a", expected: "", suppressed: "incomplete"},
	];

	it.each(cases)('reduces "$input" -> "$expected"', ({input, expected, suppressed}) => {
		const res = reduceTitleWithGrammar(input, input);
		expect(res.title).toBe(expected);
		expect(res.suppressedReason).toBe(suppressed);
	});

	it("distinguishes contrasting pairs (future action vs already booked; reminder vs negation)", () => {
		const bookAction = reduceTitleWithGrammar("I'll book a flight to Rome", "I'll book a flight to Rome");
		const alreadyBooked = reduceTitleWithGrammar("I've booked a flight to Rome", "I've booked a flight to Rome");
		expect(bookAction.title).toBe("Book a flight to Rome");
		expect(alreadyBooked.title).toBe("Flight to Rome");
		expect(bookAction.title).not.toBe(alreadyBooked.title);

		const reminder = reduceTitleWithGrammar("Don't forget to call Maria", "Don't forget to call Maria");
		const negation = reduceTitleWithGrammar("Don't call Maria", "Don't call Maria");
		expect(reminder.title).toBe("Call Maria");
		expect(reminder.suppressedReason).toBeUndefined();
		expect(negation.suppressedReason).toBe("negated");
	});
});
