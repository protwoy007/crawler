import { checkCrawlLimits, countWords, mergeItemsDedup } from './dedup';
import { findScrollTarget } from './scroll';
import { waitForDomQuiet, waitForScrollEnd, waitForVisibleImages, waitMs } from './settle';
import { extractVisibleContent } from '../extract/content';
import { extractPageInfo } from '../extract/pageInfo';
import { extractThemeAndTypography } from '../extract/theme';
import { validatePortMessage } from '../messaging/schemas';
import {
  detectSensitiveFields,
  detectSensitiveUrl,
  isRestrictedUrl,
  RESTRICTED_PAGE_MESSAGE,
} from '../security/sensitive';
import type { SpiderOverlay } from '../spider/overlay';
import type {
  ColorRecord,
  FontRecord,
  Item,
  PageInfo,
  Run,
  RunCounts,
  Settings,
  StopReason,
  TargetCandidate,
  ThemeData,
} from '../types/models';

export interface CrawlSessionCallbacks {
  onRunUpdate: (run: Run) => void;
  onAskFirst: (reasons: string[], pageTitle: string) => Promise<boolean>;
  onRestricted: (message: string) => void;
}

export interface ResumeSeed {
  runId: string;
  startedAt: number;
  screens: number;
  redacted: number;
  items: Item[];
  colors: ColorRecord[];
  fonts: FontRecord[];
  theme?: ThemeData;
}

export interface CrawlRunInput {
  scope: HTMLElement;
  overlay: SpiderOverlay;
  settings: Settings;
  fixtureId?: string;
  pageOverride?: Partial<Pick<PageInfo, 'title' | 'url' | 'description' | 'language' | 'datetime'>>;
  forceProceed?: boolean;
  resumeFrom?: ResumeSeed;
}

function emptyCounts(): RunCounts {
  return {
    words: 0,
    images: 0,
    links: 0,
    colors: 0,
    fonts: 0,
    items: 0,
    screens: 0,
    redacted: 0,
  };
}

function computeCounts(
  items: Item[],
  colors: ColorRecord[],
  fonts: FontRecord[],
  screens: number,
  redacted: number
): RunCounts {
  let words = 0;
  let images = 0;
  let links = 0;
  for (const item of items) {
    words +=
      item.wordCount ??
      (item.kind === 'paragraph' || item.kind === 'heading' ? countWords(item.text) : 0);
    if (item.kind === 'image' || item.kind === 'background_image' || item.kind === 'svg') {
      images += 1;
    }
    if (item.kind === 'link') links += 1;
  }
  return {
    words,
    images,
    links,
    colors: colors.length,
    fonts: fonts.length,
    items: items.length,
    screens,
    redacted,
  };
}

function mergeColorLists(prev: ColorRecord[], next: ColorRecord[]): ColorRecord[] {
  const map = new Map<string, ColorRecord>();
  for (const c of prev) map.set(c.hex, { ...c, roles: [...c.roles] });
  for (const c of next) {
    const existing = map.get(c.hex);
    if (existing) {
      existing.uses = Math.max(existing.uses, c.uses);
      existing.areaShare = Math.max(existing.areaShare, c.areaShare);
      existing.roles = Array.from(new Set([...existing.roles, ...c.roles]));
    } else {
      map.set(c.hex, { ...c, roles: [...c.roles] });
    }
  }
  return Array.from(map.values())
    .sort((a, b) => b.areaShare - a.areaShare || b.uses - a.uses)
    .slice(0, 200);
}

