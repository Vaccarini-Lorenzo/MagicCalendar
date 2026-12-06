import fs from "fs";
import path from "path";
import {startMockCalDavServer} from "../e2e/mock-caldav-server.mjs";
import {
	createIsolatedVaultWorkspace,
	getFreePort,
	launchIsolatedObsidian,
	shutdownObsidian,
} from "../e2e/obsidian-harness.mjs";
import {DemoDirector, renderDemoGif} from "./demo-director.mjs";
import {
	createDemoNotes,
	recordConnectScene,
	recordNlpSyncScene,
	seedDemoCalendarEvents,
} from "./scenes-core.mjs";
import {recordInlineCalendarScene, recordSettingsScene} from "./scenes-views.mjs";

const ALL_SCENES = ["connect", "nlp", "inline", "settings"];

function parseSelectedScenes() {
	const arg = process.argv.find(a => a.startsWith("--scenes="));
	if (!arg) return ALL_SCENES;
	return arg
		.replace("--scenes=", "")
		.split(",")
		.map(s => s.trim())
		.filter(s => ALL_SCENES.includes(s));
}

async function main() {
	const selected = parseSelectedScenes();
	if (selected.length === 0) {
		throw new Error(`No valid scenes selected. Choose from: ${ALL_SCENES.join(", ")}`);
	}

	const username = "alex.chen";
	const password = "app-demo-password";
	const caldav = await startMockCalDavServer(username, password);
	seedDemoCalendarEvents(caldav, username);
	console.log(`Mock CalDAV demo server running on ${caldav.url}`);

	const workspace = createIsolatedVaultWorkspace();
	createDemoNotes(workspace.vaultDir);

	// Clear readableLineLength so notes and embedded calendars fill the full window cleanly
	fs.writeFileSync(
		path.join(workspace.vaultDir, ".obsidian", "app.json"),
		JSON.stringify({readableLineLength: false})
	);
	fs.writeFileSync(
		path.join(workspace.vaultDir, ".obsidian", "appearance.json"),
		JSON.stringify({theme: "obsidian", baseFontSize: 16, accentColor: "#7c6df2"})
	);

	const tempFramesDir = path.join(workspace.baseDir, "demo-frames");
	fs.mkdirSync(tempFramesDir, {recursive: true});

	const outDir = path.resolve("materials");
	const outputs = [];
	let session = null;

	try {
		session = await launchIsolatedObsidian(workspace.userDataDir, await getFreePort());
		const director = new DemoDirector(session.cdp, tempFramesDir);
		await director.init();

		// If "connect" isn't in selected scenes, connect headlessly first so inline/nlp/settings work with live calendars
		if (selected.includes("connect")) {
			console.log("Recording scene: connect -> materials/ConnectCalendarDemo.gif");
			const rec = await recordConnectScene(session.cdp, director, caldav.url, username, password);
			outputs.push(
				renderDemoGif({
					...rec,
					outGifPath: path.join(outDir, "ConnectCalendarDemo.gif"),
					outWidth: 1080,
					fps: 20,
				})
			);
		} else {
			console.log("Pre-authenticating mock CalDAV headlessly...");
			await session.cdp.eval(`(async () => {
				const plugin = window.app.plugins.plugins["magic-calendar"];
				if (!plugin) return;
				await plugin.selectProviderCallback(3);
				const creds = new Map([
					["caldavServerUrl", ${JSON.stringify(caldav.url)}],
					["caldavUsername", ${JSON.stringify(username)}],
					["caldavPassword", ${JSON.stringify(password)}],
				]);
				const res = await plugin.submitCredentialsCallback(creds);
				if (!res.ok) throw new Error("Pre-auth failed: " + res.error);
			})()`);
			// Wait for calendars to finish preloading & auto-selecting default calendar
			const {waitFor} = await import("../e2e/obsidian-harness.mjs");
			await waitFor(
				() => session.cdp.eval(`window.app.plugins.plugins["magic-calendar"]?._appSetting?.calendars?.length > 0`),
				"Pre-auth calendars loaded"
			);
		}

		if (selected.includes("nlp")) {
			console.log("Recording scene: nlp -> materials/MagicCalendarNLPDemo.gif");
			const rec = await recordNlpSyncScene(session.cdp, director);
			outputs.push(
				renderDemoGif({
					...rec,
					outGifPath: path.join(outDir, "MagicCalendarNLPDemo.gif"),
					outWidth: 1080,
					fps: 20,
				})
			);
		}

		if (selected.includes("inline")) {
			// Reset calendar events to clean seeded week so the demo always shows the exact same crisp schedule
			seedDemoCalendarEvents(caldav, username);
			console.log("Recording scene: inline -> materials/InlineEventViewDemo.gif");
			const rec = await recordInlineCalendarScene(session.cdp, director);
			outputs.push(
				renderDemoGif({
					...rec,
					outGifPath: path.join(outDir, "InlineEventViewDemo.gif"),
					outWidth: 1080,
					fps: 20,
				})
			);
		}

		if (selected.includes("settings")) {
			console.log("Recording scene: settings -> materials/MagicCalendarNLPBanDemo.gif");
			const rec = await recordSettingsScene(session.cdp, director);
			outputs.push(
				renderDemoGif({
					...rec,
					outGifPath: path.join(outDir, "MagicCalendarNLPBanDemo.gif"),
					outWidth: 1080,
					fps: 20,
				})
			);
		}

		console.log("\nRendered demo assets:");
		for (const item of outputs) {
			console.log(`  - ${path.relative(process.cwd(), item.outGifPath)} (${item.sizeMB} MB)`);
		}
	} finally {
		if (session) await shutdownObsidian(session.child, session.cdp);
		await caldav.close();
		fs.rmSync(workspace.baseDir, {recursive: true, force: true});
	}
}

main().catch(err => {
	console.error(err);
	process.exit(1);
});
