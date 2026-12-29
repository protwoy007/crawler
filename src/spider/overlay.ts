import gsap from 'gsap';
import monoFontUrl from '@fontsource-variable/atkinson-hyperlegible-mono/files/atkinson-hyperlegible-mono-latin-wght-normal.woff2?url';
import overlayCss from './overlay.css?inline';
import {
  drawDraglineThread,
  drawOrbWeaverSpider,
  type BellyBead,
} from './body';
import {
  buildOrbWeaverLegConfigs,
  DampedSpring2D,
  solveTwoBoneIK,
  type LegConfig,
  type Vec2,
} from './ik';
import { VerletThread } from './thread';
import type { RunCounts, SpeedPreset, TargetCandidate } from '../types/models';

interface SilkOutline {
  rect: { x: number; y: number; width: number; height: number };
  progress: number;
  alpha: number;
  label?: string;
}

interface SilkMote {
  x: number;
  y: number;
  startX: number;
  startY: number;
  ctrlX: number;
  ctrlY: number;
  t: number;
  speed: number;
  color: string;
  radius: number;
}

interface LegGrabState {
  phase: 'idle' | 'reaching' | 'carrying';
  bundleType: TargetCandidate['bundleType'];
  color?: string;
  targetPos: Vec2;
  bundlePos: Vec2;
  bundleScale: number;
  reelStrandTo?: Vec2;
  outline?: SilkOutline;
}

const MAX_MOTES = 40;
let monoLoaded = false;

async function ensureEmbeddedMonoFont(): Promise<void> {
  if (monoLoaded || typeof FontFace === 'undefined' || !document.fonts) return;
  try {
    const res = await fetch(monoFontUrl);
    if (!res.ok) return;
    const buffer = await res.arrayBuffer();
    const face = new FontFace('Dragline Mono', buffer, {
      weight: '200 800',
      style: 'normal',
    });
    await face.load();
    document.fonts.add(face);
    monoLoaded = true;
  } catch {
    // Graceful fallback to system monospace if font fetch is restricted by CSP.
  }
}

export interface SpiderOverlayOptions {
  onStopClick: () => void;
  getAnchorBounds: () => { left: number; top: number; width: number; height: number };
  isDarkSurface: () => boolean;
}

/**
 * Full-screen Canvas 2D overlay hosted inside a closed shadow root with
 * popover="manual" and adoptedStyleSheets so host DOM/styles are untouched.
 */
export class SpiderOverlay {
  private host: HTMLElement;
  private shadow: ShadowRoot;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private tagEl: HTMLDivElement;
  private noteEl: HTMLDivElement | null = null;
  private countEls: Record<'words' | 'images' | 'links' | 'colors' | 'fonts' | 'screen', HTMLElement>;
  private thread: VerletThread;
  private legConfigs: LegConfig[];
  private legSprings: DampedSpring2D[];
  private legGrabs: LegGrabState[];
  private outlines: SilkOutline[] = [];
  private motes: SilkMote[] = [];
  private beads: BellyBead[] = [];
  private rafId: number | null = null;
  private lastTime = 0;
  private active = false;
  private scrolling = false;
  private scrollPhase = 0;
  private reducedMotion = false;
  private speedScale = 1;
  private bodyLength = 96;
  private center = { x: 400, y: 180 };
  private rotation = 0;
  private bellyPulse = 0;
  private fillProgress = 0;
  private legUnfold = [0, 0, 0, 0];
  private lookTarget: Vec2 = { x: 400, y: 320 };
  private activeTimelines: gsap.core.Timeline[] = [];
  private onVisibilityChange: () => void;
  private onResize: () => void;
  private options: SpiderOverlayOptions;
  private destroyed = false;

