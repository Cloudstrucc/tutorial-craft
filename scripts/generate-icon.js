/**
 * scripts/generate-icon.js
 *
 * Run: node scripts/generate-icon.js
 *
 * Generates:
 *   electron/icons/icon.png         (1024×1024 — source)
 *   electron/icons/icon.icns        (multi-size ICNS for macOS .app)
 *   electron/icons/dmg-background.png (540×400 DMG installer background)
 *
 * Requires: sharp, electron-icon-builder (optional)
 * If electron-icon-builder is not installed, we write a multi-size PNG
 * and electron-builder will convert it automatically.
 */

'use strict';

// sharp is an optionalDependency — only needed for icon generation
let sharp;
try {
  sharp = require('sharp');
} catch {
  console.error('sharp is not installed. Run: npm install sharp');
  console.error('(sharp is only needed for icon generation, not at runtime)');
  process.exit(1);
}
const path  = require('path');
const fs    = require('fs');
const { execSync } = require('child_process');

const ICONS_DIR = path.join(__dirname, '..', 'electron', 'icons');
fs.mkdirSync(ICONS_DIR, { recursive: true });

// ── App icon SVG ─────────────────────────────────────────────────────────────
const iconSvg = `
<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%"   stop-color="#0a0d12"/>
      <stop offset="100%" stop-color="#0c1620"/>
    </linearGradient>
    <linearGradient id="stripe1" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%"   stop-color="#00d4aa"/>
      <stop offset="100%" stop-color="#009e80"/>
    </linearGradient>
  </defs>

  <!-- Rounded rect background -->
  <rect width="1024" height="1024" rx="230" fill="url(#bg)"/>

  <!-- Film card body -->
  <rect x="112" y="310" width="800" height="520" rx="52" fill="#0e1318" stroke="#1e2a35" stroke-width="8"/>

  <!-- Top clapperboard bar -->
  <rect x="112" y="224" width="800" height="130" rx="38" fill="#141b23"/>
  <clipPath id="clip-top">
    <rect x="112" y="224" width="800" height="130" rx="38"/>
  </clipPath>
  <g clip-path="url(#clip-top)">
    <rect x="112"  y="224" width="100" height="130" fill="url(#stripe1)" opacity="0.9"/>
    <rect x="242"  y="224" width="100" height="130" fill="#080b0f"/>
    <rect x="372"  y="224" width="100" height="130" fill="url(#stripe1)" opacity="0.9"/>
    <rect x="502"  y="224" width="100" height="130" fill="#080b0f"/>
    <rect x="632"  y="224" width="100" height="130" fill="url(#stripe1)" opacity="0.9"/>
    <rect x="762"  y="224" width="100" height="130" fill="#080b0f"/>
    <rect x="892"  y="224" width="100" height="130" fill="url(#stripe1)" opacity="0.9"/>
  </g>

  <!-- Hinge bolts -->
  <circle cx="192" cy="289" r="26" fill="#00d4aa"/>
  <circle cx="192" cy="289" r="14" fill="#080b0f"/>
  <circle cx="832" cy="289" r="26" fill="#00d4aa"/>
  <circle cx="832" cy="289" r="14" fill="#080b0f"/>

  <!-- Sprocket holes left -->
  <rect x="130" y="380" width="44" height="56" rx="10" fill="#080b0f" opacity="0.8"/>
  <rect x="130" y="470" width="44" height="56" rx="10" fill="#080b0f" opacity="0.8"/>
  <rect x="130" y="560" width="44" height="56" rx="10" fill="#080b0f" opacity="0.8"/>
  <rect x="130" y="650" width="44" height="56" rx="10" fill="#080b0f" opacity="0.8"/>
  <rect x="130" y="740" width="44" height="56" rx="10" fill="#080b0f" opacity="0.8"/>

  <!-- Sprocket holes right -->
  <rect x="850" y="380" width="44" height="56" rx="10" fill="#080b0f" opacity="0.8"/>
  <rect x="850" y="470" width="44" height="56" rx="10" fill="#080b0f" opacity="0.8"/>
  <rect x="850" y="560" width="44" height="56" rx="10" fill="#080b0f" opacity="0.8"/>
  <rect x="850" y="650" width="44" height="56" rx="10" fill="#080b0f" opacity="0.8"/>
  <rect x="850" y="740" width="44" height="56" rx="10" fill="#080b0f" opacity="0.8"/>

  <!-- Play button glow -->
  <circle cx="512" cy="570" r="175" fill="#00d4aa" opacity="0.07"/>
  <circle cx="512" cy="570" r="152" fill="none" stroke="#00d4aa" stroke-width="5" opacity="0.25"/>

  <!-- Play triangle -->
  <polygon points="456,486 456,654 634,570" fill="#00d4aa"/>

  <!-- Subtitle bar -->
  <rect x="220" y="800" width="584" height="12" rx="6" fill="#1e2a35"/>
  <rect x="330" y="824" width="364" height="10" rx="5" fill="#1a2430"/>
</svg>`.trim();

