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
  return el.scrollHeight > el.clientHeight + 24 && el.clientHeight >= 180;
}

/**
 * Finds the real scroll container: explicit override if provided, otherwise
 * the document scrollingElement, or the largest scrollable element inside `scope`.
 */
export function findScrollTarget(scope?: HTMLElement | null): ScrollTarget {
  if (scope) {
    // Check if the scoped container itself scrolls.
    if (scope.scrollHeight > scope.clientHeight + 8) {
      return makeElementScrollTarget(scope);
    }
    // Otherwise pick the largest scrollable child inside the scope (e.g. inner-scroll fixture).
    let best: HTMLElement | null = null;
    let bestArea = 0;
    const candidates = scope.querySelectorAll<HTMLElement>('*');
    for (const el of candidates) {
      if (isScrollableElement(el)) {
        const rect = el.getBoundingClientRect();
        const area = rect.width * rect.height;
        if (area > bestArea) {
          bestArea = area;
          best = el;
        }
      }
    }
    if (best) return makeElementScrollTarget(best);
    return makeElementScrollTarget(scope);
  }

  const docEl = (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
  if (docEl.scrollHeight > window.innerHeight + 24) {
    return {
      isDocument: true,
      element: docEl,
      getScrollTop: () => window.scrollY || docEl.scrollTop || 0,
      setScrollTop: (y: number, behavior: ScrollBehavior = 'smooth') => {
        window.scrollTo({ top: y, behavior });
      },
      getScrollHeight: () => docEl.scrollHeight,
      getClientHeight: () => window.innerHeight,
      getViewportRect: () => new DOMRect(0, 0, window.innerWidth, window.innerHeight),
      getEventTarget: () => window,
    };
  }

  let best: HTMLElement | null = null;
  let bestArea = 0;
  for (const el of document.querySelectorAll<HTMLElement>('body *')) {
    if (isScrollableElement(el)) {
      const rect = el.getBoundingClientRect();
      const area = rect.width * rect.height;
      if (area > bestArea) {
        bestArea = area;
        best = el;
      }
    }
  }
  if (best) {
    return makeElementScrollTarget(best);
  }

  return {
    isDocument: true,
    element: docEl,
    getScrollTop: () => window.scrollY || docEl.scrollTop || 0,
    setScrollTop: (y: number, behavior: ScrollBehavior = 'smooth') => {
      window.scrollTo({ top: y, behavior });
    },
    getScrollHeight: () => docEl.scrollHeight,
    getClientHeight: () => window.innerHeight,
    getViewportRect: () => new DOMRect(0, 0, window.innerWidth, window.innerHeight),
    getEventTarget: () => window,
  };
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
