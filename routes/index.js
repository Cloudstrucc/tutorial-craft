const express = require('express');
const router = express.Router();
const fse = require('fs-extra');
const path = require('path');

// Recent jobs (persisted to a simple JSON file in /tmp)
const HISTORY_FILE = path.join(require('os').tmpdir(), 'tutorialcraft-history.json');

async function getHistory() {
  try { return await fse.readJSON(HISTORY_FILE); } catch { return []; }
}

router.get('/', async (req, res) => {
  const history = await getHistory();
  res.render('index', { history });
});

module.exports = router;
module.exports.HISTORY_FILE = HISTORY_FILE;
