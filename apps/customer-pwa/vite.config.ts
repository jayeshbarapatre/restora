import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon-192.svg', 'icon-512.svg'],
      manifest: {
        name: 'Restora Direct Ordering',
        short_name: 'Restora',
        description:
          'Fast, direct restaurant ordering with transparent delivery pricing and UPI checkout.',
        theme_color: '#c2410c',
        background_color: '#fafaf9',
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
        navigateFallback: '/index.html',
        runtimeCaching: [
          {
            // Never cache customer orders, delivery quotes, or payment claims
            urlPattern: ({ url }) =>
              url.pathname.startsWith('/api/v1/public/r/') &&
              (url.pathname.includes('/orders') ||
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
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4000',
        changeOrigin: true,
      },
    },
  },
  preview: {
    port: 5174,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4000',
        changeOrigin: true,
      },
    },
  },
});
