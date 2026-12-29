import { cssColorToHex, mergeSimilarColors } from '../crawl/color';
import { redactSecrets } from '../security/redact';
import { cleanUrl } from '../security/urls';
import type { ColorRecord, ColorRole, FontRecord, ThemeData } from '../types/models';

const SYSTEM_FONTS = new Set([
  'arial',
  'helvetica',
  'helvetica neue',
  'times',
  'times new roman',
  'georgia',
  'courier',
  'courier new',
  'verdana',
  'tahoma',
  'trebuchet ms',
  'system-ui',
  '-apple-system',
  'blinkmacsystemfont',
  'segoe ui',
  'sans-serif',
  'serif',
  'monospace',
  'ui-sans-serif',
  'ui-serif',
  'ui-monospace',
  'ui-rounded',
]);

function normalizeFamilyName(raw: string): string {
  return raw.replace(/^['"]+|['"]+$/g, '').trim();
}

function getLoadedFontFamilies(doc: Document): Set<string> {
  const loaded = new Set<string>();
  const fontSet = doc.fonts;
  if (!fontSet) return loaded;
  for (const face of fontSet) {
    if (face.status === 'loaded') {
      loaded.add(normalizeFamilyName(face.family).toLowerCase());
    }
  }
  return loaded;
}

function pickRenderedFamily(stack: string, loadedSet: Set<string>): {
  family: string;
  source: 'web' | 'system';
} {
  const candidates = stack
    .split(',')
    .map((part) => normalizeFamilyName(part))
    .filter(Boolean);

  for (const candidate of candidates) {
    if (loadedSet.has(candidate.toLowerCase())) {
      return { family: candidate, source: 'web' };
    }
  }

  const first = candidates[0] ?? 'system-ui';
  const isSystem = SYSTEM_FONTS.has(first.toLowerCase());
  return { family: first, source: isSystem ? 'system' : 'web' };
}

function collectFontFaceFiles(doc: Document, baseUrl: string): {
  filesByFamily: Map<string, string[]>;
  unreadableStylesheets: string[];
  breakpoints: Set<string>;
  cssVariables: Array<{ name: string; value: string }>;
} {
  const filesByFamily = new Map<string, string[]>();
  const unreadableStylesheets: string[] = [];
  const breakpoints = new Set<string>();
  const cssVarMap = new Map<string, string>();

  const sheets = Array.from(doc.styleSheets);
  for (const sheet of sheets) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
      } catch {
        if (sheet.href) {
          const cleaned = cleanUrl(sheet.href, baseUrl);
          if (cleaned && cleaned.length <= 2048) unreadableStylesheets.push(cleaned);
        }
        continue;
      }

      for (const rule of Array.from(rules)) {
        if (rule instanceof CSSFontFaceRule) {
          const family = normalizeFamilyName(rule.style.getPropertyValue('font-family')).toLowerCase();
          const src = rule.style.getPropertyValue('src');
          const urls = Array.from(src.matchAll(/url\((['"]?)([^'")]+)\1\)/gi)).map((m) => m[2] ?? '');
          const cleanUrls = urls
            .map((u) => cleanUrl(u, sheet.href ?? baseUrl))
            .filter((u): u is string => Boolean(u) && u.length <= 2048);
          if (family && cleanUrls.length > 0) {
            const prev = filesByFamily.get(family) ?? [];
            for (const url of cleanUrls) {
              if (!prev.includes(url)) prev.push(url);
            }
            filesByFamily.set(family, prev.slice(0, 20));
          }
      } else if (rule instanceof CSSMediaRule) {
        const mediaText = rule.conditionText || rule.media?.mediaText || '';
        if (/\b(?:min-width|max-width|width)\b/i.test(mediaText)) {
          breakpoints.add(mediaText.trim().slice(0, 100));
        }
      } else if (rule instanceof CSSStyleRule && rule.selectorText === ':root') {
        for (let i = 0; i < rule.style.length; i += 1) {
          const prop = rule.style[i];
          if (prop && prop.startsWith('--')) {
            const val = rule.style.getPropertyValue(prop).trim();
            if (val) cssVarMap.set(prop.slice(0, 120), redactSecrets(val).text.slice(0, 300));
          }
        }
      }
    }
  }

  return {
    filesByFamily,
    unreadableStylesheets: unreadableStylesheets.slice(0, 50),
    breakpoints,
    cssVariables: Array.from(cssVarMap.entries())
      .map(([name, value]) => ({ name, value }))
      .slice(0, 150),
  };
}

export function extractThemeAndTypography(
  scope: HTMLElement,
  doc: Document,
  baseUrl: string
): {
  colors: ColorRecord[];
  fonts: FontRecord[];
  theme: ThemeData;
} {
  const loadedFonts = getLoadedFontFamilies(doc);
  const { filesByFamily, unreadableStylesheets, breakpoints, cssVariables } = collectFontFaceFiles(
    doc,
    baseUrl
  );

  // Also gather inline custom properties defined directly on the fixture scope element.
  const scopeVars = new Map(cssVariables.map((v) => [v.name, v.value]));
  const scopeComputed = window.getComputedStyle(scope);
  for (let i = 0; i < scope.style.length; i += 1) {
    const prop = scope.style[i];
    if (prop && prop.startsWith('--')) {
      const val = scopeComputed.getPropertyValue(prop).trim();
      if (val) scopeVars.set(prop.slice(0, 120), redactSecrets(val).text.slice(0, 300));
    }
  }

  const rawColorEntries: Array<{ hex: string; role: ColorRole; uses: number; area: number }> = [];
  const fontMap = new Map<
    string,
    {
      family: string;
      list: string;
      weights: Set<string>;
      sizes: Set<string>;
      lineHeights: Set<string>;
      letterSpacings: Set<string>;
      source: 'web' | 'system';
      files: Set<string>;
    }
  >();

  const radiiMap = new Map<string, number>();
  const shadowMap = new Map<string, number>();
  const spacingMap = new Map<string, number>();

  const elements = [scope, ...Array.from(scope.querySelectorAll<HTMLElement>('*'))].slice(0, 450);

  for (const el of elements) {
    const tag = el.tagName.toLowerCase();
    if (tag === 'script' || tag === 'style' || tag === 'template' || tag === 'noscript') continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;

    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number.parseFloat(style.opacity) === 0) {
      continue;
    }

    const area = Math.max(1, rect.width * rect.height);

    // Colors
    const bgHex = cssColorToHex(style.backgroundColor);
    if (bgHex) {
      rawColorEntries.push({ hex: bgHex, role: 'background', uses: 1, area });
    }
    const fgHex = cssColorToHex(style.color);
    if (fgHex) {
      const role: ColorRole = tag === 'a' || tag === 'button' || tag === 'mark' ? 'accent' : 'text';
      rawColorEntries.push({ hex: fgHex, role, uses: 1, area: Math.min(area, rect.width * 24) });
    }
    const borderTopWidth = Number.parseFloat(style.borderTopWidth) || 0;
    const borderBottomWidth = Number.parseFloat(style.borderBottomWidth) || 0;
    if (borderTopWidth > 0 || borderBottomWidth > 0) {
      const borderHex = cssColorToHex(style.borderTopColor || style.borderBottomColor);
      if (borderHex) {
        rawColorEntries.push({
          hex: borderHex,
          role: 'border',
          uses: 1,
          area: Math.max(4, (rect.width + rect.height) * 2),
        });
      }
    }

    // Typography (only elements with direct text nodes)
    const hasDirectText = Array.from(el.childNodes).some(
      (n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim().length > 0
    );
    if (hasDirectText) {
      const stack = style.fontFamily || 'system-ui';
      const { family, source } = pickRenderedFamily(stack, loadedFonts);
      const key = family.toLowerCase();
      let record = fontMap.get(key);
      if (!record) {
        record = {
          family,
          list: stack,
          weights: new Set(),
          sizes: new Set(),
          lineHeights: new Set(),
          letterSpacings: new Set(),
          source,
          files: new Set(filesByFamily.get(key) ?? []),
        };
        fontMap.set(key, record);
      }
      if (style.fontWeight) record.weights.add(style.fontWeight);
      if (style.fontSize) record.sizes.add(style.fontSize);
      if (style.lineHeight && style.lineHeight !== 'normal') record.lineHeights.add(style.lineHeight);
      if (style.letterSpacing && style.letterSpacing !== 'normal') {
        record.letterSpacings.add(style.letterSpacing);
      }
    }

    // Design tokens
    const radius = style.borderTopLeftRadius;
    if (radius && radius !== '0px') {
      radiiMap.set(radius, (radiiMap.get(radius) ?? 0) + 1);
    }
    const shadow = style.boxShadow;
    if (shadow && shadow !== 'none') {
      shadowMap.set(shadow.slice(0, 180), (shadowMap.get(shadow.slice(0, 180)) ?? 0) + 1);
    }
    const pad = style.paddingTop;
    if (pad && pad !== '0px') {
      spacingMap.set(pad, (spacingMap.get(pad) ?? 0) + 1);
    }
  }

  const colors = mergeSimilarColors(rawColorEntries, 0.025).slice(0, 40);

  const fonts: FontRecord[] = Array.from(fontMap.values())
    .map((f) => ({
      family: f.family.slice(0, 200),
      list: f.list.slice(0, 600),
      weights: Array.from(f.weights).sort().slice(0, 20).map((w) => w.slice(0, 32)),
      sizes: Array.from(f.sizes)
        .sort((a, b) => Number.parseFloat(a) - Number.parseFloat(b))
        .slice(0, 40)
        .map((s) => s.slice(0, 32)),
      lineHeights: Array.from(f.lineHeights).slice(0, 8).map((lh) => lh.slice(0, 32)),
      letterSpacings: Array.from(f.letterSpacings).slice(0, 6).map((ls) => ls.slice(0, 32)),
      source: f.source,
      files: Array.from(f.files).filter((u) => u.length <= 2048).slice(0, 10),
    }))
    .slice(0, 24);

  const schemeRaw =
    doc.querySelector('meta[name="color-scheme"]')?.getAttribute('content') ??
    scopeComputed.colorScheme ??
    '';
  let colorScheme: ThemeData['colorScheme'] = 'unknown';
  if (/dark/i.test(schemeRaw) && /light/i.test(schemeRaw)) colorScheme = 'both';
  else if (/dark/i.test(schemeRaw)) colorScheme = 'dark';
  else if (/light/i.test(schemeRaw)) colorScheme = 'light';
  else {
    const bg = cssColorToHex(scopeComputed.backgroundColor);
    if (bg) {
      const r = Number.parseInt(bg.slice(1, 3), 16);
      const g = Number.parseInt(bg.slice(3, 5), 16);
      const b = Number.parseInt(bg.slice(5, 7), 16);
      const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      colorScheme = luma < 0.45 ? 'dark' : 'light';
    }
  }

  const themeColorMeta = doc.querySelector('meta[name="theme-color"]')?.getAttribute('content');
  const themeColorRaw = themeColorMeta ? cssColorToHex(themeColorMeta) ?? themeColorMeta : undefined;
  const themeColor = themeColorRaw ? themeColorRaw.slice(0, 64) : undefined;

  const theme: ThemeData = {
    cssVariables: Array.from(scopeVars.entries())
      .map(([name, value]) => ({ name: name.slice(0, 120), value: value.slice(0, 500) }))
      .slice(0, 150),
    radii: Array.from(radiiMap.entries())
      .map(([value, count]) => ({ value: value.slice(0, 64), count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 20),
    shadows: Array.from(shadowMap.entries())
      .map(([value, count]) => ({ value: value.slice(0, 500), count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 15),
    spacingSteps: Array.from(spacingMap.entries())
      .map(([value, count]) => ({ value: value.slice(0, 64), count }))
      .sort((a, b) => Number.parseFloat(a.value) - Number.parseFloat(b.value))
      .slice(0, 24),
    breakpoints: Array.from(breakpoints).slice(0, 24),
    colorScheme,
    themeColor,
    unreadableStylesheets,
  };

  return { colors, fonts, theme };
}
