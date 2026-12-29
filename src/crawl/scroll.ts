export interface ScrollTarget {
  isDocument: boolean;
  element: HTMLElement;
  getScrollTop: () => number;
  setScrollTop: (y: number, behavior?: ScrollBehavior) => void;
  getScrollHeight: () => number;
  getClientHeight: () => number;
  getViewportRect: () => DOMRect;
  getEventTarget: () => Element | Window;
}

function isScrollableElement(el: HTMLElement): boolean {
  const style = window.getComputedStyle(el);
  const overflowY = style.overflowY;
  if (overflowY !== 'auto' && overflowY !== 'scroll' && overflowY !== 'overlay') {
    return false;
  }
  const rect = el.getBoundingClientRect();
  // Ignore tiny sidebars, floating widgets, and collapsed containers.
  if (rect.width < 220 || el.clientHeight < 180) {
    return false;
  }
  return el.scrollHeight > el.clientHeight + 24;
}

function scoreScrollCandidate(el: HTMLElement): number {
  const rect = el.getBoundingClientRect();
  const visibleW = Math.min(rect.width, window.innerWidth);
  const visibleH = Math.min(rect.height, window.innerHeight);
  const area = Math.max(1, visibleW * visibleH);
  const ratio = Math.max(1, el.scrollHeight / Math.max(1, el.clientHeight));
  let bonus = 1;
  const tag = el.tagName.toLowerCase();
  const role = el.getAttribute('role');
  if (tag === 'main' || role === 'main') bonus = 1.45;
  else if (el.id === 'root' || el.id === '__next' || el.id === 'app') bonus = 1.25;
  return area * bonus * (1 + Math.min(2, Math.log10(ratio + 1)));
}

function makeDocumentScrollTarget(): ScrollTarget {
  const getDocEl = () =>
    (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
  return {
    isDocument: true,
    element: getDocEl(),
    getScrollTop: () =>
      window.scrollY || document.documentElement.scrollTop || document.body?.scrollTop || 0,
    setScrollTop: (y: number, behavior: ScrollBehavior = 'smooth') => {
      window.scrollTo({ top: y, behavior });
    },
    getScrollHeight: () =>
      Math.max(
        getDocEl().scrollHeight,
        document.documentElement.scrollHeight,
        document.body?.scrollHeight ?? 0
      ),
    getClientHeight: () => window.innerHeight,
    getViewportRect: () => new DOMRect(0, 0, window.innerWidth, window.innerHeight),
    getEventTarget: () => window,
  };
}

function findBestInnerScroller(root: ParentNode): HTMLElement | null {
  let best: HTMLElement | null = null;
  let bestScore = 0;
  const candidates = root.querySelectorAll<HTMLElement>('*');
  for (const el of candidates) {
    if (el.hasAttribute('data-dragline-host')) continue;
    if (!isScrollableElement(el)) continue;
    const score = scoreScrollCandidate(el);
    if (score > bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best;
}

/**
 * Finds the real scroll container: handles standard window scroll, body-only
 * scroll shells, SPA main containers, and dynamically swapped inner panes.
 */
export function findScrollTarget(scope?: HTMLElement | null): ScrollTarget {
  if (scope) {
    const isFullPageScope = scope === document.body || scope === document.documentElement;
    if (!isFullPageScope) {
      if (scope.scrollHeight > scope.clientHeight + 8) {
        return makeElementScrollTarget(scope);
      }
      const best = findBestInnerScroller(scope);
      if (best) return makeElementScrollTarget(best);
      return makeElementScrollTarget(scope);
    }
  }

  const docTarget = makeDocumentScrollTarget();
  const docScrollable = docTarget.getScrollHeight() > window.innerHeight + 24;
  if (docScrollable) {
    return docTarget;
  }

  const best = findBestInnerScroller(document);
  if (best) {
    return makeElementScrollTarget(best);
  }

  return docTarget;
}

function makeElementScrollTarget(el: HTMLElement): ScrollTarget {
  return {
    isDocument: false,
    element: el,
    getScrollTop: () => el.scrollTop,
    setScrollTop: (y: number, behavior: ScrollBehavior = 'smooth') => {
      try {
        el.scrollTo({ top: y, behavior });
      } catch {
        el.scrollTop = y;
      }
    },
    getScrollHeight: () => el.scrollHeight,
    getClientHeight: () => el.clientHeight,
    getViewportRect: () => el.getBoundingClientRect(),
    getEventTarget: () => el,
  };
}
