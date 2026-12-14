import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  base: mode === 'demo' ? '/Cool_Bench/' : '/',
  build: { outDir: mode === 'demo' ? 'dist-demo' : 'dist' },
  server: { proxy: { '/api': 'http://127.0.0.1:8765' } },
}));
