import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';


// The release version the four synced manifests declare. `package.json` is the
// source of truth `check:version-sync` holds the others to, so reading it here
// keeps the badge's tooltip from becoming a fifth place to forget to update.
function releaseVersion(): string {
  return JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;
}

function buildTimestampLabel(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = `${now.getMonth() + 1}`.padStart(2, '0');
  const day = `${now.getDate()}`.padStart(2, '0');
  const hours = `${now.getHours()}`.padStart(2, '0');
  const minutes = `${now.getMinutes()}`.padStart(2, '0');
  return `${year}${month}${day}${hours}${minutes}`;
}

export default defineConfig({
  root: '.',
  plugins: [
    {
      // The footer's copyright year, written into index.html at build time so
      // the line shows a year before any script runs (entry-common.ts then
      // brings it up to the visitor's year).
      name: 'ajisai-build-year',
      transformIndexHtml: (html) => html.replaceAll('%AJISAI_BUILD_YEAR%', String(new Date().getFullYear()))
    }
  ],
  base: './',
  define: {
    __AJISAI_BUILD_TIMESTAMP__: JSON.stringify(buildTimestampLabel()),
    __AJISAI_RELEASE_VERSION__: JSON.stringify(releaseVersion())
  },
  // Cross-origin isolation for SharedArrayBuffer-backed wasm threading
  // (implicit-parallelism roadmap Phase 5). These response headers make
  // `crossOriginIsolated` true under `npm run dev` / `vite preview`, so a
  // threaded wasm build can be exercised locally. They apply to the dev and
  // preview servers only; `vite build` emits static files and does not bake
  // headers in, so the GitHub Pages deployment stays cross-origin unisolated
  // (no service-worker fallback is registered) and always runs
  // single-threaded there.
  server: {
    host: '0.0.0.0',
    port: 3000,
    open: false,
    strictPort: true,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp'
    }
  },
  preview: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp'
    }
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true
  },
  optimizeDeps: {
    exclude: ['./src/wasm/generated/ajisai_core.js']
  },
  resolve: {
    alias: {
      '@': '/src'
    }
  },
  worker: {
    format: 'es'
  },
  publicDir: 'public'
});
