import {App, PluginSettingTab, setIcon, Setting, TextComponent} from "obsidian";
import MagicCalendar from "./main";
import {CalendarProvider, getProviderLabel} from "../model/cloudCalendar/calendarProvider";
import {CalendarViewMode} from "../model/calendarViewQuery";
import {DetectionSensitivity} from "../nlp/eventExtractor";
import {CalendarInfo} from "../controllers/cloudController";
import {settingListHTML} from "./settingListHTML";

export interface SettingInterface {
	tz: string;
	calendar: string;
	calendarProvider: CalendarProvider;
	defaultView: CalendarViewMode;
	nlpSensitivity: DetectionSensitivity;
	bannedPatterns: string[];
	customSymbol: string;
	syncIntervalMinutes: number;
	debugMode: boolean;
}

export const DEFAULT_SETTINGS: SettingInterface = {
	tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
	calendar: "none",
	calendarProvider: CalendarProvider.NOT_SELECTED,
	defaultView: "agenda",
	nlpSensitivity: "balanced",
	bannedPatterns: [],
	customSymbol: "",
	syncIntervalMinutes: 5,
	debugMode: false,
};

export class AppSetting extends PluginSettingTab {
	plugin: MagicCalendar;
	calendars: CalendarInfo[];
	bannedPatternText: TextComponent;
	bannedListHTML: settingListHTML;

	constructor(app: App, plugin: MagicCalendar) {
		super(app, plugin);
		this.plugin = plugin;
		this.calendars = [];
	}

	updateCalendarDropdown(calendars: CalendarInfo[]): void {
		this.calendars = calendars;
		if (this.containerEl.isConnected && this.containerEl.childElementCount > 0) {
			this.display();
		}
	}

	display(): void {
		const {containerEl} = this;
		containerEl.empty();
		containerEl.addClass("mc-settings-tab");

		this.renderStatusBanner(containerEl);
		this.renderAccountSection(containerEl);
		this.renderInlineViewsSection(containerEl);
		this.renderDetectionSection(containerEl);
		this.renderAdvancedSection(containerEl);
	}

	private renderStatusBanner(containerEl: HTMLElement): void {
		const isConnected = this.calendars.length > 0 && this.plugin.settings.calendarProvider !== CalendarProvider.NOT_SELECTED;
		const providerLabel = getProviderLabel(this.plugin.settings.calendarProvider);

		const banner = containerEl.createDiv({cls: "mc-settings-banner"});
		const left = banner.createDiv({cls: "mc-settings-banner-info"});

		const statusRow = left.createDiv({cls: "mc-settings-banner-title-row"});
		const pill = statusRow.createSpan({
			cls: isConnected ? "mc-status-pill is-connected" : "mc-status-pill is-idle",
		});
		pill.createSpan({cls: "mc-status-dot", attr: {"aria-hidden": "true"}});
		pill.createSpan({text: isConnected ? "Connected" : "Not connected"});
		statusRow.createSpan({cls: "mc-settings-banner-provider", text: providerLabel});

		const activeCal = this.calendars.find(
			c => c.id === this.plugin.settings.calendar || c.name === this.plugin.settings.calendar
		);
		left.createDiv({
			cls: "mc-settings-banner-desc",
			text: isConnected
				? `Target calendar: ${activeCal?.name ?? this.calendars[0]?.name ?? "Default"}`
				: "Connect iCloud, Google Calendar, or CalDAV to sync events.",
		});

		const actionBtn = banner.createEl("button", {
			cls: isConnected ? "mc-btn" : "mc-btn mc-btn-primary",
			text: isConnected ? "Manage" : "Connect",
			attr: {type: "button"},
		});
		actionBtn.addEventListener("click", () => this.plugin.openStatusModal());
	}

	private renderAccountSection(containerEl: HTMLElement): void {
		new Setting(containerEl).setName("Calendar & sync").setHeading();

		if (this.calendars.length === 0) {
			new Setting(containerEl)
				.setName("Target calendar")
				.setDesc("Connect a provider to choose a calendar.")
				.addDropdown(dropDown => {
					dropDown.addOption("", "No calendars");
					dropDown.setDisabled(true);
				});
		} else {
			new Setting(containerEl)
				.setName("Target calendar")
				.setDesc("Default calendar for synced events and inline views.")
				.addDropdown(dropdown => {
					this.calendars.forEach(cal => dropdown.addOption(cal.id, cal.name));
					const currentMatch = this.calendars.find(
						cal => cal.id === this.plugin.settings.calendar || cal.name === this.plugin.settings.calendar
					);
					dropdown.setValue(currentMatch?.id ?? this.calendars[0].id);
					dropdown.onChange(async value => {
						this.plugin.settings.calendar = value;
						await this.plugin.updateSettings();
					});
				});
		}

		new Setting(containerEl)
			.setName("Time zone")
			.setDesc("IANA time zone (e.g. Europe/Rome, America/New_York).")
			.addText(tz => {
				tz.setPlaceholder("Europe/Rome");
				tz.setValue(this.plugin.settings.tz);
				tz.onChange(async value => {
					this.plugin.settings.tz = value;
					await this.plugin.updateSettings();
				});
			});

		new Setting(containerEl)
			.setName("Auto-refresh interval (minutes)")
			.setDesc("Minutes between background refreshes (0 disables).")
			.addText(text => {
				text.inputEl.type = "number";
				text.inputEl.min = "0";
				text.inputEl.step = "1";
				text.setValue(String(this.plugin.settings.syncIntervalMinutes));
				text.onChange(async value => {
					const parsed = Number(value);
					if (!Number.isFinite(parsed) || parsed < 0) return;
					this.plugin.settings.syncIntervalMinutes = Math.floor(parsed);
					await this.plugin.updateSettings();
				});
			});
	}

