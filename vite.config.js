import { defineConfig } from 'vite';
import fs from 'fs';
import crypto from 'crypto';

// Absolute site address for link-preview tags. Set SITE_URL yourself, or let Vercel provide its production domain.
const SITE_URL = process.env.SITE_URL
  || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '');

// a short content hash per audio file, added to its URL: the site caches audio for a week, so a re-recorded line must get a new URL
const AUDIO_V = {};
for (const f of fs.existsSync('public/audio') ? fs.readdirSync('public/audio') : [])
  AUDIO_V[f] = crypto.createHash('md5').update(fs.readFileSync(`public/audio/${f}`)).digest('hex').slice(0, 8);

export default defineConfig({
  define: { __AUDIO_V__: JSON.stringify(AUDIO_V) },
  server: { host: true },
  plugins: [{ name: 'site-url', transformIndexHtml: html => html.replaceAll('__SITE_URL__', SITE_URL) }],
  build: {
    target: 'es2019',
    sourcemap: false,
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        // libraries in their own long-cached chunks, so a content edit only re-downloads the small app chunk
        manualChunks: id => id.includes('node_modules/three') ? 'three' : id.includes('node_modules/gsap') ? 'gsap' : undefined
      }
    }
  }
});
