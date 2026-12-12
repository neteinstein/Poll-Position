import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';

// O Vite só gera o site estático (dist/). O Worker (worker/index.js) é
// empacotado pelo Wrangler, que serve dist/ como assets.
export default defineConfig({
  plugins: [preact()],
});
