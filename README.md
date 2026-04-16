# 🎬 TutorialCraft

> AI-powered tutorial builder that turns plain-English instructions into animated GIF walkthroughs and polished Markdown documentation — automatically.

---

## Quick start (web / CLI mode)

```bash
npm install
cp .env.example .env        # add ANTHROPIC_API_KEY
npx playwright install chromium
npm start
# → http://localhost:3000
```

---

## Desktop app (macOS ARM64 — M1/M2/M3/M4)

### 1. Install dependencies

```bash
npm install
```

> **No native module rebuild needed.** TutorialCraft uses `jimp` (pure JavaScript)
> for all image processing — it works in Electron without any extra steps.

### 2. Configure your .env

```bash
cp .env.example .env
# Add at minimum: ANTHROPIC_API_KEY=sk-ant-...
```

### 4. Install Playwright's browser

```bash
PLAYWRIGHT_BROWSERS_PATH=./playwright-browsers npx playwright install chromium
```

### 5. Run in dev mode

```bash
npm run electron:dev       # opens app + DevTools
```

### 6. Package as a .app / DMG

```bash
npm run build:mac          # → dist/TutorialCraft-1.1.0-arm64.dmg
```

> `build:mac` automatically runs `rebuild-native` and `generate-icon` before packaging.

---

---

## Project structure

```
tutorialcraft/
├── server.js                    Express entry point
├── electron/
│   ├── main.js                  Electron main process
│   ├── preload.js               IPC bridge (contextBridge)
│   ├── menu.js                  Native macOS menu bar
│   ├── entitlements.mac.plist   Hardened runtime entitlements
│   └── icons/
│       ├── icon.png             Source icon (1024×1024)
│       └── dmg-background.png  DMG installer background
├── scripts/
│   ├── rebuild-native.js        Rebuilds sharp for Electron ABI
│   └── generate-icon.js         Generates icon assets from SVG
├── lib/
│   ├── aiParser.js              Anthropic API → structured steps
│   ├── tutorialAgent.js         Playwright automation + GIF capture
│   ├── gifMaker.js              ffmpeg GIF encoding + transitions
│   ├── markdownWriter.js        Writes tutorial.md
│   └── githubPusher.js          simple-git GitHub push
├── routes/
│   ├── index.js
│   └── generate.js              SSE stream, parse, push endpoints
├── views/                       Handlebars templates
└── public/                      CSS + JS
```

---

## .env reference

```env
# Server
PORT=3000

# Anthropic — required for AI step parsing
ANTHROPIC_API_KEY=sk-ant-...

# GitHub — optional, enables "Push to GitHub" button
GITHUB_REPO=owner/repo
GITHUB_TOKEN=ghp_...
GITHUB_BRANCH=main
GITHUB_TUTORIALS_PATH=tutorials
```

---

## Libraries

| Package | Purpose |
|---|---|
| `express` + `express-handlebars` | Web server + templates |
| `playwright` | Headless browser automation |
| `jimp` | Screenshot resizing + label overlays (pure JavaScript, no native rebuild) |
| `@anthropic-ai/sdk` | Claude AI for step parsing |
| `fs-extra` | File system utilities |
| `simple-git` | GitHub push |
| `dotenv` | Environment config |
| `electron` _(devDep)_ | Desktop app shell |
| `electron-builder` _(devDep)_ | Packages .app and DMG |
| `ffmpeg` _(system)_ | GIF encoding with palette optimisation |

---

## How GIF encoding works

```
Playwright screenshots (PNG buffers)
           │
    sharp.resize(1024×640)           ← consistent frame size
    sharp.composite(SVG label bar)   ← "STEP 01 — description" overlay
           │
   ffmpeg concat demuxer             ← per-frame duration control
   (variable timing: 900ms normal, 120ms scroll frames)
           │
   ffmpeg -filter_complex
   "[0:v]scale[s];[s]split=2[v1][v2];
    [v1]palettegen[p];[v2][p]paletteuse"
           │
   step-01.gif … step-N.gif         ← per-step animated GIFs
   tutorial-master.gif              ← full tutorial with fade-to-black transitions
```

---

## License

MIT © 2026 TutorialCraft
