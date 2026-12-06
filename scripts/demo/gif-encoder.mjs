import fs from "fs";
import path from "path";
import {spawnSync} from "child_process";

/**
 * Assemble timestamped PNG screencast frames into a crisp, studio-framed
 * animated GIF using compose_frames.py + ffmpeg palettegen/paletteuse + gifsicle.
 */
export function renderDemoGif({
	frames,
	cameraKeyframes,
	captionEvents = [],
	outGifPath,
	outWidth = 1080,
	fps = 20,
	crop = null,
}) {
	if (!frames || frames.length < 2) {
		throw new Error(`Not enough frames to render ${outGifPath} (${frames?.length ?? 0})`);
	}

	const workDir = path.dirname(frames[0].filePath);
	const manifestPath = path.join(workDir, "render_manifest.json");
	const renderedDir = path.join(workDir, "rendered");
	fs.mkdirSync(renderedDir, {recursive: true});

	fs.writeFileSync(
		manifestPath,
		JSON.stringify({frames, cameraKeyframes, captionEvents, outWidth, fps, crop, renderedDir})
	);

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
