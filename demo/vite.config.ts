import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The browser only talks to Vite (http://localhost:5173). Vite forwards /api to the backend,
// so the API needs no CORS setup.
//   npm run dev       -> real API (docker compose up, port 3000)
//   npm run dev:mock  -> Prism mock (npm run mock in the repo root, port 4010)
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: mode === 'mock' ? 'http://localhost:4010' : 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
}));
