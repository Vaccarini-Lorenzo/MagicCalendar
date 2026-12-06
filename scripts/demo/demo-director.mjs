import fs from "fs";
import path from "path";
import {spawnSync} from "child_process";
import {sleep} from "../e2e/obsidian-harness.mjs";
import {DIRECTOR_OVERLAY_SCRIPT} from "./director-overlay.mjs";

export const DEMO_VIEWPORT = {width: 1200, height: 760};

/**
 * High-framerate CDP screencast recorder + interactive mouse/keyboard director
 * backed by ffmpeg palettegen/paletteuse + gifsicle post-processing.
 */
export class DemoDirector {
	constructor(cdp, tempDir) {
		this.cdp = cdp;
		this.tempDir = tempDir;
		this.recording = false;
		this.frames = [];
		this.frameHandler = null;
		this.recordStartMs = 0;
		this.cameraKeyframes = [];
	}

	async init() {
		await this.cdp.send("Page.enable");
		await this.cdp.send("Emulation.setDeviceMetricsOverride", {
			width: DEMO_VIEWPORT.width,
			height: DEMO_VIEWPORT.height,
			deviceScaleFactor: 2,
			mobile: false,
		});
		await this.cdp.eval(DIRECTOR_OVERLAY_SCRIPT);
	}

	async injectOverlay() {
		await this.cdp.eval(DIRECTOR_OVERLAY_SCRIPT);
	}

	async setBadge(html) {
		await this.cdp.eval(`window.__mcDirector?.setBadge(${JSON.stringify(html)})`);
	}

	async showCursor(x, y) {
		await this.cdp.eval(`window.__mcDirector?.showCursor(${x}, ${y})`);
	}

	async hideCursor() {
		await this.cdp.eval(`window.__mcDirector?.hideCursor()`);
	}

	/**
	 * Smoothly animate the camera over `durationSec` to (zoom, cx, cy).
	 * Keeps keyframes strictly ordered in time for smooth cubic easing.
	 */
	cameraMove(zoom = 1, cx = 0.5, cy = 0.5, durationSec = 0.75) {
		if (!this.recording) return;
		const nowSec = (Date.now() - this.recordStartMs) / 1000;
		const prev = this.cameraKeyframes[this.cameraKeyframes.length - 1] ?? {
			t: 0,
			zoom: 1,
			cx: 0.5,
			cy: 0.5,
		};
		const startT = Math.max(nowSec, prev.t);
		if (startT > prev.t + 0.01) {
			this.cameraKeyframes.push({t: startT, zoom: prev.zoom, cx: prev.cx, cy: prev.cy});
		}
		this.cameraKeyframes.push({t: startT + Math.max(0.15, durationSec), zoom, cx, cy});
	}

	async startRecording(clipName) {
		const clipDir = path.join(this.tempDir, clipName);
		fs.rmSync(clipDir, {recursive: true, force: true});
		fs.mkdirSync(clipDir, {recursive: true});

		this.clipDir = clipDir;
		this.frames = [];
		this.cameraKeyframes = [{t: 0, zoom: 1, cx: 0.5, cy: 0.5}];
		this.recordStartMs = Date.now();
		this.recording = true;

		this.frameHandler = async event => {
			const msg = JSON.parse(String(event.data));
			if (msg.method !== "Page.screencastFrame" || !this.recording) return;
			const {data, sessionId, metadata} = msg.params;
			const ts = metadata?.timestamp ? metadata.timestamp * 1000 : Date.now();
			const idx = this.frames.length;
			const filePath = path.join(this.clipDir, `frame_${String(idx).padStart(5, "0")}.png`);
			fs.writeFileSync(filePath, Buffer.from(data, "base64"));
			this.frames.push({filePath, ts});
			try {
				await this.cdp.send("Page.screencastFrameAck", {sessionId});
			} catch {
				// session closed
			}
		};
		this.cdp.ws.addEventListener("message", this.frameHandler);

		await this.cdp.send("Page.startScreencast", {
			format: "png",
			everyNthFrame: 1,
		});
		await sleep(160);
	}

	async stopRecording() {
		await sleep(180);
		this.recording = false;
		try {
			await this.cdp.send("Page.stopScreencast");
		} catch {
			// ignore
		}
		if (this.frameHandler && this.cdp.ws) {
			this.cdp.ws.removeEventListener("message", this.frameHandler);
			this.frameHandler = null;
		}
		return {
			frames: this.frames,
			cameraKeyframes: this.cameraKeyframes,
			totalDurationSec: Math.max(1, (Date.now() - this.recordStartMs) / 1000),
		};
	}