	private renderInlineViewsSection(containerEl: HTMLElement): void {
		new Setting(containerEl).setName("Inline calendar views").setHeading();

		new Setting(containerEl)
			.setName("Default layout")
			.setDesc("Used when a magic-calendar block omits view:.")
			.addDropdown(dropdown => {
				dropdown.addOption("agenda", "Agenda (list by day)");
				dropdown.addOption("vertical", "Vertical (days as columns)");
				dropdown.addOption("timeline", "Timeline (compact horizontal)");
				dropdown.setValue(this.plugin.settings.defaultView ?? "agenda");
				dropdown.onChange(async value => {
					this.plugin.settings.defaultView = value as CalendarViewMode;
					await this.plugin.updateSettings();
				});
			});
	}

	private renderDetectionSection(containerEl: HTMLElement): void {
		new Setting(containerEl).setName("Natural-language detection").setHeading();

		new Setting(containerEl)
			.setName("Detection sensitivity")
			.setDesc("How strict event detection is while writing notes.")
			.addDropdown(dropdown => {
				dropdown.addOption("strict", "Strict (explicit time, tasks, or clear intent)");
				dropdown.addOption("balanced", "Balanced (recommended)");
				dropdown.addOption("relaxed", "Relaxed (any upcoming date)");
				dropdown.setValue(this.plugin.settings.nlpSensitivity ?? "balanced");
				dropdown.onChange(async value => {
					this.plugin.settings.nlpSensitivity = value as DetectionSensitivity;
					await this.plugin.updateSettings();
				});
			});

		new Setting(containerEl)
			.setName("Custom delimiter symbol")
			.setDesc("Optional delimiter to force event title recognition.")
			.addText(text => {
				text.setPlaceholder("None");
				text.setValue(this.plugin.settings.customSymbol);
				text.onChange(async value => {
					this.plugin.settings.customSymbol = value;
					await this.plugin.updateSettings();
				});
			});

		const addBannedPattern = async () => {
			const bannedPattern = this.bannedPatternText.getValue().trim();
			if (!bannedPattern) return;
			this.bannedListHTML.append(bannedPattern);
			this.bannedPatternText.setValue("");
			await this.plugin.updateSettings();
		};

		new Setting(containerEl)
			.setName("Banned patterns")
			.setDesc("Ignore lines matching any of these patterns.")
			.addText(text => {
				this.bannedPatternText = text;
				text.setPlaceholder("Banned pattern");
				text.inputEl.addEventListener("keydown", e => {
					if (e.key === "Enter") {
						e.preventDefault();
						void addBannedPattern();
					}
				});
			})
			.addButton(button => {
				button.setIcon("plus");
				button.setTooltip("Add banned pattern");
				button.onClick(() => void addBannedPattern());
			});

		this.bannedListHTML = new settingListHTML(
			containerEl,
			this.updateBannedPatterns.bind(this),
			this.plugin.settings.bannedPatterns
		);
		this.bannedListHTML.build();
	}

	private renderAdvancedSection(containerEl: HTMLElement): void {
		new Setting(containerEl).setName("Diagnostics").setHeading();

		const debugSetting = new Setting(containerEl)
			.setName("Debug mode")
			.setDesc("Write verbose diagnostic logs to the developer console.")
			.addToggle(toggle => {
				toggle.setValue(this.plugin.settings.debugMode);
				toggle.onChange(async value => {
					this.plugin.settings.debugMode = value;
					await this.plugin.updateSettings();
				});
			});

		const iconEl = debugSetting.nameEl.createSpan({cls: "mc-setting-inline-icon", attr: {"aria-hidden": "true"}});
		setIcon(iconEl, "terminal");
		debugSetting.nameEl.prepend(iconEl);
	}

	async updateBannedPatterns(deletedPattern: string): Promise<void> {
		this.plugin.settings.bannedPatterns.remove(deletedPattern);
		await this.plugin.updateSettings();
	}
}
