import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const APP_VERSION = '3.1.0';
const SCHEMA_VERSION = 3;
const stampUtc = () => new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
const BUILD_ID = process.env.BUILD_ID || `${APP_VERSION}-${stampUtc()}`;

// CSS (~7 КБ gzip) встраивается в HTML: на 4G это минус один запрос до первой отрисовки
const inlineCss = () => ({
  name: 'inline-css',
  apply: 'build',
  enforce: 'post',
  generateBundle(_, bundle) {
    for (const file of Object.values(bundle)) {
      if (!file.fileName.endsWith('.html')) continue;
      file.source = String(file.source).replace(/<link rel="stylesheet"[^>]*href="\/(assets\/[^"]+\.css)"[^>]*>/g, (m, path) =>
        bundle[path] ? `<style>${bundle[path].source}</style>` : m);
    }
  },
});

// Эмитит dist/version.json и штампует BUILD_ID в dist/sw.js для авто-обновления и сброса устаревшего кеша
const versionAndSwStamp = () => ({
  name: 'version-and-sw-stamp',
  apply: 'build',
  enforce: 'post',
  generateBundle() {
    this.emitFile({
      type: 'asset',
      fileName: 'version.json',
      source: JSON.stringify({
        version: APP_VERSION,
        buildId: BUILD_ID,
        schema: SCHEMA_VERSION,
        builtAt: new Date().toISOString(),
      }, null, 2),
    });
  },
  closeBundle() {
    const swPath = resolve(import.meta.dirname, 'dist/sw.js');
    if (!existsSync(swPath)) {
      throw new Error('dist/sw.js missing during SW version stamp');
    }
    const raw = readFileSync(swPath, 'utf8');
    if (!raw.includes('__BUILD_ID__')) {
      throw new Error('dist/sw.js missing __BUILD_ID__ placeholder');
    }
    writeFileSync(swPath, raw.replaceAll('__BUILD_ID__', BUILD_ID), 'utf8');
  },
});

export default defineConfig({
  base: '/',
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
    __BUILD_ID__: JSON.stringify(BUILD_ID),
    __SCHEMA_VERSION__: JSON.stringify(SCHEMA_VERSION),
  },
  plugins: [inlineCss(), versionAndSwStamp()],
  build: {
    target: 'es2020',
    cssMinify: true,
    chunkSizeWarningLimit: 700, // three.js грузится лениво после первой отрисовки
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        game: resolve(import.meta.dirname, 'game/index.html'),
        prognoz: resolve(import.meta.dirname, 'prognoz/index.html'),
      },
    },
  },
});
