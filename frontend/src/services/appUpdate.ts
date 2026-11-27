/**
 * The web app's updates (service worker, web only). A new version downloads in the background and waits; the app
 * says so (UpdateBanner) and switches only on Reload, never in the middle of a page. The server is asked for a new
 * version at start and each time the app comes back to the foreground.
 *
 * A page still on an old version can fail to load a file a deploy removed (a viewer, the diagrams): it then reloads
 * once, onto the new one.
 */

let ready = false;
let apply: ((reloadPage?: boolean) => Promise<void>) | null = null;
let registration: ServiceWorkerRegistration | null = null;
const listeners = new Set<() => void>();

export const isUpdateReady = () => ready;

export function subscribeUpdateReady(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Switch to the waiting version: the page reloads once it takes over */
export function reloadToUpdate(): void {
  if (!apply) {
    window.location.reload();
    return;
  }
  // The plugin reloads when the new version takes control of the page. A page the service worker doesn't control yet
  // (the first visit, still open) never sees that: there the new version is usually active already, so just reload;
  // if another tab keeps it waiting, reload once it's active
  if (!navigator.serviceWorker.controller) {
    const waiting = registration?.waiting;
    if (!waiting) {
      window.location.reload();
      return;
    }
    waiting.addEventListener('statechange', () => {
      if (waiting.state === 'activated') window.location.reload();
    });
  }
  void apply(true);
}

export function installAppUpdates(): void {
  import('virtual:pwa-register')
    .then(({ registerSW }) => {
      apply = registerSW({
        immediate: true,
        onNeedRefresh() {
          ready = true;
          listeners.forEach((listener) => listener());
        },
        onRegisteredSW(_url, r) {
          if (!r) return;
          registration = r;
          document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') r.update().catch(() => {});
          });
        },
      });
    })
    .catch(() => { /* the offline shell is best-effort */ });
}

const CHUNK_RELOAD_KEY = 'chunk-reload-at';

export function installChunkErrorReload(): void {
  window.addEventListener('vite:preloadError', (event) => {
    let last = 0;
    try { last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY)) || 0; } catch { /* no storage here */ }
    // reloaded moments ago and it still fails (offline): the error shows, no loop
    if (Date.now() - last < 10_000) return;
    try { sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now())); } catch { /* no storage here */ }
    event.preventDefault();
    window.location.reload();
  });
}
