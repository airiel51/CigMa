import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { resolve } from 'path';

export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [
        'icons/cigma-logo.svg',
        'icons/apple-touch-icon.png',
        'icons/icon-192.png',
        'icons/icon-512.png',
        'icons/sos-icon.svg',
        'icons/planner-icon.svg',
        'illustrations/*.svg'
      ],
      manifest: {
        name: 'CigMa — Calm Quit-Smoking Companion',
        short_name: 'CigMa',
        description: 'A gentle, non-judgmental quit-smoking companion with a calm therapist, daily planner, and progress tracker.',
        theme_color: '#6b9080',
        background_color: '#f6f4ef',
        display: 'standalone',
        orientation: 'portrait',
        start_url: './',
        scope: './',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
        ],
        shortcuts: [
          { name: 'SOS Craving Mode', short_name: 'SOS', url: '/sos.html', icons: [{ src: '/icons/sos-icon.svg', sizes: '192x192', type: 'image/svg+xml' }] },
          { name: 'Daily Planner', short_name: 'Planner', url: '/planner.html', icons: [{ src: '/icons/planner-icon.svg', sizes: '192x192', type: 'image/svg+xml' }] }
        ]
      },
      workbox: {
        importScripts: ['sw-push.js'],
        globPatterns: ['**/*.{js,css,html,svg,png,json,woff2}'],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts',
              expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 }
            }
          }
        ]
      }
    })
  ],
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        sos: resolve(__dirname, 'sos.html'),
        planner: resolve(__dirname, 'planner.html')
      }
    }
  },
  server: {
    proxy: {
      '/api': 'http://localhost:3001'
    }
  }
});
