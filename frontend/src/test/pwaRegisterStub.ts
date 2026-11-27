/** Stands in for vite-plugin-pwa's `virtual:pwa-register` in tests (vite.config.ts): registers nothing */
export function registerSW(): (reloadPage?: boolean) => Promise<void> {
  return async () => {};
}
