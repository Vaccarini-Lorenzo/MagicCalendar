import fs from "fs";
import path from "path";
import {startMockCalDavServer} from "./mock-caldav-server.mjs";
import {
	assert,
	createIsolatedVaultWorkspace,
	getFreePort,
	launchIsolatedObsidian,
	shutdownObsidian,
	waitFor,
} from "./obsidian-harness.mjs";

async function runTests() {
	const results = [];
	const record = (name, ok, detail = "") => {
		results.push({name, ok, detail});
		console.log(`${ok ? "PASS" : "FAIL"} | ${name}${detail ? ` — ${detail}` : ""}`);
	};

	const {baseDir, userDataDir, pluginDir} = createIsolatedVaultWorkspace();
	const caldav = await startMockCalDavServer("alice@example.com", "app-pass-1234");
	console.log(`Mock CalDAV server running on ${caldav.url}`);

	let child = null;
	let cdp = null;

	try {
		const session = await launchIsolatedObsidian(userDataDir, await getFreePort());
		child = session.child;
		cdp = session.cdp;

		// 1. Plugin boot, commands & SecretStorage check
		const bootInfo = await cdp.eval(`(() => {
			const plugin = window.app.plugins.plugins["magic-calendar"];
			const cmds = Object.keys(window.app.commands.commands).filter(k => k.startsWith("magic-calendar:"));
			return {
				loaded: Boolean(plugin),
				hasSecretStorage: Boolean(window.app.secretStorage),
				commands: cmds,
				ribbonExists: Boolean(document.querySelector('[aria-label="MagicCalendar"]')),
			};
		})()`);
		assert(bootInfo.loaded, "Plugin failed to load");
		assert(bootInfo.hasSecretStorage, "Obsidian SecretStorage API not available");
		assert(bootInfo.commands.includes("magic-calendar:open-status-modal"), "open-status-modal command missing");
		assert(bootInfo.commands.includes("magic-calendar:refresh-calendar-views"), "refresh-calendar-views command missing");
		assert(bootInfo.ribbonExists, "Ribbon icon missing");
		record("1. Isolated Obsidian boot, plugin load & commands", true, bootInfo.commands.join(", "));

		// 2. Open StatusModal via command -> verify 3 providers
		await cdp.eval(`window.app.commands.executeCommandById("magic-calendar:open-status-modal")`);
		const providerLabels = await waitFor(
			() =>
				cdp.eval(`(() => {
					const root = window.app.plugins.plugins["magic-calendar"]._statusModal.contentEl;
					const labels = [...root.querySelectorAll(".magicCalendarServiceProviderLabel")].map(el => el.textContent);
					return labels.length === 3 ? labels : null;
				})()`),
			"3 provider buttons in StatusModal"
		);
		assert(
			JSON.stringify(providerLabels) === JSON.stringify(["iCloud", "Google", "CalDAV"]),
			`Unexpected providers: ${JSON.stringify(providerLabels)}`
		);
		record("2. StatusModal opens with iCloud / Google / CalDAV providers", true, providerLabels.join(", "));

		// 3. Connect to live mock CalDAV server via modal form
		await cdp.eval(`window.app.plugins.plugins["magic-calendar"]._statusModal.contentEl.querySelector('.magicCalendarServiceProviderButton[title="CalDAV"]').click()`);
		await waitFor(
			() => cdp.eval(`window.app.plugins.plugins["magic-calendar"]._statusModal.contentEl.querySelector("h1")?.textContent === "Connect CalDAV Calendar"`),
			"CalDAV login form"
		);
		await cdp.eval(`(() => {
			const root = window.app.plugins.plugins["magic-calendar"]._statusModal.contentEl;
			const inputs = [...root.querySelectorAll("input")];
			const setVal = (el, val) => {
				el.value = val;
				el.dispatchEvent(new Event("input", {bubbles: true}));
			};
			setVal(inputs[0], ${JSON.stringify(caldav.url)});
			setVal(inputs[1], ${JSON.stringify(caldav.username)});
			setVal(inputs[2], ${JSON.stringify(caldav.password)});
			[...root.querySelectorAll("button")].find(b => b.textContent === "Connect").click();
		})()`);
		await waitFor(
			() => cdp.eval(`window.app.plugins.plugins["magic-calendar"]._statusModal.contentEl.querySelector("h1")?.textContent === "Connected"`),
			"CalDAV Connected state"
		);
		const calState = await waitFor(
			() =>
				cdp.eval(`(() => {
					const plugin = window.app.plugins.plugins["magic-calendar"];
					const cals = plugin._cloudController?.getCalendars?.() || [];
					return cals.length >= 2 && plugin.settings.calendar !== "none"
						? {calendars: cals, selected: plugin.settings.calendar}
						: null;
				})()`),
			"CalDAV calendar preload & auto-selection"
		);
		assert(calState.calendars.some(c => c.name === "Personal"), "Personal calendar not discovered");
		assert(calState.calendars.some(c => c.name === "Work"), "Work calendar not discovered");
		record("3. Live CalDAV login + PROPFIND discovery + auto-select calendar", true, `[${calState.calendars.map(c => c.name).join(", ")}]`);
		await cdp.eval(`window.app.plugins.plugins["magic-calendar"]._statusModal.close()`);

		// 4. Verify SecretStorage persistence & zero plaintext secrets in data.json
		const dataJsonPath = path.join(pluginDir, "data.json");
		const dataJson = JSON.parse(fs.readFileSync(dataJsonPath, "utf8"));
		assert(!JSON.stringify(dataJson).includes(caldav.password), "Password leaked into data.json!");
		assert(!("key" in dataJson) && !("iv" in dataJson), "Legacy AES key/iv still in data.json!");
		const storedSecretCheck = await cdp.eval(`({
			serverUrl: window.app.secretStorage.getSecret("magic-calendar-caldav-server-url"),
			username: window.app.secretStorage.getSecret("magic-calendar-caldav-username"),
			hasPassword: Boolean(window.app.secretStorage.getSecret("magic-calendar-caldav-password")),
		})`);
		assert(storedSecretCheck.serverUrl === caldav.url && storedSecretCheck.username === caldav.username && storedSecretCheck.hasPassword, "Secrets missing from SecretStorage");
		record("4. SecretStorage persistence & clean data.json", true, "Secrets stored via Obsidian SecretStorage only");

		// 5. Reading View renders live CalDAV REPORT event
		await cdp.eval(`(async () => {
			const file = window.app.vault.getAbstractFileByPath("TestNote.md");
			await window.app.workspace.getLeaf(false).openFile(file, {state: {mode: "preview"}});
		})()`);
		const renderedEventText = await waitFor(
			() =>
				cdp.eval(`(() => {
					const boxes = [...document.querySelectorAll("table.magicCalendarTable .magicCalendarEventBox")];
					return boxes.length > 0 ? boxes.map(b => b.textContent.trim()) : null;
				})()`),
			"Inline calendar table rendering seed CalDAV event"
		);
		assert(renderedEventText.includes("Morning Standup"), `Expected 'Morning Standup', got ${JSON.stringify(renderedEventText)}`);
		record("5. Inline calendar view renders live CalDAV REPORT event", true, renderedEventText.join(", "));

		// 6 & 7. NLP highlight widget detects sentence & Sync sends real CalDAV PUT + writes processed-events.json
		await cdp.eval(`(async () => {
			const leaf = window.app.workspace.activeLeaf;
			await leaf.setViewState({type: "markdown", state: {...leaf.getViewState().state, mode: "source"}});
		})()`);
		const widgetFound = await waitFor(
			() =>
				cdp.eval(`(() => {
					const syncBtn = [...document.querySelectorAll(".magicCalendarSyncButton")].find(b => b.textContent === "Sync");
					const details = [...document.querySelectorAll(".magicCalendarEventDataBar")].map(e => e.textContent.trim());
					return syncBtn ? {details} : null;
				})()`),
			"NLP highlight widget in CodeMirror 6 editor"
		);
		record("6. NLP editor widget detects natural-language event", true, widgetFound.details.join(" | "));

		const eventsBeforePut = caldav.events.size;
		await cdp.eval(`[...document.querySelectorAll(".magicCalendarSyncButton")].find(b => b.textContent === "Sync").click()`);
		await waitFor(() => caldav.events.size > eventsBeforePut, "CalDAV PUT request for synced NLP event");
		const processedPath = path.join(pluginDir, "processed-events.json");
		const processedData = await waitFor(() => {
			if (!fs.existsSync(processedPath)) return null;
			try {
				const raw = fs.readFileSync(processedPath, "utf8");
				return raw.trim() ? JSON.parse(raw) : null;
			} catch {
				return null;
			}
		}, "processed-events.json written via vault.adapter");
		assert(processedData.events.length === 1, `Expected 1 processed event, got ${processedData.events.length}`);
		record("7. Clicking Sync sends real CalDAV PUT & writes processed-events.json", true, `title="${processedData.events[0].eventNoun}"`);

		// 8. Settings tab dropdown & banned pattern persistence
		await cdp.eval(`(() => {
			window.app.setting.open();
			window.app.setting.openTabById("magic-calendar");
		})()`);
		const settingsCheck = await waitFor(
			() =>
				cdp.eval(`(() => {
					const tabEl = window.app.plugins.plugins["magic-calendar"]._appSetting.containerEl;
					const options = [...tabEl.querySelectorAll("select option")].map(o => o.textContent);
					return options.length >= 2 ? {options} : null;
				})()`),
			"Settings tab target calendar dropdown"
		);
		assert(settingsCheck.options.includes("Personal") && settingsCheck.options.includes("Work"), "Dropdown missing calendars");
		await cdp.eval(`(() => {
			const tabEl = window.app.plugins.plugins["magic-calendar"]._appSetting.containerEl;
			const input = tabEl.querySelector('input[placeholder="Banned pattern"]');
			input.value = "DO_NOT_SYNC";
			input.dispatchEvent(new Event("input", {bubbles: true}));
			input.closest(".setting-item").querySelector("button").click();
		})()`);
		await waitFor(() => {
			const saved = JSON.parse(fs.readFileSync(dataJsonPath, "utf8"));
			return Array.isArray(saved.bannedPatterns) && saved.bannedPatterns.includes("DO_NOT_SYNC");
		}, "Banned pattern persisted to data.json");
		record("8. Settings tab dropdown & banned pattern persistence", true, settingsCheck.options.join(", "));

		// 9. Restart isolated Obsidian -> verify auto-login from SecretStorage
		const preRestartErrors = [...cdp.consoleErrors, ...cdp.pageExceptions];
		await shutdownObsidian(child, cdp);
		child = null;
		cdp = null;

		const session2 = await launchIsolatedObsidian(userDataDir, await getFreePort());
		child = session2.child;
		cdp = session2.cdp;

		const autoLoginState = await waitFor(
			() =>
				cdp.eval(`(() => {
					const plugin = window.app.plugins.plugins["magic-calendar"];
					const cals = plugin._cloudController?.getCalendars?.() || [];
					return cals.length >= 2 ? {calendars: cals.map(c => c.name)} : null;
				})()`),
			"Auto-login from SecretStorage after restart",
			20000
		);
		record("9. Auto-login after full Obsidian restart via SecretStorage", true, autoLoginState.calendars.join(", "));

		// 10. Disconnect + Google BYO OAuth form validation
		await cdp.eval(`(async () => {
			const plugin = window.app.plugins.plugins["magic-calendar"];
			plugin.openStatusModal();
			await plugin.selectProviderCallback(0);
		})()`);
		await waitFor(
			() => cdp.eval(`window.app.plugins.plugins["magic-calendar"]._statusModal.contentEl.querySelectorAll(".magicCalendarServiceProviderButton").length === 3`),
			"Provider selector after disconnect"
		);
		await cdp.eval(`window.app.plugins.plugins["magic-calendar"]._statusModal.contentEl.querySelector('.magicCalendarServiceProviderButton[title="Google"]').click()`);
		await waitFor(
			() => cdp.eval(`window.app.plugins.plugins["magic-calendar"]._statusModal.contentEl.querySelector("h1")?.textContent === "Connect Google Calendar"`),
			"Google BYO OAuth screen"
		);
		await cdp.eval(`[...window.app.plugins.plugins["magic-calendar"]._statusModal.contentEl.querySelectorAll("button")].find(b => b.textContent === "Sign in with Google").click()`);
		const googleErrText = await waitFor(
			() =>
				cdp.eval(`(() => {
					const root = window.app.plugins.plugins["magic-calendar"]._statusModal.contentEl;
					return root.querySelector("h1")?.textContent === "Connection error" ? root.querySelector("p")?.textContent : null;
				})()`),
			"Google missing-credentials error screen"
		);
		assert(googleErrText.includes("Client ID"), `Unexpected Google error: ${googleErrText}`);
		record("10. Disconnect + Google BYO OAuth form validation", true, googleErrText);

		// 11. Zero console / uncaught errors across both sessions
		const allErrors = [...preRestartErrors, ...cdp.consoleErrors, ...cdp.pageExceptions];
		record("11. Console & uncaught exception check", allErrors.length === 0, allErrors.length === 0 ? "0 errors" : allErrors.join(" ; "));
		assert(allErrors.length === 0, `Uncaught errors during live session: ${allErrors.join("\n")}`);
	} finally {
		await shutdownObsidian(child, cdp);
		await caldav.close();
		fs.rmSync(baseDir, {recursive: true, force: true});
	}

	console.log(`\nSummary: ${results.filter(r => r.ok).length}/${results.length} live Obsidian E2E checks passed.`);
}

runTests().catch(err => {
	console.error("\nLIVE E2E FAILED:", err);
	process.exit(1);
});
