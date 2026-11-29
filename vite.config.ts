import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  define: {
    __BUILD__: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC'),
  },
  worker: { format: 'es' },
  build: { target: 'es2020' },
  server: { host: true },
});
