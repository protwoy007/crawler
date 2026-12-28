# Dragline — Agent Rules (AGENTS.md)

These rules govern every session touching Dragline (created by Khaled, 2026). Never weaken a security rule to make a test or build pass. If two rules conflict or an environment limit blocks one, report it explicitly and propose a fix instead of silently changing the spec.

## 1. Core Requirements (Never Drop or Change)

1. A golden orb-weaver spider crawler that works on any normal website. One tap on one button starts it on the active page.
2. It scrolls the page automatically (finding the real scroll container, jumping to the top, stepping 85% of viewport height, restoring original scroll position on exit).
3. It collects everything visible: theme tokens, colors, rendered fonts, text content in reading order, images, background images, inline SVGs, media addresses, links, and page metadata.
4. On activation, a spider drops onto the current screen hanging from a swaying silk thread anchored to the top edge of the viewport.
5. The spider collects specimens with its eight feet (wrapping them in silk bundles) and carries them into its translucent belly.
6. The real-time collecting animation must be refined, physically grounded (Verlet rope, two-bone inverse kinematics, damped springs, GSAP timelines), silent, and 60 fps-targeted.
7. Use the latest stable compatible tools and dependencies (document any environment version adaptation transparently).
8. Security and privacy are mandatory at every layer.
9. Colors and fonts must feel deliberately editorial — a natural-history specimen drawer, never generic AI-generated UI.
10. Include `LICENSE` (MIT, `Copyright (c) 2026 Khaled`) and `README.md` with credit to Khaled and `Khaled 2026`.

## 2. Design Rules (Natural-History Specimen Drawer)

- Concept: Each collected find is a specimen, each font a type specimen, each color a paint chip.
- Follow the system light/dark preference, with user override in Settings. Every text color must pass WCAG AA on both surfaces:
  - `drawer` (background): `#E7EDEB` light / `#1E3034` dark
  - `tray` (surface): `#F6F8F6` light / `#273B40` dark
  - `ink` (text): `#1B2D31` light / `#EEF1EA` dark
  - `label` (muted text): `#465B5F` light / `#A9BCBA` dark
  - `silk` (gold accent): `#76520A` light / `#E8B84B` dark
  - `stop` (alert): `#9C2743` light / `#F59AAB` dark
  - `hairline`: `#C3D0CD` light / `#3D545A` dark
- Spider colors: body `#1E3034`, leg and abdomen gold bands `#E8B84B`, thin light rim highlight and soft shadow so it reads cleanly on both light and dark pages.
- Bundled local fonts via Fontsource (zero external font/CDN requests):
  - **Besley** for headings and page titles
  - **Atkinson Hyperlegible Next** for UI controls and reading text
  - **Atkinson Hyperlegible Mono** exclusively for hex codes, code blocks, and sizes
- Type scale strictly: `13px`, `14px`, `16px`, `20px`, `25px`.
- Layout: left-aligned rows divided by 1 px hairlines, right-aligned tabular numbers. Radius: `6px` on buttons and inputs, `2px` on color chips, `0px` on rows. Custom small inline line icons matching the spider.
- Plain modern CSS with custom properties only — no Tailwind utility classes and no component library styling.
- **Strictly Forbidden**:
  - Purple or violet gradients, decorative gradients, glassmorphism, neon glow, gradient text
  - `Inter`, `Roboto`, `Poppins`, `Space Grotesk`, or default framework/Tailwind styling
  - Emoji or sparkle icons
  - Grids of identical rounded cards
  - All-caps section labels
  - Marketing buzzwords such as "supercharge" or "seamless"
- Copy is short, plain, and sentence case. Buttons state exactly what happens: "Stop", "Save as ZIP", "Copy text", "Delete this run".
- Honor `prefers-reduced-motion`: still spider at the top, soft outline fades, and live counters only.

## 3. Security and Privacy Rules (Every Line Required)

### Extension Manifest (MV3)
- `permissions` are strictly: `activeTab`, `scripting`, `sidePanel`, `storage`.
- Zero `host_permissions`, `content_scripts`, `web_accessible_resources`, or `externally_connectable`.
- `optional_host_permissions` only for downloading image files, requested per site when the user explicitly opts in.
- Production CSP:
  `script-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; img-src 'self' https: data:; connect-src 'self' https:; require-trusted-types-for 'script'`
- No `e2e` test hooks or localhost permissions in production builds; verify with an automated static check.

### The Spider Must Never
- Read values typed into `<input>`, `<textarea>`, `<select>`, or `contenteditable` elements.
- Read password, credit card, or one-time-code fields, cookies, `localStorage`, or `sessionStorage`.
- Click, type, submit forms, or follow links on the inspected page.
- Mutate the inspected page's DOM elements or styles (render overlays only inside a closed shadow root with `popover="manual"` and `adoptedStyleSheets`).

### Clean Before Saving
- Remove token-like query/fragment parameter values (`token`, `key`, `auth`, `session`, `sig`, `code`, `password`, `secret`).
- Replace Luhn-valid card numbers, JWTs, and common API-key patterns with `"[removed: looks like a secret]"`.

### Treat All Page Data as Hostile
- Render extracted data strictly as plain text. **Never** use `innerHTML`, `insertAdjacentHTML`, `dangerouslySetInnerHTML`, `eval`, or `new Function` in application source. An automated test must fail if any appear.
- Only load image URLs whose protocol is `http:`, `https:`, or `data:image/...`, always with `referrerPolicy="no-referrer"`.
- Escape CSV cells beginning with `=`, `+`, `-`, `@`, `\t`, or `\r` by prefixing a single quote (`'`).
- Sanitize ZIP entry file names and enforce per-image and total archive size caps.

### Messaging, Privacy & Supply Chain
- Validate every message with Zod, verify `sender.id` and run/tab ownership, and reject oversized batches.
- All collected data stays locally on the user's computer in IndexedDB. Zero analytics, telemetry, backend servers, or remote code.
- Sensitive-site guard: ask first on banking, bKash, Nagad, email, chat sites, or any page containing password or card fields.
- In `extension` workspace config (`pnpm-workspace.yaml`), set `minimumReleaseAge: 10080`, keep `strictDepBuilds` and `blockExoticSubdeps` enabled, allow build scripts only where required, and keep zero high/critical audit issues.
