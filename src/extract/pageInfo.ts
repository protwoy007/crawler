import { redactSecrets } from '../security/redact';
import { cleanUrl, isSafeImageUrl } from '../security/urls';
import type { PageInfo } from '../types/models';

export function extractPageInfo(
  doc: Document,
  overrideMeta?: Partial<Pick<PageInfo, 'title' | 'url' | 'description' | 'language' | 'datetime'>>
): PageInfo {
  const rawUrl = overrideMeta?.url ?? doc.location?.href ?? 'https://example.local/';
  const cleanedUrl = cleanUrl(rawUrl) || rawUrl.split('?')[0]?.split('#')[0] || 'https://example.local/';
  let host = 'example.local';
  try {
    host = new URL(cleanedUrl).hostname || host;
  } catch {
    host = 'local-fixture';
  }

  const title = redactSecrets(overrideMeta?.title ?? (doc.title || 'Untitled page')).text.trim();
  const descEl = doc.querySelector('meta[name="description"]');
  const description = redactSecrets(
    overrideMeta?.description ?? (descEl?.getAttribute('content') ?? '')
  ).text.trim();
  const language = overrideMeta?.language ?? (doc.documentElement.getAttribute('lang') || 'en');

  const canonicalRaw = doc.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? '';
  const canonical = canonicalRaw ? cleanUrl(canonicalRaw, cleanedUrl) || undefined : undefined;

  const faviconRaw =
    doc.querySelector('link[rel~="icon"]')?.getAttribute('href') ??
    doc.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href') ??
    '';
  const faviconResolved = faviconRaw ? cleanUrl(faviconRaw, cleanedUrl) : '';
  const favicon = faviconResolved && isSafeImageUrl(faviconResolved) ? faviconResolved : undefined;

  const openGraph: Array<{ key: string; value: string }> = [];
  const twitter: Array<{ key: string; value: string }> = [];

  for (const meta of doc.querySelectorAll('meta[property^="og:"], meta[name^="twitter:"]')) {
    const property = meta.getAttribute('property');
    const name = meta.getAttribute('name');
    const content = meta.getAttribute('content') ?? '';
    if (!content) continue;
    const safeVal = redactSecrets(content).text.slice(0, 800);
    if (property?.startsWith('og:')) {
      openGraph.push({ key: property, value: safeVal });
    } else if (name?.startsWith('twitter:')) {
      twitter.push({ key: name, value: safeVal });
    }
  }

  const jsonLd: string[] = [];
  for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
    const text = (script.textContent ?? '').trim();
    if (text) {
      jsonLd.push(redactSecrets(text).text.slice(0, 8000));
    }
  }

  const timeEl = doc.querySelector('time[datetime]');
  const datetime =
    overrideMeta?.datetime ??
    (timeEl?.getAttribute('datetime') ??
      doc.querySelector('meta[property="article:published_time"]')?.getAttribute('content') ??
      undefined);

  return {
    title,
    url: cleanedUrl,
    host,
    description,
    language,
    canonical,
    favicon,
    openGraph: openGraph.slice(0, 30),
    twitter: twitter.slice(0, 30),
    jsonLd: jsonLd.slice(0, 10),
    datetime,
  };
}
