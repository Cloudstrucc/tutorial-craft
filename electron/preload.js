/**
 * electron/preload.js — runs in an isolated context in the renderer process.
 * Exposes a narrow, safe API to the web page via contextBridge.
 */

'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  /** Open a native macOS folder picker. Returns selected path or null. */
  selectFolder: () => ipcRenderer.invoke('select-folder'),

  /** Reveal a file/folder in Finder. */
  openInFinder: (path) => ipcRenderer.invoke('open-in-finder', path),

  /** Open a URL in the default browser. */
  openExternal: (url) => ipcRenderer.invoke('open-external', url),

  /** Show a native macOS notification. */
  showNotification: (title, body) =>
    ipcRenderer.invoke('show-notification', { title, body }),

  /** Get the tutorials output directory path. */
  getTutorialsDir: () => ipcRenderer.invoke('get-tutorials-dir'),

  /** Get app version string. */
  getVersion: () => ipcRenderer.invoke('get-version'),

  /** Get current system theme. */
  getTheme: () => ipcRenderer.invoke('get-theme'),

  /** Listen for theme changes from the main process. */
  onThemeChange: (cb) => ipcRenderer.on('theme-changed', (_e, data) => cb(data)),
});
