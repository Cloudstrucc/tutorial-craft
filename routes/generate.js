const express  = require('express');
const router   = express.Router();
const crypto   = require('crypto');
const path     = require('path');
const fse      = require('fs-extra');
const { parseWithAI }   = require('../lib/aiParser');
const { runAgent }      = require('../lib/tutorialAgent');
const { writeMarkdown } = require('../lib/markdownWriter');
const { pushToGitHub }  = require('../lib/githubPusher');

// ── Tutorials output directory ────────────────────────────────────────────────
// TUTORIALS_DIR is set by Electron main.js (userData) or defaults to project dir
const TUTORIALS_DIR = process.env.TUTORIALS_DIR
  || path.join(__dirname, '..', 'tutorials');

// ── In-memory job store ───────────────────────────────────────────────────────
const jobs = new Map();

class Job {
  constructor(id, instructions, outputDir, options) {
    this.id           = id;
    this.instructions = instructions;
    this.outputDir    = outputDir;
    this.options      = options;
    this.status       = 'pending';
    this.progress     = 0;
    this.currentStep  = 0;
    this.totalSteps   = 0;
    this.logs         = [];
    this.steps        = [];
    this.result       = null;
    this.error        = null;
    this.githubUrl    = null;
    this._listeners   = new Set();
  }
  emit(e)              { this.logs.push(e); for (const fn of this._listeners) fn(e); }
  addListener(fn)      { this._listeners.add(fn); }
  removeListener(fn)   { this._listeners.delete(fn); }
}

// ── POST /generate/parse  —  AI step inference ────────────────────────────────
router.post('/parse', async (req, res) => {
  const { instructions } = req.body;
  if (!instructions?.trim()) return res.status(400).json({ error: 'Instructions required' });
  try {
    const steps = await parseWithAI(instructions);
    res.json({ steps });
  } catch (err) {
    console.error('[parse]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── POST /generate  —  start a job ───────────────────────────────────────────
router.post('/', async (req, res) => {
  const { instructions, stepsJson,
          captureFormat = 'gif', browser = 'chromium',
          mdStyle = 'gfm', annotate = 'on', descriptions = 'on' } = req.body;

  if (!instructions?.trim()) return res.status(400).json({ error: 'Instructions required' });

  let parsedSteps = [];
  try { parsedSteps = JSON.parse(stepsJson || '[]'); } catch { parsedSteps = []; }
  if (parsedSteps.length === 0)
    return res.status(400).json({ error: 'No steps provided — parse instructions first.' });

  const jobId     = crypto.randomUUID();
  const outputDir = path.join(TUTORIALS_DIR, jobId.slice(0, 8));

  const job = new Job(jobId, instructions, outputDir, {
    captureFormat, browser, mdStyle,
    annotate:     annotate === 'on',
    descriptions: descriptions === 'on',
  });
  job.steps      = parsedSteps.map(s => ({ ...s, status: 'pending', gifPath: null }));
  job.totalSteps = parsedSteps.length;
  jobs.set(jobId, job);

  runAgent(job).catch(err => {
    job.status = 'error';
    job.error  = err.message;
    job.emit({ type: 'error', message: err.message, ts: _ts() });
  });

  res.redirect(`/generate/${jobId}`);
});

// ── GET /generate/:jobId  —  progress page ────────────────────────────────────
router.get('/:jobId', (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job) return res.status(404).render('error', { message: 'Job not found' });
  res.render('generating', {
    jobId:      job.id,
    instructions: job.instructions,
    totalSteps: job.totalSteps,
    stepsJson:  JSON.stringify(job.steps),
  });
});

// ── GET /generate/:jobId/events  —  SSE stream ────────────────────────────────
router.get('/:jobId/events', (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job) { res.status(404).end(); return; }

  res.setHeader('Content-Type',  'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection',    'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  for (const evt of job.logs) res.write(`data: ${JSON.stringify(evt)}\n\n`);
  if (job.status === 'complete' || job.status === 'error') { res.end(); return; }

  const listener = evt => {
    res.write(`data: ${JSON.stringify(evt)}\n\n`);
    if (evt.type === 'complete' || evt.type === 'error') res.end();
  };
  job.addListener(listener);
  req.on('close', () => job.removeListener(listener));
});

// ── GET /generate/:jobId/result  —  JSON poll ─────────────────────────────────
router.get('/:jobId/result', (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Not found' });
  res.json({ status: job.status, progress: job.progress, steps: job.steps,
             result: job.result, error: job.error, githubUrl: job.githubUrl });
});

// ── GET /generate/:jobId/preview ─────────────────────────────────────────────
router.get('/:jobId/preview', (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job) return res.status(404).render('error', { message: 'Job not found' });
  if (job.status !== 'complete') return res.redirect(`/generate/${job.id}`);

  const previewSteps = job.steps.map((s, i) => ({
    ...s, num: i + 1,
    gifUrl:    s.gifPath ? `/assets/${job.id}/${path.basename(s.gifPath)}` : null,
    frameUrls: (s.framePaths || []).slice(0, 1)
                .map(p => `/assets/${job.id}/${path.basename(p)}`),
  }));

  const masterGifUrl = job.masterGifPath
    ? `/assets/${job.id}/${path.basename(job.masterGifPath)}`
    : null;

  res.render('preview', {
    jobId:          job.id,
    title:          job.result.title,
    instructions:   job.instructions,
    stepsJson:      JSON.stringify(job.steps),
    steps:          previewSteps,
    markdownSource: job.result.markdown,
    generatedAt:    new Date(job.result.generatedAt).toLocaleString(),
    outputDir:      job.outputDir,
    totalGifs:      previewSteps.filter(s => s.gifUrl).length,
    githubEnabled:  !!(process.env.GITHUB_REPO && process.env.GITHUB_TOKEN),
    githubUrl:      job.githubUrl || null,
    isElectron:     !!process.env.ELECTRON_MODE,
    masterGifUrl,
  });
});

// ── POST /generate/:jobId/push  —  push to GitHub ────────────────────────────
router.post('/:jobId/push', async (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job)                      return res.status(404).json({ error: 'Job not found' });
  if (job.status !== 'complete') return res.status(400).json({ error: 'Not complete' });
  try {
    const url = await pushToGitHub(job, job.result);
    job.githubUrl = url;
    res.json({ url });
  } catch (err) {
    console.error('[github push]', err.message);
    res.status(500).json({ error: err.message });
  }
});

function _ts() {
  const d = new Date();
  return `${String(d.getMinutes()).padStart(2,'0')}:${String(d.getSeconds()).padStart(2,'0')}`;
}

module.exports = router;
module.exports.jobs = jobs;
