import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Box, Button, Stack } from '@mui/material';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import './reflow.css';
import { resolvePath, type ReflowBundle } from './bundle';
import { watchSelection, type TextSelection } from '../selection';
import { markHighlights } from '../highlightText';
import { tappedImage } from '../images';
import { LinkBackButton } from '../LinkBackButton';
import { openExternal } from '../links';
import { chapterPlace, fractionDown, progressAt } from '../locations';
import type { ChapterHighlight } from '../highlightText';
import type { ViewedImage } from '@/components/ImageViewer';
import { useThrottledScroll } from '../useThrottledScroll';
import { markSeenWords } from '../seenWords';
import { scopeCss } from './scopeCss';
import { mountWidgets, readTheme, sendTheme } from './widgets';

const REPORT_EVERY_MS = 500;

export interface ReflowTarget {
  chapter: number;
  fraction?: number; // 0..1 down the chapter
  anchor?: string; // element id
}

interface Props {
  bundle: ReflowBundle;
  target: ReflowTarget;
  onNavigate: (target: ReflowTarget) => void;
  /** Called while reading: chapter, fraction down the chapter */
  onScroll: (chapter: number, fraction: number) => void;
  onSelection: (selection: TextSelection | null) => void;
  onImage?: (image: ViewedImage) => void;
  /** Highlights of this chapter */
  highlights: ChapterHighlight[];
  seenWords: Set<string> | null;
  style: React.CSSProperties; // CSS variables from the reading settings
  justify: boolean;
  dark: boolean;
}

function renderMath(root: HTMLElement) {
  root.querySelectorAll<HTMLElement>('span.math').forEach((el) => {
    // pandoc's other math methods wrap the TeX in \( \) or \[ \]
    const tex = (el.textContent ?? '').trim().replace(/^\\[([]/, '').replace(/\\[)\]]$/, '');
    try {
      katex.render(tex, el, { displayMode: el.classList.contains('display'), throwOnError: false, output: 'html' });
    } catch {
      // leave the TeX as text
    }
  });
}

let opened = 0;

/** The book's own CSS (book.json "styles"), applied to the chapter's text while the book is open; `scope` is this
 *  book's class, so books open at the same time (workspaces) don't take each other's styles. */
function useBookStyles(bundle: ReflowBundle, dark: boolean, scope: string) {
  useEffect(() => {
    const names = (bundle.meta.styles ?? []).filter((n) => n !== 'book-dark.css' || dark);
    const els = names.map((n) => {
      const el = document.createElement('style');
      el.textContent = scopeCss(bundle.text(n) ?? '', `.${scope}`);
      document.head.appendChild(el);
      return el;
    });
    return () => els.forEach((el) => el.remove());
  }, [bundle, dark, scope]);
}

