import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { passesLuhnCheck, redactSecrets, REDACTION_PLACEHOLDER } from '../../src/security/redact';
import { cleanUrl, isSafeImageUrl, isSafeLinkUrl, sanitizeZipFilename } from '../../src/security/urls';
import { buildCsv, escapeCsvCell } from '../../src/security/csv';
import { detectSensitiveUrl, isRestrictedUrl } from '../../src/security/sensitive';

test('Luhn check validates genuine test cards and rejects invalid strings', () => {
  assert.equal(passesLuhnCheck('4111 1111 1111 1111'), true);
  assert.equal(passesLuhnCheck('4111 1111 1111 1112'), false);
  assert.equal(passesLuhnCheck('0000000000000000'), false);
});

test('redactSecrets masks card numbers, JWTs, and API keys', () => {
  const card = redactSecrets('Paid with 4111 1111 1111 1111 today.');
  assert.equal(card.redactedCount, 1);
  assert.ok(card.text.includes(REDACTION_PLACEHOLDER));
  assert.ok(!card.text.includes('4111'));

  const jwt = redactSecrets(
    'Token: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U'
  );
  assert.equal(jwt.redactedCount, 1);
  assert.ok(!jwt.text.includes('eyJhbGci'));

  const key = redactSecrets('key sk-proj-1234567890abcdefghijklmnop');
  assert.equal(key.redactedCount, 1);
  assert.ok(!key.text.includes('sk-proj-'));
});

test('cleanUrl strips sensitive query and fragment tokens and rejects javascript:', () => {
  const cleaned = cleanUrl('https://example.com/item?token=abc&session=123&page=2#access_token=xyz&keep=yes');
  assert.equal(cleaned, 'https://example.com/item?page=2#keep=yes');
  assert.equal(cleanUrl('javascript:alert(1)'), '');
  assert.equal(isSafeLinkUrl('javascript:alert(1)'), false);
  assert.equal(isSafeLinkUrl('https://example.com'), true);
  assert.equal(isSafeImageUrl('data:image/png;base64,iVBOR'), true);
  assert.equal(isSafeImageUrl('data:text/html,<script>alert(1)</script>'), false);
});

test('sanitizeZipFilename prevents path traversal and special characters', () => {
  assert.equal(sanitizeZipFilename('../../etc/passwd'), 'passwd');
  assert.equal(sanitizeZipFilename('my hero:photo?.png'), 'my-hero-photo-.png');
});

test('CSV escaping neutralizes spreadsheet formula injection', () => {
  assert.equal(escapeCsvCell('=cmd|"/C calc"!A0'), '"\'=cmd|""/C calc""!A0"');
  assert.equal(escapeCsvCell('+SUM(1,2)'), '"\'+SUM(1,2)"');
  assert.equal(escapeCsvCell('@alert'), "'@alert");
  const csv = buildCsv(['text'], [['=1+1'], ['safe']]);
  assert.ok(csv.includes("'=1+1"));
});

test('restricted and sensitive URL detection matches spec', () => {
  assert.equal(isRestrictedUrl('chrome://extensions'), true);
  assert.equal(isRestrictedUrl('edge://settings'), true);
  assert.equal(isRestrictedUrl('https://example.com/doc.pdf'), true);
  assert.equal(isRestrictedUrl('https://example.com/article'), false);
  assert.equal(detectSensitiveUrl('https://bkash.com/send').sensitive, true);
  assert.equal(detectSensitiveUrl('https://nagad.com.bd/app').sensitive, true);
  assert.equal(detectSensitiveUrl('https://mail.google.com/mail').sensitive, true);
});

test('static check: zero forbidden DOM injection or eval sinks in src/ and extension/', () => {
  const forbidden = [
    /\binnerHTML\b/,
    /\binsertAdjacentHTML\b/,
    /\bdangerouslySetInnerHTML\b/,
    /\beval\s*\(/,
    /\bnew\s+Function\b/,
  ];

  const scan = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === '.output' || entry.name === 'dist' || entry.name === 'node_modules') {
        continue;
      }
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        scan(full);
      } else if (/\.(?:ts|tsx|js|jsx)$/.test(entry.name)) {
        const content = fs.readFileSync(full, 'utf8');
        for (const re of forbidden) {
          assert.equal(re.test(content), false, `Forbidden sink ${re} found in ${full}`);
        }
      }
    }
  };

  scan(path.resolve('src'));
  scan(path.resolve('extension'));
});

test('static check: production MV3 config has least-privilege permissions and gates e2e host access', () => {
  const cfg = fs.readFileSync(path.resolve('extension/wxt.config.ts'), 'utf8');
  assert.ok(cfg.includes("permissions: ['activeTab', 'scripting', 'sidePanel', 'storage']"));
  assert.ok(!/content_scripts/.test(cfg));
  assert.ok(!/web_accessible_resources/.test(cfg));
  assert.ok(!/externally_connectable/.test(cfg));
  assert.ok(cfg.includes("require-trusted-types-for 'script'"));
  assert.ok(cfg.includes("process.env.DRAGLINE_BUILD_MODE === 'e2e'"));
});

test('built extension/.output/chrome-mv3 package is valid and ready for Load unpacked', () => {
  const outDir = path.resolve('extension/.output/chrome-mv3');
  const manifestPath = path.join(outDir, 'manifest.json');
  assert.ok(fs.existsSync(manifestPath), 'manifest.json must exist');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ['activeTab', 'scripting', 'sidePanel', 'storage']);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.content_scripts, undefined);
  assert.equal(manifest.web_accessible_resources, undefined);
  assert.equal(manifest.externally_connectable, undefined);

  for (const rel of [
    manifest.background.service_worker,
    manifest.side_panel.default_path,
    'spider.js',
    'sidepanel.js',
    'sidepanel.css',
    'icon/16.png',
    'icon/32.png',
    'icon/48.png',
    'icon/128.png',
  ]) {
    assert.ok(fs.existsSync(path.join(outDir, rel)), `Missing built file: ${rel}`);
  }
});