  constructor(options: SpiderOverlayOptions) {
    this.options = options;
    this.reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.host = document.createElement('div');
    this.host.setAttribute('data-dragline-host', 'true');
    this.host.setAttribute('popover', 'manual');

    this.shadow = this.host.attachShadow({ mode: 'closed' });

    // Load CSS via adoptedStyleSheets (?inline).
    if ('adoptedStyleSheets' in this.shadow && typeof CSSStyleSheet === 'function') {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(overlayCss);
      this.shadow.adoptedStyleSheets = [sheet];
    } else {
      const style = document.createElement('style');
      style.textContent = overlayCss;
      this.shadow.appendChild(style);
    }

    this.canvas = document.createElement('canvas');
    this.canvas.setAttribute('aria-hidden', 'true');
    this.shadow.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');

    // Build paper tag tied to the dragline thread
    this.tagEl = document.createElement('div');
    this.tagEl.className = 'dragline-tag';
    this.tagEl.style.display = 'none';

    const knot = document.createElement('div');
    knot.className = 'dragline-tag-knot';
    this.tagEl.appendChild(knot);

    const head = document.createElement('div');
    head.className = 'dragline-tag-head';
    const titleSpan = document.createElement('span');
    titleSpan.textContent = 'Dragline';
    const screenSpan = document.createElement('span');
    screenSpan.textContent = 'Screen 0';
    head.appendChild(titleSpan);
    head.appendChild(screenSpan);
    this.tagEl.appendChild(head);

    const grid = document.createElement('div');
    grid.className = 'dragline-tag-grid';

    const makeRow = (label: string) => {
      const l = document.createElement('span');
      l.className = 'dragline-tag-label';
      l.textContent = label;
      const v = document.createElement('span');
      v.className = 'dragline-tag-val';
      v.textContent = '0';
      grid.appendChild(l);
      grid.appendChild(v);
      return v;
    };

    const words = makeRow('Words');
    const images = makeRow('Images');
    const links = makeRow('Links');
    const colors = makeRow('Colors');
    const fonts = makeRow('Fonts');
    this.tagEl.appendChild(grid);

    const actions = document.createElement('div');
    actions.className = 'dragline-tag-actions';
    const stopBtn = document.createElement('button');
    stopBtn.type = 'button';
    stopBtn.className = 'dragline-stop-btn';
    stopBtn.textContent = 'Stop';
    stopBtn.addEventListener('click', () => {
      this.options.onStopClick();
    });
    actions.appendChild(stopBtn);
    this.tagEl.appendChild(actions);

    this.shadow.appendChild(this.tagEl);

    this.countEls = { words, images, links, colors, fonts, screen: screenSpan };

    this.bodyLength = Math.max(72, Math.min(120, window.innerWidth * 0.07));
    this.legConfigs = buildOrbWeaverLegConfigs(this.bodyLength);
    this.thread = new VerletThread(400, 0, 140, 19);
    this.legSprings = this.legConfigs.map(
      (cfg) => new DampedSpring2D(400 + cfg.restLocalX, 180 + cfg.restLocalY)
    );
    this.legGrabs = this.legConfigs.map(() => ({
      phase: 'idle',
      bundleType: 'text',
      targetPos: { x: 0, y: 0 },
      bundlePos: { x: 0, y: 0 },
      bundleScale: 0,
    }));

    this.onVisibilityChange = () => {
      if (document.hidden) {
        this.stopLoop();
      } else if (this.active || this.outlines.length > 0) {
        this.startLoop();
      }
    };

    this.onResize = () => {
      this.resizeCanvas();
    };

    document.addEventListener('visibilitychange', this.onVisibilityChange);
    window.addEventListener('resize', this.onResize);
    void ensureEmbeddedMonoFont();
  }

  private mountHost(): void {
    if (!this.host.isConnected) {
      document.body.appendChild(this.host);
    }
    this.resizeCanvas();
    const maybePopover = this.host as HTMLElement & { showPopover?: () => void };
    if (typeof maybePopover.showPopover === 'function') {
      try {
        if (!this.host.matches(':popover-open')) {
          maybePopover.showPopover();
        }
      } catch {
        // Fallback already has fixed positioning + max z-index.
      }
    }
  }

