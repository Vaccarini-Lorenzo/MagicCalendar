import {App, Modal, setIcon} from "obsidian";
import {CloudStatus} from "../model/cloudCalendar/cloudStatus";
import {CalendarProvider} from "../model/cloudCalendar/calendarProvider";
import {ICLOUD_CALDAV_URL} from "../caldav/calDavClient";
import safeController from "../controllers/safeController";
import {
	createModalField,
	createModalHeader,
	createModalHint,
	renderConnectedLedger,
	renderModalError,
	renderProviderList,
} from "./modalViews";

export interface AuthAttemptResult {
	ok: boolean;
	error?: string;
}

export class StatusModal extends Modal {
	private readonly selectProviderCallback: (calendarProvider: CalendarProvider) => Promise<void>;
	private readonly submitCredentialsCallback: (
		submitObject: Map<string, string> | null
	) => Promise<AuthAttemptResult>;
	cloudStatus: CloudStatus = CloudStatus.NOT_STARTED;
	selectedProvider: CalendarProvider = CalendarProvider.NOT_SELECTED;
	private lastError: string | null = null;
	private modalOpen = false;

	constructor(
		app: App,
		selectProviderCallback: (calendarProvider: CalendarProvider) => Promise<void>,
		submitCredentialsCallback: (submitObject: Map<string, string> | null) => Promise<AuthAttemptResult>
	) {
		super(app);
		this.selectProviderCallback = selectProviderCallback;
		this.submitCredentialsCallback = submitCredentialsCallback;
	}

	onOpen(): void {
		this.modalOpen = true;
		this.modalEl.addClass("mc-status-modal");
		this.render();
	}

	onClose(): void {
		this.modalOpen = false;
		this.contentEl.empty();
	}

	updateModal(cloudStatus: CloudStatus, errorMessage?: string | null): void {
		this.cloudStatus = cloudStatus;
		this.lastError = errorMessage ?? null;
		if (this.modalOpen) this.render();
	}

	private handleBack = (): void => {
		this.selectedProvider = CalendarProvider.NOT_SELECTED;
		void this.selectProviderCallback(CalendarProvider.NOT_SELECTED);
	};

	private render(): void {
		if (this.cloudStatus === CloudStatus.NOT_STARTED) {
			this.renderProviderSelection();
		} else if (
			this.cloudStatus === CloudStatus.PROVIDER_SELECTED &&
			(this.selectedProvider === CalendarProvider.APPLE || this.selectedProvider === CalendarProvider.CALDAV)
		) {
			this.renderCalDavLogin(this.selectedProvider === CalendarProvider.APPLE);
		} else if (
			this.cloudStatus === CloudStatus.PROVIDER_SELECTED &&
			this.selectedProvider === CalendarProvider.GOOGLE
		) {
			this.renderGoogleLogin();
		} else if (this.cloudStatus === CloudStatus.WAITING) {
			this.renderConnecting();
		} else if (this.cloudStatus === CloudStatus.LOGGED) {
			this.renderConnected();
		} else if (this.cloudStatus === CloudStatus.ERROR) {
			this.renderError(this.lastError ?? "Authentication failed.");
		} else {
			this.renderProviderSelection();
		}
	}

	private renderProviderSelection(): void {
		const body = createModalHeader(this.contentEl, "Connect calendar");
		renderProviderList(body, provider => {
			this.selectedProvider = provider;
			void this.selectProviderCallback(provider);
		});
	}

