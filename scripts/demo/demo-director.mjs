import fs from "fs";
import path from "path";
import {sleep} from "../e2e/obsidian-harness.mjs";
import {DIRECTOR_OVERLAY_SCRIPT} from "./director-overlay.mjs";
export {renderDemoGif} from "./gif-encoder.mjs";

export const DEMO_VIEWPORT = {width: 1280, height: 820};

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
		this.captionEvents = [];
	}

	async init() {
		await this.cdp.send("Page.enable");
		// Resize the actual Electron BrowserWindow so it is never tiny or clipped on screen
		await this.cdp.eval(`(() => {
			try {
				const {getCurrentWindow} = require("electron").remote || require("@electron/remote");
				const win = getCurrentWindow();
				win.setSize(${DEMO_VIEWPORT.width}, ${DEMO_VIEWPORT.height});
				win.center();
			} catch {
				try { window.resizeTo(${DEMO_VIEWPORT.width}, ${DEMO_VIEWPORT.height}); } catch {}
			}
		})()`);
		await sleep(250);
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

	async setBadge(text) {
		if (!this.recording) return;
		this.captionEvents.push({
			t: (Date.now() - this.recordStartMs) / 1000,
			text: String(text || "").replace(/<[^>]+>/g, ""),
		});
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
		this.captionEvents = [];
		this.recordStartMs = Date.now();
		this.recording = true;

		this.frameHandler = async event => {
			const msg = JSON.parse(String(event.data));
			if (msg.method !== "Page.screencastFrame" || !this.recording) return;
			const {data, sessionId} = msg.params;
			const ts = Date.now();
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
			everyNthFrame: 2,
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
			captionEvents: this.captionEvents,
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
			const els = [...document.querySelectorAll(${JSON.stringify(selector)})].filter(el => {
				const r = el.getBoundingClientRect();
				return r.width > 0 && r.height > 0;
			});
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

	async typeIntoEditor(text, {minDelayMs = 46, maxDelayMs = 74, newlinePauseMs = 680} = {}) {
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
			await sleep(ch === "\n" ? newlinePauseMs : ch === " " ? Math.round(jitter * 1.2) : jitter);
		}
	}

	async typeIntoInput(selector, text, {minDelayMs = 42, maxDelayMs = 68, clearFirst = false} = {}) {
		if (clearFirst) {
			await this.cdp.eval(`(() => {
				const el = document.querySelector(${JSON.stringify(selector)});
				if (!el) return;
				el.focus();
				el.value = "";
				el.dispatchEvent(new Event("input", {bubbles: true}));
			})()`);
			await sleep(160);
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
