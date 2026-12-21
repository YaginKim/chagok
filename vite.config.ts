import { defineConfig } from 'vite';

// base './' keeps every asset path relative, so the same build runs
// from a sub-folder on itch.io or from a local file server.
export default defineConfig({
  base: './',
  server: { host: true, port: 5173 },
  build: { outDir: 'dist', assetsInlineLimit: 0 },
});
