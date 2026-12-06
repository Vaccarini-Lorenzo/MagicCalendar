import {normalizePath, Notice, Plugin} from "obsidian";
import {StatusModal} from "./modal";
import {Misc} from "../misc/misc";
import {AppSetting, DEFAULT_SETTINGS, SettingInterface} from "./appSetting";
import nlpController from "../controllers/nlpController";
import safeController from "../controllers/safeController";
import eventController from "../controllers/eventController";
import calendarViewController from "../controllers/calendarViewController";
import {CloudEventFactory} from "../model/events/cloudEventFactory";
import {CalendarProvider} from "../model/cloudCalendar/calendarProvider";
import {CloudController} from "../controllers/cloudController";
import {CloudStatus} from "../model/cloudCalendar/cloudStatus";
import {GoogleCalendarController} from "../controllers/googleCalendarController";
import nlpPlugin from "./nlpExtension";
import {iCalendarController} from "../controllers/iCalendarController";
import {logger} from "../misc/logger";

export default class MagicCalendar extends Plugin {
	private _cloudController: CloudController | undefined;
	private _cloudEventFactory: CloudEventFactory;
	private _appSetting: AppSetting;
	declare settings: SettingInterface;
	private _statusModal: StatusModal;

	async onload() {
		await this.initSettings();
		this.injectDependencies();
		await this.initState();
		this.manageRegistrations();
		await this.checkLogin();
	}

	private async initSettings() {
		this._appSetting = new AppSetting(this.app, this);
		await this.loadSettings();
		logger.setDebugMode(this.settings.debugMode);
		this.addSettingTab(this._appSetting);
	}

	private injectDependencies() {
		const pluginDir = this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`;
		const processedEventsPath = normalizePath(`${pluginDir}/processed-events.json`);

		this._cloudEventFactory = new CloudEventFactory(this.settings);
		nlpController.injectSettings(this.settings);

		safeController.injectSecretStorage(this.app.secretStorage);
		safeController.injectCalendarProvider(this.settings.calendarProvider);

		eventController.injectStorage(this.app.vault.adapter, processedEventsPath);
		eventController.injectCloudControllerFactory(this._cloudEventFactory);
	}

	private async initState() {
		Misc.app = this.app;
		nlpController.init();
		await eventController.init();
		this._statusModal = new StatusModal(
			this.app,
			this.selectProviderCallback,
			this.submitCredentialsCallback,
			this.submitMfaCallback
		);
		this.updateStatus(CloudStatus.NOT_STARTED);
	}

	private manageRegistrations() {
		this.registerEditorExtension(nlpPlugin);
		this.registerMarkdownPostProcessor(calendarViewController.getMarkdownPostProcessor);
		this.addRibbonIcon("calendar-clock", "MagicCalendar", () => {
			this._statusModal.open();
		});
		this.addCommand({
			id: "open-status-modal",
			name: "Open account & sync status",
			callback: () => {
				this._statusModal.open();
			},
		});
		this.addCommand({
			id: "refresh-calendar-views",
			name: "Refresh inline calendar views",
			callback: async () => {
				await calendarViewController.postProcessorUpdate();
				new Notice("MagicCalendar views refreshed.");
			},
		});
	}

	async checkLogin() {
		if (!safeController.checkSafe()) return;
		const auth = safeController.getCredentials();
		this.inferCalendar(auth);
		if (!this._cloudController) return;
		this._cloudController.injectSettings?.(this.settings);
		const cloudStatus = await this._cloudController.tryAuthentication(auth);
		this.updateStatus(cloudStatus);
	}

	private inferCalendar(auth: Map<string, string>) {
		if (this._cloudController != undefined) return;
		if (auth.get("tokenType") != undefined) this._cloudController = new GoogleCalendarController();
		else if (auth.get("magicCalendarSyncUsername") != undefined) this._cloudController = new iCalendarController();
	}

	onunload() {
		calendarViewController.clearActiveViews();
	}

	async loadSettings() {
		const raw = (await this.loadData()) as Partial<SettingInterface> | null;
		this.settings = Object.assign({}, DEFAULT_SETTINGS, raw ?? {});
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}

	private updateStatus(status: CloudStatus) {
		this._statusModal.updateModal(status);
		if (status == CloudStatus.PROVIDER_SELECTED || status == CloudStatus.LOGGED) {
			eventController.injectCloudController(this._cloudController);
			this._statusModal.selectedProvider = this.settings.calendarProvider;
			void this.updateSettings();
		}
		if (status == CloudStatus.LOGGED && this._cloudController) {
			this._cloudController.preloadData().then(() => {
				this._appSetting.updateCalendarDropdown(this._cloudController?.getCalendarNames() ?? []);
			}).catch((err: unknown) => {
				logger.error("Failed preloading calendar data", err);
			});
			this._cloudController.managePushNotifications();
		}
	}

	private selectProviderCallback = async (calendarProvider: CalendarProvider) => {
		this.settings.calendarProvider = calendarProvider;
		safeController.injectCalendarProvider(calendarProvider);

		if (calendarProvider == CalendarProvider.NOT_SELECTED) {
			this._cloudController = undefined;
			eventController.injectCloudController(undefined);
			safeController.clearAllCredentials();
			await this.saveSettings();
			this.updateStatus(CloudStatus.NOT_STARTED);
			return;
		}

		this._cloudController = this.getCloudController(calendarProvider);
		this._cloudController?.injectSettings?.(this.settings);

		await this.saveSettings();
		this.updateStatus(CloudStatus.PROVIDER_SELECTED);
	};

	private submitCredentialsCallback = async (submitObject: Map<string, string> | null): Promise<boolean> => {
		if (!this._cloudController) return false;
		const status = await this._cloudController.tryAuthentication(submitObject);
		this.updateStatus(status);
		return status != CloudStatus.ERROR;
	};

	private submitMfaCallback = async (code: string): Promise<boolean> => {
		if (!this._cloudController?.MFACallback) return false;
		const status = await this._cloudController.MFACallback(code);
		this.updateStatus(status);
		return status != CloudStatus.ERROR;
	};

	public async updateSettings() {
		logger.setDebugMode(this.settings.debugMode);
		safeController.injectCalendarProvider(this.settings.calendarProvider);
		nlpController.injectSettings(this.settings);
		this._cloudController?.injectSettings?.(this.settings);
		this._cloudEventFactory.injectSettings(this.settings);
		await this.saveSettings();
	}

	private getCloudController(calendarProvider: CalendarProvider): CloudController | undefined {
		if (calendarProvider == CalendarProvider.APPLE) return new iCalendarController();
		if (calendarProvider == CalendarProvider.GOOGLE) return new GoogleCalendarController();
		return undefined;
	}
}
