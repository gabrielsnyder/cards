import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const BUILD_ID = new Date().toISOString();

export default defineConfig({
  base: './',
  define: {
    __BUILD__: JSON.stringify(BUILD_ID.slice(0, 16).replace('T', ' ') + ' UTC'),
  },
  plugins: [
    {
      // Emit the service worker with this build's id baked in (see src/sw.js).
      name: 'versioned-service-worker',
      apply: 'build',
      generateBundle() {
        const source = readFileSync('src/sw.js', 'utf8').replaceAll('__BUILD_ID__', BUILD_ID);
        this.emitFile({ type: 'asset', fileName: 'sw.js', source });
      },
    },
  ],
  worker: { format: 'es' },
  build: { target: 'es2020' },
  server: { host: true },
});
