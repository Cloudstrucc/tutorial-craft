/**
 * tutorialAgent.js — drives a headless browser, captures richly-animated
 * per-step GIFs and a full-tutorial master GIF.
 *
 * Capture strategy per action type:
 *   navigate  — frames during page load (loading states → settled)
 *   click     — before highlight + post-click transition frames
 *   fill      — character-by-character typing animation frames
 *   scroll    — smooth-scroll via JS, captured at 80 ms intervals
 *   hover     — before/after hover reveal
 *   wait/press/screenshot — standard before+after capture
 */

'use strict';

const { chromium, firefox, webkit } = require('playwright');
const path = require('path');
const fse  = require('fs-extra');

const { screenshotsToGif, createMasterGif } = require('./gifMaker');
const { writeMarkdown }  = require('./markdownWriter');

const VIEWPORT    = { width: 1280, height: 800 };

// ── timing constants ──────────────────────────────────────────────────────────
const SCROLL_INCREMENT_PX  = 70;   // pixels per wheel tick
const SCROLL_STEPS         = 12;   // ticks to reach ~840px scroll
const SCROLL_TICK_MS       = 80;   // ms between ticks
const TYPE_CHAR_DELAY_MS   = 45;   // ms between keystrokes
const LOAD_POLL_INTERVAL_MS = 280; // ms between screenshots during page load
const LOAD_POLL_COUNT      = 10;   // how many polls during load
const POST_ACTION_FRAMES   = 10;   // frames captured after most actions
const POST_ACTION_INTERVAL = 300;  // ms between post-action frames

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
function ts() {
  const d = new Date();
  return `${String(d.getMinutes()).padStart(2,'0')}:${String(d.getSeconds()).padStart(2,'0')}`;
}
function log(job, level, msg) {
  const evt = { type: 'log', level, message: msg, ts: ts(), ms: Date.now() };
  job.emit(evt);
  process.stdout.write(`[${level}] ${msg}\n`);
}

// ── selector heuristics ───────────────────────────────────────────────────────

async function tryClick(page, target) {
  const t = target.trim();
  // 1. Role-based (most reliable)
  for (const role of ['button','link','menuitem','tab','option','checkbox','radio']) {
    try {
      const loc = page.getByRole(role, { name: new RegExp(t, 'i') }).first();
      if (await loc.isVisible({ timeout: 2500 })) { await loc.click({ timeout: 5000 }); return true; }
    } catch {}
  }
  // 2. Text
  try {
    const loc = page.getByText(new RegExp(t, 'i')).first();
    if (await loc.isVisible({ timeout: 2500 })) { await loc.click({ timeout: 5000 }); return true; }
  } catch {}
  // 3. ARIA / attribute selectors
  for (const sel of [
    `[aria-label*="${t}" i]`, `[title*="${t}" i]`, `[value*="${t}" i]`,
    `input[type="submit"]`, `button[type="submit"]`,
  ]) {
    try {
      const el = page.locator(sel).first();
      if (await el.isVisible({ timeout: 1500 })) { await el.click({ timeout: 4000 }); return true; }
    } catch {}
  }
  return false;
}

async function tryFill(page, selector, value) {
  const patterns = [
    `input[name*="${selector}" i]`,
    `input[id*="${selector}" i]`,
    `input[placeholder*="${selector}" i]`,
    `input[type="${selector}"]`,
    `textarea[name*="${selector}" i]`,
    `[aria-label*="${selector}" i]`,
    `[data-testid*="${selector}" i]`,
  ];
  for (const sel of patterns) {
    try {
      const el = page.locator(sel).first();
      if (await el.isVisible({ timeout: 1500 })) {
        await el.click();
        await el.selectText().catch(() => {});
        await el.pressSequentially(value, { delay: TYPE_CHAR_DELAY_MS });
        return el;
      }
    } catch {}
  }
  // Fallback: getByLabel
  try {
    const el = page.getByLabel(new RegExp(selector, 'i')).first();
    await el.click();
    await el.pressSequentially(value, { delay: TYPE_CHAR_DELAY_MS });
    return el;
  } catch {}
  return null;
}

// ── screenshot wrapper ────────────────────────────────────────────────────────

async function shot(page) {
  try { return await page.screenshot({ type: 'png', fullPage: false }); }
  catch { return null; }
}

async function shotN(page, n, interval) {
  const frames = [];
  for (let i = 0; i < n; i++) {
    const s = await shot(page);
    if (s) frames.push(s);
    if (i < n - 1) await sleep(interval);
  }
  return frames;
}

// ── per-action capture ────────────────────────────────────────────────────────

