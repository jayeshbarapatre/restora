import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon-192.svg', 'icon-512.svg'],
      manifest: {
        name: 'Restora Direct Ordering',
        short_name: 'Restora',
        description:
          'Fast, direct restaurant ordering with transparent delivery pricing and UPI checkout.',
        theme_color: '#1d232a',
        background_color: '#1d232a',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        icons: [
          {
            src: '/icon-192.svg',
            sizes: '192x192',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
          {
            src: '/icon-512.svg',
            sizes: '512x512',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,woff2}'],
        navigateFallback: '/index.html',
        runtimeCaching: [
          {
            // Never cache customer orders, delivery quotes, payment claims, or the
            // branch prices that checkout totals are based on
            urlPattern: ({ url }) =>
              url.pathname.startsWith('/api/v1/public/r/') &&
              (url.searchParams.has('branchId') ||
                url.pathname.includes('/orders') ||
                url.pathname.includes('/delivery-quote') ||
                url.pathname.includes('/upi-claim')),
            handler: 'NetworkOnly',
          },
          {
            // Safe public menu & restaurant info caching
            urlPattern: ({ url }) =>
              url.pathname.startsWith('/api/v1/public/r/') &&
              !url.pathname.includes('/orders') &&
              !url.pathname.includes('/delivery-quote'),
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'restora-public-menu-v1',
              expiration: {
                maxEntries: 30,
                maxAgeSeconds: 60 * 10,
              },
            },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5174,
    allowedHosts: ['.trycloudflare.com'],
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4000',
        changeOrigin: true,
      },
    },
  },
  preview: {
    port: 5174,
    allowedHosts: ['.trycloudflare.com'],
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4000',
        changeOrigin: true,
      },
    },
  },
});
