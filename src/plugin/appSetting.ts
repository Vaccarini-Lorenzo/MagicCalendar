import {App, PluginSettingTab, Setting, TextComponent} from "obsidian";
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

	updateCalendarDropdown(calendars: CalendarInfo[]) {
		this.calendars = calendars;
		// Re-render if settings tab is currently mounted
		if (this.containerEl.isConnected && this.containerEl.childElementCount > 0) {
			this.display();
		}
	}

	display(): void {
		const {containerEl} = this;
		containerEl.empty();

		new Setting(containerEl)
			.setName("Calendar provider")
			.setDesc(`Current: ${getProviderLabel(this.plugin.settings.calendarProvider)}`)
			.addButton(btn => {
				btn.setButtonText("Configure / Connect").onClick(() => {
					this.plugin.openStatusModal();
				});
			});

		if (this.calendars.length === 0) {
			new Setting(containerEl)
				.setName("Target calendar")
				.setDesc("Connect a calendar provider first to choose a target calendar.")
				.addDropdown(dropDown => {
					dropDown.setDisabled(true);
				});
		} else {
			new Setting(containerEl)
				.setName("Target calendar")
				.setDesc("Calendar used for syncing detected events and rendering inline views.")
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
			.setName("Default inline calendar view")
			.setDesc("Layout used when a magic-calendar block does not specify a view option.")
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

		new Setting(containerEl)
			.setName("Time zone")
			.setDesc("IANA time zone used for calendar events (e.g. Europe/Rome, America/New_York).")
			.addText(tz => {
				tz.setValue(this.plugin.settings.tz);
				tz.onChange(async value => {
					this.plugin.settings.tz = value;
					await this.plugin.updateSettings();
				});
			});

		new Setting(containerEl)
			.setName("Auto-refresh interval (minutes)")
			.setDesc("How often inline calendar views refresh from your provider (0 disables polling).")
			.addText(text => {
				text.setValue(String(this.plugin.settings.syncIntervalMinutes));
				text.onChange(async value => {
					const parsed = Number(value);
					if (!Number.isFinite(parsed) || parsed < 0) return;
					this.plugin.settings.syncIntervalMinutes = Math.floor(parsed);
					await this.plugin.updateSettings();
				});
			});

		new Setting(containerEl)
			.setName("Event detection sensitivity")
			.setDesc("Controls how eager natural-language event detection is while writing notes.")
			.addDropdown(dropdown => {
				dropdown.addOption("strict", "Strict (explicit time or tasks)");
				dropdown.addOption("balanced", "Balanced (recommended)");
				dropdown.addOption("relaxed", "Relaxed (any upcoming date)");
				dropdown.setValue(this.plugin.settings.nlpSensitivity ?? "balanced");
				dropdown.onChange(async value => {
					this.plugin.settings.nlpSensitivity = value as DetectionSensitivity;
					await this.plugin.updateSettings();
				});
			});

		new Setting(containerEl)
			.setName("Custom symbol")
			.setDesc("Wrap an event title with this delimiter to force recognition.")
			.addText(text => {
				text.setPlaceholder("N/A");
				text.setValue(this.plugin.settings.customSymbol);
				text.onChange(async value => {
					this.plugin.settings.customSymbol = value;
					await this.plugin.updateSettings();
				});
			});

		new Setting(containerEl)
			.setName("Ban pattern")
			.setDesc("Lines containing any of these patterns will be ignored by event detection.")
			.addText(text => {
				this.bannedPatternText = text;
				text.setPlaceholder("Banned pattern");
			})
			.addButton(button => {
				button.setIcon("plus");
				button.onClick(async () => {
					const bannedPattern = this.bannedPatternText.getValue().trim();
					if (!bannedPattern) return;
					this.bannedListHTML.append(bannedPattern);
					this.bannedPatternText.setValue("");
					await this.plugin.updateSettings();
				});
			});

		this.bannedListHTML = new settingListHTML(
			containerEl,
			this.updateBannedPatterns.bind(this),
			this.plugin.settings.bannedPatterns
		);
		this.bannedListHTML.build();

		new Setting(containerEl)
			.setName("Debug mode")
			.setDesc("Write verbose diagnostic logs to the developer console.")
			.addToggle(toggle => {
				toggle.setValue(this.plugin.settings.debugMode);
				toggle.onChange(async value => {
					this.plugin.settings.debugMode = value;
					await this.plugin.updateSettings();
				});
			});
	}

	async updateBannedPatterns(deletedPattern: string) {
		this.plugin.settings.bannedPatterns.remove(deletedPattern);
		await this.plugin.updateSettings();
	}
}
