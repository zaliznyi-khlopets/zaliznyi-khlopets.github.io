import { defineConfig } from 'vite';
import { resolve } from 'node:path';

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

export default defineConfig({
  base: '/',
  plugins: [inlineCss()],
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
