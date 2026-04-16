/**
 * gifMaker.js — animated GIF creation from browser screenshots.
 *
 * Image processing uses `jimp` (pure JavaScript — no native modules, works
 * in Electron without any rebuild step).
 *
 * GIF encoding uses system ffmpeg via child_process.
 */

'use strict';

const { execFile } = require('child_process');
const { promisify } = require('util');
const path   = require('path');
const os     = require('os');
const crypto = require('crypto');
const fse    = require('fs-extra');
const Jimp   = require('jimp');

const execFileAsync = promisify(execFile);

const GIF_W = 1024;
const GIF_H = 640;

// ── jimp-based image helpers ──────────────────────────────────────────────────

/** Resize a PNG buffer to the target dimensions. */
async function resizeFrame(buf, w = GIF_W, h = GIF_H) {
  const img = await Jimp.read(buf);
  img.cover(w, h);   // cover = resize + centre-crop (like CSS background-size:cover)
  return img.getBufferAsync(Jimp.MIME_PNG);
}

/**
 * Darken a frame by compositing a semi-transparent black overlay.
 * opacity = 0 → unchanged  |  opacity = 1 → solid black
 */
async function darkenFrame(buf, opacity, w = GIF_W, h = GIF_H) {
  const img = await Jimp.read(buf);
  img.cover(w, h);

  const alpha = Math.round(Math.max(0, Math.min(1, opacity)) * 255);
  // Jimp colour format: 0xRRGGBBAA  →  black (R=0,G=0,B=0) at given alpha
  // e.g. opacity=0.7 → alpha=179=0xB3 → Jimp sees 0x000000B3 ✓
  const veil = new Jimp(w, h, alpha);

  img.composite(veil, 0, 0, {
    mode:           Jimp.BLEND_SOURCE_OVER,
    opacitySource:  1,    // veil already encodes its opacity in the alpha channel
    opacityDest:    1,
  });

  return img.getBufferAsync(Jimp.MIME_PNG);
}

/** Return a solid-black PNG buffer. */
async function blackFrame(w = GIF_W, h = GIF_H) {
  return new Jimp(w, h, 0x000000ff).getBufferAsync(Jimp.MIME_PNG);
}

/** Escape special characters safe for printing in jimp text. */
function safeText(s) {
  return String(s).replace(/[\u0000-\u001f\u007f-\u009f]/g, '');
}

/** Add a step-label bar at the bottom of a frame. */
async function addStepLabel(buf, stepNum, description, w = GIF_W, h = GIF_H) {
  const img  = await Jimp.read(buf);
  img.cover(w, h);

  const BAR_H = 52;

  // Dark semi-transparent background bar
  const bar = new Jimp(w, BAR_H, 0x080b0fe0);  // e0 ≈ 88% opacity

  // Teal accent stripe on the left
  const accent = new Jimp(5, BAR_H, 0x00d4aaff);
  bar.composite(accent, 0, 0);

  // Load jimp's built-in Open Sans fonts (bundled, no download needed)
  const [fontSmall, fontLarge] = await Promise.all([
    Jimp.loadFont(Jimp.FONT_SANS_12_WHITE),
    Jimp.loadFont(Jimp.FONT_SANS_16_WHITE),
  ]);

  const stepLabel = `STEP ${String(stepNum).padStart(2, '0')}`;
  const maxLen    = 68;
  const desc      = safeText(
    description.length > maxLen ? description.slice(0, maxLen) + '…' : description
  );

  bar.print(fontSmall, 16, 8,  stepLabel);
  bar.print(fontLarge, 16, 28, desc, w - 32);

  img.composite(bar, 0, h - BAR_H);

  return img.getBufferAsync(Jimp.MIME_PNG);
}

/** Pick n evenly-spaced indices from an array (always includes 0 and len-1). */
function pickIndices(len, n) {
  if (len <= n) return [...Array(len).keys()];
  const set = new Set([0, len - 1]);
  for (let i = 1; i < n - 1; i++) {
    set.add(Math.round(i * (len - 1) / (n - 1)));
  }
  return [...set].sort((a, b) => a - b);
}

// ── ffmpeg helpers ────────────────────────────────────────────────────────────

let _hasFfmpeg = null;
async function hasFfmpeg() {
  if (_hasFfmpeg !== null) return _hasFfmpeg;
  try { await execFileAsync('ffmpeg', ['-version']); _hasFfmpeg = true; }
  catch { _hasFfmpeg = false; }
  return _hasFfmpeg;
}

/**
 * Write a ffmpeg concat-demuxer file with per-frame durations.
 * Gives precise per-frame timing control (faster scroll frames, slower hold frames).
 */
async function writeConcatList(entries, listPath) {
  const lines = [];
  for (const { file, dur } of entries) {
    lines.push(`file '${file.replace(/'/g, "'\\''")}'`);
    lines.push(`duration ${dur.toFixed(3)}`);
  }
  // Repeat last entry without duration (ffmpeg quirk to flush the final frame)
  const last = entries[entries.length - 1];
  lines.push(`file '${last.file.replace(/'/g, "'\\''")}'`);
  await fse.writeFile(listPath, lines.join('\n') + '\n');
}

/** Single-pass palette + encode — avoids the two-pass timebase/ABI bug. */
async function encodeGif(concatList, outputPath, w, h) {
  const fc = [
    `[0:v]scale=${w}:${h}:flags=lanczos[s]`,
    `[s]split=2[v1][v2]`,
    `[v1]palettegen=stats_mode=diff[p]`,
    `[v2][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`,
  ].join(';');

  await execFileAsync('ffmpeg', [
    '-y',
    '-f', 'concat', '-safe', '0', '-i', concatList,
    '-filter_complex', fc,
    '-loop', '0',
    outputPath,
  ]);
}

