/**
 * Yields back to the browser main thread using scheduler.yield() when available
 * so extraction work never creates tasks longer than 50 ms.
 */
export async function yieldToMain(): Promise<void> {
  const navScheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (navScheduler && typeof navScheduler.yield === 'function') {
    await navScheduler.yield();
    return;
  }
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}

export function waitMs(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      cleanup();
      resolve();
    };
    const cleanup = () => {
      signal?.removeEventListener('abort', onAbort);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Waits for the page/container scrollend event with a safe timeout fallback.
 */
export function waitForScrollEnd(
  target: Element | Window,
  timeoutMs = 650,
  signal?: AbortSignal
): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      target.removeEventListener('scrollend', finish);
      signal?.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs);
    target.addEventListener('scrollend', finish, { once: true });
    signal?.addEventListener('abort', finish, { once: true });
  });
}

/**
 * Waits until DOM mutations inside `root` stay quiet for `quietMs`,
 * capped at `maxWaitMs`.
 */
export function waitForDomQuiet(
  root: Node,
  quietMs = 400,
  maxWaitMs = 2500,
  signal?: AbortSignal
): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    let done = false;
    let quietTimer: ReturnType<typeof setTimeout> | null = null;

    const finish = () => {
      if (done) return;
      done = true;
      if (quietTimer) clearTimeout(quietTimer);
      clearTimeout(maxTimer);
      observer.disconnect();
      signal?.removeEventListener('abort', finish);
      resolve();
    };

    const bump = () => {
      if (quietTimer) clearTimeout(quietTimer);
      quietTimer = setTimeout(finish, quietMs);
    };

    const observer = new MutationObserver(() => {
      bump();
    });

    observer.observe(root, {
      childList: true,
      subtree: true,
      attributes: false,
      characterData: true,
    });

    const maxTimer = setTimeout(finish, maxWaitMs);
    signal?.addEventListener('abort', finish, { once: true });
    bump();
  });
}

/**
 * Waits for visible <img> elements within the viewport box to finish decoding,
 * with a bounded timeout so broken images never stall crawling.
 */
export async function waitForVisibleImages(
  root: ParentNode,
  viewportRect: { top: number; bottom: number },
  timeoutMs = 700
): Promise<void> {
  const images = Array.from(root.querySelectorAll('img')).filter((img) => {
    const r = img.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom >= viewportRect.top && r.top <= viewportRect.bottom;
  });

  if (images.length === 0) return;

  const decodePromises = images.slice(0, 12).map(async (img) => {
    if (img.complete && img.naturalWidth > 0) return;
    if (typeof img.decode === 'function') {
      try {
        await img.decode();
      } catch {
        // Ignore broken or CORS-blocked decode errors gracefully.
      }
    }
  });

  await Promise.race([Promise.allSettled(decodePromises), waitMs(timeoutMs)]);
}