	async moveTo(x, y, durationMs = 520) {
		await this.cdp.eval(`window.__mcDirector.moveTo(${Math.round(x)}, ${Math.round(y)}, ${durationMs})`);
		// Dispatch a real CDP mouseMoved at destination so CSS :hover & mouseenter trigger natively
		await this.cdp.send("Input.dispatchMouseEvent", {
			type: "mouseMoved",
			x: Math.round(x),
			y: Math.round(y),
			button: "none",
		});
	}

	async getRect(selector, index = 0) {
		return this.cdp.eval(`(() => {
			const els = [...document.querySelectorAll(${JSON.stringify(selector)})];
			const el = els[${index}];
			if (!el) return null;
			const r = el.getBoundingClientRect();
			return {
				left: r.left, top: r.top, right: r.right, bottom: r.bottom,
				width: r.width, height: r.height,
				cx: r.left + r.width / 2, cy: r.top + r.height / 2,
			};
		})()`);
	}

	async moveToSelector(selector, {index = 0, durationMs = 520, offsetX = 0, offsetY = 0} = {}) {
		const rect = await this.getRect(selector, index);
		if (!rect) throw new Error(`DemoDirector: selector not found: ${selector}[${index}]`);
		const tx = rect.cx + offsetX;
		const ty = rect.cy + offsetY;
		await this.moveTo(tx, ty, durationMs);
		return {x: tx, y: ty, rect};
	}

	async clickAt(x, y, {pauseAfterMs = 260} = {}) {
		const rx = Math.round(x);
		const ry = Math.round(y);
		await this.cdp.send("Input.dispatchMouseEvent", {
			type: "mouseMoved",
			x: rx,
			y: ry,
			button: "none",
		});
		const pressPromise = this.cdp.eval(`window.__mcDirector.pressVisual(110)`);
		await this.cdp.send("Input.dispatchMouseEvent", {
			type: "mousePressed",
			x: rx,
			y: ry,
			button: "left",
			clickCount: 1,
		});
		await sleep(80);
		await this.cdp.send("Input.dispatchMouseEvent", {
			type: "mouseReleased",
			x: rx,
			y: ry,
			button: "left",
			clickCount: 1,
		});
		await pressPromise;
		if (pauseAfterMs > 0) await sleep(pauseAfterMs);
	}

	async clickSelector(selector, opts = {}) {
		const {x, y, rect} = await this.moveToSelector(selector, opts);
		await sleep(opts.hoverBeforeClickMs ?? 120);
		await this.clickAt(x, y, {pauseAfterMs: opts.pauseAfterMs ?? 280});
		return rect;
	}

	async typeText(text, {minDelayMs = 28, maxDelayMs = 58} = {}) {
		for (const ch of text) {
			if (ch === "\n") {
				await this.pressKey("Enter", "Enter", 13);
			} else {
				await this.cdp.send("Input.insertText", {text: ch});
			}
			const jitter = minDelayMs + Math.floor(Math.random() * Math.max(1, maxDelayMs - minDelayMs));
			await sleep(ch === " " ? Math.round(jitter * 1.15) : jitter);
		}
	}

	/**
	 * Deterministic CodeMirror 6 editor typing: inserts one character at a time
	 * directly at the end of the CodeMirror document via Obsidian's Editor API,
	 * eliminating cursor-jump bugs from CDP Input.insertText during decoration rebuilds.
	 */
	async typeIntoEditor(text, {minDelayMs = 22, maxDelayMs = 42} = {}) {
		for (const ch of text) {
			await this.cdp.eval(`(() => {
				const editor = window.app.workspace.activeEditor?.editor;
				if (!editor) return;
				const lastLine = editor.lastLine();
				const endPos = {line: lastLine, ch: editor.getLine(lastLine).length};
				editor.replaceRange(${JSON.stringify(ch)}, endPos);
				const newLast = editor.lastLine();
				editor.setCursor({line: newLast, ch: editor.getLine(newLast).length});
			})()`);
			const jitter = minDelayMs + Math.floor(Math.random() * Math.max(1, maxDelayMs - minDelayMs));
			await sleep(ch === "\n" ? 260 : ch === " " ? Math.round(jitter * 1.15) : jitter);
		}
	}

