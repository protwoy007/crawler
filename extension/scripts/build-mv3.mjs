import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const extensionDir = path.resolve(__dirname, '..');
const repoRoot = path.resolve(extensionDir, '..');
const outDir = path.join(extensionDir, '.output', 'chrome-mv3');
const isE2E = process.env.DRAGLINE_BUILD_MODE === 'e2e';

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(path.join(outDir, 'icon'), { recursive: true });
fs.mkdirSync(path.join(outDir, 'assets'), { recursive: true });

// Copy generated PNG icons (16, 32, 48, 128 px).
const srcIconDir = path.join(repoRoot, 'public', 'icon');
for (const size of ['16.png', '32.png', '48.png', '128.png']) {
  const from = path.join(srcIconDir, size);
  if (fs.existsSync(from)) {
    fs.copyFileSync(from, path.join(outDir, 'icon', size));
  }
}

// Custom esbuild plugin supporting Vite-style ?inline CSS text and ?url woff2 data URIs
// so spider.js is 100% self-contained with zero web_accessible_resources required.
const viteSuffixPlugin = {
  name: 'dragline-vite-suffix',
  setup(build) {
    build.onResolve({ filter: /\?(inline|url)$/ }, (args) => {
      const [cleanPath, query] = args.path.split('?');
      const resolved = cleanPath.startsWith('.')
        ? path.resolve(args.resolveDir, cleanPath)
        : path.resolve(repoRoot, 'node_modules', cleanPath);
      return {
        path: resolved,
        namespace: query === 'inline' ? 'dl-inline-css' : 'dl-data-url',
      };
    });

    build.onLoad({ filter: /.*/, namespace: 'dl-inline-css' }, (args) => {
      const css = fs.readFileSync(args.path, 'utf8');
      return {
        contents: `export default ${JSON.stringify(css)};`,
        loader: 'js',
      };
    });

    build.onLoad({ filter: /.*/, namespace: 'dl-data-url' }, (args) => {
      const buf = fs.readFileSync(args.path);
      const ext = path.extname(args.path).toLowerCase();
      const mime = ext === '.woff2' ? 'font/woff2' : 'application/octet-stream';
      const dataUri = `data:${mime};base64,${buf.toString('base64')}`;
      return {
        contents: `export default ${JSON.stringify(dataUri)};`,
        loader: 'js',
      };
    });
  },
};

const commonOptions = {
  bundle: true,
  minify: true,
  platform: 'browser',
  target: ['chrome120'],
  nodePaths: [path.join(repoRoot, 'node_modules')],
  define: {
    'process.env.NODE_ENV': '"production"',
  },
  logLevel: 'info',
};

// 1. MV3 Background Service Worker (ESM)
await esbuild.build({
  ...commonOptions,
  entryPoints: [path.join(extensionDir, 'entrypoints', 'background.ts')],
  outfile: path.join(outDir, 'background.js'),
  format: 'esm',
  plugins: [viteSuffixPlugin],
});

// 2. Unlisted Content Script injected on toolbar click (self-contained IIFE)
await esbuild.build({
  ...commonOptions,
  entryPoints: [path.join(extensionDir, 'entrypoints', 'spider.ts')],
  outfile: path.join(outDir, 'spider.js'),
  format: 'iife',
  plugins: [viteSuffixPlugin],
});

// 3. Side Panel ("Belly") React app + CSS + bundled Fontsource variable woff2 files
await esbuild.build({
  ...commonOptions,
  entryPoints: [path.join(extensionDir, 'entrypoints', 'sidepanel', 'main.tsx')],
  outfile: path.join(outDir, 'sidepanel.js'),
  format: 'esm',
  jsx: 'automatic',
  loader: {
    '.woff2': 'file',
    '.woff': 'file',
    '.png': 'file',
    '.svg': 'dataurl',
  },
  assetNames: 'assets/[name]-[hash]',
  publicPath: './',
});

// 4. Side Panel HTML (strict MV3: zero inline scripts)
const sidepanelHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Dragline — Belly</title>
    <link rel="stylesheet" href="./sidepanel.css" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="./sidepanel.js"></script>
  </body>
</html>
`;
fs.writeFileSync(path.join(outDir, 'sidepanel.html'), sidepanelHtml, 'utf8');

// 5. Chrome/Edge MV3 Manifest
// Note: Chrome's MV3 extension_pages CSP parser forbids frame-ancestors, form-action,
// and require-trusted-types-for inside manifest.json; keeping strictly accepted MV3
// directives ensures "Load unpacked" succeeds without errors in Chrome and Edge.
const manifest = {
  manifest_version: 3,
  name: 'Dragline',
  description: 'Golden orb-weaver page crawler and natural-history specimen drawer.',
  version: '1.0.0',
  permissions: ['activeTab', 'scripting', 'sidePanel', 'storage'],
  optional_host_permissions: ['https://*/*', 'http://*/*'],
  background: {
    service_worker: 'background.js',
    type: 'module',
  },
  action: {
    default_title: 'Dragline — start or stop spider',
    default_icon: {
      16: 'icon/16.png',
      32: 'icon/32.png',
      48: 'icon/48.png',
      128: 'icon/128.png',
    },
  },
  icons: {
    16: 'icon/16.png',
    32: 'icon/32.png',
    48: 'icon/48.png',
    128: 'icon/128.png',
  },
  side_panel: {
    default_path: 'sidepanel.html',
  },
  commands: {
    'toggle-dragline': {
      suggested_key: {
        default: 'Alt+Shift+S',
      },
      description: 'Start or stop the Dragline spider',
    },
  },
  content_security_policy: {
    extension_pages:
      "script-src 'self'; object-src 'none'; base-uri 'none'; img-src 'self' https: data:; connect-src 'self' https:",
  },
  ...(isE2E ? { host_permissions: ['http://127.0.0.1/*'] } : {}),
};

fs.writeFileSync(
  path.join(outDir, 'manifest.json'),
  `${JSON.stringify(manifest, null, 2)}\n`,
  'utf8'
);

console.log('Built ready-to-load Chrome MV3 extension at:', outDir);
