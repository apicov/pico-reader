/**
 * Interactive figures in reflow chapters (docs/20-interactive-figures.md).
 *
 * A chapter marks one with
 *     <figure class="widget" data-src="widgets/x.html" data-height="420"><figcaption>…</figcaption></figure>
 * and the HTML file (with its own scripts) travels in the bundle. The chapter text stays ordinary text: only the
 * figure runs, in an iframe that is
 *   - sandboxed without allow-same-origin: an opaque origin, so it can't read the app's storage (the sign-in token),
 *     reach into the page or navigate it;
 *   - under a Content-Security-Policy with no network at all: nothing is fetched or sent, and it works offline;
 *   - started only when the reader taps it (the library is shared: a book's scripts don't run uninvited).
 * The only channel is postMessage: the figure reports its height, the reader sends the reading theme's colours.
 */

/** No network, no plugins; inline scripts and styles, and pictures from data: or blob: URLs. */
export const WIDGET_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; "
  + 'img-src data: blob:; font-src data:; media-src data: blob:';

export interface WidgetTheme {
  dark: boolean;
  bg: string;
  text: string;
  muted: string;
  accent: string;
  divider: string;
  font: string;
}

const MIN_HEIGHT = 60;
const MAX_HEIGHT = 4000;
const DEFAULT_HEIGHT = 360;

/** The reading theme as the figure gets it: the reader's CSS variables (set on an ancestor of `el`). */
export function readTheme(el: Element, dark: boolean): WidgetTheme {
  const css = getComputedStyle(el);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    dark,
    bg: v('--r-bg', dark ? '#1e1e1e' : '#faf8f3'),
    text: v('--r-text', dark ? '#d6d3cd' : '#2b2b2b'),
    muted: v('--r-muted', '#888888'),
    accent: v('--r-accent', '#3d5a80'),
    divider: v('--r-divider', '#cccccc'),
    font: v('--r-font', 'serif'),
  };
}

/** Runs first inside the figure: applies the theme (CSS variables --pico-*, `data-theme` on <html>, a `pico-theme`
 *  event, `window.picoTheme`) and reports the document's height whenever it changes. */
function bootstrap(theme: WidgetTheme): string {
  return `(function () {
  var root = document.documentElement;
  function apply(t) {
    window.picoTheme = t;
    root.setAttribute('data-theme', t.dark ? 'dark' : 'light');
    var names = { bg: '--pico-bg', text: '--pico-text', muted: '--pico-muted', accent: '--pico-accent',
                  divider: '--pico-divider', font: '--pico-font' };
    for (var k in names) root.style.setProperty(names[k], String(t[k]));
    window.dispatchEvent(new CustomEvent('pico-theme', { detail: t }));
  }
  apply(${JSON.stringify(theme).replace(/</g, '\\u003c')});
  window.addEventListener('message', function (e) {
    if (e.source === parent && e.data && e.data.pico === 'theme') apply(e.data.theme);
  });
  var last = 0;
  function report() {
    var h = Math.ceil(root.getBoundingClientRect().height);
    if (h !== last) { last = h; parent.postMessage({ pico: 'height', height: h }, '*'); }
  }
  if (window.ResizeObserver) new ResizeObserver(report).observe(root);
  window.addEventListener('load', report);
  setInterval(report, 1000);
})();`;
}

/** The figure's file as the iframe's document: the CSP and the bootstrap go in before anything of the figure's,
 *  so they apply to all of it (a second CSP the figure brings can only narrow this one, never widen it). */
export function widgetDocument(html: string, theme: WidgetTheme): string {
  const body = html.replace(/^\uFEFF?\s*<!doctype[^>]*>/i, '');
  const csp = WIDGET_CSP.replace(/"/g, '&quot;');
  return '<!doctype html>'
    + `<meta http-equiv="Content-Security-Policy" content="${csp}">`
    + '<meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<style>body{margin:0;color:var(--pico-text);font-family:var(--pico-font)}</style>'
    + `<script>${bootstrap(theme)}</script>`
    + body;
}

/** A height message from a figure: only `{pico: 'height', height: number}`, clamped. Anything else is ignored. */
export function heightFrom(data: unknown): number | null {
  if (!data || typeof data !== 'object') return null;
  const { pico, height } = data as { pico?: unknown; height?: unknown };
  if (pico !== 'height' || typeof height !== 'number' || !Number.isFinite(height)) return null;
  return Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Math.round(height)));
}

function reservedHeight(figure: HTMLElement): number {
  const h = Number(figure.dataset.height);
  return Number.isFinite(h) && h > 0 ? Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, h)) : DEFAULT_HEIGHT;
}

export interface WidgetHost {
  /** The figure's HTML by its data-src (resolved against the chapter), or null when the bundle hasn't got it */
  load: (src: string) => string | null;
  theme: () => WidgetTheme;
}

/**
 * Turns every `figure.widget[data-src]` under `root` into a "Start" box of its reserved height; tapping it loads the
 * figure into a sandboxed iframe. Returns a function that stops listening (the iframes go with the chapter's HTML).
 */
export function mountWidgets(root: HTMLElement, host: WidgetHost): () => void {
  const frames: HTMLIFrameElement[] = [];
  root.querySelectorAll<HTMLElement>('figure.widget[data-src]').forEach((figure) => {
    const src = figure.dataset.src ?? '';
    const box = document.createElement('div');
    box.className = 'widget-frame';
    box.style.height = `${reservedHeight(figure)}px`;
    const html = host.load(src);
    if (html === null) {
      box.classList.add('missing');
      box.textContent = `Interactive figure missing from the book: ${src}`;
    } else {
      const start = document.createElement('button');
      start.type = 'button';
      start.className = 'widget-start';
      start.textContent = '▶ Start the interactive figure';
      start.addEventListener('click', (e) => {
        e.stopPropagation();
        const frame = document.createElement('iframe');
        frame.setAttribute('sandbox', 'allow-scripts');
        frame.setAttribute('referrerpolicy', 'no-referrer');
        frame.setAttribute('title', figure.querySelector('figcaption')?.textContent?.trim() || 'Interactive figure');
        frame.srcdoc = widgetDocument(html, host.theme());
        frames.push(frame);
        box.replaceChildren(frame);
        box.classList.add('running');
      });
      box.append(start);
    }
    figure.prepend(box);
  });

  const onMessage = (e: MessageEvent) => {
    const frame = frames.find((f) => f.contentWindow && f.contentWindow === e.source);
    const height = frame ? heightFrom(e.data) : null;
    if (frame && height !== null && frame.parentElement) frame.parentElement.style.height = `${height}px`;
  };
  window.addEventListener('message', onMessage);
  return () => window.removeEventListener('message', onMessage);
}

/** Sends the reading theme to the running figures under `root` (night mode, another theme). */
export function sendTheme(root: HTMLElement, theme: WidgetTheme): void {
  root.querySelectorAll<HTMLIFrameElement>('.widget-frame iframe').forEach((f) => {
    f.contentWindow?.postMessage({ pico: 'theme', theme }, '*');
  });
}
