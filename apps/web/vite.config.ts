import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { inlineForVite } from './inline-plugin.mjs';
import { offline } from './offline-plugin.mjs';

const SERVER = 'http://localhost:8787';

export default defineConfig({
  plugins: [inlineForVite(), react(), tailwindcss(), offline()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
  worker: { format: 'es' },
  server: {
    port: 5173,
    // Everything the server renders. The studio itself also works with no server at all.
    proxy: Object.fromEntries(
      ['/api', '/s/', '/p/', '/audio', '/video', '/cover', '/oembed', '/mcp'].map((path) => [path, SERVER]),
    ),
  },
});
