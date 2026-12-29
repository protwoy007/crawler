import { zipSync, strToU8 } from 'fflate';
import { buildCsv } from '../security/csv';
import { sanitizeZipFilename } from '../security/urls';
import type { Run } from '../types/models';

const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB per image file
const MAX_TOTAL_ZIP_BYTES = 24 * 1024 * 1024; // 24 MB archive cap

export function buildMarkdownReport(run: Run): string {
  const lines: string[] = [
    `# ${run.page.title || 'Untitled specimen'}`,
    '',
    `- Address: ${run.page.url}`,
    `- Language: ${run.page.language || 'unknown'}`,
    `- Collected: ${new Date(run.startedAt).toISOString()}`,
    `- Words: ${run.counts.words}`,
    `- Images: ${run.counts.images}`,
    `- Links: ${run.counts.links}`,
    `- Colors: ${run.counts.colors}`,
    `- Fonts: ${run.counts.fonts}`,
    '',
    '## Content',
    '',
  ];

  for (const item of run.items) {
    switch (item.kind) {
      case 'heading': {
        const hashes = '#'.repeat(Math.min(6, Math.max(1, item.level ?? 2)));
        lines.push(`${hashes} ${item.text}`, '');
        break;
      }
      case 'paragraph':
      case 'caption':
        lines.push(item.text, '');
        break;
      case 'list':
        lines.push(`- ${item.text}`);
        break;
      case 'quote':
        lines.push(`> ${item.text}`, '');
        break;
      case 'code':
        lines.push('```', item.text, '```', '');
        break;
      case 'link':
        lines.push(item.url ? `- [${item.text}](${item.url})` : `- ${item.text}`);
        break;
      case 'image':
        lines.push(item.url ? `![${item.alt || item.text}](${item.url})` : `Image: ${item.alt || item.text}`);
        break;
      case 'table':
        if (item.rows && item.rows.length > 0) {
          const [head, ...body] = item.rows;
          lines.push(`| ${head.join(' | ')} |`);
          lines.push(`| ${head.map(() => '---').join(' | ')} |`);
          for (const row of body) {
            lines.push(`| ${row.join(' | ')} |`);
          }
          lines.push('');
        }
        break;
      default:
        break;
    }
  }

  lines.push(
    '',
    '---',
    'Collected locally by Dragline (created by Khaled, 2026). Collected content belongs to its respective owners.'
  );
  return lines.join('\n');
}

