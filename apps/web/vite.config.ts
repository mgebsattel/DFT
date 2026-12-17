import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

/** Shown on the Strategy page so you can tell which build a phone runs: commit (on GitHub) + build date. */
const version = `${process.env.GITHUB_SHA?.slice(0, 7) ?? 'local'} · ${new Date().toISOString().slice(0, 10)}`;

export default defineConfig({
  // Relative paths: the build runs from any address or sub-folder (e.g. https://name.github.io/dft/).
  base: './',
  define: { 'import.meta.env.VITE_APP_VERSION': JSON.stringify(version) },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      // Registered in main.tsx, which reloads the page once a new version has taken over (the plain
      // injected script doesn't, so phones kept showing the old page, and its old icon, until the next start).
      injectRegister: false,
      includeAssets: ['icon-v2.svg', 'apple-touch-icon-v2.png'],
      manifest: {
        name: 'DFT – Darts Finish Trainer',
        short_name: 'DFT',
        description: 'Train darts checkouts: best routes, the reasoning behind them, re-planning after every dart.',
        theme_color: '#0f1714',
        background_color: '#0f1714',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '.',
        scope: '.',
        icons: [
          { src: 'icon-192-v2.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512-v2.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-maskable-512-v2.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icon-v2.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
      },
    }),
  ],
  server: { port: 5173 },
});
