import {App, Modal, Setting} from "obsidian";
import {CloudStatus} from "../model/cloudCalendar/cloudStatus";
import {CalendarProvider, getProviderLabel} from "../model/cloudCalendar/calendarProvider";
import {Media} from "../misc/media";
import {ICLOUD_CALDAV_URL} from "../caldav/calDavClient";
import safeController from "../controllers/safeController";

export interface AuthAttemptResult {
	ok: boolean;
	error?: string;
}

export class StatusModal extends Modal {
	private readonly selectProviderCallback: (calendarProvider: CalendarProvider) => Promise<void>;
	private readonly submitCredentialsCallback: (
		submitObject: Map<string, string> | null
	) => Promise<AuthAttemptResult>;
	cloudStatus: CloudStatus;
	selectedProvider: CalendarProvider;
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
		this.cloudStatus = CloudStatus.NOT_STARTED;
		this.selectedProvider = CalendarProvider.NOT_SELECTED;
	}

	onOpen() {
		this.modalOpen = true;
		this.render();
	}

	onClose() {
		this.modalOpen = false;
		this.contentEl.empty();
	}

	updateModal(cloudStatus: CloudStatus, errorMessage?: string | null) {
		this.cloudStatus = cloudStatus;
		this.lastError = errorMessage ?? null;
		if (this.modalOpen) {
			this.render();
		}
	}

	private render() {
		if (this.cloudStatus === CloudStatus.NOT_STARTED) {
			this.loadServiceProviderSelection();
		} else if (
			this.cloudStatus === CloudStatus.PROVIDER_SELECTED &&
			(this.selectedProvider === CalendarProvider.APPLE || this.selectedProvider === CalendarProvider.CALDAV)
		) {
			this.loadCalDavLogin(this.selectedProvider === CalendarProvider.APPLE);
		} else if (
			this.cloudStatus === CloudStatus.PROVIDER_SELECTED &&
			this.selectedProvider === CalendarProvider.GOOGLE
		) {
			this.loadGoogleLoginScreen();
		} else if (this.cloudStatus === CloudStatus.WAITING) {
			this.loadLoggingIn();
		} else if (this.cloudStatus === CloudStatus.LOGGED) {
			this.loadLoggedIn();
		} else if (this.cloudStatus === CloudStatus.ERROR) {
			this.loadError(this.lastError ?? "Authentication failed.");
		} else {
			this.loadServiceProviderSelection();
		}
	}

	private createHeader(titleText: string, showBackButton: boolean): void {
		const {contentEl} = this;
		contentEl.empty();
		contentEl.addClass("magicCalendarModalSize");

		if (!showBackButton) {
			contentEl.createEl("h1", {text: titleText}).addClass("magicCalendarSettingTitle");
			return;
		}

		const flexBox = contentEl.createEl("div", {cls: "magicCalendarTitleFlexBox"});
		const goBackButton = new Setting(flexBox).addButton(btn =>
			btn
				.setIcon("arrow-big-left")
				.setTooltip("Back")
				.setCta()
				.onClick(() => {
					this.selectedProvider = CalendarProvider.NOT_SELECTED;
					void this.selectProviderCallback(CalendarProvider.NOT_SELECTED);
				})
		);
		goBackButton.settingEl.addClass("magicCalendarGoBackButton");
		flexBox.createEl("h1", {text: titleText}).addClass("magicCalendarSettingTitle");
		flexBox.createEl("div");
	}

	private loadServiceProviderSelection() {
		this.createHeader("Select your calendar provider", false);
		const row = this.contentEl.createEl("div", {cls: "magicCalendarServiceProviderRow"});

		const providers: Array<{provider: CalendarProvider; icon: string; label: string}> = [
			{provider: CalendarProvider.APPLE, icon: Media.getAppleIconUri(), label: "iCloud"},
			{provider: CalendarProvider.GOOGLE, icon: Media.getGoogleIconUri(), label: "Google"},
			{provider: CalendarProvider.CALDAV, icon: Media.getCalDavIconUri(), label: "CalDAV"},
		];

		for (const item of providers) {
			const button = row.createEl("div", {cls: "magicCalendarServiceProviderButton"});
			button.setAttribute("title", item.label);
			const icon = button.createEl("img", {cls: "magicCalendarServiceIcon"});
			icon.setAttribute("src", item.icon);
			icon.setAttribute("alt", item.label);
			button.createEl("span", {text: item.label, cls: "magicCalendarServiceProviderLabel"});

			button.onClickEvent(() => {
				this.selectedProvider = item.provider;
				void this.selectProviderCallback(item.provider);
			});
		}
	}

	private loadCalDavLogin(isICloud: boolean) {
		this.createHeader(isICloud ? "Connect Apple iCloud Calendar" : "Connect CalDAV Calendar", true);
		const {contentEl} = this;

		let serverUrl = isICloud ? ICLOUD_CALDAV_URL : (safeController.getSecret("caldavServerUrl") ?? "");
		let username = safeController.getSecret("caldavUsername") ?? "";
		let password = "";

		if (isICloud) {
			const note = contentEl.createEl("p", {cls: "magicCalendarSetting"});
			note.setText(
				"Uses iCloud CalDAV. Generate an App-Specific Password at appleid.apple.com → Sign-In and Security → App-Specific Passwords."
			);
		} else {
			new Setting(contentEl)
				.setName("CalDAV server URL")
				.setDesc("e.g. https://cloud.example.com/remote.php/dav or https://caldav.fastmail.com")
				.addText(text => {
					text.setPlaceholder("https://...");
					text.setValue(serverUrl);
					text.onChange(val => (serverUrl = val));
				})
				.settingEl.addClass("magicCalendarSetting");
		}

		new Setting(contentEl)
			.setName(isICloud ? "Apple ID email" : "Username")
			.addText(text => {
				text.setValue(username);
				text.onChange(val => (username = val));
			})
			.settingEl.addClass("magicCalendarSetting");

		new Setting(contentEl)
			.setName(isICloud ? "App-specific password" : "Password")
			.addText(text => {
				text.inputEl.type = "password";
				text.setPlaceholder(isICloud ? "xxxx-xxxx-xxxx-xxxx" : "");
				text.onChange(val => (password = val));
			})
			.settingEl.addClass("magicCalendarSetting");

		new Setting(contentEl)
			.addButton(btn =>
				btn
					.setButtonText("Connect")
					.setCta()
					.onClick(() => {
						const auth = new Map<string, string>([
							["caldavServerUrl", serverUrl.trim()],
							["caldavUsername", username.trim()],
							["caldavPassword", password],
						]);
						this.loadLoggingIn();
						void this.submitCredentialsCallback(auth).then(result => {
							if (!result.ok) {
								this.loadError(result.error ?? "CalDAV login failed.");
							}
						});
					})
			)
			.settingEl.addClass("magicCalendarSetting");
	}

	private loadGoogleLoginScreen() {
		this.createHeader("Connect Google Calendar", true);
		const {contentEl} = this;

		let clientId = safeController.getSecret("clientId") ?? "";
		let clientSecret = safeController.getSecret("clientSecret") ?? "";

		const help = contentEl.createEl("p", {cls: "magicCalendarSetting"});
		help.setText(
			"Provide your own Google Cloud OAuth 2.0 Desktop App credentials (Google Cloud Console → APIs & Services → Credentials → OAuth client ID → Desktop app). Credentials are stored locally in Obsidian SecretStorage."
		);

		new Setting(contentEl)
			.setName("OAuth Client ID")
			.addText(text => {
				text.setPlaceholder("123456789-xxxx.apps.googleusercontent.com");
				text.setValue(clientId);
				text.onChange(val => (clientId = val));
			})
			.settingEl.addClass("magicCalendarSetting");

		new Setting(contentEl)
			.setName("OAuth Client Secret")
			.addText(text => {
				text.inputEl.type = "password";
				text.setPlaceholder("GOCSPX-...");
				text.setValue(clientSecret);
				text.onChange(val => (clientSecret = val));
			})
			.settingEl.addClass("magicCalendarSetting");

		new Setting(contentEl)
			.addButton(btn =>
				btn
					.setButtonText("Sign in with Google")
					.setCta()
					.onClick(() => {
						const auth = new Map<string, string>([
							["clientId", clientId.trim()],
							["clientSecret", clientSecret.trim()],
						]);
						this.loadLoggingIn();
						void this.submitCredentialsCallback(auth).then(result => {
							if (!result.ok) {
								this.loadError(result.error ?? "Google login failed.");
							}
						});
					})
			)
			.settingEl.addClass("magicCalendarSetting");
	}

	private loadLoggingIn() {
		this.createHeader("Connecting...", false);
		this.contentEl.createEl("p", {
			text: "Waiting for calendar provider authentication...",
			cls: "magicCalendarSetting",
		});
	}

	private loadError(message: string) {
		this.createHeader("Connection error", true);
		this.contentEl.createEl("p", {text: message, cls: "magicCalendarSetting"});
		this.contentEl.createEl("p", {
			text: "Tip: Enable Debug mode in MagicCalendar settings for detailed logs.",
			cls: "magicCalendarSetting",
		});
		new Setting(this.contentEl).addButton(btn =>
			btn
				.setButtonText("Try again")
				.setCta()
				.onClick(() => {
					this.cloudStatus = CloudStatus.PROVIDER_SELECTED;
					this.render();
				})
		);
	}

	private loadLoggedIn() {
		this.createHeader("Connected", false);
		const {contentEl} = this;

		const loginStatusRow = contentEl.createEl("div", {cls: "magicCalendarLoggedInSummaryRow"});
		loginStatusRow.createEl("h5", {text: "Status:"});
		loginStatusRow.createEl("h5", {text: "Connected"});

		const providerRow = contentEl.createEl("div", {cls: "magicCalendarLoggedInSummaryRow"});
		providerRow.createEl("h5", {text: "Provider:"});
		providerRow.createEl("h5", {text: getProviderLabel(this.selectedProvider)});

		new Setting(contentEl).addButton(btn =>
			btn
				.setButtonText("Disconnect / Change provider")
				.setCta()
				.onClick(() => {
					this.selectedProvider = CalendarProvider.NOT_SELECTED;
					void this.selectProviderCallback(CalendarProvider.NOT_SELECTED);
				})
		);
	}
}