function mergeFontLists(prev: FontRecord[], next: FontRecord[]): FontRecord[] {
  const map = new Map<string, FontRecord>();
  for (const f of prev) map.set(f.family.toLowerCase(), { ...f });
  for (const f of next) {
    const key = f.family.toLowerCase();
    const existing = map.get(key);
    if (existing) {
      existing.weights = Array.from(new Set([...existing.weights, ...f.weights])).slice(0, 20);
      existing.sizes = Array.from(new Set([...existing.sizes, ...f.sizes])).slice(0, 40);
      existing.lineHeights = Array.from(new Set([...existing.lineHeights, ...f.lineHeights])).slice(0, 40);
      existing.letterSpacings = Array.from(
        new Set([...existing.letterSpacings, ...f.letterSpacings])
      ).slice(0, 40);
      existing.files = Array.from(new Set([...existing.files, ...f.files])).slice(0, 50);
    } else {
      map.set(key, {
        ...f,
        weights: f.weights.slice(0, 20),
        sizes: f.sizes.slice(0, 40),
        lineHeights: f.lineHeights.slice(0, 40),
        letterSpacings: f.letterSpacings.slice(0, 40),
        files: f.files.slice(0, 50),
      });
    }
  }
  return Array.from(map.values()).slice(0, 100);
}

interface SpeedProfile {
  pauseMs: number;
  imageWaitMs: number;
  scrollWaitMs: number;
  domQuietMs: number;
  domMaxWaitMs: number;
  stepRatio: number;
  instantScroll: boolean;
  topSettleMs: number;
  sentinelWaitMs: number;
}

export function getSpeedProfile(speed: Settings['speed']): SpeedProfile {
  switch (speed) {
    case 'calm':
      return {
        pauseMs: 760,
        imageWaitMs: 650,
        scrollWaitMs: 720,
        domQuietMs: 460,
        domMaxWaitMs: 2600,
        stepRatio: 0.78,
        instantScroll: false,
        topSettleMs: 220,
        sentinelWaitMs: 1800,
      };
    case 'fast':
      return {
        pauseMs: 200,
        imageWaitMs: 280,
        scrollWaitMs: 360,
        domQuietMs: 200,
        domMaxWaitMs: 950,
        stepRatio: 0.88,
        instantScroll: false,
        topSettleMs: 110,
        sentinelWaitMs: 1100,
      };
    case 'turbo':
      return {
        pauseMs: 55,
        imageWaitMs: 90,
        scrollWaitMs: 160,
        domQuietMs: 100,
        domMaxWaitMs: 420,
        stepRatio: 0.94,
        instantScroll: true,
        topSettleMs: 60,
        sentinelWaitMs: 650,
      };
    case 'normal':
    default:
      return {
        pauseMs: 440,
        imageWaitMs: 500,
        scrollWaitMs: 600,
        domQuietMs: 360,
        domMaxWaitMs: 1900,
        stepRatio: 0.82,
        instantScroll: false,
        topSettleMs: 180,
        sentinelWaitMs: 1500,
      };
  }
}

function toTargetCandidate(item: Item): TargetCandidate | null {
  if (!item.rect || item.rect.width < 12 || item.rect.height < 10) return null;
  let bundleType: TargetCandidate['bundleType'] = 'text';
  if (item.kind === 'image' || item.kind === 'background_image' || item.kind === 'svg') {
    bundleType = 'image';
  } else if (item.kind === 'link') {
    bundleType = 'link';
  } else if (item.kind === 'heading') {
    bundleType = 'font';
  }
  return {
    key: item.key,
    kind: item.kind,
    label: item.text.slice(0, 48),
    rect: item.rect,
    bundleType,
    thumbnailUrl: bundleType === 'image' ? item.url : undefined,
  };
}

function hasBusyIndicator(scope: ParentNode): boolean {
  const busy = scope.querySelector('[aria-busy="true"], progress, [role="progressbar"]');
  if (!busy) return false;
  const r = busy.getBoundingClientRect();
  return r.width > 4 && r.height > 4;
}

/**
 * Coordinates one intelligent Dragline crawl run over any website or DOM scope.
 * Handles SPA route updates, hash/query changes, swapped scroll containers,
 * slow infinite feeds, and seamless cross-navigation resume without mutating host DOM.
 */
export class CrawlEngine {
  private abortController: AbortController | null = null;
  private elementMap = new Map<string, Element>();
  private running = false;

  public isRunning(): boolean {
    return this.running;
  }

  public stop(): void {
    this.abortController?.abort();
  }

  public getElementForItem(key: string): Element | null {
    const el = this.elementMap.get(key);
    return el && el.isConnected ? el : null;
  }

