import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DICT_DIR = path.resolve(__dirname, 'node_modules/kuromoji/dict');

// Vite's static server marks .gz files as Content-Encoding: gzip, but kuromoji gunzips them itself.
function kuromojiDict(): Plugin {
  return {
    name: 'kuromoji-dict',
    configureServer(server) {
      server.middlewares.use('/kuromoji-dict', (req, res, next) => {
        const file = path.join(DICT_DIR, path.basename((req.url || '').split('?')[0]));
        if (!file.endsWith('.gz') || !fs.existsSync(file)) return next();
        res.setHeader('Content-Type', 'application/octet-stream');
        fs.createReadStream(file).pipe(res);
      });
    },
    generateBundle() {
      for (const name of fs.readdirSync(DICT_DIR)) {
        this.emitFile({
          type: 'asset',
          fileName: `kuromoji-dict/${name}`,
          source: fs.readFileSync(path.join(DICT_DIR, name)),
        });
      }
    },
  };
}

export default defineConfig({
  root: path.resolve(__dirname, 'client'),
  envDir: __dirname,
  base: './',
  plugins: [react(), tailwindcss(), kuromojiDict()],
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, 'shared'),
    },
  },
  worker: { format: 'es' },
  build: {
    outDir: path.resolve(__dirname, 'dist/client'),
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3840',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://localhost:3840',
        ws: true,
      },
    },
  },
});
