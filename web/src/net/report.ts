// When something breaks on a player's device, the server is told: what failed, where, and on what (the browser, the
// screen, the GPU). The server writes it to its log (server/src/http.ts, /client-error). A few a page at most, each once.
import { apiBase } from './account';

const sent = new Set<string>();
let count = 0;

/** What the device draws with, as WebGL names it (where the browser says). */
function gpu(): string {
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    return gl ? String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) : 'no webgl';
  } catch { return 'unknown'; }
}

export function report(e: unknown, where: string): void {
  const err = e instanceof Error ? e : new Error(String(e));
  console.error(`[${where}]`, err); // in the browser's console too, for whoever is looking at it
  const key = `${where}|${err.message}`;
  if (sent.has(key) || count >= 8) return;
  sent.add(key); count++;
  const body = {
    where, message: err.message.slice(0, 500), stack: (err.stack ?? '').slice(0, 2000), url: location.pathname + location.search,
    ua: navigator.userAgent.slice(0, 300), screen: `${innerWidth}x${innerHeight}@${devicePixelRatio}`, gpu: gpu().slice(0, 200),
    build: (import.meta as unknown as { env?: { VITE_RULES?: string } }).env?.VITE_RULES ?? '',
  };
  try { void fetch(`${apiBase()}/client-error`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), keepalive: true }).catch(() => {}); } catch { /* nowhere to tell */ }
}

/** Errors nothing else caught, anywhere on the page. */
export function watchErrors(): void {
  window.addEventListener('error', (ev) => report(ev.error ?? ev.message, 'window'));
  window.addEventListener('unhandledrejection', (ev) => report(ev.reason, 'promise'));
}
