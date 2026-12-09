import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

// Entry lives in frontend/src (index.html + js/ + styles/).
// Build output is frontend/dist, committed deliberately: the Render service
// has a pip-only build with no Node step, so FastAPI serves the committed
// dist/ (falling back to the legacy single-file frontend/ when absent).
// base './' keeps asset URLs relative so the page works from any path.
export default defineConfig({
  root: 'src',
  base: './',
  plugins: [tailwindcss()],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
  },
});
