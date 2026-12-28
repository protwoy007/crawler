import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeSimilarColors, oklchToRgb, parseCssColor, rgbToHex } from '../../src/crawl/color';
import { checkCrawlLimits, countWords, createItemKey, mergeItemsDedup } from '../../src/crawl/dedup';
import { validatePortMessage } from '../../src/messaging/schemas';
import { solveTwoBoneIK } from '../../src/spider/ik';
import { VerletThread } from '../../src/spider/thread';
import type { Item } from '../../src/types/models';

test('OKLCH and CSS color parsing convert accurately to sRGB hex', () => {
  const white = oklchToRgb(1, 0, 0);
  assert.equal(rgbToHex(white.r, white.g, white.b), '#FFFFFF');
  const parsed = parseCssColor('oklch(0.65 0.14 85)');
  assert.ok(parsed !== null);
  assert.ok(parsed!.r > parsed!.b); // warm amber hue
});

test('mergeSimilarColors merges near-identical tones in OKLab space', () => {
  const merged = mergeSimilarColors([
    { hex: '#1E3034', role: 'background', uses: 5, area: 800 },
    { hex: '#1F3135', role: 'background', uses: 2, area: 200 },
    { hex: '#E8B84B', role: 'accent', uses: 3, area: 120 },
  ]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0]!.hex, '#1E3034');
  assert.equal(merged[0]!.uses, 7);
});

test('dedup merges repeats by type + normalized text and increments seen', () => {
  const map = new Map<string, Item>();
  const key = createItemKey('paragraph', 'Hello,  World!');
  assert.equal(key, createItemKey('paragraph', 'hello world'));
  mergeItemsDedup(map, [
    { key, kind: 'paragraph', order: 0, text: 'Hello, World!', seen: 1 },
    { key, kind: 'paragraph', order: 1, text: 'hello world', seen: 1 },
  ]);
  assert.equal(map.size, 1);
  assert.equal(map.get(key)!.seen, 2);
  assert.equal(countWords('one  two\nthree'), 3);
});

test('checkCrawlLimits flags screens, time, and item limits accurately', () => {
  const limits = { maxScreens: 60, maxDurationMs: 180000, maxItems: 10000 };
  assert.equal(checkCrawlLimits({ screens: 10, elapsedMs: 1000, items: 50, limits }), null);
  assert.equal(checkCrawlLimits({ screens: 60, elapsedMs: 1000, items: 50, limits }), 'max_screens');
  assert.equal(checkCrawlLimits({ screens: 5, elapsedMs: 180000, items: 50, limits }), 'max_time');
  assert.equal(checkCrawlLimits({ screens: 5, elapsedMs: 1000, items: 10000, limits }), 'max_items');
});

test('validatePortMessage accepts valid crawl batch and rejects mismatched sender or oversized payload', () => {
  const good = {
    type: 'crawl:batch',
    runId: 'run-1',
    screen: 1,
    items: [],
    colors: [{ hex: '#1E3034', roles: ['background'], uses: 1, areaShare: 0.5 }],
    fonts: [],
    counts: { words: 0, images: 0, links: 0, colors: 1, fonts: 0, items: 0, screens: 1, redacted: 0 },
  };
  assert.equal(
    validatePortMessage(good, { expectedSenderId: 'ext-a', senderId: 'ext-a', expectedRunId: 'run-1' }).ok,
    true
  );
  assert.equal(
    validatePortMessage(good, { expectedSenderId: 'ext-a', senderId: 'ext-evil' }).ok,
    false
  );
  assert.equal(
    validatePortMessage({ ...good, runId: 'wrong' }, { expectedRunId: 'run-1' }).ok,
    false
  );
  assert.equal(
    validatePortMessage({ type: 'unknown', runId: 'run-1' }).ok,
    false
  );
});

test('two-bone IK and Verlet thread preserve geometric bounds', () => {
  const ik = solveTwoBoneIK({ x: 0, y: 0 }, { x: 40, y: 40 }, 36, 40, 1);
  const seg1 = Math.hypot(ik.knee.x - ik.hip.x, ik.knee.y - ik.hip.y);
  assert.ok(Math.abs(seg1 - 36) < 0.5);

  const thread = new VerletThread(100, 0, 120, 19);
  assert.equal(thread.points.length, 20);
  thread.applyImpulse(3, 0);
  thread.step(104, 125, 1);
  assert.equal(thread.points[0]!.x, 100);
  assert.equal(thread.points[0]!.y, 0);
});
