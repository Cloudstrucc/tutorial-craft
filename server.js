require('dotenv').config();
const express = require('express');
const { engine } = require('express-handlebars');
const path = require('path');

const app  = express();
const PORT = process.env.PORT || 3000;

// ── Template engine ───────────────────────────────────────────────────────────
app.engine('hbs', engine({
  extname: '.hbs',
  defaultLayout: 'main',
  layoutsDir:   path.join(__dirname, 'views/layouts'),
  partialsDir:  path.join(__dirname, 'views/partials'),
  helpers: {
    json: (ctx) => JSON.stringify(ctx),
    inc:  (n)   => Number(n) + 1,
    eq:   (a,b) => a === b,
  },
}));
app.set('view engine', 'hbs');
app.set('views', path.join(__dirname, 'views'));

// ── Middleware ────────────────────────────────────────────────────────────────
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// ── Routes ────────────────────────────────────────────────────────────────────
app.use('/', require('./routes/index'));
app.use('/generate', require('./routes/generate'));

// ── Serve generated GIF/PNG assets ───────────────────────────────────────────
// /assets/:jobId/filename  →  <tutorialsDir>/<jobId>/assets/filename
app.get('/assets/:jobId/:file', (req, res) => {
  const { jobs } = require('./routes/generate');
  const job = jobs.get(req.params.jobId);
  if (!job) return res.status(404).send('Job not found');
  const safeName = path.basename(req.params.file);
  const filePath = path.join(job.outputDir, 'assets', safeName);
  res.sendFile(filePath, { root: '/' }, (err) => {
    if (err) res.status(404).send('Asset not found');
  });
});

// ── Error handler ─────────────────────────────────────────────────────────────
app.use((err, req, res, _next) => {
  console.error(err);
  res.status(500).render('error', { message: err.message });
});

// ── Listen (only when NOT imported by Electron) ───────────────────────────────
// When running inside Electron, main.js sets PORT and requires this file —
// we still listen so the embedded server is reachable at localhost:<port>.
app.listen(PORT, '127.0.0.1', () => {
  if (!process.env.ELECTRON_MODE) {
    console.log(`\n🎬 TutorialCraft running → http://localhost:${PORT}\n`);
  }
});

module.exports = app;
