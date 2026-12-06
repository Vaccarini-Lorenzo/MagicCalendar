import {setIcon} from "obsidian";
import {CalendarProvider, getProviderLabel} from "../model/cloudCalendar/calendarProvider";
import {Media, ProviderIconId} from "../misc/media";

interface ProviderOption {
	provider: CalendarProvider;
	iconId: ProviderIconId;
	label: string;
	hint: string;
}

const PROVIDERS: readonly ProviderOption[] = [
	{
		provider: CalendarProvider.APPLE,
		iconId: "apple",
		label: "iCloud",
		hint: "App-Specific Password",
	},
	{
		provider: CalendarProvider.GOOGLE,
		iconId: "google",
		label: "Google",
		hint: "OAuth 2.0 client",
	},
	{
		provider: CalendarProvider.CALDAV,
		iconId: "caldav",
		label: "CalDAV",
		hint: "Fastmail, Nextcloud, Radicale",
	},
];

export interface ModalFieldOptions {
	id: string;
	label: string;
	type?: "text" | "password" | "url" | "email";
	placeholder?: string;
	value?: string;
	autocomplete?: string;
	onInput: (val: string) => void;
}

export function createModalHeader(
	contentEl: HTMLElement,
	titleText: string,
	onBack?: () => void
): HTMLElement {
	contentEl.empty();
	contentEl.addClass("mc-modal-shell");

	const header = contentEl.createDiv({cls: "mc-modal-header"});
	if (onBack) {
		const backBtn = header.createEl("button", {
			cls: "mc-modal-back-btn clickable-icon",
			attr: {type: "button", "aria-label": "Back", title: "Back"},
		});
		setIcon(backBtn, "arrow-left");
		backBtn.addEventListener("click", onBack);
	}

	header.createEl("h1", {cls: "mc-modal-title", text: titleText});
	return contentEl.createDiv({cls: "mc-modal-body"});
}

export function createModalHint(
	parent: HTMLElement,
	prefix: string,
	linkText: string,
	href: string
): void {
	const hint = parent.createDiv({cls: "mc-modal-hint"});
	hint.appendText(prefix);
	hint.createEl("a", {
		cls: "mc-modal-link",
		text: linkText,
		attr: {href, target: "_blank", rel: "noopener noreferrer"},
	});
}

export function createModalField(parent: HTMLElement, opts: ModalFieldOptions): HTMLInputElement {
	const field = parent.createDiv({cls: "mc-field"});
	field.createEl("label", {cls: "mc-field-label", text: opts.label, attr: {for: opts.id}});
	const input = field.createEl("input", {
		cls: "mc-field-input",
		attr: {
			id: opts.id,
			type: opts.type ?? "text",
			placeholder: opts.placeholder ?? "",
			autocomplete: opts.autocomplete ?? "off",
		},
	});
	input.value = opts.value ?? "";
	input.addEventListener("input", () => opts.onInput(input.value));
	return input;
}

export function renderProviderList(
	body: HTMLElement,
	onSelect: (provider: CalendarProvider) => void
): void {
	const list = body.createDiv({cls: "mc-provider-list"});
	for (const item of PROVIDERS) {
		const row = list.createEl("button", {
			cls: "mc-provider-row",
			attr: {type: "button", title: item.label},
		});
		row.dataset.provider = item.iconId;

		const iconWrap = row.createSpan({cls: "mc-provider-icon", attr: {"aria-hidden": "true"}});
		Media.renderProviderIcon(iconWrap, item.iconId);

		const copy = row.createSpan({cls: "mc-provider-copy"});
		copy.createSpan({cls: "mc-provider-label", text: item.label});
		copy.createSpan({cls: "mc-provider-hint", text: item.hint});

		const chevron = row.createSpan({cls: "mc-provider-chevron", attr: {"aria-hidden": "true"}});
		setIcon(chevron, "chevron-right");

		row.addEventListener("click", () => onSelect(item.provider));
	}

	const footer = body.createDiv({cls: "mc-modal-footnote"});
	const lockIcon = footer.createSpan({cls: "mc-modal-footnote-icon", attr: {"aria-hidden": "true"}});
	setIcon(lockIcon, "lock");
	footer.createSpan({text: "Stored locally in Obsidian SecretStorage"});
}

export function renderConnectedLedger(
	body: HTMLElement,
	provider: CalendarProvider,
	onDisconnect: () => void
): void {
	const ledger = body.createDiv({cls: "mc-status-ledger"});

	const statusRow = ledger.createDiv({cls: "mc-status-ledger-row"});
	statusRow.createSpan({cls: "mc-status-ledger-key", text: "Status"});
	const badge = statusRow.createSpan({cls: "mc-status-pill is-connected"});
	badge.createSpan({cls: "mc-status-dot", attr: {"aria-hidden": "true"}});
	badge.createSpan({text: "Connected"});

	const providerRow = ledger.createDiv({cls: "mc-status-ledger-row"});
	providerRow.createSpan({cls: "mc-status-ledger-key", text: "Provider"});
	providerRow.createSpan({cls: "mc-status-ledger-val", text: getProviderLabel(provider)});

	const actions = body.createDiv({cls: "mc-modal-actions"});
	const disconnectBtn = actions.createEl("button", {
		cls: "mc-btn mc-btn-danger",
		text: "Disconnect",
		attr: {type: "button"},
	});
	disconnectBtn.addEventListener("click", onDisconnect);
}

export function renderModalError(body: HTMLElement, message: string, onRetry: () => void): void {
	const notice = body.createDiv({cls: "mc-modal-alert is-error"});
	const iconEl = notice.createSpan({cls: "mc-modal-alert-icon", attr: {"aria-hidden": "true"}});
	setIcon(iconEl, "alert-circle");
	notice.createEl("p", {cls: "mc-modal-alert-msg", text: message});

	const actions = body.createDiv({cls: "mc-modal-actions"});
	const retryBtn = actions.createEl("button", {
		cls: "mc-btn mc-btn-primary",
		text: "Try again",
		attr: {type: "button"},
	});
	retryBtn.addEventListener("click", onRetry);
}
