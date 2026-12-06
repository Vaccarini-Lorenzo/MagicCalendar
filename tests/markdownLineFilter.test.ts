import {describe, expect, it} from "vitest";
import {
	analyzeMarkdownLine,
	findIgnoredDocumentLines,
	maskIgnoredInlineSpans,
	stripMarkdownFormatting,
} from "../src/nlp/markdownLineFilter";

describe("markdownLineFilter", () => {
	it("identifies YAML frontmatter and fenced code blocks including magic-calendar", () => {
		const lines = [
			"---",
			"title: Note",
			"date: 2026-05-12",
			"---",
			"Team meeting tomorrow at 10:00",
			"```magic-calendar",
			"from: 2026-05-12",
			"to: 2026-05-18",
			"```",
			"Dentist on Friday at 15:00",
			"~~~bash",
			"echo 2026-05-15",
			"~~~",
		];
		const ignored = findIgnoredDocumentLines(lines);
		expect(ignored.has(0)).toBe(true);
		expect(ignored.has(2)).toBe(true);
		expect(ignored.has(3)).toBe(true);
		expect(ignored.has(4)).toBe(false);
		expect(ignored.has(5)).toBe(true);
		expect(ignored.has(6)).toBe(true);
		expect(ignored.has(8)).toBe(true);
		expect(ignored.has(9)).toBe(false);
		expect(ignored.has(11)).toBe(true);
	});

	it("preserves exact string length when masking inline code, URLs, and comments", () => {
		const input = "Check `deploy 2026-05-15` and [Spec](https://ex.com/2026/05/12) <!-- 2026-05-20 --> tomorrow at 10:00";
		const masked = maskIgnoredInlineSpans(input);
		expect(masked.length).toBe(input.length);
		expect(masked).not.toContain("2026-05-15");
		expect(masked).not.toContain("2026/05/12");
		expect(masked).not.toContain("2026-05-20");
		expect(masked).toContain("tomorrow at 10:00");
	});

	it("skips completed tasks, metadata lines, markdown tables, and banned patterns", () => {
		expect(analyzeMarkdownLine("- [x] Meet Sarah tomorrow at 10:00").skip).toBe(true);
		expect(analyzeMarkdownLine("Created: 2026-05-14").skip).toBe(true);
		expect(analyzeMarkdownLine("| 2026-05-14 | Sync | 14:00 |").skip).toBe(true);
		expect(analyzeMarkdownLine("IGNORE_ME meeting tomorrow at 10:00", ["IGNORE_ME"]).skip).toBe(true);

		const openTask = analyzeMarkdownLine("- [ ] Book flight tomorrow at 10:00");
		expect(openTask.skip).toBe(false);
		expect(openTask.isOpenTask).toBe(true);
		expect(openTask.cleanText).toBe("Book flight tomorrow at 10:00");
		expect(openTask.contentOffset).toBe(6);
	});

	it("strips wiki links, bold, and markdown links cleanly from titles", () => {
		expect(stripMarkdownFormatting("Call [[Clients/Acme|Acme]] about **Launch**")).toBe(
			"Call Acme about Launch"
		);
	});
});
