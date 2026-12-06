import fs from "fs";
import path from "path";
import net from "net";
import {spawn} from "child_process";
import {CdpSession} from "./cdp-client.mjs";

const OBSIDIAN_BIN =
	process.env.OBSIDIAN_BIN || "/Applications/Obsidian.app/Contents/MacOS/Obsidian";

export function assert(condition, message) {
	if (!condition) throw new Error(`ASSERTION FAILED: ${message}`);
}

export async function sleep(ms) {
	return new Promise(r => setTimeout(r, ms));
}

export async function waitFor(fn, label, timeoutMs = 15000, intervalMs = 250) {
	const start = Date.now();
	while (Date.now() - start < timeoutMs) {
		const val = await fn();
		if (val) return val;
		await sleep(intervalMs);
	}
	throw new Error(`Timed out waiting for: ${label}`);
}

export async function getFreePort() {
	return new Promise((resolve, reject) => {
		const srv = net.createServer();
		srv.on("error", reject);
		srv.listen(0, "127.0.0.1", () => {
			const port = srv.address().port;
			srv.close(() => resolve(port));
		});
	});
}

export function createIsolatedVaultWorkspace() {
	const baseDir = `/tmp/mc-e2e-${Date.now()}`;
	const userDataDir = path.join(baseDir, "userdata");
	const vaultDir = path.join(baseDir, "vault");
	const pluginDir = path.join(vaultDir, ".obsidian", "plugins", "magic-calendar");

	fs.mkdirSync(userDataDir, {recursive: true});
	fs.mkdirSync(pluginDir, {recursive: true});

	// Reuse latest local obsidian-*.asar so isolated Obsidian matches installed runtime
	const appSupportDir = path.join(process.env.HOME || "", "Library", "Application Support", "obsidian");
	if (fs.existsSync(appSupportDir)) {
		const asars = fs.readdirSync(appSupportDir).filter(f => /^obsidian-.*\.asar$/.test(f)).sort();
		const latestAsar = asars[asars.length - 1];
		if (latestAsar) {
			fs.copyFileSync(path.join(appSupportDir, latestAsar), path.join(userDataDir, latestAsar));
		}
	}

	for (const file of ["main.js", "manifest.json", "styles.css"]) {
		if (!fs.existsSync(file)) {
			throw new Error(`Missing build artifact '${file}'. Run 'npm run build' first.`);
		}
		fs.copyFileSync(file, path.join(pluginDir, file));
	}

	fs.writeFileSync(
		path.join(userDataDir, "obsidian.json"),
		JSON.stringify({
			vaults: {e2etestvault0001: {path: vaultDir, ts: Date.now(), open: true}},
		})
	);
	fs.writeFileSync(
		path.join(vaultDir, ".obsidian", "community-plugins.json"),
		JSON.stringify(["magic-calendar"])
	);
	fs.writeFileSync(
		path.join(vaultDir, "TestNote.md"),
		[
			"---",
			"title: MagicCalendar E2E Note",
			"created: 2026-05-12",
			"---",
			"# MagicCalendar E2E Test",
			"",
			"Tomorrow I'll have a business meeting at 3 PM",
			"The second of october I have a meeting with Riccardo and with Maria from 4PM to 6PM",
			"- [ ] Dentist appointment with Dr. Priya on 2026-05-13 at 16:00",
			"I won't attend the meeting tomorrow at 14:00",
			"I might have a business meeting tomorrow at 3 PM",
			"We discussed the old roadmap on 2024-01-10.",
			"- [x] Completed task on 2026-05-13 at 10:00",
			"",
			"```magic-calendar",
			"from: 2026-05-12",
			"to: 2026-05-13",
			"view: agenda",
			"hours: 8-20",
			"```",
			"",
			"`<magic> from:2026/05/12 to:2026/05/13 view:timeline`",
			"",
		].join("\n")
	);

	return {baseDir, userDataDir, vaultDir, pluginDir};
}

export async function launchIsolatedObsidian(userDataDir, debugPort) {
	if (!fs.existsSync(OBSIDIAN_BIN)) {
		throw new Error(`Obsidian binary not found at ${OBSIDIAN_BIN}. Set OBSIDIAN_BIN env var.`);
	}

	const child = spawn(
		OBSIDIAN_BIN,
		[`--user-data-dir=${userDataDir}`, `--remote-debugging-port=${debugPort}`, "--no-first-run"],
		{stdio: ["ignore", "pipe", "pipe"]}
	);

	const wsUrl = await waitFor(async () => {
		try {
			const resp = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
			if (!resp.ok) return null;
			const targets = await resp.json();
			const page = targets.find(t => t.type === "page" && t.url.includes("obsidian.md"));
			return page?.webSocketDebuggerUrl ?? null;
		} catch {
			return null;
		}
	}, "Obsidian CDP page target", 25000, 300);

	const cdp = new CdpSession(wsUrl);
	await cdp.connect();

	await waitFor(() => cdp.eval(`Boolean(window.app?.plugins)`), "Obsidian app init", 25000, 300);

	await waitFor(async () => {
		return await cdp.eval(`(() => {
			const plugin = window.app.plugins.plugins["magic-calendar"];
			if (plugin && window.app.commands.commands["magic-calendar:open-status-modal"]) {
				return true;
			}
			const doc = window.activeDocument || document;
			const trustBtn = [...doc.querySelectorAll(".modal button")].find(b =>
				/trust author/i.test(b.textContent || "")
			);
			if (trustBtn) trustBtn.click();
			return false;
		})()`);
	}, "magic-calendar plugin load & command registration", 25000, 300);

	return {child, cdp};
}

export async function shutdownObsidian(child, cdp) {
	try {
		cdp?.close();
	} catch {
		// ignore
	}
	if (child && !child.killed) {
		child.kill("SIGTERM");
		await sleep(1500);
		try {
			child.kill("SIGKILL");
		} catch {
			// already exited
		}
	}
}
