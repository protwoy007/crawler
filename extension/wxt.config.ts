import { defineConfig } from 'wxt';

const isE2E = process.env.DRAGLINE_BUILD_MODE === 'e2e';

const PROD_CSP =
  "script-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; img-src 'self' https: data:; connect-src 'self' https:; require-trusted-types-for 'script'";

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'Dragline',
    description: 'Golden orb-weaver page crawler and natural-history specimen drawer.',
    version: '1.0.0',
    permissions: ['activeTab', 'scripting', 'sidePanel', 'storage'],
    optional_host_permissions: ['https://*/*', 'http://*/*'],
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
      extension_pages: PROD_CSP,
    },
    ...(isE2E
      ? {
          host_permissions: ['http://127.0.0.1/*'],
        }
      : {}),
  },
});