	private renderCalDavLogin(isICloud: boolean): void {
		const body = createModalHeader(
			this.contentEl,
			isICloud ? "Connect iCloud Calendar" : "Connect CalDAV Calendar",
			this.handleBack
		);

		let serverUrl = isICloud ? ICLOUD_CALDAV_URL : (safeController.getSecret("caldavServerUrl") ?? "");
		let username = safeController.getSecret("caldavUsername") ?? "";
		let password = "";

		if (isICloud) {
			createModalHint(body, "Requires an ", "App-Specific Password", "https://appleid.apple.com");
		}

		const form = body.createEl("form", {cls: "mc-modal-form"});

		if (!isICloud) {
			createModalField(form, {
				id: "mc-caldav-url",
				label: "Server URL",
				type: "url",
				placeholder: "https://caldav.fastmail.com",
				value: serverUrl,
				onInput: val => (serverUrl = val),
			});
		}

		createModalField(form, {
			id: "mc-caldav-user",
			label: isICloud ? "Apple ID" : "Username",
			type: isICloud ? "email" : "text",
			placeholder: isICloud ? "name@icloud.com" : "username",
			value: username,
			autocomplete: "username",
			onInput: val => (username = val),
		});

		createModalField(form, {
			id: "mc-caldav-pass",
			label: isICloud ? "App-specific password" : "Password",
			type: "password",
			placeholder: isICloud ? "xxxx-xxxx-xxxx-xxxx" : "••••••••",
			autocomplete: "current-password",
			onInput: val => (password = val),
		});

		const footer = form.createDiv({cls: "mc-modal-actions"});
		footer.createEl("button", {cls: "mc-btn mc-btn-primary", text: "Connect", attr: {type: "submit"}});

		form.addEventListener("submit", e => {
			e.preventDefault();
			const auth = new Map<string, string>([
				["caldavServerUrl", serverUrl.trim()],
				["caldavUsername", username.trim()],
				["caldavPassword", password],
			]);
			this.renderConnecting();
			void this.submitCredentialsCallback(auth).then(result => {
				if (!result.ok) this.renderError(result.error ?? "CalDAV login failed.");
			});
		});
	}

	private renderGoogleLogin(): void {
		const body = createModalHeader(this.contentEl, "Connect Google Calendar", this.handleBack);
		createModalHint(
			body,
			"Desktop App OAuth client from ",
			"Google Cloud Console",
			"https://console.cloud.google.com/apis/credentials"
		);

		let clientId = safeController.getSecret("clientId") ?? "";
		let clientSecret = safeController.getSecret("clientSecret") ?? "";

		const form = body.createEl("form", {cls: "mc-modal-form"});

		createModalField(form, {
			id: "mc-google-client-id",
			label: "Client ID",
			placeholder: "123456789-xxxx.apps.googleusercontent.com",
			value: clientId,
			onInput: val => (clientId = val),
		});

		createModalField(form, {
			id: "mc-google-client-secret",
			label: "Client Secret",
			type: "password",
			placeholder: "GOCSPX-...",
			value: clientSecret,
			onInput: val => (clientSecret = val),
		});

		const footer = form.createDiv({cls: "mc-modal-actions"});
		footer.createEl("button", {
			cls: "mc-btn mc-btn-primary",
			text: "Sign in with Google",
			attr: {type: "submit"},
		});

		form.addEventListener("submit", e => {
			e.preventDefault();
			const auth = new Map<string, string>([
				["clientId", clientId.trim()],
				["clientSecret", clientSecret.trim()],
			]);
			this.renderConnecting();
			void this.submitCredentialsCallback(auth).then(result => {
				if (!result.ok) this.renderError(result.error ?? "Google login failed.");
			});
		});
	}

	private renderConnecting(): void {
		const body = createModalHeader(this.contentEl, "Connecting");
		const state = body.createDiv({cls: "mc-modal-state"});
		const spinner = state.createSpan({cls: "mc-modal-spinner", attr: {"aria-hidden": "true"}});
		setIcon(spinner, "loader-2");
		state.createEl("p", {
			cls: "mc-modal-state-text",
			text: "Waiting for provider authentication...",
		});
	}

	private renderError(message: string): void {
		const body = createModalHeader(this.contentEl, "Connection error", this.handleBack);
		renderModalError(body, message, () => {
			this.cloudStatus = CloudStatus.PROVIDER_SELECTED;
			this.render();
		});
	}

	private renderConnected(): void {
		const body = createModalHeader(this.contentEl, "Connected");
		renderConnectedLedger(body, this.selectedProvider, this.handleBack);
	}
}
