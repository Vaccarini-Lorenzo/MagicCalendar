import fs from "fs";
import path from "path";

function loadEnvFile(envPath = ".env") {
	if (!fs.existsSync(envPath)) return;
	const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
	for (const line of lines) {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith("#")) continue;
		const eqIndex = trimmed.indexOf("=");
		if (eqIndex <= 0) continue;
		const key = trimmed.slice(0, eqIndex).trim();
		let value = trimmed.slice(eqIndex + 1).trim();
		if (
			(value.startsWith("\"") && value.endsWith("\"")) ||
			(value.startsWith("'") && value.endsWith("'"))
		) {
			value = value.slice(1, -1);
		}
		if (process.env[key] === undefined) {
			process.env[key] = value;
		}
	}
}

loadEnvFile();

const pluginsDir = process.env.OBSIDIAN_VAULT_PLUGINS_DIR;
if (!pluginsDir) {
	throw new Error(
		"Missing required environment variable OBSIDIAN_VAULT_PLUGINS_DIR. Set it in .env or your shell."
	);
}

const targetDir = path.join(pluginsDir, "magic-calendar");
fs.mkdirSync(targetDir, {recursive: true});

for (const file of ["main.js", "manifest.json", "styles.css"]) {
	if (!fs.existsSync(file)) {
		throw new Error(`Expected build artifact '${file}' not found. Run build first.`);
	}
	fs.copyFileSync(file, path.join(targetDir, file));
}

console.log(`Copied plugin files to ${targetDir}`);
