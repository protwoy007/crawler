export const REDACTION_PLACEHOLDER = '[removed: looks like a secret]';

const JWT_RE = /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;

const API_KEY_PATTERNS: RegExp[] = [
  /\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{20,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bASIA[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{30,}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{25,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{30,}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{20,}\b/gi,
  /\bpk_(?:live|test)_[A-Za-z0-9]{20,}\b/g,
  /\brk_(?:live|test)_[A-Za-z0-9]{20,}\b/g,
];

const CARD_CANDIDATE_RE = /\b(?:\d[ -]?){13,19}\b/g;

/**
 * Validates a numeric digit string using the Luhn mod-10 checksum.
 */
export function passesLuhnCheck(rawDigits: string): boolean {
  const digits = rawDigits.replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  // Reject all-identical digit strings (e.g. 0000000000000000).
  if (/^(\d)\1+$/.test(digits)) return false;

  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = Number.parseInt(digits[i] ?? '0', 10);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

export interface RedactionResult {
  text: string;
  redactedCount: number;
}

/**
 * Redacts JWTs, API keys, bearer tokens, and Luhn-valid payment card numbers
 * before any extracted text is stored or displayed.
 */
export function redactSecrets(input: string): RedactionResult {
  if (!input) return { text: '', redactedCount: 0 };

  let text = input;
  let redactedCount = 0;

  text = text.replace(JWT_RE, () => {
    redactedCount += 1;
    return REDACTION_PLACEHOLDER;
  });

  for (const pattern of API_KEY_PATTERNS) {
    text = text.replace(pattern, () => {
      redactedCount += 1;
      return REDACTION_PLACEHOLDER;
    });
  }

  text = text.replace(CARD_CANDIDATE_RE, (match) => {
    if (passesLuhnCheck(match)) {
      redactedCount += 1;
      return REDACTION_PLACEHOLDER;
    }
    return match;
  });

  return { text, redactedCount };
}
