#!/usr/bin/env python3
"""
Resample variable-timing CDP screencast PNG frames onto a smooth constant-FPS
timeline, apply optional smooth cubic camera zoom/pan keyframes, and wrap each
frame in a subtle studio presentation canvas (clean dark backdrop, rounded window
corners, soft drop shadow).
"""

import json
import math
import os
import sys
from PIL import Image, ImageDraw, ImageFilter


def ease_in_out_cubic(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return 4 * t * t * t if t < 0.5 else 1 - math.pow(-2 * t + 2, 3) / 2


def eval_camera(keyframes, t: float):
    if not keyframes:
        return 1.0, 0.5, 0.5
    if t <= keyframes[0]["t"]:
        k = keyframes[0]
        return float(k["zoom"]), float(k["cx"]), float(k["cy"])
    for i in range(len(keyframes) - 1):
        a = keyframes[i]
        b = keyframes[i + 1]
        if a["t"] <= t <= b["t"]:
            span = max(1e-6, b["t"] - a["t"])
            e = ease_in_out_cubic((t - a["t"]) / span)
            zoom = a["zoom"] + (b["zoom"] - a["zoom"]) * e
            cx = a["cx"] + (b["cx"] - a["cx"]) * e
            cy = a["cy"] + (b["cy"] - a["cy"]) * e
            return float(zoom), float(cx), float(cy)
    k = keyframes[-1]
    return float(k["zoom"]), float(k["cx"]), float(k["cy"])


def build_studio_backdrop(canvas_w: int, canvas_h: int, win_w: int, win_h: int, pad_x: int, pad_y: int, radius: int):
    # Subtle architectural dark slate-indigo radial backdrop
    bg = Image.new("RGB", (canvas_w, canvas_h), (18, 19, 24))
    draw = ImageDraw.Draw(bg)

    # Soft vignette gradient (fast row-band interpolation)
    for y in range(canvas_h):
        ny = y / max(1, canvas_h - 1)
        r = int(20 + 10 * (1 - abs(ny - 0.35)))
        g = int(21 + 11 * (1 - abs(ny - 0.35)))
        b = int(28 + 18 * (1 - abs(ny - 0.35)))
        draw.line([(0, y), (canvas_w, y)], fill=(r, g, b))

    # Soft drop shadow under the window frame
    shadow = Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 0))
    sdraw = ImageDraw.Draw(shadow)
    sdraw.rounded_rectangle(
        [pad_x, pad_y + 10, pad_x + win_w, pad_y + win_h + 10],
        radius=radius,
        fill=(0, 0, 0, 150),
    )
    shadow = shadow.filter(ImageFilter.GaussianBlur(radius=18))
    bg_rgba = bg.convert("RGBA")
    bg_rgba = Image.alpha_composite(bg_rgba, shadow)

    # Window corner alpha mask
    mask = Image.new("L", (win_w, win_h), 0)
    mdraw = ImageDraw.Draw(mask)
    mdraw.rounded_rectangle([0, 0, win_w - 1, win_h - 1], radius=radius, fill=255)

    # Crisp 1px window border overlay
    border = Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 0))
    bdraw = ImageDraw.Draw(border)
    bdraw.rounded_rectangle(
        [pad_x, pad_y, pad_x + win_w - 1, pad_y + win_h - 1],
        radius=radius,
        outline=(255, 255, 255, 34),
        width=1,
    )

    return bg_rgba, mask, border


def main():
    manifest_path = sys.argv[1]
    with open(manifest_path, "r", encoding="utf-8") as f:
        cfg = json.load(f)

    frames = cfg["frames"]
    keyframes = cfg.get("cameraKeyframes") or []
    out_width = int(cfg.get("outWidth", 960))
    fps = int(cfg.get("fps", 24))
    crop = cfg.get("crop")
    rendered_dir = cfg["renderedDir"]

    t0 = frames[0]["ts"]
    rel_times = [(fr["ts"] - t0) / 1000.0 for fr in frames]
    total_dur = max(0.5, rel_times[-1] + 0.45)  # hold last frame cleanly before loop

    sample = Image.open(frames[0]["filePath"]).convert("RGB")
    src_w, src_h = sample.size

    # Optional initial region crop (in normalized 0..1 coordinates)
    if crop:
        base_x = int(crop["x"] * src_w)
        base_y = int(crop["y"] * src_h)
        base_w = int(crop["w"] * src_w)
        base_h = int(crop["h"] * src_h)
    else:
        base_x, base_y, base_w, base_h = 0, 0, src_w, src_h

    pad_x = 24
    pad_y = 22
    win_w = out_width - pad_x * 2
    win_h = int(round(win_w * (base_h / base_w)))
    # Ensure even dimensions for video encoders
    win_w += win_w % 2
    win_h += win_h % 2
    canvas_w = win_w + pad_x * 2
    canvas_h = win_h + pad_y * 2
    radius = 12

    backdrop, mask, border = build_studio_backdrop(
        canvas_w, canvas_h, win_w, win_h, pad_x, pad_y, radius
    )

    total_out_frames = int(math.ceil(total_dur * fps))
    src_idx = 0
    cached_idx = -1
    cached_img = None

    for out_i in range(total_out_frames):
        t = out_i / fps
        while src_idx + 1 < len(rel_times) and rel_times[src_idx + 1] <= t:
            src_idx += 1

        if cached_idx != src_idx:
            cached_img = Image.open(frames[src_idx]["filePath"]).convert("RGB")
            if crop:
                cached_img = cached_img.crop((base_x, base_y, base_x + base_w, base_y + base_h))
            cached_idx = src_idx

        zoom, cx, cy = eval_camera(keyframes, t)
        if zoom > 1.001:
            zw = base_w / zoom
            zh = base_h / zoom
            x0 = max(0.0, min(base_w - zw, cx * base_w - zw / 2.0))
            y0 = max(0.0, min(base_h - zh, cy * base_h - zh / 2.0))
            view = cached_img.crop((x0, y0, x0 + zw, y0 + zh))
        else:
            view = cached_img

        resized = view.resize((win_w, win_h), Image.Resampling.LANCZOS)
        frame = backdrop.copy()
        frame.paste(resized, (pad_x, pad_y), mask)
        frame = Image.alpha_composite(frame, border).convert("RGB")

        out_path = os.path.join(rendered_dir, f"out_{out_i:05d}.png")
        frame.save(out_path, format="PNG", optimize=False)

    print(
        f"Composed {total_out_frames} frames ({canvas_w}x{canvas_h} @ {fps}fps, {total_dur:.2f}s) from {len(frames)} raw captures."
    )


if __name__ == "__main__":
    main()
