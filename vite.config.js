// Settings for Vite (the tool that runs and packages the app).

import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // The folder the app lives in on the web. On your Mac it's "/". On GitHub
  // Pages it's "/<repository-name>/" (set automatically by the publish step).
  base: process.env.BASE_PATH || '/',

  plugins: [
    // Makes the app installable and able to work offline.
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['icons/favicon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'Bigger, Better Blooms',
        short_name: 'Blooms',
        description: 'Track your orchid collection.',
        lang: 'en',
        start_url: '.',
        scope: '.',
        display: 'standalone',
        orientation: 'portrait',
        theme_color: '#f5f3ec',
        background_color: '#f5f3ec',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
      },
    }),
  ],
});
