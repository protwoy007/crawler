import { countWords, createItemKey } from '../crawl/dedup';
import { yieldToMain } from '../crawl/settle';
import { redactSecrets } from '../security/redact';
import { cleanUrl, isSafeImageUrl, isSafeLinkUrl } from '../security/urls';
import type { Item, ItemKind } from '../types/models';

const SKIP_TAGS = new Set(['script', 'style', 'template', 'noscript', 'meta', 'link', 'head']);
const SR_ONLY_CLASS_RE = /\b(?:sr-only|visually-hidden|screen-reader-text)\b/i;

function isVisiblyRendered(el: Element): boolean {
  if (SKIP_TAGS.has(el.tagName.toLowerCase())) return false;
  if (el instanceof HTMLElement && el.hidden) return false;
  if (el.getAttribute('aria-hidden') === 'true') return false;
  const className = typeof el.className === 'string' ? el.className : '';
  if (SR_ONLY_CLASS_RE.test(className)) return false;

  const rect = el.getBoundingClientRect();
  if (rect.width <= 1 || rect.height <= 1) return false;

  const style = window.getComputedStyle(el);
  if (
    style.display === 'none' ||
    style.visibility === 'hidden' ||
    Number.parseFloat(style.opacity) === 0
  ) {
    return false;
  }

  // Screen-reader-only clip pattern check.
  if (style.position === 'absolute' && style.clip === 'rect(0px, 0px, 0px, 0px)') {
    return false;
  }

  return true;
}

/**
 * Returns visible text inside an element WITHOUT ever reading values of
 * inputs, textareas, selects, or contenteditable regions.
 */
