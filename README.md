# Dragline

Created by **Khaled, 2026**.

Dragline is a golden orb-weaver page crawler and natural-history specimen drawer. Clicking once drops an animated golden orb-weaver from the top of the screen on a swaying silk thread, scrolls the page screen by screen, wraps visible text, images, links, colors, fonts, and theme tokens with its eight feet into a translucent belly, and fills the live side panel (**belly**) locally on your computer.

## What this workspace includes

1. **Interactive web workbench (runs immediately here)** — drives the real Dragline crawler, Verlet rope simulation, two-bone inverse kinematics, GSAP timelines, OKLab color engine, secret redaction, Zod validation, IndexedDB storage, and `fflate` ZIP exporter across nine built-in fixture pages (light article, dark editorial, infinite scroll, virtualized list, inner scroll box, Shadow DOM, form/secrets, hostile strings, and restricted browser page).
2. **Chrome / Edge Manifest V3 extension source (`extension/`)** — wires those exact same shared core modules to `activeTab`, `scripting`, `sidePanel`, and `storage`, calling `sidePanel.open()` synchronously before any `await`, validating runtime port batches with Zod, and enforcing strict production CSP rules.

## Runtime & toolchain note

This workspace was built and verified on **Node.js 22.24.0**, **npm 10.9.9**, **Vite 8.3.0**, **React 19.0.1**, and **TypeScript 7.0.2** (since Node 26 LTS and `pnpm 12.30` are not preinstalled in this container). Supply-chain hardening rules (`minimumReleaseAge: 10080`, `strictDepBuilds: true`, `blockExoticSubdeps: true`) are preserved in `extension/pnpm-workspace.yaml` for local `pnpm` builds.

## Loading the extension locally in Chrome or Edge

The ready-to-load Manifest V3 bundle is **already built** at `extension/.output/chrome-mv3` (you can rebuild it anytime from the root with `npm run build:extension`):

1. Open `chrome://extensions` (or `edge://extensions`).
2. Turn on **Developer mode**.
3. Click **Load unpacked**.
4. Select the **`extension/.output/chrome-mv3`** folder (not a single file).

Note: Chrome's MV3 `extension_pages` manifest CSP parser rejects `frame-ancestors`, `form-action`, and `require-trusted-types-for`, so the built `manifest.json` uses the strictest Chrome-loadable MV3 policy (`script-src 'self'; object-src 'none'; base-uri 'none'; img-src 'self' https: data:; connect-src 'self' https:`).

Press the toolbar icon (or `Alt+Shift+S`) on any normal website to start or stop. Press `Esc` to stop at any time.

## Privacy statement

All collected specimens, colors, fonts, and run history stay strictly on your own computer in IndexedDB. Dragline includes no analytics, no telemetry, no remote server, and no AI calls.

Dragline **never**:
- reads values typed into `<input>`, `<textarea>`, `<select>`, or `contenteditable` fields
- reads password, card, or one-time-code fields, cookies, `localStorage`, or `sessionStorage`
- clicks, types, submits forms, or follows links
- mutates the inspected page's DOM or styles

Before saving, Dragline strips token-like query and fragment parameters (`token`, `key`, `auth`, `session`, `sig`, `code`, `password`, `secret`) and replaces Luhn-valid card numbers, JWTs, and common API keys with `[removed: looks like a secret]`.

## Limits

- Stops cleanly at the bottom of the page, or at **60 screens**, **3 minutes**, or **10,000 items** (configurable in Settings).
- Does not follow links to other pages, read text inside images/canvas, or inspect cross-origin iframes.
- Cannot run on browser-internal pages (`chrome://`, `edge://`, Web Store, extensions, PDF viewer).

## Content ownership

Collected text, images, stylesheets, and metadata belong strictly to their respective owners and publishers. Use exports responsibly.

## Third-party licenses & credits

- **Dragline** — MIT License, Copyright (c) 2026 **Khaled**.
- **GSAP** (`gsap`) — GSAP Standard No-Charge License.
- **Fonts** — Besley, Atkinson Hyperlegible Next, and Atkinson Hyperlegible Mono, bundled locally via Fontsource under the SIL Open Font License (OFL-1.1).
- **Supporting libraries** — React (MIT), Zod (MIT), idb (ISC), fflate (MIT).

Created by Khaled, 2026.
