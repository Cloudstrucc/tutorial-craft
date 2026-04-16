/**
 * electron/main.js — TutorialCraft desktop application
 *
 * Image processing uses `jimp` (pure JavaScript) — no native modules,
 * no rebuild step needed, works in Electron out of the box.
 *
 * Dev:    npm run electron:dev    (opens app + DevTools)
 * Build:  npm run build:mac       (produces dist/TutorialCraft-arm64.dmg)
 */

'use strict';

const {
  app, BrowserWindow, ipcMain, dialog, shell,
  Notification, nativeTheme,
} = require('electron');
const path = require('path');
const os   = require('os');

// ── Environment setup ─────────────────────────────────────────────────────────

const IS_PROD = app.isPackaged;
const IS_DEV  = !IS_PROD;

// Playwright browsers: local dir in dev, Resources/ in packaged app
const browserDir = IS_PROD
  ? path.join(process.resourcesPath, 'playwright-browsers')
  : path.join(__dirname, '..', 'playwright-browsers');

process.env.PLAYWRIGHT_BROWSERS_PATH = browserDir;

// Tutorials go into macOS userData in prod, project dir in dev
process.env.TUTORIALS_DIR = IS_PROD
  ? path.join(app.getPath('userData'), 'tutorials')
  : path.join(__dirname, '..', 'tutorials');

process.env.ELECTRON_MODE = '1';

// Load .env for development
if (IS_DEV) {
  try { require('dotenv').config({ path: path.join(__dirname, '..', '.env') }); } catch {}
}

// ── Port helper ───────────────────────────────────────────────────────────────

function findFreePort(start = 47891) {
  return new Promise((resolve, reject) => {
    const srv = require('net').createServer();
    srv.unref();
    srv.listen(start, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
    srv.on('error', () => findFreePort(start + 1).then(resolve).catch(reject));
  });
}

// ── Start Express server ──────────────────────────────────────────────────────

async function startServer(port) {
  process.env.PORT = String(port);
  require('../server.js');

  // Poll until Express is accepting connections
  return new Promise((resolve, reject) => {
    let tries = 0;
    const check = () => {
      const req = require('http').request(
        { host: '127.0.0.1', port, path: '/', method: 'GET' },
        () => resolve()
      );
      req.on('error', () => {
        if (++tries > 40) return reject(new Error(`Server did not start on port ${port}`));
        setTimeout(check, 200);
      });
      req.end();
    };
    check();
  });
}

// ── BrowserWindow ─────────────────────────────────────────────────────────────

let mainWindow = null;

function createWindow(port) {
  mainWindow = new BrowserWindow({
    width:    1300,
    height:   860,
    minWidth:  900,
    minHeight: 640,
    show: false,

    titleBarStyle:        'hiddenInset',
    trafficLightPosition: { x: 18, y: 18 },
    vibrancy:             'under-window',
    visualEffectState:    'active',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#080b0f' : '#f5f7fa',

    icon: path.join(__dirname, 'icons', 'icon.png'),
    webPreferences: {
      preload:          path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration:  false,
      sandbox:          false,
    },
  });

  mainWindow.loadURL(`http://127.0.0.1:${port}`);
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    if (IS_DEV) mainWindow.webContents.openDevTools({ mode: 'detach' });
  });
  mainWindow.on('closed', () => { mainWindow = null; });

  nativeTheme.on('updated', () => {
    mainWindow?.setBackgroundColor(
      nativeTheme.shouldUseDarkColors ? '#080b0f' : '#f5f7fa'
    );
  });
}

// ── IPC handlers ─────────────────────────────────────────────────────────────

function registerIPC() {
  ipcMain.handle('select-folder', async () => {
    const r = await dialog.showOpenDialog(mainWindow, {
      properties:  ['openDirectory', 'createDirectory'],
      buttonLabel: 'Select Output Folder',
      defaultPath: path.join(os.homedir(), 'Documents'),
    });
    return r.canceled ? null : r.filePaths[0];
  });

  ipcMain.handle('open-in-finder',   (_e, p)        => shell.showItemInFolder(p));
  ipcMain.handle('open-external',    (_e, url)       => shell.openExternal(url));
  ipcMain.handle('get-tutorials-dir',()             => process.env.TUTORIALS_DIR);
  ipcMain.handle('get-version',      ()             => app.getVersion());
  ipcMain.handle('get-theme',        ()             => ({ dark: nativeTheme.shouldUseDarkColors }));

  ipcMain.handle('show-notification', (_e, { title, body }) => {
    if (Notification.isSupported()) {
      new Notification({
        title, body,
        icon: path.join(__dirname, 'icons', 'icon.png'),
      }).show();
    }
  });
}

// ── App lifecycle ─────────────────────────────────────────────────────────────

app.whenReady().then(async () => {
  app.setName('TutorialCraft');
  app.setAboutPanelOptions({
    applicationName:    'TutorialCraft',
    applicationVersion: app.getVersion(),
    version:            app.getVersion(),
    credits:            'Built with Electron, Playwright & Claude AI',
    iconPath:           path.join(__dirname, 'icons', 'icon.png'),
  });

  registerIPC();

  // Splash screen while Express boots
  const splash = new BrowserWindow({
    width: 400, height: 260,
    frame: false, alwaysOnTop: true, transparent: true,
    webPreferences: { contextIsolation: true },
  });
  splash.loadURL(`data:text/html,<!DOCTYPE html>
<html style="margin:0;background:transparent">
<body style="margin:0;display:flex;flex-direction:column;align-items:center;
  justify-content:center;height:100vh;font-family:-apple-system,sans-serif;
  background:#080b0f;border-radius:18px;color:#d4dfe8;border:1px solid #1e2a35">
<div style="font-size:52px;margin-bottom:12px">🎬</div>
<div style="font-size:20px;font-weight:600;letter-spacing:-0.02em">TutorialCraft</div>
<div style="font-size:12px;color:#3a5168;margin-top:8px;font-family:monospace">Starting server…</div>
</body></html>`);

  const port = await findFreePort();

  try {
    await startServer(port);
  } catch (err) {
    splash.close();
    await dialog.showErrorBox('Could not start server', err.message);
    app.quit();
    return;
  }

  splash.close();

  createWindow(port);           // sets mainWindow
  const { buildMenu } = require('./menu');
  buildMenu(app, mainWindow);   // now mainWindow is the live BrowserWindow
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (!mainWindow) {
    findFreePort().then(p => createWindow(p));
  }
});