// ── DMG background SVG ───────────────────────────────────────────────────────
const dmgSvg = `
<svg xmlns="http://www.w3.org/2000/svg" width="540" height="400" viewBox="0 0 540 400">
  <defs>
    <linearGradient id="grad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#080b0f"/>
      <stop offset="100%" stop-color="#0c1a24"/>
    </linearGradient>
  </defs>
  <rect width="540" height="400" fill="url(#grad)"/>
  <!-- Subtle grid lines -->
  <g stroke="#1e2a35" stroke-width="0.5" opacity="0.4">
    <line x1="0"   y1="100" x2="540" y2="100"/>
    <line x1="0"   y1="200" x2="540" y2="200"/>
    <line x1="0"   y1="300" x2="540" y2="300"/>
    <line x1="135" y1="0"   x2="135" y2="400"/>
    <line x1="270" y1="0"   x2="270" y2="400"/>
    <line x1="405" y1="0"   x2="405" y2="400"/>
  </g>
  <!-- Glow -->
  <circle cx="270" cy="160" r="120" fill="#00d4aa" opacity="0.04"/>
  <!-- App name -->
  <text x="270" y="355" text-anchor="middle"
    font-family="-apple-system, 'SF Pro Display', sans-serif"
    font-size="13" fill="#3a5168" letter-spacing="0.1em">
    DRAG TO APPLICATIONS
  </text>
  <!-- Arrow -->
  <text x="270" y="380" text-anchor="middle" font-size="16" fill="#2a3d50">→</text>
</svg>`.trim();

async function run() {
  // 1. Generate 1024×1024 PNG icon
  const iconPngPath = path.join(ICONS_DIR, 'icon.png');
  await sharp(Buffer.from(iconSvg))
    .resize(1024, 1024)
    .png({ compressionLevel: 9 })
    .toFile(iconPngPath);
  console.log('✓ icon.png (1024×1024)');

  // 2. Generate DMG background
  const dmgBgPath = path.join(ICONS_DIR, 'dmg-background.png');
  await sharp(Buffer.from(dmgSvg))
    .resize(540, 400)
    .png()
    .toFile(dmgBgPath);
  console.log('✓ dmg-background.png (540×400)');

  // 3. Try to create ICNS using iconutil (macOS only)
  //    electron-builder can also create it from icon.png automatically.
  if (process.platform === 'darwin') {
    try {
      const iconsetDir = path.join(ICONS_DIR, 'icon.iconset');
      fs.mkdirSync(iconsetDir, { recursive: true });

      const sizes = [16, 32, 64, 128, 256, 512, 1024];
      for (const size of sizes) {
        await sharp(Buffer.from(iconSvg))
          .resize(size, size)
          .png()
          .toFile(path.join(iconsetDir, `icon_${size}x${size}.png`));
        // Retina (@2x) sizes
        if (size <= 512) {
          await sharp(Buffer.from(iconSvg))
            .resize(size * 2, size * 2)
            .png()
            .toFile(path.join(iconsetDir, `icon_${size}x${size}@2x.png`));
        }
      }

      execSync(`iconutil -c icns "${iconsetDir}" -o "${path.join(ICONS_DIR, 'icon.icns')}"`, { stdio: 'pipe' });
      fs.rmSync(iconsetDir, { recursive: true });
      console.log('✓ icon.icns (generated via iconutil)');
    } catch (err) {
      console.log('ℹ  Could not generate .icns via iconutil:', err.message);
      console.log('   electron-builder will auto-convert icon.png → .icns');
    }
  } else {
    console.log('ℹ  Not on macOS — electron-builder will auto-convert icon.png → .icns');
  }

  console.log('\n✓ Icon generation complete.');
}

run().catch(err => { console.error('Icon generation failed:', err); process.exit(1); });
