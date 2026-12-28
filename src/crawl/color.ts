import type { ColorRecord, ColorRole } from '../types/models';

export interface RgbColor {
  r: number; // 0..255
  g: number; // 0..255
  b: number; // 0..255
  a: number; // 0..1
}

function srgbToLinear(c: number): number {
  const n = c / 255;
  return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(c: number): number {
  const clamped = Math.max(0, Math.min(1, c));
  const v = clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * clamped ** (1 / 2.4) - 0.055;
  return Math.round(v * 255);
}

/**
 * Converts sRGB (0..255) into OKLab [L, a, b] coordinates.
 */
export function rgbToOklab(r: number, g: number, b: number): [number, number, number] {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);

  const l = 0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb;
  const m = 0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb;
  const s = 0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb;

  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);

  return [
    0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_,
    1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_,
    0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_,
  ];
}

/**
 * Converts OKLab/OKLCH CSS components (L 0..1, C >= 0, H in degrees) into sRGB.
 */
export function oklchToRgb(l: number, c: number, hDeg: number): RgbColor {
  const hRad = (hDeg * Math.PI) / 180;
  const a = c * Math.cos(hRad);
  const b = c * Math.sin(hRad);

  const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = l - 0.0894841775 * a - 1.291485548 * b;

  const ll = l_ * l_ * l_;
  const mm = m_ * m_ * m_;
  const ss = s_ * s_ * s_;

  const lr = +4.0767416621 * ll - 3.3077115913 * mm + 0.2309699292 * ss;
  const lg = -1.2684380046 * ll + 2.6097574011 * mm - 0.3413193965 * ss;
  const lb = -0.0041960863 * ll - 0.7034186147 * mm + 1.707614701 * ss;

  return {
    r: linearToSrgb(lr),
    g: linearToSrgb(lg),
    b: linearToSrgb(lb),
    a: 1,
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

export function hexToRgb(hex: string): RgbColor | null {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = Number.parseInt(`${clean[0]}${clean[0]}`, 16);
    const g = Number.parseInt(`${clean[1]}${clean[1]}`, 16);
    const b = Number.parseInt(`${clean[2]}${clean[2]}`, 16);
    return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) ? null : { r, g, b, a: 1 };
  }
  if (clean.length >= 6) {
    const r = Number.parseInt(clean.slice(0, 2), 16);
    const g = Number.parseInt(clean.slice(2, 4), 16);
    const b = Number.parseInt(clean.slice(4, 6), 16);
    return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) ? null : { r, g, b, a: 1 };
  }
  return null;
}

export function oklabDistance(a: [number, number, number], b: [number, number, number]): number {
  const dl = a[0] - b[0];
  const da = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.hypot(dl, da, db);
}

let cachedCtx: CanvasRenderingContext2D | null = null;

function getColorCanvasContext(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (cachedCtx) return cachedCtx;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    cachedCtx = canvas.getContext('2d', { willReadFrequently: true });
    return cachedCtx;
  } catch {
    return null;
  }
}

/**
 * Parses CSS colors including hex, rgb()/rgba(), oklch(), and color(...) into sRGB.
 * Uses pure math for hex/rgb/oklch and falls back to a 1x1 canvas for arbitrary CSS colors.
 */
export function parseCssColor(raw: string): RgbColor | null {
  const value = raw.trim().toLowerCase();
  if (!value || value === 'transparent' || value === 'none' || value === 'inherit') {
    return null;
  }

  if (value.startsWith('#')) {
    return hexToRgb(value);
  }

  const rgbMatch = value.match(
    /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)$/
  );
  if (rgbMatch) {
    const r = Number.parseFloat(rgbMatch[1] ?? '0');
    const g = Number.parseFloat(rgbMatch[2] ?? '0');
    const b = Number.parseFloat(rgbMatch[3] ?? '0');
    const aRaw = rgbMatch[4];
    const a = aRaw === undefined ? 1 : aRaw.endsWith('%') ? Number.parseFloat(aRaw) / 100 : Number.parseFloat(aRaw);
    if (a <= 0.01) return null;
    return { r, g, b, a };
  }

  const oklchMatch = value.match(
    /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)(?:deg|rad|turn)?(?:\s*\/\s*([\d.]+%?))?\s*\)$/
  );
  if (oklchMatch) {
    const lRaw = Number.parseFloat(oklchMatch[1] ?? '0');
    const l = oklchMatch[2] === '%' ? lRaw / 100 : lRaw;
    const c = Number.parseFloat(oklchMatch[3] ?? '0');
    const h = Number.parseFloat(oklchMatch[4] ?? '0');
    const aRaw = oklchMatch[5];
    const a = aRaw === undefined ? 1 : aRaw.endsWith('%') ? Number.parseFloat(aRaw) / 100 : Number.parseFloat(aRaw);
    if (a <= 0.01) return null;
    const rgb = oklchToRgb(l, c, h);
    return { ...rgb, a };
  }

  const ctx = getColorCanvasContext();
  if (!ctx) return null;
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillStyle = '#000000';
  ctx.fillStyle = raw;
  ctx.fillRect(0, 0, 1, 1);
  const pixel = ctx.getImageData(0, 0, 1, 1).data;
  const a = (pixel[3] ?? 0) / 255;
  if (a <= 0.01) return null;
  return { r: pixel[0] ?? 0, g: pixel[1] ?? 0, b: pixel[2] ?? 0, a };
}

export function cssColorToHex(raw: string): string | null {
  const rgb = parseCssColor(raw);
  if (!rgb) return null;
  return rgbToHex(rgb.r, rgb.g, rgb.b);
}

/**
 * Merges near-identical colors in OKLab space (default threshold 0.025).
 * Preserves the dominant hex and sums uses + area share.
 */
export function mergeSimilarColors(
  entries: Array<{ hex: string; role: ColorRole; uses: number; area: number }>,
  threshold = 0.025
): ColorRecord[] {
  const buckets: Array<{
    hex: string;
    oklab: [number, number, number];
    roles: Set<ColorRole>;
    uses: number;
    area: number;
  }> = [];

  for (const entry of entries) {
    const rgb = hexToRgb(entry.hex);
    if (!rgb) continue;
    const lab = rgbToOklab(rgb.r, rgb.g, rgb.b);

    let matched = buckets.find((bucket) => oklabDistance(bucket.oklab, lab) <= threshold);
    if (matched) {
      matched.roles.add(entry.role);
      if (entry.uses > matched.uses) {
        matched.hex = entry.hex.toUpperCase();
        matched.oklab = lab;
      }
      matched.uses += entry.uses;
      matched.area += entry.area;
    } else {
      buckets.push({
        hex: entry.hex.toUpperCase(),
        oklab: lab,
        roles: new Set([entry.role]),
        uses: entry.uses,
        area: entry.area,
      });
    }
  }

  const totalArea = buckets.reduce((sum, b) => sum + b.area, 0) || 1;
  return buckets
    .map((b) => ({
      hex: b.hex,
      roles: Array.from(b.roles),
      uses: b.uses,
      areaShare: Math.min(1, b.area / totalArea),
      oklab: b.oklab,
    }))
    .sort((a, b) => b.areaShare - a.areaShare || b.uses - a.uses);
}

export function relativeLuminance(hex: string): number {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0;
  return 0.2126 * srgbToLinear(rgb.r) + 0.7152 * srgbToLinear(rgb.g) + 0.0722 * srgbToLinear(rgb.b);
}
