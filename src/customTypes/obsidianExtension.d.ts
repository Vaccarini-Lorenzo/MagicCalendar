// Extend the existing type definition for MarkdownView
export {};

declare module 'obsidian' {
	interface MarkdownPreviewView {
		renderer: {
			queueRender: () => void; // Typing for queueRender() method
			sections: {
				el: HTMLElement;
				rendered: boolean;
				html: string;
				computed: boolean;
			}[]; // Typing for sections property
			text: string;
		};
	}
}
