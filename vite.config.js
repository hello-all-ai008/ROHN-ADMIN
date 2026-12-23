import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

const REQUIRED_ENV = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY']

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Fail the build loudly instead of shipping a bundle that white-screens at runtime.
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const missing = REQUIRED_ENV.filter((name) => !env[name])
  if (missing.length > 0) {
    throw new Error(
      `Missing required env: ${missing.join(', ')}. Copy .env.example to .env.local and set them.`
    )
  }

  return {
    plugins: [
      react(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.svg', 'LOGO/logo-rohn-pic.png'],
        manifest: {
          name: 'ROHN Race Timing',
          short_name: 'ROHN',
          description: 'ระบบจับเวลาวิ่งเทรล',
          lang: 'th',
          theme_color: '#0f172a',
          background_color: '#ffffff',
          display: 'standalone',
          start_url: '/',
          icons: [
            {
              src: '/LOGO/logo-rohn-pic.png',
              sizes: '192x192',
              type: 'image/png',
            },
            {
              src: '/LOGO/logo-rohn-pic.png',
              sizes: '512x512',
              type: 'image/png',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,jpg,jpeg,wasm,woff,woff2}'],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/database_flow\.html$/],
        },
      }),
    ],
  }
})
