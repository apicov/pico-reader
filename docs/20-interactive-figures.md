# 20 Interactive figures

A reflow book (Markdown, Quarto, or a bundle made by hand) can carry figures that run their own JavaScript:
simulations, sliders, animated diagrams. The chapter around them stays ordinary text. Selecting it, looking words
up, translating, highlights, reading places and search all work as in any other book. Only the figure runs, and
only in a sandbox.

## Writing one

In the Markdown (or the HTML of a chapter), a figure points at an HTML file next to it:

```html
<figure class="widget" data-src="widgets/diffusion.html" data-height="420">
<figcaption>Diffusion: a crowd of carriers spreading out</figcaption>
</figure>
```

- Keep the block together, with no blank lines inside: Markdown ends an HTML block at a blank line.
- `data-src` is a path relative to the Markdown file, or to the chapter in a bundle. The file goes into the bundle
  like a picture: the app's upload (choose the folder, or the `.md` together with the `.html`), `reader add-markdown`
  and `reader add-quarto` all pack it, and they say which ones are missing.
- `data-height` is the box's height in px before the figure starts (360 if left out), so the page doesn't jump.
  Once running, the figure reports its real height and the box follows it (60–4000 px).
- The caption is ordinary text: it's searchable and selectable, and it's the iframe's title for screen readers.

The figure's file is a complete HTML page that must be **self-contained**:

- scripts and styles inline;
- pictures as `data:` URLs or inline SVG;
- no CDN (no MathJax or libraries from the web);
- no `fetch`, no storage (`localStorage` throws), no pop-ups, no links out.

Matching the reader's theme: the page gets CSS variables on `<html>` and keeps them current when the reader changes
theme. They are `--pico-bg`, `--pico-text`, `--pico-muted`, `--pico-accent`, `--pico-divider` and `--pico-font`.
`<html data-theme="light|dark">`, `window.picoTheme` and a `pico-theme` event on `window` carry the same
information. A canvas drawing reads `window.picoTheme` when it paints. The body gets `margin: 0` and the text colour
and font, which its own CSS can override.

## How it's kept safe

The library is shared (any reader can upload), and on the web the sign-in token is in `localStorage`. So a book's
script must never run in the app's own page. Three layers, in `frontend/src/reader/reflow/widgets.ts`:

1. **Sanitizing as before.** `ReflowBundle.chapterHtml()` still removes every script from chapters (DOMPurify).
   The placeholder `<figure>` survives because it is plain markup with `data-*` attributes. A figure's file is never
   put into the page: it only ever becomes an iframe's `srcdoc`.
2. **A sandboxed iframe**, `sandbox="allow-scripts"` and deliberately **without** `allow-same-origin`. The
   figure gets an opaque origin, so it can't read the app's storage or cookies, can't touch the page around it,
   can't navigate it, open pop-ups or submit forms.
3. **A Content-Security-Policy with no network**, put before anything of the figure's:
   `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; …`.
   Nothing can be fetched or sent, which also guarantees the figure works offline. A second CSP in the figure's own
   page can only narrow this one.

On top of that, **nothing runs until the reader taps "▶ Start the interactive figure"**. A book's scripts don't run
uninvited, and a chapter with several figures doesn't drain a phone's battery. Changing chapters removes them.

The only channel is `postMessage`. The app accepts exactly `{pico: 'height', height: <number>}` from its own iframes
(checked by `event.source`) and sends `{pico: 'theme', theme}`. Everything else is ignored.

The e2e test (`e2e/tests/test_interactive_figures.py`) checks in Chromium that a figure:

- can't read the page or `localStorage`;
- gets a CSP violation for a network request;
- resizes its box;
- leaves the text around it selectable as usual.

## Limits

- The text inside a figure isn't the app's: it can't be looked up, highlighted or searched. Put what matters in the
  chapter, and use the figure for what moves.
- Only reflow books. EPUB and PDF have no interactive figures.
- A figure can still use a lot of CPU or show nonsense. It's stopped by leaving the chapter. Since figures run
  only when tapped, nothing else polices them.
