import { WIDGET_CSP, heightFrom, mountWidgets, sendTheme, widgetDocument, type WidgetTheme } from './widgets';

const THEME: WidgetTheme = { dark: true, bg: '#000', text: '#ccc', muted: '#888', accent: '#8fb3d9', divider: '#222',
  font: 'serif' };

describe('widgetDocument', () => {
  it('puts the CSP and the bootstrap before anything of the figure', () => {
    const doc = widgetDocument('<!DOCTYPE html><html><head><script>mine()</script></head><body>x</body></html>', THEME);
    expect(doc.startsWith('<!doctype html><meta http-equiv="Content-Security-Policy"')).toBe(true);
    expect(doc.indexOf('Content-Security-Policy')).toBeLessThan(doc.indexOf('mine()'));
    expect(doc.match(/<!doctype/gi)).toHaveLength(1);
    expect(doc).toContain('"dark":true');
  });

  it('allows no network at all', () => {
    expect(WIDGET_CSP).toContain("default-src 'none'");
    expect(WIDGET_CSP).not.toMatch(/connect-src|https?:|\*/);
  });

  it("can't be broken out of by the theme's strings", () => {
    const doc = widgetDocument('', { ...THEME, font: '</script><script>evil()</script>' });
    expect(doc).not.toContain('</script><script>evil()');
  });
});

describe('heightFrom', () => {
  it('takes only a height message, clamped', () => {
    expect(heightFrom({ pico: 'height', height: 512.4 })).toBe(512);
    expect(heightFrom({ pico: 'height', height: 1e9 })).toBe(4000);
    expect(heightFrom({ pico: 'height', height: -5 })).toBe(60);
    expect(heightFrom({ pico: 'height', height: '512' })).toBeNull();
    expect(heightFrom({ pico: 'navigate', to: '/' })).toBeNull();
    expect(heightFrom('height')).toBeNull();
    expect(heightFrom(null)).toBeNull();
  });
});

describe('mountWidgets', () => {
  const chapter = () => {
    const root = document.createElement('div');
    root.innerHTML = '<p>Text</p><figure class="widget" data-src="widgets/gen.html" data-height="420">'
      + '<figcaption>Heat creating pairs</figcaption></figure>'
      + '<figure class="widget" data-src="widgets/gone.html"><figcaption>Gone</figcaption></figure>';
    document.body.append(root);
    return root;
  };
  const files: Record<string, string> = { 'widgets/gen.html': '<canvas></canvas><script>draw()</script>' };

  it('shows a Start box of the reserved height and runs nothing until tapped', () => {
    const root = chapter();
    const stop = mountWidgets(root, { load: (src) => files[src] ?? null, theme: () => THEME });
    const [box, missing] = [...root.querySelectorAll<HTMLElement>('.widget-frame')];
    expect(box.style.height).toBe('420px');
    expect(root.querySelector('iframe')).toBeNull();
    expect(missing.textContent).toContain('missing from the book: widgets/gone.html');
    expect(missing.style.height).toBe('360px');

    box.querySelector('button')!.click();
    const frame = root.querySelector('iframe')!;
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts'); // never allow-same-origin
    expect(frame.title).toBe('Heat creating pairs');
    expect(frame.srcdoc).toContain('draw()');
    expect(frame.srcdoc).toContain('Content-Security-Policy');
    stop();
    root.remove();
  });

  it('takes heights only from its own figures', () => {
    const root = chapter();
    const stop = mountWidgets(root, { load: (src) => files[src] ?? null, theme: () => THEME });
    root.querySelector<HTMLButtonElement>('.widget-start')!.click();
    const frame = root.querySelector('iframe')!;
    const box = frame.parentElement!;
    window.dispatchEvent(new MessageEvent('message', { data: { pico: 'height', height: 300 }, source: window }));
    expect(box.style.height).toBe('420px'); // not from this figure
    window.dispatchEvent(new MessageEvent('message', { data: { pico: 'height', height: 300 }, source: frame.contentWindow }));
    expect(box.style.height).toBe('300px');
    stop();
    window.dispatchEvent(new MessageEvent('message', { data: { pico: 'height', height: 200 }, source: frame.contentWindow }));
    expect(box.style.height).toBe('300px'); // stopped listening
    root.remove();
  });

  it('sends a new theme to the running figures', () => {
    const root = chapter();
    const stop = mountWidgets(root, { load: (src) => files[src] ?? null, theme: () => THEME });
    root.querySelector<HTMLButtonElement>('.widget-start')!.click();
    const frame = root.querySelector('iframe')!;
    const post = vi.spyOn(frame.contentWindow!, 'postMessage');
    sendTheme(root, { ...THEME, dark: false });
    expect(post).toHaveBeenCalledWith({ pico: 'theme', theme: { ...THEME, dark: false } }, '*');
    stop();
    root.remove();
  });
});