export function ReflowReader({ bundle, target, onNavigate, onScroll, onSelection, onImage, highlights, seenWords, style, justify, dark }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const chapters = bundle.meta.chapters;
  const html = useMemo(() => bundle.chapterHtml(target.chapter), [bundle, target.chapter]);
  const [scope] = useState(() => `reflow-book-${++opened}`);
  useBookStyles(bundle, dark, scope);
  // after following a link: where it was, to go back (gone on any other move)
  const [back, setBack] = useState<ReflowTarget | null>(null);
  const byLink = useRef(false);
  useEffect(() => {
    if (byLink.current) byLink.current = false;
    else setBack(null);
  }, [target]);
  const follow = (to: ReflowTarget) => {
    const scroller = scrollRef.current;
    const max = scroller ? scroller.scrollHeight - scroller.clientHeight : 0;
    setBack({ chapter: target.chapter, fraction: scroller && max > 0 ? scroller.scrollTop / max : 0 });
    byLink.current = true;
    onNavigate(to);
  };

  // Put the chapter in and typeset its math (once per chapter: images and math aren't redone for a new highlight);
  // interactive figures get their Start boxes (widgets.ts)
  const darkRef = useRef(dark);
  darkRef.current = dark;
  useLayoutEffect(() => {
    const content = contentRef.current;
    if (!content) return undefined;
    content.innerHTML = html;
    renderMath(content);
    content.querySelectorAll<HTMLAnchorElement>('a[href^="file:"]').forEach((a) => a.classList.add('disabled-link'));
    const file = chapters[target.chapter].file;
    return mountWidgets(content, {
      load: (src) => bundle.text(resolvePath(file, src)),
      theme: () => readTheme(content, darkRef.current),
    });
  }, [html]);  // eslint-disable-line react-hooks/exhaustive-deps

  // A new reading theme reaches the running figures
  useEffect(() => {
    const content = contentRef.current;
    if (content) sendTheme(content, readTheme(content, dark));
  }, [dark, style]);

  // Mark the highlights and the looked-up words, again when they change (the list is rebuilt on every sync:
  // only a real change counts)
  const highlightsKey = JSON.stringify(highlights);
  useLayoutEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    content.querySelectorAll('mark.hl, span.seen').forEach((el) => el.replaceWith(...el.childNodes));
    content.normalize();
    markHighlights(content, highlights);
    if (seenWords) markSeenWords(content, seenWords);
  }, [html, highlightsKey, seenWords]);  // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const go = () => {
      if (target.anchor) {
        const el = contentRef.current?.querySelector(`[id="${CSS.escape(target.anchor)}"]`);
        if (el) { el.scrollIntoView({ block: 'start' }); return; }
      }
      scroller.scrollTop = (target.fraction ?? 0) * Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    };
    go();
    // images load lazily and change the height: settle the fraction once more
    const t = setTimeout(go, 300);
    return () => clearTimeout(t);
  }, [html, target]);

  // Report the reading place
  useThrottledScroll(scrollRef, REPORT_EVERY_MS, (scroller) => {
    const max = scroller.scrollHeight - scroller.clientHeight;
    onScroll(target.chapter, max > 0 ? scroller.scrollTop / max : 0);
  });

  // The selection, with where it is in the chapter (for highlights)
  useEffect(() => watchSelection(document, (sel) => {
    const content = contentRef.current;
    const range = document.getSelection()?.rangeCount ? document.getSelection()!.getRangeAt(0) : null;
    if (sel && content && range) {
      const place = { index: target.chapter, fraction: fractionDown(range, content.getBoundingClientRect()) };
      sel.anchor = { location: chapterPlace.format(place), progress: progressAt(place, chapters.length) };
    }
    onSelection(sel);
  }, () => contentRef.current), [onSelection, target.chapter, chapters.length]);

  // Pictures open large; links: same-chapter anchors, other chapters, the web
  const onClick = (e: React.MouseEvent) => {
    const image = tappedImage(e.target);
    if (image && onImage && !window.getSelection()?.toString()) {
      e.preventDefault();
      onImage(image);
      return;
    }
    const a = (e.target as HTMLElement).closest('a');
    if (!a) return;
    const href = a.getAttribute('href') ?? '';
    e.preventDefault();
    if (openExternal(href) || href.startsWith('file:') || !href) return;
    const [path, anchor] = href.split('#');
    if (!path) {
      follow({ chapter: target.chapter, anchor });
      return;
    }
    const index = bundle.chapterIndex(resolvePath(chapters[target.chapter].file, path));
    if (index >= 0) follow({ chapter: index, anchor });
  };

  return (
    <div ref={scrollRef} className="reflow-scroll" style={style}>
      <div ref={contentRef} className={`reflow ${scope}${justify ? ' justify' : ''}`} lang={bundle.meta.language} onClick={onClick} />
      <Stack direction="row" spacing={2} sx={{ justifyContent: 'space-between', maxWidth: 'var(--r-measure)', mx: 'auto',
        px: 'var(--r-margin)', pb: 6 }}>
        <Box>
          {target.chapter > 0 && (
            <Button onClick={() => onNavigate({ chapter: target.chapter - 1, fraction: 0 })}>← {chapters[target.chapter - 1].title}</Button>
          )}
        </Box>
        <Box>
          {target.chapter < chapters.length - 1 && (
            <Button onClick={() => onNavigate({ chapter: target.chapter + 1, fraction: 0 })}>{chapters[target.chapter + 1].title} →</Button>
          )}
        </Box>
      </Stack>
      {back && <LinkBackButton onClick={() => onNavigate(back)} sx={{ position: 'sticky', display: 'flex', mx: 'auto', mb: 2 }} />}
    </div>
  );
}