function safeVisibleText(el: Element): string {
  const tag = el.tagName.toLowerCase();
  if (
    tag === 'input' ||
    tag === 'textarea' ||
    tag === 'select' ||
    tag === 'option' ||
    (el instanceof HTMLElement && el.isContentEditable)
  ) {
    return '';
  }

  let out = '';
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      const pTag = parent.tagName.toLowerCase();
      if (
        SKIP_TAGS.has(pTag) ||
        pTag === 'input' ||
        pTag === 'textarea' ||
        pTag === 'select' ||
        pTag === 'option' ||
        parent.isContentEditable ||
        parent.getAttribute('aria-hidden') === 'true'
      ) {
        return NodeFilter.FILTER_REJECT;
      }
      const cls = typeof parent.className === 'string' ? parent.className : '';
      if (SR_ONLY_CLASS_RE.test(cls)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  let current = walker.nextNode();
  while (current) {
    out += current.textContent ?? '';
    out += ' ';
    current = walker.nextNode();
  }
  return out.replace(/\s+/g, ' ').trim();
}

function buildSelectorHint(el: Element): string {
  if (el.id) return `#${el.id}`;
  const tag = el.tagName.toLowerCase();
  const dataSpec = el.getAttribute('data-specimen');
  if (dataSpec) return `${tag}[data-specimen="${dataSpec}"]`;
  return tag;
}

function getShadowRootSafe(el: Element): ShadowRoot | null {
  if (el.shadowRoot) return el.shadowRoot;
  // In MV3 Chrome extensions, chrome.dom.openOrClosedShadowRoot reads closed shadow roots too.
  const maybeChrome = (
    globalThis as { chrome?: { dom?: { openOrClosedShadowRoot?: (el: Element) => ShadowRoot | null } } }
  ).chrome;
  if (maybeChrome?.dom?.openOrClosedShadowRoot) {
    try {
      return maybeChrome.dom.openOrClosedShadowRoot(el);
    } catch {
      return null;
    }
  }
  return null;
}

export interface ExtractContentResult {
  items: Item[];
  redactedCount: number;
  elementRefs: Map<string, Element>;
}

/**
 * Extracts visible specimens currently intersecting (or near) the viewport box,
 * including open/closed shadow roots (in extension context) and same-origin iframes.
 * Never reads input/textarea/select/contenteditable values.
 */
export async function extractVisibleContent(
  root: Element | Document | ShadowRoot,
  viewportRect: { top: number; bottom: number; left: number; right: number },
  baseUrl: string,
  startOrder: number,
  options?: { onlyViewport?: boolean; seenElements?: WeakSet<Element> }
): Promise<ExtractContentResult> {
  const onlyViewport = options?.onlyViewport ?? true;
  const seenElements = options?.seenElements;
  const items: Item[] = [];
  const elementRefs = new Map<string, Element>();
  let redactedCount = 0;
  let order = startOrder;

  const elements: Element[] = [];
  const collectNodes = (container: ParentNode) => {
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_ELEMENT);
    let node = walker.nextNode();
    while (node) {
      if (node instanceof Element) {
        elements.push(node);
        const shadow = getShadowRootSafe(node);
        // Never descend into Dragline's own overlay shadow root.
        if (shadow && !node.hasAttribute('data-dragline-host')) {
          collectNodes(shadow);
        }
        if (node instanceof HTMLIFrameElement) {
          try {
            if (node.contentDocument?.body) {
              collectNodes(node.contentDocument.body);
            }
          } catch {
            // Skip cross-origin iframes per spec.
          }
        }
      }
      node = walker.nextNode();
    }
  };

  collectNodes(root);

  let processed = 0;
  for (const el of elements) {
    processed += 1;
    if (processed % 80 === 0) {
      await yieldToMain();
    }

    if (el.hasAttribute('data-dragline-host')) continue;
    if (seenElements?.has(el)) continue;
    if (!isVisiblyRendered(el)) continue;

    const rect = el.getBoundingClientRect();
    if (onlyViewport) {
      const margin = 120;
      if (rect.bottom < viewportRect.top - margin || rect.top > viewportRect.bottom + margin) {
        continue;
      }
    }
    seenElements?.add(el);

    const tag = el.tagName.toLowerCase();

    // Never touch form values.
    if (
      tag === 'input' ||
      tag === 'textarea' ||
      tag === 'select' ||
      (el instanceof HTMLElement && el.isContentEditable)
    ) {
      continue;
    }

    const tokenId = `el-${order}-${Math.round(rect.top)}`;
    const pushItem = (
      kind: ItemKind,
      rawText: string,
      extra?: Partial<Omit<Item, 'key' | 'kind' | 'order' | 'text' | 'seen'>>
    ) => {
      const red = redactSecrets(rawText);
      redactedCount += red.redactedCount;
      const cleanText = red.text.trim();
      const safeUrl = extra?.url ? cleanUrl(extra.url, baseUrl) || undefined : undefined;
      if (!cleanText && !safeUrl && kind !== 'svg' && kind !== 'image' && kind !== 'media') {
        return;
      }
      const key = createItemKey(kind, cleanText || extra?.alt || '', safeUrl);
      const item: Item = {
        key,
        kind,
        order: order++,
        text: cleanText,
        level: extra?.level,
        url: safeUrl,
        alt: extra?.alt ? redactSecrets(extra.alt).text : undefined,
        size: extra?.size,
        rows: extra?.rows,
        selector: buildSelectorHint(el),
        mediaType: extra?.mediaType,
        seen: 1,
        wordCount:
          kind === 'heading' ||
          kind === 'paragraph' ||
          kind === 'list' ||
          kind === 'quote' ||
          kind === 'caption' ||
          kind === 'code'
            ? countWords(cleanText)
            : 0,
        rect: {
          x: rect.left,
          y: rect.top,
          width: rect.width,
          height: rect.height,
        },
        tokenId,
      };
      items.push(item);
      elementRefs.set(key, el);
    };

    if (/^h[1-6]$/.test(tag)) {
      pushItem('heading', safeVisibleText(el), { level: Number.parseInt(tag[1] ?? '2', 10) });
      continue;
    }

    if (tag === 'p') {
      const text = safeVisibleText(el);
      if (text.length >= 2) pushItem('paragraph', text);
      continue;
    }

    if (tag === 'blockquote') {
      pushItem('quote', safeVisibleText(el));
      continue;
    }

    if (tag === 'pre') {
      pushItem('code', safeVisibleText(el));
      continue;
    }

    if (tag === 'figcaption' || tag === 'caption') {
      pushItem('caption', safeVisibleText(el));
      continue;
    }

    if (tag === 'li') {
      const text = safeVisibleText(el);
      if (text) pushItem('list', text);
      continue;
    }

    if (tag === 'table') {
      const rows: string[][] = [];
      for (const tr of Array.from(el.querySelectorAll('tr')).slice(0, 60)) {
        const cells = Array.from(tr.querySelectorAll('th, td'))
          .slice(0, 20)
          .map((cell) => redactSecrets(safeVisibleText(cell)).text.slice(0, 300));
        if (cells.length > 0) rows.push(cells);
      }
      if (rows.length > 0) {
        const summary = rows
          .slice(0, 2)
          .map((r) => r.join(' · '))
          .join(' | ');
        pushItem('table', summary || 'Table', { rows });
      }
      continue;
    }

    if (tag === 'a') {
      const href = el.getAttribute('href') ?? '';
      const cleaned = cleanUrl(href, baseUrl);
      const text = safeVisibleText(el) || cleaned;
      if (cleaned && isSafeLinkUrl(cleaned)) {
        pushItem('link', text, { url: cleaned });
      } else if (href.trim() && !/^\s*javascript:/i.test(href)) {
        pushItem('link', text);
      }
      continue;
    }

    if (tag === 'button' || el.getAttribute('role') === 'menuitem') {
      const label = safeVisibleText(el) || el.getAttribute('aria-label') || '';
      if (label) pushItem('control', label);
      continue;
    }

    if (tag === 'img' && el instanceof HTMLImageElement) {
      const src = el.currentSrc || el.getAttribute('src') || '';
      const cleaned = cleanUrl(src, baseUrl);
      const safeImg = cleaned && isSafeImageUrl(cleaned) ? cleaned : undefined;
      pushItem('image', el.alt || 'Image', {
        url: safeImg,
        alt: el.alt || '',
        size: {
          width: el.naturalWidth || Math.round(rect.width),
          height: el.naturalHeight || Math.round(rect.height),
        },
      });
      continue;
    }

    if (tag === 'svg' && el instanceof SVGElement) {
      // Capture meaningful inline SVGs (skip tiny 12px decorative separators unless labeled).
      if (rect.width >= 20 || rect.height >= 20 || el.getAttribute('aria-label')) {
        const label = el.getAttribute('aria-label') || el.querySelector('title')?.textContent || 'Inline SVG';
        const serializer = new XMLSerializer();
        const svgSource = serializer.serializeToString(el).slice(0, 20000);
        pushItem('svg', svgSource, {
          alt: label,
          size: { width: Math.round(rect.width), height: Math.round(rect.height) },
        });
      }
      continue;
    }

    if (tag === 'video' || tag === 'audio') {
      const mediaSrc =
        el.getAttribute('src') || el.querySelector('source')?.getAttribute('src') || '';
      const cleaned = mediaSrc ? cleanUrl(mediaSrc, baseUrl) : '';
      if (cleaned) {
        pushItem('media', `${tag.toUpperCase()} source`, {
          url: cleaned,
          mediaType: tag,
          size: { width: Math.round(rect.width), height: Math.round(rect.height) },
        });
      }
      continue;
    }

    // CSS background images
    const style = window.getComputedStyle(el);
    if (style.backgroundImage && style.backgroundImage !== 'none' && style.backgroundImage.includes('url(')) {
      const match = style.backgroundImage.match(/url\((['"]?)([^'")]+)\1\)/i);
      const rawBg = match?.[2] ?? '';
      const cleaned = rawBg ? cleanUrl(rawBg, baseUrl) : '';
      if (cleaned && isSafeImageUrl(cleaned)) {
        pushItem('background_image', el.getAttribute('aria-label') || 'Background image', {
          url: cleaned,
          size: { width: Math.round(rect.width), height: Math.round(rect.height) },
        });
      }
    }
  }

  return { items, redactedCount, elementRefs };
}