// ── public: per-step GIF ──────────────────────────────────────────────────────

/**
 * Create an animated GIF from raw PNG screenshot buffers for a single step.
 *
 * @param {Buffer[]} pngBuffers
 * @param {string}   outputPath
 * @param {object}   opts
 *   frameDur {number}   seconds each regular frame shows   (default 0.9)
 *   scrollMode {bool}   use fast per-frame timing for scroll captures
 *   width / height
 *   stepNum / description   – if provided, label bar is added to every frame
 */
async function screenshotsToGif(pngBuffers, outputPath, opts = {}) {
  const {
    frameDur    = 0.9,
    scrollMode  = false,
    width       = GIF_W,
    height      = GIF_H,
    stepNum     = null,
    description = null,
  } = opts;

  if (!pngBuffers?.length) throw new Error('No frames provided');
  await fse.ensureDir(path.dirname(outputPath));

  const tmp = path.join(os.tmpdir(), `tc-step-${crypto.randomUUID()}`);
  await fse.ensureDir(tmp);

  try {
    const entries = [];

    for (let i = 0; i < pngBuffers.length; i++) {
      let frame = await resizeFrame(pngBuffers[i], width, height);
      if (stepNum != null && description) {
        frame = await addStepLabel(frame, stepNum, description, width, height);
      }
      const fPath = path.join(tmp, `f_${String(i).padStart(4, '0')}.png`);
      await fse.writeFile(fPath, frame);

      // Scroll frames play faster so motion looks fluid; first/last frames pause longer
      const dur = scrollMode
        ? (i === 0 || i === pngBuffers.length - 1 ? 0.8 : 0.12)
        : frameDur;

      entries.push({ file: fPath, dur });
    }

    if (await hasFfmpeg()) {
      const listPath = path.join(tmp, 'list.txt');
      await writeConcatList(entries, listPath);
      await encodeGif(listPath, outputPath, width, height);
    } else {
      // Fallback: save last frame as a static PNG
      const fallback = outputPath.replace(/\.gif$/i, '.png');
      await fse.copy(entries[entries.length - 1].file, fallback);
      return fallback;
    }
  } finally {
    await fse.remove(tmp).catch(() => {});
  }

  return outputPath;
}

// ── public: master GIF ────────────────────────────────────────────────────────

/**
 * Create a MASTER GIF covering the full tutorial with fade-to-black transitions.
 *
 * @param {Array<{frames:Buffer[], stepNum:number, description:string, scrollMode:bool}>} stepData
 * @param {string} outputPath
 * @param {object} opts
 */
async function createMasterGif(stepData, outputPath, opts = {}) {
  const {
    keyFramesPerStep = 7,
    transitionCount  = 5,      // fade frames on each side of the black frame
    frameDur         = 0.85,   // seconds per regular frame
    transitionDur    = 0.18,   // seconds per transition frame
    width            = GIF_W,
    height           = GIF_H,
  } = opts;

  if (!stepData?.length) throw new Error('No step data');
  await fse.ensureDir(path.dirname(outputPath));

  const tmp = path.join(os.tmpdir(), `tc-master-${crypto.randomUUID()}`);
  await fse.ensureDir(tmp);

  try {
    const entries   = [];
    let   fileIndex = 0;

    const save = async (buf, dur) => {
      const p = path.join(tmp, `m_${String(fileIndex++).padStart(5, '0')}.png`);
      await fse.writeFile(p, buf);
      entries.push({ file: p, dur });
    };

    for (let s = 0; s < stepData.length; s++) {
      const { frames, stepNum, description, scrollMode } = stepData[s];
      if (!frames?.length) continue;

      const indices   = pickIndices(frames.length, keyFramesPerStep);
      const keyFrames = indices.map(i => frames[i]);

      for (let fi = 0; fi < keyFrames.length; fi++) {
        let frame = await resizeFrame(keyFrames[fi], width, height);
        frame = await addStepLabel(frame, stepNum, description, width, height);
        // Scroll key frames are brief so the motion reads in the master GIF too
        const dur = scrollMode && fi > 0 && fi < keyFrames.length - 1
          ? 0.14
          : frameDur;
        await save(frame, dur);
      }

      // Transition between steps (not after the last one)
      if (s < stepData.length - 1) {
        const lastBuf  = await resizeFrame(frames[frames.length - 1], width, height);
        const firstBuf = await resizeFrame(stepData[s + 1].frames[0], width, height);

        // Fade out
        for (let t = 1; t <= transitionCount; t++) {
          await save(await darkenFrame(lastBuf, t / transitionCount, width, height), transitionDur);
        }

        // Pure black
        await save(await blackFrame(width, height), 0.08);

        // Fade in
        for (let t = transitionCount; t >= 1; t--) {
          await save(await darkenFrame(firstBuf, t / transitionCount, width, height), transitionDur);
        }
      }
    }

    if (entries.length === 0) throw new Error('No frames collected for master GIF');

    const listPath = path.join(tmp, 'list.txt');
    await writeConcatList(entries, listPath);
    await encodeGif(listPath, outputPath, width, height);

  } finally {
    await fse.remove(tmp).catch(() => {});
  }

  return outputPath;
}

module.exports = { screenshotsToGif, createMasterGif, addStepLabel };
