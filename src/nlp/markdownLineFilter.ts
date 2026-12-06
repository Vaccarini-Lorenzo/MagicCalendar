export interface LineContext {
	skip: boolean;
	isOpenTask: boolean;
	isCompletedTask: boolean;
	/** Cleaned text (Markdown syntax normalized to spaces of equal length or tracked offsets) */
	cleanText: string;
	/** Character index where the meaningful body begins in the raw line */
	contentOffset: number;
}

const METADATA_LINE_RE =
	/^\s*(?:created|updated|modified|date|timestamp|published|authored|logged|edited|last\s+modified|last\s+updated|start\s+date|due\s+date)\s*[:=]\s*/i;

const COMPLETED_TASK_RE = /^\s*[-*+]\s+\[[xX]\]\s+/;
const OPEN_TASK_RE = /^\s*[-*+]\s+\[\s\]\s+/;
const LIST_OR_QUOTE_PREFIX_RE = /^\s*(?:(?:>\s*)+|(?:[-*+]|\d+[.)])\s+|#{1,6}\s+)/;

/**
 * Returns a Set of 0-based line numbers that lie inside YAML frontmatter or fenced code blocks.
 */
export function findIgnoredDocumentLines(lines: readonly string[]): Set<number> {
	const ignored = new Set<number>();
	let inFrontmatter = false;
	let fenceChar: "`" | "~" | null = null;
	let fenceLength = 0;

	for (let i = 0; i < lines.length; i++) {
		const trimmed = lines[i].trim();

		// Frontmatter only starts on line 0 with ---
		if (i === 0 && trimmed === "---") {
			inFrontmatter = true;
			ignored.add(i);
			continue;
		}
		if (inFrontmatter) {
			ignored.add(i);
			if (trimmed === "---" || trimmed === "...") {
				inFrontmatter = false;
			}
			continue;
		}

		// Fenced code blocks (``` or ~~~, including ```magic-calendar)
		const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);
		if (fenceMatch) {
			const marker = fenceMatch[1];
			const char = marker[0] as "`" | "~";
			if (!fenceChar) {
				fenceChar = char;
				fenceLength = marker.length;
				ignored.add(i);
				continue;
			}
			if (char === fenceChar && marker.length >= fenceLength && trimmed === char.repeat(marker.length)) {
				ignored.add(i);
				fenceChar = null;
				fenceLength = 0;
				continue;
			}
		}

		if (fenceChar) {
			ignored.add(i);
		}
	}

	return ignored;
}

/**
 * Masks inline code spans, URLs, and HTML tags with spaces of identical length so
 * character indices into the original line remain exact while dates inside them are ignored.
 */
export function maskIgnoredInlineSpans(line: string): string {
	let result = line;

	// Mask HTML comments (<!-- ... -->)
	result = result.replace(/<!--[\s\S]*?-->/g, match => " ".repeat(match.length));

	// Mask Obsidian comments (%% ... %%)
	result = result.replace(/%%[\s\S]*?%%/g, match => " ".repeat(match.length));

	// Mask inline code spans (`...`)
	result = result.replace(/`[^`]+`/g, match => " ".repeat(match.length));

	// Mask Markdown links whose label is solely a date/link reference or mask URL targets
	result = result.replace(/(\[)([^\]]*)(\]\()([^)]+)(\))/g, (_m, openB, label, mid, url, closeP) => {
		const isDateOnlyLabel = /^\s*\d{4}[/-]\d{1,2}[/-]\d{1,2}\s*$/.test(label);
		const maskedLabel = isDateOnlyLabel ? " ".repeat(label.length) : label;
		return `${openB}${maskedLabel}${mid}${" ".repeat(url.length)}${closeP}`;
	});

	// Mask bare URLs (http://, https://, mailto:)
	result = result.replace(/\b(?:https?:\/\/|mailto:)[^\s<>)]+/gi, match => " ".repeat(match.length));

	// Mask HTML tags (<...>)
	result = result.replace(/<\/?[a-zA-Z][^>]*>/g, match => " ".repeat(match.length));

	return result;
}

/**
 * Strips Obsidian/Markdown formatting tokens from an extracted title without losing readable words.
 */
export function stripMarkdownFormatting(text: string): string {
	return text
		// Markdown links: [label](url) -> label
		.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
		// Wiki links with alias: [[target|alias]] -> alias
		.replace(/\[\[[^\]|]+\|([^\]]+)\]\]/g, "$1")
		// Plain wiki links: [[target]] -> target
		.replace(/\[\[([^\]]+)\]\]/g, "$1")
		// Bold / italic / strikethrough / highlight markers
		.replace(/(\*\*|__|~~|==)/g, "")
		.replace(/(^|\s)[*_]([^*_]+)[*_](?=\s|[.,!?;:]|$)/g, "$1$2")
		.replace(/\s+/g, " ")
		.trim();
}

export function analyzeMarkdownLine(
	rawLine: string,
	bannedPatterns: readonly string[] = []
): LineContext {
	const trimmed = rawLine.trim();
	if (!trimmed) {
		return {skip: true, isOpenTask: false, isCompletedTask: false, cleanText: "", contentOffset: 0};
	}

	// Skip user-configured banned patterns
	if (bannedPatterns.some(pattern => pattern.length > 0 && rawLine.includes(pattern))) {
		return {skip: true, isOpenTask: false, isCompletedTask: false, cleanText: "", contentOffset: 0};
	}

	// Skip completed Obsidian tasks (- [x] / - [X])
	if (COMPLETED_TASK_RE.test(rawLine)) {
		return {skip: true, isOpenTask: false, isCompletedTask: true, cleanText: "", contentOffset: 0};
	}

	// Skip standalone metadata lines (Created: 2026-05-14, Last modified: ...)
	if (METADATA_LINE_RE.test(rawLine)) {
		return {skip: true, isOpenTask: false, isCompletedTask: false, cleanText: "", contentOffset: 0};
	}

	// Skip standalone Markdown tables & horizontal rules
	if (/^\s*\|.*\|\s*$/.test(rawLine) || /^\s*[-*_]{3,}\s*$/.test(rawLine)) {
		return {skip: true, isOpenTask: false, isCompletedTask: false, cleanText: "", contentOffset: 0};
	}

	let contentOffset = 0;
	let isOpenTask = false;

	const openTaskMatch = rawLine.match(OPEN_TASK_RE);
	if (openTaskMatch) {
		isOpenTask = true;
		contentOffset = openTaskMatch[0].length;
	} else {
		const prefixMatch = rawLine.match(LIST_OR_QUOTE_PREFIX_RE);
		if (prefixMatch) {
			contentOffset = prefixMatch[0].length;
		}
	}

	const masked = maskIgnoredInlineSpans(rawLine);
	const cleanText = masked.slice(contentOffset);
	if (!cleanText.trim()) {
		return {skip: true, isOpenTask, isCompletedTask: false, cleanText: "", contentOffset};
	}

	return {
		skip: false,
		isOpenTask,
		isCompletedTask: false,
		cleanText,
		contentOffset,
	};
}
