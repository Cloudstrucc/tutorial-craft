/**
 * electron/menu.js — builds the native macOS application menu.
 */

'use strict';

const { Menu, shell, app, dialog } = require('electron');

function buildMenu(application, win) {
  const isMac = process.platform === 'darwin';

  const template = [
    // ── App menu (macOS only) ─────────────────────────────────────────────
    ...(isMac ? [{
      label: application.getName(),
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        {
          label: 'Preferences…',
          accelerator: 'CmdOrCtrl+,',
          click: () => {
            // Future: open settings panel
            dialog.showMessageBox({
              type: 'info',
              title: 'Preferences',
              message: 'Edit your .env file to configure API keys and GitHub settings.',
              buttons: ['OK'],
            });
          },
        },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    }] : []),

    // ── File ─────────────────────────────────────────────────────────────
    {
      label: 'File',
      submenu: [
        {
          label: 'New Tutorial',
          accelerator: 'CmdOrCtrl+N',
          click: () => win?.webContents.loadURL(`${win.webContents.getURL().split('/').slice(0, 3).join('/')}/`),
        },
        { type: 'separator' },
        {
          label: 'Open Tutorials Folder in Finder',
          accelerator: 'CmdOrCtrl+Shift+O',
          click: () => {
            const tutDir = process.env.TUTORIALS_DIR;
            if (tutDir) shell.openPath(tutDir);
          },
        },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },

    // ── Edit ──────────────────────────────────────────────────────────────
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },

    // ── View ──────────────────────────────────────────────────────────────
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        ...(!app.isPackaged ? [
          { type: 'separator' },
          { role: 'toggleDevTools' },
        ] : []),
      ],
    },

    // ── Window ────────────────────────────────────────────────────────────
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        ...(isMac ? [
          { type: 'separator' },
          { role: 'front' },
          { type: 'separator' },
          { role: 'window' },
        ] : [{ role: 'close' }]),
      ],
    },

    // ── Help ─────────────────────────────────────────────────────────────
    {
      role: 'help',
      submenu: [
        {
          label: 'TutorialCraft on GitHub',
          click: () => shell.openExternal('https://github.com/yourname/tutorialcraft'),
        },
        {
          label: 'Playwright Documentation',
          click: () => shell.openExternal('https://playwright.dev/docs/intro'),
        },
        {
          label: 'Anthropic Console',
          click: () => shell.openExternal('https://console.anthropic.com'),
        },
        { type: 'separator' },
        {
          label: 'Report an Issue',
          click: () => shell.openExternal('https://github.com/yourname/tutorialcraft/issues'),
        },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

module.exports = { buildMenu };