async function captureNavigate(page, step) {
  const frames = [];
  const beforeNav = await shot(page);
  if (beforeNav) frames.push(beforeNav);

  log_step(`page.goto("${step.url}")`);
  // Start navigation but don't await completion yet — we want to capture the load
  const navPromise = page.goto(step.url, { waitUntil: 'commit', timeout: 30000 });

  // Poll screenshots during the page load
  for (let i = 0; i < LOAD_POLL_COUNT; i++) {
    await sleep(LOAD_POLL_INTERVAL_MS);
    const s = await shot(page);
    if (s) frames.push(s);
  }

  await navPromise.catch(() => {});
  await sleep(400);
  // Wait for network quiet but don't block long
  try { await page.waitForLoadState('networkidle', { timeout: 6000 }); } catch {}

  // 3 final frames of the settled page
  for (let i = 0; i < 3; i++) {
    const s = await shot(page);
    if (s) frames.push(s);
    await sleep(150);
  }

  return { frames, scrollMode: false };

  function log_step(m) { /* captured from outer scope in runAgent */ }
}

async function captureClick(page, step) {
  const frames = [];

  // 2 "before" frames so viewer sees the context
  const b1 = await shot(page); if (b1) { frames.push(b1); frames.push(b1); }

  const clicked = await tryClick(page, step.target);

  // Post-click: capture transition / page load
  for (let i = 0; i < POST_ACTION_FRAMES; i++) {
    await sleep(POST_ACTION_INTERVAL);
    const s = await shot(page);
    if (s) frames.push(s);
  }

  return { frames, scrollMode: false, success: clicked };
}

async function captureFill(page, step) {
  const frames = [];

  // Before fill
  const before = await shot(page);
  if (before) frames.push(before);

  // Find and fill field — pressSequentially types with delay so we can poll
  let typeCount = 0;
  const pollInterval = Math.max(
    Math.floor((step.value?.length || 1) * TYPE_CHAR_DELAY_MS / 5),
    80
  );

  // Start typing in background
  let fillDone = false;
  tryFill(page, step.selector, step.value || '').then(() => { fillDone = true; });

  // Poll screenshots while typing
  const maxPolls = 20;
  for (let i = 0; i < maxPolls; i++) {
    await sleep(pollInterval);
    const s = await shot(page);
    if (s) frames.push(s);
    if (fillDone) break;
  }

  // A couple of final frames showing the completed field
  await sleep(200);
  const f1 = await shot(page); if (f1) { frames.push(f1); frames.push(f1); }

  return { frames, scrollMode: false };
}

async function captureScroll(page, step) {
  const frames = [];
  const direction = step.direction === 'up' ? -1 : 1;
  const totalPixels = direction * SCROLL_STEPS * SCROLL_INCREMENT_PX;

  // Trigger smooth-scroll via JS
  await page.evaluate((px) => {
    window.scrollBy({ top: px, behavior: 'smooth' });
  }, totalPixels);

  // Capture during the ~1s smooth scroll animation
  for (let i = 0; i < SCROLL_STEPS + 4; i++) {
    await sleep(SCROLL_TICK_MS);
    const s = await shot(page);
    if (s) frames.push(s);
  }

  // 2 settled frames (held longer in GIF)
  await sleep(250);
  const f = await shot(page);
  if (f) { frames.push(f); frames.push(f); }

  return { frames, scrollMode: true };
}

async function captureGeneric(page, step) {
  const frames = [];
  const before = await shot(page);
  if (before) frames.push(before);

  switch (step.action) {
    case 'wait':
      await sleep(step.ms || 1000);
      break;
    case 'hover':
      try {
        const loc = page.getByText(new RegExp(step.target || '', 'i')).first();
        await loc.hover({ timeout: 3000 });
      } catch {}
      break;
    case 'press':
      await page.keyboard.press(step.key || 'Enter');
      break;
    case 'screenshot':
    case 'observe':
    default:
      break;
  }

  const after = await shotN(page, 5, POST_ACTION_INTERVAL);
  frames.push(...after);
  return { frames, scrollMode: false };
}

// ── main agent ────────────────────────────────────────────────────────────────

