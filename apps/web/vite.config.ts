import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress } from 'node:zlib';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vitest/config';

const brotli = promisify(brotliCompress);

/** Deja cada archivo de texto comprimido al máximo: Caddy lo sirve tal cual, sin gastar CPU. */
const precompress: Plugin = {
  name: 'precompress',
  apply: 'build',
  async writeBundle({ dir = 'dist' }, bundle) {
    const texts = Object.keys(bundle).filter((name) => /\.(js|css|gltf)$/.test(name));
    await Promise.all(
      texts.map(async (name) => {
        const file = join(dir, name);
        await writeFile(`${file}.br`, await brotli(await readFile(file)));
      }),
    );
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss(), precompress],
  build: {
    // Los source maps se generan sin enlazarlos ni publicarlos (ver Dockerfile).
    sourcemap: 'hidden',
    // Un recurso incrustado como `data:` no pasaría la CSP y engordaría el JavaScript inicial.
    assetsInlineLimit: 0,
  },
  assetsInclude: ['**/*.gltf'],
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:8080',
        // La API solo acepta escrituras desde su propio origen.
        headers: { origin: 'http://localhost:8080' },
      },
    },
  },
  test: { environment: 'jsdom', include: ['src/**/*.test.{ts,tsx}'] },
});
