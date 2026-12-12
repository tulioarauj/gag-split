/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// PWA: a atualização é controlada (registerType "prompt"): a versão nova fica esperando
// e o app mostra "Nova versão disponível" para a pessoa recarregar quando quiser.
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['favicon.svg', 'favicon-32.png', 'apple-touch-icon.png', 'termos.html', 'privacidade.html', 'legal.css'],
      manifest: {
        id: '/',
        name: 'GagSplit',
        short_name: 'GagSplit',
        description: 'Divida as contas, não a amizade. Dívida paga. Diva plena.',
        lang: 'pt-BR',
        dir: 'ltr',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#000000',
        theme_color: '#000000',
        categories: ['finance', 'lifestyle', 'social'],
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // Alfabetos que o app não usa ficam fora do cache offline (o navegador só os baixa se precisar)
        // O service worker do push (push-sw.js) também fica fora: ele se atualiza sozinho
        globIgnores: ['**/*-{cyrillic,cyrillic-ext,greek,greek-ext,vietnamese}-wght-*.woff2', '**/push-sw.js'],
        navigateFallback: '/index.html',
        // /__/ são as rotas do Firebase (login com Google); as páginas legais abrem como estão
        navigateFallbackDenylist: [/^\/__\//, /^\/(termos|privacidade)\.html$/],
        cleanupOutdatedCaches: true,
        // Fotos de perfil (Google) ficam guardadas para o app abrir bonito sem internet
        runtimeCaching: [{
          // Fotos de perfil: as copiadas/enviadas para o Storage (avatars/...) e, até a cópia, as do Google.
          // Cada foto nova tem endereço novo, então guardar sem reconferir é seguro.
          urlPattern: ({ url }) => url.hostname.endsWith('googleusercontent.com')
            || (url.hostname === 'firebasestorage.googleapis.com' && url.pathname.includes('/o/avatars%2F')),
          handler: 'CacheFirst',
          // v3: o service worker só atualiza quando este arquivo muda; o nome novo força a troca.
          options: { cacheName: 'fotos-v3', expiration: { maxEntries: 120, maxAgeSeconds: 30 * 86400 }, cacheableResponse: { statuses: [0, 200] } },
        }],
      },
    }),
  ],
  // Sem sourcemaps no ar: o código é "todos os direitos reservados"
  build: {
    target: 'es2022', sourcemap: false,
    chunkSizeWarningLimit: 900, // o pacote do Firebase (Firestore offline + Auth) passa de 500 KB sem compactar
    // Bibliotecas em arquivos próprios: mudam pouco, então ficam em cache entre as versões do app
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (/node_modules[\\/](@firebase|firebase|re2js)[\\/]/.test(id)) return 'firebase';
          if (/node_modules[\\/](react|react-dom|react-router|scheduler)[\\/]/.test(id)) return 'react';
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.{ts,tsx}'],
  },
});
