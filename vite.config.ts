import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

// Use /microfoon/ on GitHub Pages, and / everywhere else (prevents white screen in preview)
const APP_BASE =
  process.env.VITE_BASE || (process.env.GITHUB_ACTIONS === 'true' ? '/microfoon/' : '/');

export default defineConfig(() => {
  return {
    base: APP_BASE,
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        base: APP_BASE,
        registerType: 'autoUpdate',
        includeAssets: [
          'icon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: APP_BASE,
          name: 'فیلڈ مائیک — اردو وائس ٹو ٹیکسٹ',
          short_name: 'فیلڈ مائیک',
          description: 'سادہ اردو بول کر لکھنے (Speech to Text) کی ایپ — 300 منٹ تک مسلسل۔',
          lang: 'ur',
          dir: 'rtl',
          theme_color: '#0B0D11',
          background_color: '#0B0D11',
          display: 'standalone',
          orientation: 'any',
          start_url: APP_BASE,
          scope: APP_BASE,
          icons: [
            {
              src: `${APP_BASE}pwa-192x192.png`,
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${APP_BASE}pwa-512x512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${APP_BASE}pwa-maskable-512x512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          navigateFallback: `${APP_BASE}index.html`,
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
        },
        devOptions: {
          enabled: false,
        },
      }),
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) return;
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
