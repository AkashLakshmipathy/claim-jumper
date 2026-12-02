// Local preview only: serves the client with Vite and proxies the API to
// tools/local-server.ts. The real build uses vite.config.ts.
import tailwind from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: 'src/client',
  plugins: [react(), tailwind()],
  server: {
    port: 5180,
    strictPort: true,
    proxy: {
      // Regex keys, so the source file /api.ts is not proxied by mistake.
      '^/api/': 'http://localhost:8787',
      '^/dev/': 'http://localhost:8787',
    },
  },
});