  private unmountHostIfIdle(): void {
    if (this.active || this.outlines.length > 0 || this.noteEl) return;
    const maybePopover = this.host as HTMLElement & { hidePopover?: () => void };
    if (typeof maybePopover.hidePopover === 'function') {
      try {
        if (this.host.matches(':popover-open')) {
          maybePopover.hidePopover();
        }
      } catch {
        // Ignore.
      }
    }
    if (this.host.isConnected) {
      this.host.remove();
    }
  }

  private resizeCanvas(): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.canvas.width = Math.max(1, Math.floor(w * dpr));
    this.canvas.height = Math.max(1, Math.floor(h * dpr));
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.bodyLength = Math.max(72, Math.min(120, w * 0.07));
    this.legConfigs = buildOrbWeaverLegConfigs(this.bodyLength);
    if (this.ctx) {
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  private getHomePosition(): Vec2 {
    const b = this.options.getAnchorBounds();
    return {
      x: Math.round(b.left + b.width * 0.54),
      y: Math.round(b.top + Math.min(230, Math.max(150, b.height * 0.34))),
    };
  }

  public setSpeed(preset: SpeedPreset): void {
    this.speedScale =
      preset === 'calm' ? 1.35 : preset === 'fast' ? 0.56 : preset === 'turbo' ? 0.34 : 1;
  }

  public updateCounts(counts: RunCounts, progress: number, paletteHexes: string[]): void {
    this.countEls.words.textContent = counts.words.toLocaleString();
    this.countEls.images.textContent = counts.images.toLocaleString();
    this.countEls.links.textContent = counts.links.toLocaleString();
    this.countEls.colors.textContent = counts.colors.toLocaleString();
    this.countEls.fonts.textContent = counts.fonts.toLocaleString();
    this.countEls.screen.textContent = `Screen ${counts.screens}`;
    this.tagEl.setAttribute('data-dark', this.options.isDarkSurface() ? 'true' : 'false');

    this.fillProgress = Math.max(0.06, Math.min(1, progress));

    // Seed belly beads using the real page palette.
    const palette = paletteHexes.length > 0 ? paletteHexes : ['#E8B84B', '#465B5F', '#C3D0CD'];
    const targetBeadCount = Math.min(26, Math.max(6, Math.round(this.fillProgress * 26)));
    while (this.beads.length < targetBeadCount) {
      const idx = this.beads.length;
      const color = palette[idx % palette.length] ?? '#E8B84B';
      this.beads.push({
        x: Math.sin(idx * 2.39996) * 0.72,
        y: (idx / 26) * 0.92 + 0.05,
        r: 2.8 + (idx % 3) * 0.9,
        color,
        phase: idx * 0.7,
      });
    }
    for (let i = 0; i < this.beads.length; i += 1) {
      this.beads[i]!.color = palette[i % palette.length] ?? this.beads[i]!.color;
    }
  }

  public setScrolling(scrolling: boolean, direction = 1): void {
    this.scrolling = scrolling;
    if (scrolling && !this.reducedMotion) {
      this.thread.applyImpulse(direction * 1.9, 0.3);
    }
  }

  /**
   * Drop choreography (900 ms scaled): thread pays out, spider falls, bounces twice,
   * unfolds legs pair by pair, and scans around with all eight eyes.
   */
  public async playDrop(): Promise<void> {
    this.clearNote();
    this.mountHost();
    this.active = true;
    this.outlines = [];
    this.motes = [];
    this.beads = [];
    this.fillProgress = 0;
    this.legGrabs.forEach((g) => {
      g.phase = 'idle';
      g.bundleScale = 0;
      g.reelStrandTo = undefined;
    });

    const home = this.getHomePosition();
    const anchorTop = Math.max(0, this.options.getAnchorBounds().top);
    this.thread.reset(home.x, anchorTop, 28);
    this.tagEl.style.display = 'block';
    this.tagEl.setAttribute('data-dark', this.options.isDarkSurface() ? 'true' : 'false');

    if (this.reducedMotion) {
      this.center = { x: home.x, y: anchorTop + 128 };
      this.legUnfold = [1, 1, 1, 1];
      for (let i = 0; i < this.legConfigs.length; i += 1) {
        const cfg = this.legConfigs[i]!;
        this.legSprings[i]!.snap(this.center.x + cfg.restLocalX, this.center.y + cfg.restLocalY);
      }
      this.startLoop();
      return;
    }

    this.center = { x: home.x, y: anchorTop - 36 };
    this.legUnfold = [0.22, 0.22, 0.22, 0.22];
    for (let i = 0; i < this.legConfigs.length; i += 1) {
      const cfg = this.legConfigs[i]!;
      this.legSprings[i]!.snap(
        this.center.x + cfg.restLocalX * 0.22,
        this.center.y + cfg.restLocalY * 0.22
      );
    }

    this.startLoop();
    const dur = 0.9 * this.speedScale;

    await new Promise<void>((resolve) => {
      const tl = gsap.timeline({ onComplete: () => resolve() });
      // Fall and bounce twice along the silk thread
      tl.to(this.center, {
        y: home.y + 18,
        duration: dur * 0.42,
        ease: 'power2.in',
      })
        .to(this.center, {
          y: home.y - 16,
          duration: dur * 0.16,
          ease: 'power1.out',
        })
        .to(this.center, {
          y: home.y + 7,
          duration: dur * 0.14,
          ease: 'power1.inOut',
        })
        .to(this.center, {
          y: home.y,
          duration: dur * 0.16,
          ease: 'power2.out',
        });

      // Unfold legs pair by pair (rear to front)
      [3, 2, 1, 0].forEach((pair, idx) => {
        tl.to(
          this.legUnfold,
          {
            [pair]: 1,
            duration: dur * 0.22,
            ease: 'back.out(1.6)',
          },
          dur * 0.36 + idx * dur * 0.08
        );
      });

      // Quick eye look-around
      tl.to(this.lookTarget, { x: home.x - 160, y: home.y + 140, duration: dur * 0.18 }, dur * 0.65).to(
        this.lookTarget,
        { x: home.x + 150, y: home.y + 160, duration: dur * 0.18 },
        dur * 0.82
      );

      this.activeTimelines.push(tl);
    });
  }

  /**
   * Grabs up to 8 prominent new items (max 2 of any kind), left legs taking
   * left targets so legs never cross. Additional items stream as up to 40 motes.
   */
  public triggerGrabWave(candidates: TargetCandidate[], paletteHexes: string[]): void {
    if (!this.active || candidates.length === 0) return;

    const picked: TargetCandidate[] = [];
    const kindCounts = new Map<string, number>();

    for (const c of candidates) {
      if (picked.length >= 8) break;
      const count = kindCounts.get(c.bundleType) ?? 0;
      if (count >= 2) continue;
      picked.push(c);
      kindCounts.set(c.bundleType, count + 1);
    }

    const leftovers = candidates.filter((c) => !picked.includes(c));
    this.spawnMotes(leftovers, paletteHexes);

    if (this.reducedMotion) {
      for (const c of picked.slice(0, 6)) {
        const outline: SilkOutline = { rect: c.rect, progress: 1, alpha: 0.9 };
        this.outlines.push(outline);
        const tl = gsap.timeline({
          onComplete: () => {
            this.outlines = this.outlines.filter((o) => o !== outline);
          },
        });
        tl.to(outline, { alpha: 0, duration: 0.48, ease: 'power1.out' });
        this.activeTimelines.push(tl);
      }
      return;
    }

    // Partition picked targets cleanly by side so legs never cross.
    const leftTargets = picked.filter((t) => t.rect.x + t.rect.width * 0.5 <= this.center.x);
    const rightTargets = picked.filter((t) => t.rect.x + t.rect.width * 0.5 > this.center.x);

    const leftLegs = [0, 2, 4, 6];
    const rightLegs = [1, 3, 5, 7];

    const assignments: Array<{ legIdx: number; target: TargetCandidate; delay: number }> = [];
    leftTargets.slice(0, 4).forEach((t, i) => {
      assignments.push({ legIdx: leftLegs[i]!, target: t, delay: i * 0.06 });
    });
    rightTargets.slice(0, 4).forEach((t, i) => {
      assignments.push({ legIdx: rightLegs[i]!, target: t, delay: i * 0.06 + 0.03 });
    });

    // Subtle body swing toward center of the grab batch.
    const avgX =
      picked.reduce((sum, p) => sum + p.rect.x + p.rect.width * 0.5, 0) / Math.max(1, picked.length);
    const home = this.getHomePosition();
    const swingTargetX = Math.max(home.x - 56, Math.min(home.x + 56, home.x + (avgX - home.x) * 0.14));

    const swingTl = gsap.timeline();
    swingTl.to(this.center, {
      x: swingTargetX,
      duration: 0.28 * this.speedScale,
      ease: 'sine.out',
    });
    this.activeTimelines.push(swingTl);
    this.thread.applyImpulse((swingTargetX - this.center.x) * 0.08, 0);

    for (const a of assignments) {
      this.animateSingleGrab(a.legIdx, a.target, a.delay * this.speedScale);
    }
  }

  private animateSingleGrab(legIdx: number, target: TargetCandidate, delaySec: number): void {
    const cfg = this.legConfigs[legIdx];
    const grab = this.legGrabs[legIdx];
    if (!cfg || !grab) return;

    const tx = target.rect.x + target.rect.width * 0.5;
    const ty = target.rect.y + target.rect.height * 0.5;
    const hipWorldX = this.center.x + cfg.hipLocalX;
    const hipWorldY = this.center.y + cfg.hipLocalY;
    const dist = Math.hypot(tx - hipWorldX, ty - hipWorldY);
    const maxReach = cfg.len1 + cfg.len2;
    const outOfReach = dist > maxReach * 0.94;

    const reachPoint: Vec2 = outOfReach
      ? {
          x: hipWorldX + ((tx - hipWorldX) / dist) * (maxReach * 0.92),
          y: hipWorldY + ((ty - hipWorldY) / dist) * (maxReach * 0.92),
        }
      : { x: tx, y: ty };

    const outline: SilkOutline = {
      rect: target.rect,
      progress: 0,
      alpha: 0.95,
    };

    const tl = gsap.timeline({ delay: delaySec });
    tl.add(() => {
      grab.phase = 'reaching';
      grab.bundleType = target.bundleType;
      grab.color = target.color;
      grab.targetPos = reachPoint;
      grab.reelStrandTo = outOfReach ? { x: tx, y: ty } : undefined;
      this.lookTarget = { x: tx, y: ty };
      this.outlines.push(outline);
    })
      // Silk outline draws around the real element (250 ms)
      .to(outline, {
        progress: 1,
        duration: 0.25 * this.speedScale,
        ease: 'power2.out',
      })
      // Shrink into wrapped bundle at target / foot tip
      .add(() => {
        grab.phase = 'carrying';
        grab.bundlePos = { x: reachPoint.x, y: reachPoint.y };
        grab.bundleScale = 1;
        grab.reelStrandTo = undefined;
        const mouthPos = { x: this.center.x, y: this.center.y + 20 * (this.bodyLength / 96) };
        grab.targetPos = mouthPos;
      })
      .to(outline, {
        alpha: 0,
        duration: 0.22 * this.speedScale,
        ease: 'power1.out',
        onComplete: () => {
          this.outlines = this.outlines.filter((o) => o !== outline);
        },
      })
      // Carry bundle to the mouth (300 ms)
      .to(
        grab.bundlePos,
        {
          x: () => this.center.x,
          y: () => this.center.y + 18 * (this.bodyLength / 96),
          duration: 0.3 * this.speedScale,
          ease: 'power2.inOut',
        },
        '<'
      )
      .to(
        grab,
        {
          bundleScale: 0.2,
          duration: 0.28 * this.speedScale,
          ease: 'power1.in',
        },
        '<'
      )
      // Pulse the belly and return foot to rest
      .add(() => {
        grab.phase = 'idle';
        grab.bundleScale = 0;
        gsap.fromTo(
          this,
          { bellyPulse: 1 },
          { bellyPulse: 0, duration: 0.26 * this.speedScale, ease: 'elastic.out(1, 0.5)' }
        );
      });

    this.activeTimelines.push(tl);
  }

  private spawnMotes(items: TargetCandidate[], paletteHexes: string[]): void {
    const bellyX = this.center.x;
    const bellyY = this.center.y - 34 * (this.bodyLength / 96);
    for (const item of items) {
      if (this.motes.length >= MAX_MOTES) break;
      const sx = item.rect.x + item.rect.width * 0.5;
      const sy = item.rect.y + item.rect.height * 0.5;
      this.motes.push({
        x: sx,
        y: sy,
        startX: sx,
        startY: sy,
        ctrlX: (sx + bellyX) * 0.5 + (Math.random() - 0.5) * 90,
        ctrlY: Math.min(sy, bellyY) - 40 - Math.random() * 50,
        t: 0,
        speed: 1.45 + Math.random() * 0.7,
        color:
          item.color ??
          paletteHexes[Math.floor(Math.random() * Math.max(1, paletteHexes.length))] ??
          '#E8B84B',
        radius: 2.3 + Math.random() * 1.4,
      });
    }
  }

  /**
   * Highlights a specific element box on the page (Show on page feature).
   */
  public highlightRect(rect: DOMRect, label?: string): void {
    this.mountHost();
    const outline: SilkOutline = {
      rect: { x: rect.left, y: rect.top, width: rect.width, height: rect.height },
      progress: 0,
      alpha: 1,
      label,
    };
    this.outlines.push(outline);
    this.startLoop();

    const tl = gsap.timeline({
      onComplete: () => {
        this.outlines = this.outlines.filter((o) => o !== outline);
        this.unmountHostIfIdle();
      },
    });
    tl.to(outline, { progress: 1, duration: 0.28, ease: 'power2.out' })
      .to(outline, { alpha: 1, duration: 1.3 })
      .to(outline, { alpha: 0, duration: 0.45, ease: 'power1.out' });
    this.activeTimelines.push(tl);
  }

  /**
   * Finish or stop choreography (800 ms scaled): tucks held bundles and climbs up
   * the silk thread leg over leg until leaving the viewport.
   */
  public async playClimbOut(summaryNote?: string): Promise<void> {
    this.activeTimelines.forEach((t) => t.kill());
    this.activeTimelines = [];
    this.scrolling = false;

    const anchorTop = Math.max(0, this.options.getAnchorBounds().top);

    if (this.reducedMotion) {
      this.active = false;
      this.tagEl.style.display = 'none';
      if (summaryNote) this.showNote(summaryNote);
      this.stopLoop();
      this.unmountHostIfIdle();
      return;
    }

    this.legGrabs.forEach((g) => {
      g.phase = 'idle';
      g.bundleScale = 0;
      g.reelStrandTo = undefined;
    });

    await new Promise<void>((resolve) => {
      this.scrolling = true; // triggers leg-over-leg climb cycle
      const tl = gsap.timeline({
        onComplete: () => {
          this.scrolling = false;
          this.active = false;
          this.tagEl.style.display = 'none';
          if (summaryNote) this.showNote(summaryNote);
          this.unmountHostIfIdle();
          resolve();
        },
      });
      tl.to(this.center, {
        y: anchorTop - 110,
        duration: 0.8 * this.speedScale,
        ease: 'power2.in',
      });
      this.activeTimelines.push(tl);
    });
  }

  public showNote(text: string): void {
    this.clearNote();
    this.mountHost();
    const note = document.createElement('div');
    note.className = 'dragline-note';
    note.textContent = text;
    this.shadow.appendChild(note);
    this.noteEl = note;
    setTimeout(() => {
      this.clearNote();
      this.unmountHostIfIdle();
    }, 5200);
  }

  private clearNote(): void {
    if (this.noteEl) {
      this.noteEl.remove();
      this.noteEl = null;
    }
  }

  private startLoop(): void {
    if (this.rafId !== null || this.destroyed) return;
    this.lastTime = performance.now();
    const tick = (now: number) => {
      if (this.destroyed) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
      this.lastTime = now;
      this.stepAndRender(dt);
      if (this.active || this.outlines.length > 0 || this.motes.length > 0) {
        this.rafId = requestAnimationFrame(tick);
      } else {
        this.rafId = null;
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private stepAndRender(dt: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    ctx.clearRect(0, 0, w, h);

    // 1. Draw active silk outlines at element bounding boxes
    for (const outline of this.outlines) {
      const { x, y, width, height } = outline.rect;
      if (width <= 0 || height <= 0) continue;
      ctx.save();
      ctx.globalAlpha = outline.alpha;
      const perim = (width + height) * 2;
      ctx.strokeStyle = '#E8B84B';
      ctx.lineWidth = 2;
      ctx.setLineDash([perim]);
      ctx.lineDashOffset = perim * (1 - outline.progress);
      ctx.strokeRect(x - 2, y - 2, width + 4, height + 4);

      ctx.strokeStyle = 'rgba(30, 48, 52, 0.35)';
      ctx.lineWidth = 1;
      ctx.setLineDash([]);
      ctx.strokeRect(x - 3, y - 3, width + 6, height + 6);

      if (outline.label) {
        ctx.fillStyle = '#1E3034';
        const pillW = Math.min(220, outline.label.length * 7 + 14);
        ctx.fillRect(Math.max(4, x - 2), Math.max(4, y - 22), pillW, 18);
        ctx.fillStyle = '#EEF1EA';
        ctx.font = '600 11px ui-monospace, monospace';
        ctx.fillText(outline.label.slice(0, 30), Math.max(10, x + 4), Math.max(16, y - 9));
      }
      ctx.restore();
    }

    if (!this.active) return;

    const s = this.bodyLength / 96;
    const anchorBounds = this.options.getAnchorBounds();
    const anchorTop = Math.max(0, anchorBounds.top);
    const home = this.getHomePosition();

    // Update Verlet thread from top anchor to spinneret tip
    this.thread.anchorX = home.x;
    this.thread.anchorY = anchorTop;
    const spinneretY = this.center.y - 63 * s;
    if (!this.reducedMotion) {
      this.thread.step(this.center.x, Math.max(anchorTop + 4, spinneretY), dt * 60);
    } else {
      this.thread.reset(home.x, anchorTop, Math.max(8, spinneretY - anchorTop));
    }

    drawDraglineThread(ctx, this.thread.points);

    // Position paper tag tied clear beside the thread, clamped inside active stage bounds
    const tagAnchor = this.thread.sampleAt(0.28);
    const stageLeft = Math.max(12, anchorBounds.left + 12);
    const stageRight = Math.min(w - 12, anchorBounds.left + anchorBounds.width - 12);
    const tagWidth = 186;
    const preferredRightX = tagAnchor.x + Math.max(88, this.bodyLength * 0.92);
    const tagX =
      preferredRightX + tagWidth <= stageRight
        ? preferredRightX
        : Math.max(stageLeft, tagAnchor.x - tagWidth - Math.max(64, this.bodyLength * 0.72));
    const tagY = Math.max(anchorTop + 18, Math.min(h - 190, anchorTop + 26));
    this.tagEl.style.transform = `translate3d(${Math.round(tagX)}px, ${Math.round(tagY)}px, 0)`;

    // Draw fine twine leader tying the paper tag knot to the silk thread
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(tagAnchor.x, tagAnchor.y);
    ctx.quadraticCurveTo(
      (tagAnchor.x + tagX + tagWidth * 0.5) * 0.5,
      Math.max(anchorTop + 8, tagAnchor.y - 12),
      tagX + tagWidth * 0.5,
      tagY - 1
    );
    ctx.strokeStyle = 'rgba(232, 184, 75, 0.75)';
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.restore();

    // Update gentle body sway rotation from thread angle
    const pNear = this.thread.points[Math.max(0, this.thread.points.length - 3)];
    if (pNear && !this.reducedMotion) {
      const targetRot = Math.max(-0.22, Math.min(0.22, (pNear.x - this.center.x) * 0.015));
      this.rotation += (targetRot - this.rotation) * 0.14;
    } else {
      this.rotation = 0;
    }

    // Update leg spring targets (alternating 4-and-4 gait when scrolling, grab target when reaching)
    if (this.scrolling && !this.reducedMotion) {
      this.scrollPhase += dt * 11;
    }

    const renderLegs = this.legConfigs.map((cfg, idx) => {
      const grab = this.legGrabs[idx]!;
      const spring = this.legSprings[idx]!;
      const unfold = this.legUnfold[cfg.pair] ?? 1;

      if (grab.phase === 'reaching' || grab.phase === 'carrying') {
        spring.setTarget(grab.targetPos.x, grab.targetPos.y);
      } else {
        // Real spider alternating tetrapod gait: Group A = L1,R2,L3,R4; Group B = R1,L2,R3,L4
        const groupOffset = (cfg.side === -1) === (cfg.pair % 2 === 0) ? 0 : Math.PI;
        const gaitY = this.scrolling && !this.reducedMotion ? Math.sin(this.scrollPhase + groupOffset) * 14 * s : 0;
        const gaitX = this.scrolling && !this.reducedMotion ? Math.cos(this.scrollPhase + groupOffset) * 5 * s * cfg.side : 0;
        spring.setTarget(
          this.center.x + cfg.restLocalX * unfold + gaitX,
          this.center.y + cfg.restLocalY * unfold + gaitY
        );
      }

      if (this.reducedMotion) {
        spring.snap(spring.targetX, spring.targetY);
      } else {
        spring.step(dt, 230, 22);
      }

      const hip: Vec2 = {
        x: this.center.x + cfg.hipLocalX,
        y: this.center.y + cfg.hipLocalY,
      };

      const ik = solveTwoBoneIK(hip, { x: spring.x, y: spring.y }, cfg.len1, cfg.len2, cfg.bendSign);

      return {
        ik,
        side: cfg.side,
        pair: cfg.pair,
        reelStrandTo: grab.reelStrandTo,
        bundle:
          grab.phase === 'carrying' && grab.bundleScale > 0.05
            ? {
                type: grab.bundleType,
                color: grab.color,
                pos: grab.bundlePos,
                scale: grab.bundleScale,
              }
            : undefined,
      };
    });

    // Update & draw streaming silk motes into belly
    const bellyPos = { x: this.center.x, y: this.center.y - 34 * s };
    const nextMotes: SilkMote[] = [];
    for (const m of this.motes) {
      m.t += dt * m.speed;
      if (m.t >= 1) continue;
      const u = 1 - m.t;
      m.x = u * u * m.startX + 2 * u * m.t * m.ctrlX + m.t * m.t * bellyPos.x;
      m.y = u * u * m.startY + 2 * u * m.t * m.ctrlY + m.t * m.t * bellyPos.y;
      ctx.save();
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.radius * (1 - m.t * 0.4), 0, Math.PI * 2);
      ctx.fillStyle = m.color;
      ctx.globalAlpha = 0.85 * (1 - m.t * 0.35);
      ctx.fill();
      ctx.restore();
      nextMotes.push(m);
    }
    this.motes = nextMotes;

    // Draw the golden orb-weaver itself
    drawOrbWeaverSpider(ctx, {
      centerX: this.center.x,
      centerY: this.center.y,
      rotation: this.rotation,
      bodyLength: this.bodyLength,
      bellyPulse: this.bellyPulse,
      fillProgress: this.fillProgress,
      lookTarget: this.lookTarget,
      beads: this.beads,
      legs: renderLegs,
    });
  }

  public destroy(): void {
    this.destroyed = true;
    this.active = false;
    this.stopLoop();
    this.activeTimelines.forEach((t) => t.kill());
    this.activeTimelines = [];
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.removeEventListener('resize', this.onResize);
    this.clearNote();
    if (this.host.isConnected) {
      this.host.remove();
    }
  }
}