  public async run(input: CrawlRunInput, callbacks: CrawlSessionCallbacks): Promise<Run | null> {
    if (this.running) {
      this.stop();
      return null;
    }

    const { scope, overlay, settings, fixtureId, pageOverride, resumeFrom } = input;
    const rawUrl = pageOverride?.url ?? window.location.href;

    if (isRestrictedUrl(rawUrl)) {
      callbacks.onRestricted(RESTRICTED_PAGE_MESSAGE);
      return null;
    }

    // Check sensitive URL & fields WITHOUT ever reading field values.
    const urlCheck = detectSensitiveUrl(rawUrl, pageOverride?.title ?? document.title);
    const fieldCheck = detectSensitiveFields(scope);
    const allReasons = Array.from(new Set([...urlCheck.reasons, ...fieldCheck.reasons]));
    if (allReasons.length > 0 && !input.forceProceed) {
      const approved = await callbacks.onAskFirst(allReasons, pageOverride?.title ?? document.title);
      if (!approved) {
        return null;
      }
    }

    this.running = true;
    this.abortController = new AbortController();
    const { signal } = this.abortController;
    this.elementMap.clear();

    overlay.setSpeed(settings.speed);

    const runId =
      resumeFrom?.runId ?? `run-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    let pageInfo = extractPageInfo(document, pageOverride);
    let scrollTarget = findScrollTarget(scope);
    const savedScrollTop = scrollTarget.getScrollTop();
    let activeRoute = pageOverride?.url ?? window.location.href;
    const startedAt = resumeFrom?.startedAt ?? Date.now();
    const limits = {
      maxScreens: settings.maxScreens,
      maxDurationMs: settings.maxMinutes * 60 * 1000,
      maxItems: settings.maxItems,
    };

    const dedupMap = new Map<string, Item>();
    if (resumeFrom?.items) {
      for (const it of resumeFrom.items) dedupMap.set(it.key, { ...it });
    }

    let themeData: ThemeData = resumeFrom?.theme ?? {
      cssVariables: [],
      radii: [],
      shadows: [],
      spacingSteps: [],
      breakpoints: [],
      colorScheme: 'unknown',
      unreadableStylesheets: [],
    };
    let colors: ColorRecord[] = resumeFrom?.colors ? [...resumeFrom.colors] : [];
    let fonts: FontRecord[] = resumeFrom?.fonts ? [...resumeFrom.fonts] : [];
    let totalRedacted = resumeFrom?.redacted ?? 0;
    let screen = resumeFrom?.screens ?? 0;
    let stopReason: StopReason = 'bottom';
    let routeTransitionPending = false;
    let routeChangedHardStop = false;

    const currentRun: Run = {
      id: runId,
      tabId: fixtureId ?? 'active-tab',
      fixtureId,
      page: pageInfo,
      startedAt,
      status: 'collecting',
      counts: computeCounts(Array.from(dedupMap.values()), colors, fonts, screen, totalRedacted),
      theme: themeData,
      items: Array.from(dedupMap.values()),
      colors,
      fonts,
    };

    const emitUpdate = (nextStatus?: Run['status']) => {
      if (nextStatus) currentRun.status = nextStatus;
      currentRun.page = pageInfo;
      currentRun.items = Array.from(dedupMap.values());
      currentRun.colors = colors;
      currentRun.fonts = fonts;
      currentRun.theme = themeData;
      currentRun.counts = computeCounts(currentRun.items, colors, fonts, screen, totalRedacted);
      callbacks.onRunUpdate({ ...currentRun, items: [...currentRun.items] });
    };

    if (!resumeFrom) {
      const startMsg = validatePortMessage(
        { type: 'run:start', runId, page: pageInfo },
        { expectedRunId: runId }
      );
      if (startMsg.ok) {
        emitUpdate('collecting');
      }
    } else {
      emitUpdate('collecting');
    }

    const onRouteChange = () => {
      if (settings.followRouteChanges) {
        routeTransitionPending = true;
      } else {
        routeChangedHardStop = true;
        stopReason = 'route_change';
        this.stop();
      }
    };
    window.addEventListener('popstate', onRouteChange);
    window.addEventListener('hashchange', onRouteChange);

    try {
      // 1. Drop spider onto current viewport
      overlay.updateCounts(
        currentRun.counts,
        Math.max(0.06, Math.min(0.95, screen / Math.max(1, limits.maxScreens))),
        colors.slice(0, 12).map((c) => c.hex)
      );
      await overlay.playDrop();

      if (signal.aborted) {
        stopReason = routeChangedHardStop ? 'route_change' : 'user_stop';
      } else {
        const profile = getSpeedProfile(settings.speed);

        // 2. Start from top of scroll container when beginning a fresh run
        if (!resumeFrom) {
          overlay.setScrolling(true, -1);
          scrollTarget.setScrollTop(0, 'auto');
          await waitMs(profile.topSettleMs, signal);
          overlay.setScrolling(false);
        }

        // Extract theme and typography up front and merge with any resumed seed
        const initialTheme = extractThemeAndTypography(scope, document, pageInfo.url);
        if (settings.collectionScope.colors) {
          colors = mergeColorLists(colors, initialTheme.colors);
        }
        if (settings.collectionScope.fonts) {
          fonts = mergeFontLists(fonts, initialTheme.fonts);
        }
        if (settings.collectionScope.theme) {
          themeData = initialTheme.theme;
        }

        let paletteHexes = colors.slice(0, 12).map((c) => c.hex);
        const seenElements = new WeakSet<Element>();

        let previousScrollTop = -1;
        let unchangedSteps = 0;
        let useInstantScrollFallback = profile.instantScroll;

        while (!signal.aborted) {
          // Handle SPA / hash / query route transitions intelligently instead of stopping
          const nowUrl = pageOverride?.url ?? window.location.href;
          if (routeTransitionPending || nowUrl !== activeRoute) {
            routeTransitionPending = false;
            if (!settings.followRouteChanges) {
              stopReason = 'route_change';
              break;
            }
            activeRoute = nowUrl;
            // Safety check: stop cleanly if navigation somehow landed on a restricted page
            if (isRestrictedUrl(nowUrl)) {
              stopReason = 'route_change';
              break;
            }
            await waitForDomQuiet(scope, 420, 1800, signal);
            pageInfo = extractPageInfo(document, pageOverride);
            scrollTarget = findScrollTarget(scope);
            unchangedSteps = 0;
            previousScrollTop = -1;
            useInstantScrollFallback = false;
            const refreshedTheme = extractThemeAndTypography(scope, document, pageInfo.url);
            if (settings.collectionScope.colors) {
              colors = mergeColorLists(colors, refreshedTheme.colors);
            }
            if (settings.collectionScope.fonts) {
              fonts = mergeFontLists(fonts, refreshedTheme.fonts);
            }
            if (settings.collectionScope.theme) {
              themeData = refreshedTheme.theme;
            }
            paletteHexes = colors.slice(0, 12).map((c) => c.hex);
            overlay.showNote(`Page changed — continuing on ${pageInfo.title.slice(0, 32) || pageInfo.host}`);
          }

          // Re-acquire scroll target automatically if SPA replaced the container node
          if (
            !scrollTarget.isDocument &&
            (!scrollTarget.element.isConnected ||
              scrollTarget.getScrollHeight() <= scrollTarget.getClientHeight() + 8)
          ) {
            scrollTarget = findScrollTarget(scope);
          }

          // Pause cleanly when tab is hidden
          while (document.hidden && !signal.aborted) {
            await waitMs(250, signal);
          }
          if (signal.aborted) {
            stopReason = 'user_stop';
            break;
          }

          screen += 1;
          const viewportRect = scrollTarget.getViewportRect();
          await waitForVisibleImages(
            scope,
            { top: viewportRect.top, bottom: viewportRect.bottom },
            profile.imageWaitMs
          );

          const extracted = await extractVisibleContent(
            scope,
            {
              top: viewportRect.top,
              bottom: viewportRect.bottom,
              left: viewportRect.left,
              right: viewportRect.right,
            },
            pageInfo.url,
            dedupMap.size,
            { onlyViewport: true, seenElements }
          );

          totalRedacted += extracted.redactedCount;
          for (const [k, el] of extracted.elementRefs.entries()) {
            if (!this.elementMap.has(k)) this.elementMap.set(k, el);
          }

          const scopePrefs = settings.collectionScope;
          const allowedExtracted = extracted.items.filter((it) => Boolean(scopePrefs[it.kind]));
          const newlyAdded = mergeItemsDedup(dedupMap, allowedExtracted);

          const activeColors = scopePrefs.colors ? colors : [];
          const activeFonts = scopePrefs.fonts ? fonts : [];

          const batchPayload = {
            type: 'crawl:batch' as const,
            runId,
            screen,
            items: newlyAdded.slice(0, 250).map(({ rect: _r, ...rest }) => rest),
            colors: activeColors.slice(0, 200).map(({ oklab: _o, ...rest }) => rest),
            fonts: activeFonts.slice(0, 100),
            counts: computeCounts(
              Array.from(dedupMap.values()),
              activeColors,
              activeFonts,
              screen,
              totalRedacted
            ),
          };
          validatePortMessage(batchPayload, { expectedRunId: runId });
          emitUpdate('collecting');

          const currentHeight = scrollTarget.getScrollHeight();
          const currentClient = scrollTarget.getClientHeight();
          const maxScroll = Math.max(1, currentHeight - currentClient);
          const currentTop = scrollTarget.getScrollTop();
          const progress =
            currentHeight <= currentClient + 8
              ? 1
              : Math.min(1, (currentTop + currentClient) / Math.max(1, currentHeight));

          overlay.updateCounts(currentRun.counts, progress, paletteHexes);

          const grabTargets = newlyAdded
            .map((it) => toTargetCandidate(it))
            .filter((t): t is TargetCandidate => Boolean(t));

          if (screen === 1 && colors.length > 0 && grabTargets.length < 8) {
            const firstColor = colors[0]!;
            grabTargets.push({
              key: `color-${firstColor.hex}`,
              kind: 'paragraph',
              label: firstColor.hex,
              rect: {
                x: viewportRect.left + Math.min(260, viewportRect.width * 0.25),
                y: viewportRect.top + 110,
                width: 48,
                height: 24,
              },
              color: firstColor.hex,
              bundleType: 'color',
            });
          }

          if (grabTargets.length > 0) {
            overlay.triggerGrabWave(grabTargets, paletteHexes);
          }

          await waitMs(profile.pauseMs, signal);
          if (signal.aborted) {
            stopReason = 'user_stop';
            break;
          }

          // Check limits
          const hit = checkCrawlLimits({
            screens: screen,
            elapsedMs: Date.now() - startedAt,
            items: dedupMap.size,
            limits,
          });
          if (hit) {
            stopReason = hit;
            break;
          }

          // Intelligent bottom check: re-discover scroller, nudge lazy sentinels, and wait for slow feeds
          let latestHeight = scrollTarget.getScrollHeight();
          let latestClient = scrollTarget.getClientHeight();
          let atBottom =
            latestHeight <= latestClient + 8 || currentTop >= Math.max(0, latestHeight - latestClient - 6);

          if (atBottom && screen >= 1) {
            // Re-check whether a different scrollable pane appeared (common on SPAs)
            const freshTarget = findScrollTarget(scope);
            if (
              freshTarget.element !== scrollTarget.element &&
              freshTarget.getScrollHeight() > freshTarget.getClientHeight() + 24
            ) {
              scrollTarget = freshTarget;
              latestHeight = scrollTarget.getScrollHeight();
              latestClient = scrollTarget.getClientHeight();
              atBottom = false;
            } else if (settings.autoExpandScroll && latestHeight > latestClient + 8) {
              // Nudge scroll sentinel subtly up & back down to wake IntersectionObserver feeds
              const prevHeight = latestHeight;
              scrollTarget.setScrollTop(Math.max(0, currentTop - 90), 'auto');
              await waitMs(120, signal);
              scrollTarget.setScrollTop(latestHeight, 'auto');
              await waitForDomQuiet(scope, profile.domQuietMs, profile.sentinelWaitMs, signal);
              if (hasBusyIndicator(scope)) {
                await waitMs(settings.speed === 'turbo' ? 350 : 800, signal);
                await waitForDomQuiet(scope, profile.domQuietMs, profile.sentinelWaitMs, signal);
              }
              latestHeight = scrollTarget.getScrollHeight();
              if (latestHeight > prevHeight + 24) {
                atBottom = false;
                unchangedSteps = 0;
              }
            }

            if (atBottom) {
              stopReason = 'bottom';
              break;
            }
          }

          if (Math.abs(currentTop - previousScrollTop) < 2) {
            unchangedSteps += 1;
            if (unchangedSteps === 1) {
              // Retry once with instant scroll (bypasses sites fighting smooth scroll)
              useInstantScrollFallback = true;
              scrollTarget = findScrollTarget(scope);
            } else if (unchangedSteps >= 3) {
              stopReason = 'bottom';
              break;
            }
          } else {
            unchangedSteps = 0;
            useInstantScrollFallback = profile.instantScroll;
          }
          previousScrollTop = currentTop;

          // Step down based on speed preset (82% normal, up to 94% turbo)
          const stepPx = Math.max(120, Math.round(scrollTarget.getClientHeight() * profile.stepRatio));
          const nextTop = Math.min(scrollTarget.getScrollHeight(), currentTop + stepPx);

          overlay.setScrolling(true, 1);
          scrollTarget.setScrollTop(nextTop, useInstantScrollFallback ? 'auto' : 'smooth');
          await waitForScrollEnd(scrollTarget.getEventTarget(), profile.scrollWaitMs, signal);
          await waitForDomQuiet(scope, profile.domQuietMs, profile.domMaxWaitMs, signal);
          overlay.setScrolling(false);
        }

        // Refresh theme & fonts after lazy/scrolled content appeared
        const finalTheme = extractThemeAndTypography(scope, document, pageInfo.url);
        colors = settings.collectionScope.colors ? mergeColorLists(colors, finalTheme.colors) : [];
        fonts = settings.collectionScope.fonts ? mergeFontLists(fonts, finalTheme.fonts) : [];
        themeData = settings.collectionScope.theme
          ? finalTheme.theme
          : {
              cssVariables: [],
              radii: [],
              shadows: [],
              spacingSteps: [],
              breakpoints: [],
              colorScheme: 'unknown',
              unreadableStylesheets: [],
            };
      }

      if (signal.aborted && stopReason === 'bottom') {
        stopReason = 'user_stop';
      }

      const finalStatus: Run['status'] =
        stopReason === 'user_stop' || stopReason === 'route_change'
          ? 'stopped'
          : stopReason === 'bottom'
          ? 'done'
          : 'limit_reached';

      currentRun.stopReason = stopReason;
      currentRun.endedAt = Date.now();
      emitUpdate(finalStatus);

      const note =
        finalStatus === 'done'
          ? `Done. ${currentRun.counts.words.toLocaleString()} words, ${currentRun.counts.images} images, ${currentRun.counts.colors} colors, ${currentRun.counts.fonts} fonts.`
          : `Stopped. Kept ${currentRun.counts.items.toLocaleString()} specimens.`;

      await overlay.playClimbOut(note);
      if (!resumeFrom) {
        scrollTarget.setScrollTop(savedScrollTop, 'auto');
      }

      return { ...currentRun, items: [...currentRun.items] };
    } catch (err) {
      currentRun.status = 'error';
      currentRun.stopReason = 'error';
      currentRun.endedAt = Date.now();
      currentRun.errorMessage = err instanceof Error ? err.message : 'Unexpected crawl error';
      emitUpdate('error');
      await overlay.playClimbOut(
        `Stopped after an error. Kept ${currentRun.counts.items} specimens.`
      );
      if (!resumeFrom) {
        scrollTarget.setScrollTop(savedScrollTop, 'auto');
      }
      return { ...currentRun, items: [...currentRun.items] };
    } finally {
      window.removeEventListener('popstate', onRouteChange);
      window.removeEventListener('hashchange', onRouteChange);
      this.running = false;
      this.abortController = null;
    }
  }
}
