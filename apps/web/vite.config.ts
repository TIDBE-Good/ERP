import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

/** The whole ERP (back office, billing counter /pos, shop-floor kiosk /floor) is served on this one port. */
const PORT = 5000;

/** Tailwind's config is read once at start-up; restart the dev server when it changes so colours never go stale. */
function restartOnTailwindConfig(): Plugin {
  const file = fileURLToPath(new URL('./tailwind.config.js', import.meta.url));
  return {
    name: 'restart-on-tailwind-config',
    configureServer(server) {
      server.watcher.add(file);
      server.watcher.on('change', (changed) => {
        if (changed.replace(/\\/g, '/') === file.replace(/\\/g, '/')) {
          server.config.logger.info('tailwind.config.js changed, restarting dev server…');
          void server.restart();
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), restartOnTailwindConfig()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // strictPort: if 5000 is taken, stop with an error instead of silently moving to another port.
  server: { port: PORT, strictPort: true, open: !process.env.NO_OPEN },
  preview: { port: PORT, strictPort: true },
});
