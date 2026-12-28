export interface SensitiveCheckResult {
  sensitive: boolean;
  reasons: string[];
}

const SENSITIVE_HOST_PATTERNS: Array<{ label: string; re: RegExp }> = [
  { label: 'banking site', re: /(?:^|\.)(?:bank|chase|wellsfargo|bankofamerica|citi|hsbc|barclays|hsbc|capitalone|santander|revolut|wise|monzo|starling|dutchbanglabank|bracbank|citybank|ebl|sonalibank|islamicbank|paypal|stripe)\./i },
  { label: 'bKash', re: /(?:^|\.)bkash\.com$/i },
  { label: 'Nagad', re: /(?:^|\.)nagad\.com\.bd$/i },
  { label: 'email service', re: /(?:^|\.)(?:mail\.google|outlook\.live|outlook\.office|mail\.yahoo|mail\.proton|fastmail|icloud)\./i },
  { label: 'chat service', re: /(?:^|\.)(?:web\.whatsapp|discord|slack|teams\.microsoft|messenger|web\.telegram|signal)\./i },
];

const SENSITIVE_TEXT_HINTS: Array<{ label: string; re: RegExp }> = [
  { label: 'banking', re: /\b(?:online banking|account balance|wire transfer|iban|routing number)\b/i },
  { label: 'bKash', re: /\bbkash\b/i },
  { label: 'Nagad', re: /\bnagad\b/i },
  { label: 'email', re: /\b(?:inbox|compose mail|webmail)\b/i },
  { label: 'chat', re: /\b(?:direct messages|encrypted chat)\b/i },
];

export const RESTRICTED_PAGE_MESSAGE =
  'The spider can’t run on this page. Open a normal website and try again.';

export function isRestrictedUrl(rawUrl: string): boolean {
  const lower = rawUrl.trim().toLowerCase();
  if (!lower) return true;
  const blockedPrefixes = [
    'chrome://',
    'edge://',
    'chrome-extension://',
    'devtools://',
    'view-source:',
    'about:',
    'chrome-search://',
    'https://chrome.google.com/webstore',
    'https://chromewebstore.google.com',
    'https://microsoftedge.microsoft.com/addons',
  ];
  if (blockedPrefixes.some((p) => lower.startsWith(p))) return true;
  if (/\.pdf(?:[?#]|$)/i.test(lower)) return true;
  return false;
}

export function detectSensitiveUrl(rawUrl: string, title = ''): SensitiveCheckResult {
  const reasons = new Set<string>();
  try {
    const parsed = new URL(rawUrl);
    for (const rule of SENSITIVE_HOST_PATTERNS) {
      if (rule.re.test(parsed.hostname)) {
        reasons.add(rule.label);
      }
    }
    const combined = `${parsed.pathname} ${title}`;
    for (const hint of SENSITIVE_TEXT_HINTS) {
      if (hint.re.test(combined)) {
        reasons.add(hint.label);
      }
    }
  } catch {
    for (const hint of SENSITIVE_TEXT_HINTS) {
      if (hint.re.test(`${rawUrl} ${title}`)) {
        reasons.add(hint.label);
      }
    }
  }
  return { sensitive: reasons.size > 0, reasons: Array.from(reasons) };
}

/**
 * Checks whether the given DOM root contains password or payment-card inputs
 * WITHOUT ever reading their values.
 */
export function detectSensitiveFields(root: ParentNode): SensitiveCheckResult {
  const reasons = new Set<string>();
  const inputs = root.querySelectorAll('input');
  for (const input of inputs) {
    const type = (input.getAttribute('type') ?? '').toLowerCase();
    const autocomplete = (input.getAttribute('autocomplete') ?? '').toLowerCase();
    const nameHint = `${input.getAttribute('name') ?? ''} ${input.getAttribute('id') ?? ''}`.toLowerCase();

    if (type === 'password' || autocomplete.includes('password')) {
      reasons.add('password field');
    }
    if (
      autocomplete.startsWith('cc-') ||
      /\b(?:card[-_ ]?number|ccnum|cvv|cvc|iban|pin)\b/i.test(nameHint)
    ) {
      reasons.add('card field');
    }
    if (autocomplete === 'one-time-code' || /\b(?:otp|one[-_ ]?time)\b/i.test(nameHint)) {
      reasons.add('one-time code field');
    }
  }
  return { sensitive: reasons.size > 0, reasons: Array.from(reasons) };
}