async function runAgent(job) {
  job.status = 'running';
  log(job, 'init', `Starting agent · ${job.steps.length} steps`);

  const assetsDir = path.join(job.outputDir, 'assets');
  await fse.ensureDir(assetsDir);

  const browserMap = { chromium, firefox, webkit };
  const browserType = browserMap[job.options?.browser] || chromium;
  log(job, 'info', `Launching ${job.options?.browser || 'chromium'} (headless)`);

  const browser = await browserType.launch({ headless: true });
  const context = await browser.newContext({
    viewport: VIEWPORT,
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/121 Safari/537.36',
    locale: 'en-US',
  });
  const page = await context.newPage();
  page.on('console', m => { if (m.type() === 'error') log(job, 'warn', `[browser] ${m.text()}`); });

  // Collect step data for master GIF
  const masterData = [];

  try {
    for (let i = 0; i < job.steps.length; i++) {
      const step = job.steps[i];
      step.status = 'active';
      job.currentStep = i;
      job.progress = Math.round((i / job.steps.length) * 88);

      job.emit({ type: 'step_start', stepIndex: i, description: step.description,
                 total: job.steps.length, progress: job.progress, ts: ts() });

      log(job, 'step', `▶ Step ${i+1}/${job.steps.length} — ${step.description}`);

      let result = { frames: [], scrollMode: false };

      try {
        switch (step.action) {
          case 'navigate':
            result = await captureNavigate(page, step);
            log(job, 'highlight', `Page loaded · "${await page.title()}"`);
            break;
          case 'click':
            result = await captureClick(page, step);
            if (!result.success) log(job, 'warn', `Element "${step.target}" not found`);
            else log(job, 'highlight', `Clicked "${step.target}"`);
            break;
          case 'fill':
            result = await captureFill(page, step);
            log(job, 'highlight', `Filled "${step.selector}"`);
            break;
          case 'scroll':
            result = await captureScroll(page, step);
            log(job, 'highlight', `Scrolled ${step.direction}`);
            break;
          default:
            result = await captureGeneric(page, step);
        }
      } catch (err) {
        log(job, 'warn', `Step ${i+1} error: ${err.message}`);
        // Fall back to a simple screenshot
        const fallback = await shot(page);
        if (fallback) result.frames = [fallback];
      }

      const { frames, scrollMode } = result;
      log(job, 'info', `Captured ${frames.length} frames`);

      // Save raw frame PNGs
      step.framePaths = [];
      for (let f = 0; f < frames.length; f++) {
        const fPath = path.join(assetsDir, `step-${String(i+1).padStart(2,'0')}-frame-${f}.png`);
        await fse.writeFile(fPath, frames[f]);
        step.framePaths.push(fPath);
      }

      // Encode per-step GIF
      const gifPath = path.join(assetsDir, `step-${String(i+1).padStart(2,'0')}.gif`);
      log(job, 'info', `Encoding step GIF → ${path.basename(gifPath)}`);

      try {
        await screenshotsToGif(frames, gifPath, {
          scrollMode,
          frameDur:    scrollMode ? undefined : 0.9,
          stepNum:     i + 1,
          description: step.description,
        });
        step.gifPath = gifPath;
        log(job, 'highlight', `GIF saved · ${path.basename(gifPath)}`);
      } catch (gifErr) {
        log(job, 'warn', `GIF encoding failed: ${gifErr.message}`);
        if (step.framePaths.length) step.gifPath = step.framePaths[step.framePaths.length - 1];
      }

      // Accumulate for master GIF
      masterData.push({
        frames,
        scrollMode,
        stepNum:     i + 1,
        description: step.description,
      });

      step.status = 'done';
      job.emit({ type: 'step_done', stepIndex: i,
                 gifPath: step.gifPath ? path.basename(step.gifPath) : null,
                 progress: job.progress, ts: ts() });
    }

    // ── Master GIF ────────────────────────────────────────────────────────────
    log(job, 'info', 'Encoding master tutorial GIF…');
    const masterGifPath = path.join(assetsDir, 'tutorial-master.gif');
    try {
      await createMasterGif(masterData, masterGifPath);
      job.masterGifPath = masterGifPath;
      log(job, 'highlight', '✓ Master GIF saved · tutorial-master.gif');
    } catch (err) {
      log(job, 'warn', `Master GIF failed: ${err.message}`);
    }

    // ── Write markdown ────────────────────────────────────────────────────────
    log(job, 'info', 'Writing markdown…');
    const mdResult = await writeMarkdown(job);
    job.result  = mdResult;
    job.status  = 'complete';
    job.progress = 100;

    log(job, 'highlight', `✓ Complete → ${mdResult.mdPath}`);
    job.emit({ type: 'complete', progress: 100,
               previewUrl: `/generate/${job.id}/preview`,
               outputDir: job.outputDir, ts: ts() });

    await appendHistory({
      id: job.id, title: mdResult.title, outputDir: job.outputDir,
      steps: job.steps.length, gifs: job.steps.filter(s => s.gifPath).length,
      createdAt: Date.now(),
    });

  } finally {
    await browser.close().catch(() => {});
    log(job, 'info', 'Browser closed');
  }
}

async function appendHistory(entry) {
  const { HISTORY_FILE } = require('../routes/index');
  let hist = [];
  try { hist = await fse.readJSON(HISTORY_FILE); } catch {}
  hist.unshift(entry);
  if (hist.length > 20) hist = hist.slice(0, 20);
  await fse.outputJSON(HISTORY_FILE, hist).catch(() => {});
}

module.exports = { runAgent };
