import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';

export default defineConfig({
  // Caminhos relativos: o site funciona em qualquer subpasta (ex.: GitHub Pages).
  base: './',
  plugins: [preact()],
});
