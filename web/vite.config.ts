import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { rulesId } from '../server/src/rules-id';

/** Play offline: the list of what a saved copy holds (dist/offline.json: each file's path, a hash of it and its size), for
 * net/offline.ts to download and sw.js to serve. The page itself is '/'. Left out: the cold open's films and music (it
 * plays without them), video (asked for in ranges, which a saved copy cannot answer), and this list and sw.js. */
function offlineList(): Plugin {
  const skip = /^(sw\.js|offline\.json|download\/.*|\.well-known\/.*|intro\/.*\.(mp4|mp3)|.*\.mp4|.*\.map)$/;
  return {
    name: 'offline-list',
    apply: 'build',
    closeBundle() {
      const dist = fileURLToPath(new URL('./dist', import.meta.url));
      const files: Array<[string, string, number]> = [];
      const walk = (dir: string) => {
        for (const n of readdirSync(dir)) {
          const f = join(dir, n);
          if (statSync(f).isDirectory()) { walk(f); continue; }
          const rel = relative(dist, f).split('\\').join('/');
          if (skip.test(rel) || n.startsWith('.')) continue;
          const body = readFileSync(f);
          files.push([rel === 'index.html' ? '/' : `/${rel}`, createHash('sha1').update(body).digest('hex').slice(0, 12), body.length]);
        }
      };
      walk(dist);
      files.sort((a, b) => (a[0] === '/' ? 1 : b[0] === '/' ? -1 : a[0] < b[0] ? -1 : 1)); // the page last: it is saved once everything it asks for is
      const version = createHash('sha1').update(files.map((f) => f[1]).join()).digest('hex').slice(0, 12);
      writeFileSync(join(dist, 'offline.json'), JSON.stringify({ version, files }));
    },
  };
}

export default defineConfig({
  plugins: [offlineList()],
  // the rules this build plays by: stamped on every night's log, so the server can tell an update from a bad replay
  define: { __RULES__: JSON.stringify(rulesId(fileURLToPath(new URL('../core', import.meta.url)))) },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 700,
    // The site (app.ts, site/) is what loads first; it imports the game in the background. Everything the game needs
    // stays in one 'game' file; only the pages it loads later (puzzle, store, full map, multiplayer) are split off.
    // The game's rules live in ../core (shared with the server); the parts only rooms use (view, codec, protocol) and the
    // armoury's catalogue (the site's Armoury page; the game takes only core/loadout.ts) stay out.
    rolldownOptions: { output: { advancedChunks: { groups: [{ name: 'preload', test: /preload-helper|modulepreload-polyfill/, priority: 2 }, { name: 'game', test: /web\/src\/(?!ui\/(store|fullmap|puzzle|splash)|net\/|site\/|audio\/|app\.ts)|^(?!.*node_modules).*\/core\/(?!view|codec|protocol|armoury)[^/]+$|node_modules\/three\// }] } } },
  },
  server: { fs: { allow: ['..'] } }, // ../core is outside this folder
  test: { include: ['tests/**/*.test.ts'], setupFiles: ['tests/setup.ts'], testTimeout: 30000 },
});