	/**
	 * Deterministic form input typing: appends one character at a time to a focused
	 * HTMLInputElement and dispatches `input` so modal state stays 100% accurate.
	 */
	async typeIntoInput(selector, text, {minDelayMs = 20, maxDelayMs = 36, clearFirst = false} = {}) {
		if (clearFirst) {
			await this.cdp.eval(`(() => {
				const el = document.querySelector(${JSON.stringify(selector)});
				if (!el) return;
				el.focus();
				el.value = "";
				el.dispatchEvent(new Event("input", {bubbles: true}));
			})()`);
			await sleep(100);
		}
		for (const ch of text) {
			await this.cdp.eval(`(() => {
				const el = document.querySelector(${JSON.stringify(selector)});
				if (!el) return;
				el.focus();
				el.value += ${JSON.stringify(ch)};
				el.dispatchEvent(new Event("input", {bubbles: true}));
			})()`);
			const jitter = minDelayMs + Math.floor(Math.random() * Math.max(1, maxDelayMs - minDelayMs));
			await sleep(jitter);
		}
	}

	async pressKey(key, code = key, windowsVirtualKeyCode = 0, modifiers = 0) {
		await this.cdp.send("Input.dispatchKeyEvent", {
			type: "keyDown",
			key,
			code,
			windowsVirtualKeyCode,
			modifiers,
		});
		await sleep(30);
		await this.cdp.send("Input.dispatchKeyEvent", {
			type: "keyUp",
			key,
			code,
			windowsVirtualKeyCode,
			modifiers,
		});
	}

	async selectAllAndReplace(text, opts = {}) {
		await this.pressKey("a", "KeyA", 65, 4); // Meta+A on macOS
		await sleep(90);
		await this.pressKey("Backspace", "Backspace", 8);
		await sleep(90);
		await this.typeText(text, opts);
	}
}

/**
 * Assemble timestamped PNG screencast frames into a crisp, smooth, studio-framed
 * animated GIF (plus optional MP4) using Python/Pillow smooth camera easing +
 * ffmpeg high-quality palettegen/paletteuse + gifsicle lossy compression.
 */
export function renderDemoGif({frames, cameraKeyframes, outGifPath, outWidth = 960, fps = 24, crop = null}) {
	if (!frames || frames.length < 2) {
		throw new Error(`Not enough frames to render ${outGifPath} (${frames?.length ?? 0})`);
	}

	const workDir = path.dirname(frames[0].filePath);
	const manifestPath = path.join(workDir, "render_manifest.json");
	const renderedDir = path.join(workDir, "rendered");
	fs.mkdirSync(renderedDir, {recursive: true});

	fs.writeFileSync(
		manifestPath,
		JSON.stringify({frames, cameraKeyframes, outWidth, fps, crop, renderedDir})
	);

	// Use Python + Pillow for exact timestamp resampling, smooth cubic camera zoom/pan,
	// and a clean macOS-style subtle frame border with rounded corners.
	const pyScript = path.resolve("scripts/demo/compose_frames.py");
	const pyRes = spawnSync("python3", [pyScript, manifestPath], {stdio: "inherit"});
	if (pyRes.status !== 0) {
		throw new Error(`compose_frames.py failed with code ${pyRes.status}`);
	}

	const palettePath = path.join(workDir, "palette.png");
	const rawGifPath = path.join(workDir, "raw.gif");
	const pattern = path.join(renderedDir, "out_%05d.png");

	const pal = spawnSync(
		"ffmpeg",
		["-y", "-framerate", String(fps), "-i", pattern, "-vf", "palettegen=max_colors=256:stats_mode=diff", palettePath],
		{stdio: "pipe"}
	);
	if (pal.status !== 0) throw new Error(`ffmpeg palettegen failed: ${pal.stderr.toString()}`);

	const enc = spawnSync(
		"ffmpeg",
		[
			"-y", "-framerate", String(fps), "-i", pattern, "-i", palettePath,
			"-lavfi", "paletteuse=dither=sierra2_4a:diff_mode=rectangle", "-loop", "0", rawGifPath,
		],
		{stdio: "pipe"}
	);
	if (enc.status !== 0) throw new Error(`ffmpeg paletteuse failed: ${enc.stderr.toString()}`);

	fs.mkdirSync(path.dirname(outGifPath), {recursive: true});
	const opt = spawnSync("gifsicle", ["-O3", "--lossy=28", rawGifPath, "-o", outGifPath], {stdio: "pipe"});
	if (opt.status !== 0) fs.copyFileSync(rawGifPath, outGifPath);

	return {outGifPath, sizeMB: +(fs.statSync(outGifPath).size / (1024 * 1024)).toFixed(2)};
}
