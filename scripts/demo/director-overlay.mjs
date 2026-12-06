/**
 * Virtual animated cursor, smooth camera pan/zoom, click ripples, and typing
 * helpers injected into the isolated Obsidian window during demo recording.
 */

export const DIRECTOR_OVERLAY_SCRIPT = `(() => {
	if (window.__mcDirector) return;

	const style = document.createElement("style");
	style.id = "mc-director-style";
	style.textContent = \`
		#mc-director-cursor {
			position: fixed;
			top: 0;
			left: 0;
			width: 28px;
			height: 28px;
			pointer-events: none;
			z-index: 2147483646;
			transform: translate3d(-120px, -120px, 0);
			filter: drop-shadow(0 3px 6px rgba(0, 0, 0, 0.45));
			transition: opacity 220ms ease;
			will-change: transform;
		}
		#mc-director-cursor.is-pressing svg {
			transform: scale(0.86);
		}
		#mc-director-cursor svg {
			display: block;
			width: 26px;
			height: 26px;
			transform-origin: 4px 3px;
			transition: transform 90ms cubic-bezier(0.2, 0.8, 0.2, 1);
		}
		.mc-director-ripple {
			position: fixed;
			width: 14px;
			height: 14px;
			margin-left: -7px;
			margin-top: -7px;
			border-radius: 999px;
			border: 2px solid var(--interactive-accent, #7c6df2);
			background: color-mix(in srgb, var(--interactive-accent, #7c6df2) 22%, transparent);
			pointer-events: none;
			z-index: 2147483645;
			animation: mc-director-ripple-anim 520ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
		}
		@keyframes mc-director-ripple-anim {
			0% { transform: scale(0.45); opacity: 0.95; }
			100% { transform: scale(3.4); opacity: 0; }
		}
		#mc-director-drag-ghost {
			position: fixed;
			pointer-events: none;
			z-index: 2147483644;
			padding: 6px 10px;
			border-radius: 6px;
			background: color-mix(in srgb, var(--interactive-accent, #7c6df2) 26%, var(--background-primary, #1e1e1e));
			border: 1.5px solid var(--interactive-accent, #7c6df2);
			box-shadow: 0 12px 28px rgba(0, 0, 0, 0.45);
			color: var(--text-normal, #e6e6e6);
			font-size: 12px;
			font-weight: 600;
			line-height: 1.3;
			transform: translate3d(-999px, -999px, 0) rotate(-1.5deg) scale(1.03);
			opacity: 0;
			transition: opacity 140ms ease;
			white-space: nowrap;
		}
		#mc-director-drag-ghost.is-visible {
			opacity: 0.96;
		}
		#mc-director-badge {
			position: fixed;
			left: 50%;
			bottom: 24px;
			transform: translateX(-50%) translateY(10px);
			padding: 8px 16px;
			border-radius: 999px;
			background: rgba(24, 25, 32, 0.94);
			border: 1px solid rgba(255, 255, 255, 0.14);
			box-shadow: 0 10px 28px rgba(0, 0, 0, 0.5);
			backdrop-filter: blur(12px);
			color: #f0f1f5;
			font-family: var(--font-interface, -apple-system, BlinkMacSystemFont, sans-serif);
			font-size: 13px;
			font-weight: 500;
			letter-spacing: 0.01em;
			pointer-events: none;
			z-index: 2147483645;
			opacity: 0;
			transition: opacity 260ms ease, transform 260ms cubic-bezier(0.22, 1, 0.36, 1);
			white-space: nowrap;
		}
		#mc-director-badge.is-visible {
			opacity: 1;
			transform: translateX(-50%) translateY(0);
		}
		#mc-director-badge strong {
			color: #a89bff;
			font-weight: 600;
		}
	\`;
	document.head.appendChild(style);

	const cursor = document.createElement("div");
	cursor.id = "mc-director-cursor";
	cursor.innerHTML = \`<svg viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg">
		<path d="M4.2 2.8L4.2 22.2L9.4 17.2L13.1 24.7L16.3 23.1L12.6 15.8L19.8 15.8L4.2 2.8Z"
			fill="#ffffff" stroke="#111111" stroke-width="1.8" stroke-linejoin="round"/>
	</svg>\`;
	document.body.appendChild(cursor);

	const ghost = document.createElement("div");
	ghost.id = "mc-director-drag-ghost";
	document.body.appendChild(ghost);

	const badge = document.createElement("div");
	badge.id = "mc-director-badge";
	document.body.appendChild(badge);

	// Keep a steady ~20fps compositor heartbeat alive so Page.screencastFrame emits
	// regular frames even while the page is visually idle (e.g., during pauses).
	let heartbeatRaf = null;
	const heartbeatEl = document.createElement("div");
	heartbeatEl.style.cssText = "position:fixed;right:0;bottom:0;width:1px;height:1px;pointer-events:none;z-index:1;";
	document.body.appendChild(heartbeatEl);
	let tick = 0;
	const runHeartbeat = () => {
		tick = (tick + 1) % 60;
		heartbeatEl.style.opacity = String(0.01 + (tick % 2) * 0.005);
		heartbeatRaf = requestAnimationFrame(runHeartbeat);
	};
	heartbeatRaf = requestAnimationFrame(runHeartbeat);

	let x = 640;
	let y = 360;
	let cursorVisible = false;
	const setPos = (nx, ny) => {
		x = nx;
		y = ny;
		cursor.style.opacity = cursorVisible ? "1" : "0";
		cursor.style.transform = \`translate3d(\${x - 4}px, \${y - 3}px, 0)\`;
	};

	const easeInOutCubic = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

	const showRipple = (rx, ry) => {
		const el = document.createElement("div");
		el.className = "mc-director-ripple";
		el.style.left = rx + "px";
		el.style.top = ry + "px";
		document.body.appendChild(el);
		setTimeout(() => el.remove(), 560);
	};

	window.__mcDirector = {
		getPos: () => ({x, y}),
		showCursor: (nx, ny) => {
			cursorVisible = true;
			if (typeof nx === "number" && typeof ny === "number") setPos(nx, ny);
			else setPos(x, y);
		},
		hideCursor: () => {
			cursorVisible = false;
			cursor.style.opacity = "0";
		},
		setBadge: (html) => {
			if (!html) {
				badge.classList.remove("is-visible");
				return;
			}
			badge.innerHTML = html;
			badge.classList.add("is-visible");
		},
		moveTo: async (tx, ty, durationMs = 520) => {
			cursorVisible = true;
			const sx = x;
			const sy = y;
			const dx = tx - sx;
			const dy = ty - sy;
			// Subtle organic arc perpendicular to the travel vector
			const dist = Math.hypot(dx, dy);
			const arc = Math.min(34, dist * 0.08) * (dx >= 0 ? -1 : 1);
			const nx = dist > 1 ? -dy / dist : 0;
			const ny = dist > 1 ? dx / dist : 0;
			const start = performance.now();
			return new Promise(resolve => {
				const step = now => {
					const raw = Math.min(1, (now - start) / Math.max(16, durationMs));
					const e = easeInOutCubic(raw);
					const bend = Math.sin(e * Math.PI) * arc;
					setPos(sx + dx * e + nx * bend, sy + dy * e + ny * bend);
					if (raw < 1) requestAnimationFrame(step);
					else resolve({x, y});
				};
				requestAnimationFrame(step);
			});
		},
		pressVisual: async (holdMs = 110) => {
			cursor.classList.add("is-pressing");
			showRipple(x, y);
			await new Promise(r => setTimeout(r, holdMs));
			cursor.classList.remove("is-pressing");
		},
		showDragGhost: (label, gx, gy, width) => {
			ghost.textContent = label;
			if (width) ghost.style.width = width + "px";
			ghost.style.transform = \`translate3d(\${gx}px, \${gy}px, 0) rotate(-1.5deg) scale(1.03)\`;
			ghost.classList.add("is-visible");
		},
		moveDragGhost: (gx, gy) => {
			ghost.style.transform = \`translate3d(\${gx}px, \${gy}px, 0) rotate(-1.5deg) scale(1.03)\`;
		},
		hideDragGhost: () => {
			ghost.classList.remove("is-visible");
		},
		getRect: (selector) => {
			const el = document.querySelector(selector);
			if (!el) return null;
			const r = el.getBoundingClientRect();
			return {left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2};
		},
	};
})();`;
