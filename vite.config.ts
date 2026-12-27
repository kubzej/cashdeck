import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['cashdeck-mark.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Cashdeck',
        short_name: 'Cashdeck',
        description: 'Osobní přehled financí.',
        lang: 'cs-CZ',
        theme_color: '#0f766e',
        background_color: '#f7f7f6',
        display: 'standalone',
        orientation: 'portrait-primary',
        icons: [
          {
            src: '/cashdeck-mark.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
        // Precache the Czech-relevant Latin and Latin-ext fonts. Other glyphs remain
        // available through Fontsource's unicode-range CSS on demand, without costing
        // every first-time PWA installation an extra download. Keep versioned chunks
        // precached together so a running app doesn't miss a lazy chunk after an update.
        globIgnores: ['**/node_modules/**/*', '**/*-cyrillic*-wght-normal-*.woff2', '**/*-vietnamese-wght-normal-*.woff2', '**/*-symbols2-wght-normal-*.woff2'],
      },
    }),
  ],
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
    passWithNoTests: true,
  },
})
