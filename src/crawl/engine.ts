import { checkCrawlLimits, countWords, mergeItemsDedup } from './dedup';
import { findScrollTarget } from './scroll';
import { waitForDomQuiet, waitForScrollEnd, waitForVisibleImages, waitMs } from './settle';
import { extractVisibleContent } from '../extract/content';
import { extractPageInfo } from '../extract/pageInfo';
import { extractThemeAndTypography } from '../extract/theme';
import { validatePortMessage } from '../messaging/schemas';
import { detectSensitiveFields, detectSensitiveUrl, isRestrictedUrl, RESTRICTED_PAGE_MESSAGE } from '../security/sensitive';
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

export interface CrawlRunInput {
  scope: HTMLElement;
  overlay: SpiderOverlay;
  settings: Settings;
  fixtureId?: string;
  pageOverride?: Partial<Pick<PageInfo, 'title' | 'url' | 'description' | 'language' | 'datetime'>>;
  forceProceed?: boolean;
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
    words += item.wordCount ?? (item.kind === 'paragraph' || item.kind === 'heading' ? countWords(item.text) : 0);
    if (item.kind === 'image' || item.kind === 'background_image' || item.kind === 'svg') images += 1;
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

/**
 * Coordinates one complete Dragline crawl run over a DOM scope, keeping
 * an ephemeral element lookup map for Show on page without mutating host DOM.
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

    const { scope, overlay, settings, fixtureId, pageOverride } = input;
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

    const runId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const pageInfo = extractPageInfo(document, pageOverride);
    const scrollTarget = findScrollTarget(scope);
    const savedScrollTop = scrollTarget.getScrollTop();
    const startRoute = pageOverride?.url ?? window.location.pathname + window.location.search;
    const startedAt = Date.now();
    const limits = {
      maxScreens: settings.maxScreens,
      maxDurationMs: settings.maxMinutes * 60 * 1000,
      maxItems: settings.maxItems,
    };

    const dedupMap = new Map<string, Item>();
    let themeData: ThemeData = {
      cssVariables: [],
      radii: [],
      shadows: [],
      spacingSteps: [],
      breakpoints: [],
      colorScheme: 'unknown',
      unreadableStylesheets: [],
    };
    let colors: ColorRecord[] = [];
    let fonts: FontRecord[] = [];
    let totalRedacted = 0;
    let screen = 0;
    let stopReason: StopReason = 'bottom';

    const currentRun: Run = {
      id: runId,
      tabId: fixtureId ?? 'active-tab',
      fixtureId,
      page: pageInfo,
      startedAt,
      status: 'collecting',
      counts: emptyCounts(),
      theme: themeData,
      items: [],
      colors: [],
      fonts: [],
    };

    const emitUpdate = (nextStatus?: Run['status']) => {
      if (nextStatus) currentRun.status = nextStatus;
      currentRun.items = Array.from(dedupMap.values());
      currentRun.colors = colors;
      currentRun.fonts = fonts;
      currentRun.theme = themeData;
      currentRun.counts = computeCounts(currentRun.items, colors, fonts, screen, totalRedacted);
      callbacks.onRunUpdate({ ...currentRun, items: [...currentRun.items] });
    };

    const startMsg = validatePortMessage(
      { type: 'run:start', runId, page: pageInfo },
      { expectedRunId: runId }
    );
    if (startMsg.ok) {
      emitUpdate('collecting');
    }

    let routeChanged = false;
    const onRouteChange = () => {
      routeChanged = true;
      stopReason = 'route_change';
      this.stop();
    };
    window.addEventListener('popstate', onRouteChange);
    window.addEventListener('hashchange', onRouteChange);

    try {
      // 1. Drop spider onto current viewport
      overlay.updateCounts(currentRun.counts, 0.06, []);
      await overlay.playDrop();

      if (signal.aborted) {
        stopReason = routeChanged ? 'route_change' : 'user_stop';
      } else {
        // 2. Jump smoothly to top of scroll container
        overlay.setScrolling(true, -1);
        scrollTarget.setScrollTop(0, 'auto');
        await waitMs(160, signal);
        overlay.setScrolling(false);

        // Extract theme and typography once up front (and refresh at end for lazy nodes)
        const initialTheme = extractThemeAndTypography(scope, document, pageInfo.url);
        colors = initialTheme.colors;
        fonts = initialTheme.fonts;
        themeData = initialTheme.theme;
        const paletteHexes = colors.slice(0, 12).map((c) => c.hex);
        const seenElements = new WeakSet<Element>();

        let previousScrollTop = -1;
        let unchangedSteps = 0;
        const speedPauseMs =
          settings.speed === 'calm' ? 780 : settings.speed === 'fast' ? 280 : 480;

        while (!signal.aborted) {
          // Check route stability
          const nowRoute = pageOverride?.url ?? window.location.pathname + window.location.search;
          if (nowRoute !== startRoute) {
            stopReason = 'route_change';
            break;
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
          await waitForVisibleImages(scope, { top: viewportRect.top, bottom: viewportRect.bottom }, 550);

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

          // Validate batch through Zod schema before updating UI state.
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
          const validated = validatePortMessage(batchPayload, { expectedRunId: runId });
          if (validated.ok) {
            emitUpdate('collecting');
          } else {
            emitUpdate('collecting');
          }

          const maxScroll = Math.max(1, scrollTarget.getScrollHeight() - scrollTarget.getClientHeight());
          const currentTop = scrollTarget.getScrollTop();
          const progress =
            scrollTarget.getScrollHeight() <= scrollTarget.getClientHeight() + 8
              ? 1
              : Math.min(1, (currentTop + scrollTarget.getClientHeight()) / Math.max(1, scrollTarget.getScrollHeight()));

          overlay.updateCounts(currentRun.counts, progress, paletteHexes);

          // Build grab wave candidates (plus a couple of color/font tokens on screen 1)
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

          // Give grab choreography a brief moment to play visually without stalling collection
          await waitMs(speedPauseMs, signal);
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

          // Check if we reached the bottom
          const atBottom =
            scrollTarget.getScrollHeight() <= scrollTarget.getClientHeight() + 8 ||
            currentTop >= maxScroll - 4;
          if (atBottom && screen >= 1) {
            // One extra quiet settle check in case infinite scroll appends more nodes
            const prevHeight = scrollTarget.getScrollHeight();
            await waitForDomQuiet(scope, 400, 900, signal);
            if (scrollTarget.getScrollHeight() <= prevHeight + 24) {
              stopReason = 'bottom';
              break;
            }
          }

          if (Math.abs(currentTop - previousScrollTop) < 2) {
            unchangedSteps += 1;
            if (unchangedSteps >= 2) {
              stopReason = 'bottom';
              break;
            }
          } else {
            unchangedSteps = 0;
          }
          previousScrollTop = currentTop;

          // Step down 85% of the visible height
          const stepPx = Math.max(120, Math.round(scrollTarget.getClientHeight() * 0.85));
          const nextTop = Math.min(scrollTarget.getScrollHeight(), currentTop + stepPx);

          overlay.setScrolling(true, 1);
          scrollTarget.setScrollTop(nextTop, 'smooth');
          await waitForScrollEnd(scrollTarget.getEventTarget(), 600, signal);
          await waitForDomQuiet(scope, 400, 2500, signal);
          overlay.setScrolling(false);
        }

        // Refresh theme & fonts after lazy/scrolled content appeared
        const finalTheme = extractThemeAndTypography(scope, document, pageInfo.url);
        colors = settings.collectionScope.colors ? finalTheme.colors : [];
        fonts = settings.collectionScope.fonts ? finalTheme.fonts : [];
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

      // Build calm summary note
      const note =
        finalStatus === 'done'
          ? `Done. ${currentRun.counts.words.toLocaleString()} words, ${currentRun.counts.images} images, ${currentRun.counts.colors} colors, ${currentRun.counts.fonts} fonts.`
          : `Stopped. Kept ${currentRun.counts.items.toLocaleString()} specimens.`;

      await overlay.playClimbOut(note);

      // Restore original scroll position cleanly
      scrollTarget.setScrollTop(savedScrollTop, 'auto');

      return { ...currentRun, items: [...currentRun.items] };
    } catch (err) {
      currentRun.status = 'error';
      currentRun.stopReason = 'error';
      currentRun.endedAt = Date.now();
      currentRun.errorMessage = err instanceof Error ? err.message : 'Unexpected crawl error';
      emitUpdate('error');
      await overlay.playClimbOut(`Stopped after an error. Kept ${currentRun.counts.items} specimens.`);
      scrollTarget.setScrollTop(savedScrollTop, 'auto');
      return { ...currentRun, items: [...currentRun.items] };
    } finally {
      window.removeEventListener('popstate', onRouteChange);
      window.removeEventListener('hashchange', onRouteChange);
      this.running = false;
      this.abortController = null;
    }
  }
}
