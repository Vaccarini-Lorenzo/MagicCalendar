import {normalizePath, Notice, Plugin} from "obsidian";
import {AuthAttemptResult, StatusModal} from "./modal";
import {Misc} from "../misc/misc";
import {AppSetting, DEFAULT_SETTINGS, SettingInterface} from "./appSetting";
import nlpController from "../controllers/nlpController";
import safeController from "../controllers/safeController";
import eventController from "../controllers/eventController";
import calendarViewController from "../controllers/calendarViewController";
import cacheController from "../controllers/cacheController";
import {CloudEventFactory} from "../model/events/cloudEventFactory";
import {CalendarProvider} from "../model/cloudCalendar/calendarProvider";
import {CloudController} from "../controllers/cloudController";
import {CloudStatus} from "../model/cloudCalendar/cloudStatus";
import {GoogleCalendarController} from "../controllers/googleCalendarController";
import {CalDavCalendarController} from "../controllers/calDavCalendarController";
import {ICLOUD_CALDAV_URL} from "../caldav/calDavClient";
import nlpPlugin, {refreshNlpDecorationsEffect} from "./nlpExtension";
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

	openStatusModal() {
		this._statusModal.open();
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
		calendarViewController.setDefaultView(this.settings.defaultView);

		safeController.injectSecretStorage(this.app.secretStorage);
		safeController.injectCalendarProvider(this.settings.calendarProvider);

		eventController.injectStorage(this.app.vault.adapter, processedEventsPath);
		eventController.injectCloudControllerFactory(this._cloudEventFactory);
		eventController.setOnEventSyncedCallback(() => calendarViewController.postProcessorUpdate());
	}

	private async initState() {
		Misc.app = this.app;
		nlpController.init();
		await eventController.init();
		this._statusModal = new StatusModal(
			this.app,
			this.selectProviderCallback,
			this.submitCredentialsCallback
		);
		this.updateStatus(CloudStatus.NOT_STARTED);
	}

	private manageRegistrations() {
		this.registerEditorExtension(nlpPlugin);
		this.registerMarkdownCodeBlockProcessor(
			"magic-calendar",
			calendarViewController.processMagicCalendarCodeBlock
		);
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
				cacheController.invalidate();
				await calendarViewController.postProcessorUpdate();
				new Notice("MagicCalendar views refreshed.");
			},
		});
	}

	async checkLogin() {
		if (!safeController.checkSafe()) return;
		const auth = safeController.getCredentials();
		this._cloudController = this.getCloudController(this.settings.calendarProvider);
		if (!this._cloudController) return;

		this._cloudController.injectSettings?.(this.settings);
		const cloudStatus = await this._cloudController.tryAuthentication(auth);
		this.updateStatus(cloudStatus, this._cloudController.getLastError());
	}

	onunload() {
		this._cloudController?.stopPolling?.();
		calendarViewController.clearActiveViews();
		cacheController.invalidate();
	}

	async loadSettings() {
		const raw = (await this.loadData()) as Partial<SettingInterface> | null;
		this.settings = Object.assign({}, DEFAULT_SETTINGS, raw ?? {});
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}

	private updateStatus(status: CloudStatus, errorMessage?: string | null) {
		this._statusModal.selectedProvider = this.settings.calendarProvider;
		this._statusModal.updateModal(status, errorMessage);

		if (status === CloudStatus.PROVIDER_SELECTED || status === CloudStatus.LOGGED) {
			eventController.injectCloudController(this._cloudController);
			void this.updateSettings();
		}

		if (status === CloudStatus.LOGGED && this._cloudController) {
			this._cloudController
				.preloadData()
				.then(async () => {
					const calendars = this._cloudController?.getCalendars() ?? [];
					this._appSetting.updateCalendarDropdown(calendars);

					// Auto-select a valid default calendar if none is configured yet
					const hasSelected = calendars.some(
						c => c.id === this.settings.calendar || c.name === this.settings.calendar
					);
					if (!hasSelected && calendars.length > 0) {
						const defaultCal = calendars.find(c => c.primary) ?? calendars[0];
						this.settings.calendar = defaultCal.id;
						await this.updateSettings();
					}

					this.configurePolling();
					await calendarViewController.postProcessorUpdate();
				})
				.catch((err: unknown) => {
					logger.error("Failed preloading calendar data", err);
					new Notice("Connected, but failed loading calendars. Check debug logs.");
				});
		}
	}

	private configurePolling() {
		this._cloudController?.stopPolling?.();
		const minutes = this.settings.syncIntervalMinutes;
		if (!this._cloudController?.startPolling || minutes <= 0) return;
		this._cloudController.startPolling(() => {
			void calendarViewController.postProcessorUpdate();
		}, minutes * 60_000);
	}

	private selectProviderCallback = async (calendarProvider: CalendarProvider) => {
		this._cloudController?.stopPolling?.();
		cacheController.invalidate();

		this.settings.calendarProvider = calendarProvider;
		safeController.injectCalendarProvider(calendarProvider);

		if (calendarProvider === CalendarProvider.NOT_SELECTED) {
			this._cloudController = undefined;
			this.settings.calendar = "none";
			this._appSetting.updateCalendarDropdown([]);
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

	private submitCredentialsCallback = async (
		submitObject: Map<string, string> | null
	): Promise<AuthAttemptResult> => {
		if (!this._cloudController) {
			return {ok: false, error: "No calendar provider selected."};
		}
		const status = await this._cloudController.tryAuthentication(submitObject);
		const error = this._cloudController.getLastError();
		this.updateStatus(status, error);
		return {ok: status === CloudStatus.LOGGED, error: error ?? undefined};
	};

	public async updateSettings() {
		logger.setDebugMode(this.settings.debugMode);
		calendarViewController.setDefaultView(this.settings.defaultView);
		safeController.injectCalendarProvider(this.settings.calendarProvider);
		nlpController.injectSettings(this.settings);
		this._cloudController?.injectSettings?.(this.settings);
		this._cloudEventFactory.injectSettings(this.settings);
		cacheController.invalidate();
		this.configurePolling();
		this.refreshOpenEditors();
		await this.saveSettings();
	}

	private refreshOpenEditors() {
		this.app.workspace.iterateAllLeaves(leaf => {
			try {
				const cm = (leaf.view as {editor?: {cm?: {dispatch: (spec: unknown) => void}}})?.editor?.cm;
				if (cm && typeof cm.dispatch === "function") {
					cm.dispatch({effects: refreshNlpDecorationsEffect.of()});
				}
			} catch (err) {
				logger.debug("Skipping editor refresh for leaf", err);
			}
		});
	}

	private getCloudController(calendarProvider: CalendarProvider): CloudController | undefined {
		if (calendarProvider === CalendarProvider.APPLE) {
			return new CalDavCalendarController(ICLOUD_CALDAV_URL);
		}
		if (calendarProvider === CalendarProvider.CALDAV) {
			return new CalDavCalendarController("");
		}
		if (calendarProvider === CalendarProvider.GOOGLE) {
			return new GoogleCalendarController();
		}
		return undefined;
	}
}
