import {App, PluginSettingTab, Setting, TextComponent} from "obsidian";
import MagicCalendar from "./main";
import {CalendarProvider} from "../model/cloudCalendar/calendarProvider";
import {settingListHTML} from "./settingListHTML";

export interface SettingInterface {
	tz: string;
	calendar: string;
	calendarProvider: CalendarProvider;
	bannedPatterns: string[];
	customSymbol: string;
	debugMode: boolean;
}

export const DEFAULT_SETTINGS: SettingInterface = {
	tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
	calendar: "none",
	calendarProvider: CalendarProvider.NOT_SELECTED,
	bannedPatterns: [],
	customSymbol: "",
	debugMode: false,
};

export class AppSetting extends PluginSettingTab {
	plugin: MagicCalendar;
	calendarNames: string[];
	bannedPatternText: TextComponent;
	bannedListHTML: settingListHTML;

	constructor(app: App, plugin: MagicCalendar) {
		super(app, plugin);
		this.plugin = plugin;
		this.calendarNames = [];
	}

	updateCalendarDropdown(calendarNames: string[]) {
		this.calendarNames = calendarNames;
	}

	display(): void {
		const {containerEl} = this;
		containerEl.empty();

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

		if (this.calendarNames.length === 0) {
			new Setting(containerEl)
				.setName("Calendar")
				.setDesc("Connect a calendar provider first to choose a target calendar.")
				.addDropdown(dropDown => {
					dropDown.setDisabled(true);
				});
		} else {
			new Setting(containerEl)
				.setName("Calendar")
				.addDropdown(dropdown => {
					this.calendarNames.forEach(calendarName => dropdown.addOption(calendarName, calendarName));
					dropdown.setValue(this.plugin.settings.calendar);
					dropdown.onChange(async value => {
						this.plugin.settings.calendar = value;
						await this.plugin.updateSettings();
					});
				});
		}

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