export function buildThemeCss(run: Run): string {
  const lines: string[] = [
    '/* Dragline theme export — collected locally */',
    ':root {',
  ];

  run.colors.forEach((c, idx) => {
    const primaryRole = c.roles[0] ?? 'tone';
    lines.push(`  --color-${primaryRole}-${idx + 1}: ${c.hex};`);
  });

  run.fonts.forEach((f, idx) => {
    const safeFamily = f.family.replace(/["\\;\n\r]/g, '');
    lines.push(`  --font-${idx + 1}: "${safeFamily}", ${f.source === 'web' ? 'sans-serif' : 'system-ui'};`);
  });

  for (const v of run.theme.cssVariables.slice(0, 60)) {
    const cleanName = v.name.replace(/[^a-zA-Z0-9_-]/g, '');
    if (cleanName.startsWith('--')) {
      lines.push(`  /* source */ ${cleanName}: ${v.value.replace(/[\n\r]/g, ' ')};`);
    }
  }

  lines.push('}', '');
  return lines.join('\n');
}

export function buildPlainTextCopy(run: Run): string {
  const parts: string[] = [run.page.title, run.page.url, ''];
  for (const item of run.items) {
    if (
      item.kind === 'heading' ||
      item.kind === 'paragraph' ||
      item.kind === 'quote' ||
      item.kind === 'list' ||
      item.kind === 'caption' ||
      item.kind === 'code'
    ) {
      parts.push(item.text);
    }
  }
  return parts.join('\n\n');
}

export function createRunZipBytes(
  run: Run,
  optionalImages?: Array<{ name: string; bytes: Uint8Array }>,
  selection?: Partial<Record<'markdown' | 'json' | 'themeCss' | 'itemsCsv' | 'colorsCsv' | 'fontsCsv', boolean>>
): Uint8Array {
  const files: Record<string, Uint8Array> = {};
  let totalBytes = 0;

  const allow = (key: 'markdown' | 'json' | 'themeCss' | 'itemsCsv' | 'colorsCsv' | 'fontsCsv') =>
    selection ? selection[key] !== false : true;

  const addFile = (rawName: string, content: Uint8Array) => {
    if (totalBytes + content.byteLength > MAX_TOTAL_ZIP_BYTES) return;
    files[rawName] = content;
    totalBytes += content.byteLength;
  };

  if (allow('markdown')) {
    addFile('page.md', strToU8(buildMarkdownReport(run)));
  }
  if (allow('json')) {
    addFile(
      'data.json',
      strToU8(
        JSON.stringify(
          {
            page: run.page,
            counts: run.counts,
            status: run.status,
            stopReason: run.stopReason,
            theme: run.theme,
            colors: run.colors,
            fonts: run.fonts,
            items: run.items.map(({ rect: _rect, ...rest }) => rest),
          },
          null,
          2
        )
      )
    );
  }
  if (allow('themeCss')) {
    addFile('theme.css', strToU8(buildThemeCss(run)));
  }
  if (allow('itemsCsv')) {
    addFile(
      'items.csv',
      strToU8(
        buildCsv(
          ['order', 'kind', 'level', 'text', 'url', 'alt', 'seen'],
          run.items.map((item) => [
            item.order,
            item.kind,
            item.level ?? '',
            item.text,
            item.url ?? '',
            item.alt ?? '',
            item.seen,
          ])
        )
      )
    );
  }
  if (allow('colorsCsv')) {
    addFile(
      'colors.csv',
      strToU8(
        buildCsv(
          ['hex', 'roles', 'uses', 'area_percent'],
          run.colors.map((c) => [c.hex, c.roles.join('; '), c.uses, `${Math.round(c.areaShare * 100)}%`])
        )
      )
    );
  }
  if (allow('fontsCsv')) {
    addFile(
      'fonts.csv',
      strToU8(
        buildCsv(
          ['family', 'source', 'weights', 'sizes', 'line_heights'],
          run.fonts.map((f) => [
            f.family,
            f.source,
            f.weights.join('; '),
            f.sizes.join('; '),
            f.lineHeights.join('; '),
          ])
        )
      )
    );
  }

  if (optionalImages) {
    for (const img of optionalImages) {
      if (img.bytes.byteLength <= MAX_IMAGE_BYTES) {
        const safeName = sanitizeZipFilename(img.name, 'image.bin');
        addFile(`images/${safeName}`, img.bytes);
      }
    }
  }

  return zipSync(files, { level: 6 });
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function triggerZipDownload(
  run: Run,
  selection?: Partial<Record<'markdown' | 'json' | 'themeCss' | 'itemsCsv' | 'colorsCsv' | 'fontsCsv', boolean>>
): void {
  const bytes = createRunZipBytes(run, undefined, selection);
  const safeHost = sanitizeZipFilename(run.page.host || 'dragline-run', 'dragline-run');
  downloadBlob(new Blob([new Uint8Array(bytes)], { type: 'application/zip' }), `dragline-${safeHost}.zip`);
}

export function triggerJsonDownload(run: Run): void {
  const safeHost = sanitizeZipFilename(run.page.host || 'dragline-run', 'dragline-run');
  const payload = JSON.stringify(
    {
      page: run.page,
      counts: run.counts,
      theme: run.theme,
      colors: run.colors,
      fonts: run.fonts,
      items: run.items.map(({ rect: _r, ...rest }) => rest),
    },
    null,
    2
  );
  downloadBlob(new Blob([payload], { type: 'application/json' }), `dragline-${safeHost}.json`);
}

export function triggerMarkdownDownload(run: Run): void {
  const safeHost = sanitizeZipFilename(run.page.host || 'dragline-run', 'dragline-run');
  downloadBlob(new Blob([buildMarkdownReport(run)], { type: 'text/markdown' }), `dragline-${safeHost}.md`);
}

export function triggerCsvDownload(run: Run): void {
  const safeHost = sanitizeZipFilename(run.page.host || 'dragline-run', 'dragline-run');
  const csv = buildCsv(
    ['order', 'kind', 'level', 'text', 'url', 'alt', 'seen'],
    run.items.map((item) => [
      item.order,
      item.kind,
      item.level ?? '',
      item.text,
      item.url ?? '',
      item.alt ?? '',
      item.seen,
    ])
  );
  downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `dragline-${safeHost}-items.csv`);
}
