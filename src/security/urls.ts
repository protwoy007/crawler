const SENSITIVE_PARAM_KEYS = new Set([
  'token',
  'access_token',
  'refresh_token',
  'id_token',
  'key',
  'api_key',
  'apikey',
  'auth',
  'authorization',
  'session',
  'sessionid',
  'session_id',
  'sid',
  'sig',
  'signature',
  'code',
  'otp',
  'password',
  'passwd',
  'pwd',
  'secret',
  'client_secret',
  'credential',
]);

const SENSITIVE_KEY_PART_RE =
  /(?:^|[_-])(token|key|auth|session|sig|signature|code|password|secret|otp|credential)(?:$|[_-])/i;

function isSensitiveParam(paramName: string): boolean {
  const lower = paramName.toLowerCase();
  return SENSITIVE_PARAM_KEYS.has(lower) || SENSITIVE_KEY_PART_RE.test(lower);
}

/**
 * Removes token-like query and fragment parameter values from URLs before saving.
 * Returns empty string for unsafe protocols such as javascript: or vbscript:.
 */
export function cleanUrl(rawUrl: string, baseUrl?: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';

  // Reject executable or unsafe schemes immediately.
  if (/^\s*(?:javascript|vbscript|file):/i.test(trimmed)) return '';

  if (/^data:/i.test(trimmed)) {
    return isSafeImageUrl(trimmed) ? trimmed : '';
  }

  let parsed: URL;
  try {
    parsed = baseUrl ? new URL(trimmed, baseUrl) : new URL(trimmed);
  } catch {
    return '';
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return '';
  }

  // Strip sensitive query parameters.
  const keys = Array.from(parsed.searchParams.keys());
  for (const key of keys) {
    if (isSensitiveParam(key)) {
      parsed.searchParams.delete(key);
    }
  }

  // Strip sensitive fragment parameters (e.g. #access_token=...&state=...).
  if (parsed.hash && parsed.hash.length > 1) {
    const rawHash = parsed.hash.slice(1);
    if (rawHash.includes('=')) {
      const hashParams = new URLSearchParams(rawHash);
      let changed = false;
      for (const key of Array.from(hashParams.keys())) {
        if (isSensitiveParam(key)) {
          hashParams.delete(key);
          changed = true;
        }
      }
      if (changed) {
        const nextHash = hashParams.toString();
        parsed.hash = nextHash ? `#${nextHash}` : '';
      }
    } else if (SENSITIVE_KEY_PART_RE.test(rawHash)) {
      parsed.hash = '';
    }
  }

  return parsed.toString();
}

/**
 * Allows only http:, https:, and data:image/* addresses for thumbnails and icons.
 */
export function isSafeImageUrl(rawUrl: string | undefined | null): boolean {
  if (!rawUrl) return false;
  const trimmed = rawUrl.trim();
  if (/^data:image\/(?:png|jpeg|jpg|gif|webp|avif|svg\+xml);/i.test(trimmed)) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Allows only http: and https: addresses for external links.
 */
export function isSafeLinkUrl(rawUrl: string | undefined | null): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Sanitizes filenames used inside ZIP exports to prevent path traversal and
 * forbidden filesystem characters.
 */
export function sanitizeZipFilename(rawName: string, fallback = 'specimen'): string {
  const cleaned = rawName
    .replace(/\\/g, '/')
    .split('/')
    .pop() ?? '';

  const safe = cleaned
    .replace(/\.\./g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/\.{2,}/g, '.')
    .slice(0, 80);

  if (!safe || safe === '.' || safe === '..') {
    return fallback;
  }
  return safe;
}
