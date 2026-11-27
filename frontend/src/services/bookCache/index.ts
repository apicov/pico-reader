/**
 * Books (and their covers) kept on the device for offline reading.
 *
 * One interface, two stores: on Android the files go to the app's data folder (downloaded natively, so a
 * 50 MB PDF never passes through the WebView as base64); on the web they are blobs in IndexedDB. A small
 * index (Preferences) records what is on the device and its sha256, so a book replaced on the server is
 * downloaded again.
 */
import { Capacitor } from '@capacitor/core';
import { api } from '@/services/api';
import { getPref, setPref } from '@/services/prefs';
import type { Book, BookFormat, FileRef } from '@/services/types';
import { createSignal } from '@/utils/signal';
import { copyToCache, nativeStore } from './native';
import { webStore } from './web';

export type FileKind = BookFormat | 'cover' | 'search';

export interface CachedFile {
  bookId: string;
  kind: FileKind;
  sha256: string;
  size: number;
  savedAt: number;
}

export interface FileStore {
  /** Download `url` into the store; `onProgress` gets 0..1 */
  save(name: string, url: string, size: number, onProgress?: (fraction: number) => void): Promise<void>;
  /** A URL the WebView can load (object URL on the web, local file URL on Android) */
  url(name: string): Promise<string>;
  blob(name: string): Promise<Blob>;
  remove(name: string): Promise<void>;
}

const INDEX_KEY = 'book_cache_index';
/** Also used for dictionary images (res zips) */
export const store: FileStore = Capacitor.isNativePlatform() ? nativeStore : webStore;

let index: Record<string, CachedFile> | null = null;
const changes = createSignal();

const fileName = (bookId: string, kind: FileKind) => `${bookId}/${kind}`;

async function loadIndex(): Promise<Record<string, CachedFile>> {
  if (!index) index = (await getPref<Record<string, CachedFile>>(INDEX_KEY)) ?? {};
  return index;
}

async function saveIndex(): Promise<void> {
  await setPref(INDEX_KEY, index);
  changes.emit();
}

/** Re-render on cache changes (downloads, removals) */
export const subscribeCache = changes.subscribe;

export async function cachedFiles(): Promise<CachedFile[]> {
  return Object.values(await loadIndex());
}

/** Is this exact version of the file on the device? */
export async function isCached(bookId: string, kind: FileKind, file: FileRef): Promise<boolean> {
  return (await loadIndex())[fileName(bookId, kind)]?.sha256 === file.sha256;
}

// Downloads under way, by file name: asking for a file that's already coming waits for that download (two at
// once would write the same .part file, and the second rename would find it gone)
const inFlight = new Map<string, Promise<void>>();

function saveOnce(name: string, url: () => Promise<string>, size: number, onProgress?: (fraction: number) => void,
                  done?: () => Promise<void>): Promise<void> {
  let running = inFlight.get(name);
  if (!running) {
    running = (async () => {
      await store.save(name, await url(), size, onProgress);
      await done?.();
    })().finally(() => inFlight.delete(name));
    inFlight.set(name, running);
  }
  return running;
}

/** Make sure the current version of a book's file is on the device. */
export async function ensureFile(book: Book, kind: Exclude<FileKind, 'cover' | 'search'>,
                                 onProgress?: (fraction: number) => void): Promise<void> {
  const file = book.formats[kind];
  if (!file) throw new Error(`This book has no ${kind}`);
  if (await isCached(book.id, kind, file)) return;
  await saveOnce(fileName(book.id, kind), () => downloadLink(book.id, kind), file.size, onProgress,
    () => record(book.id, kind, file));
}

async function downloadLink(bookId: string, kind: FileKind): Promise<string> {
  return (await api<{ url: string }>(`/api/books/${encodeURIComponent(bookId)}/download?kind=${kind}`)).url;
}

/** Keep a book's offline search file (passages + vectors) on the device, when the server made one. */
export async function ensureSearchFile(book: Book): Promise<boolean> {
  if (!book.search) return false;
  if (await isCached(book.id, 'search', book.search)) return true;
  const search = book.search;
  await saveOnce(fileName(book.id, 'search'), () => downloadLink(book.id, 'search'), search.size, undefined,
    () => record(book.id, 'search', search));
  return true;
}

/** Keep a book's cover for offline use (links come with the library). */
export async function ensureCover(book: Book): Promise<void> {
  if (!book.cover?.url || (await isCached(book.id, 'cover', book.cover))) return;
  const cover = book.cover;
  await saveOnce(fileName(book.id, 'cover'), async () => cover.url!, cover.size, undefined,
    () => record(book.id, 'cover', cover));
}

async function record(bookId: string, kind: FileKind, file: FileRef): Promise<void> {
  const idx = await loadIndex();
  idx[fileName(bookId, kind)] = { bookId, kind, sha256: file.sha256, size: file.size, savedAt: Date.now() };
  await saveIndex();
}

export async function fileUrl(bookId: string, kind: FileKind): Promise<string> {
  return store.url(fileName(bookId, kind));
}

export async function fileBlob(bookId: string, kind: FileKind): Promise<Blob> {
  return store.blob(fileName(bookId, kind));
}

/** Android: a copy of a book's file in the cache folder, for the share sheet; its uri */
export async function shareableCopy(bookId: string, kind: FileKind, filename: string): Promise<string> {
  return copyToCache(fileName(bookId, kind), filename);
}

/** Remove a book's files from the device (the cover stays: the library keeps showing it). */
export async function removeBook(bookId: string): Promise<void> {
  const idx = await loadIndex();
  for (const [name, f] of Object.entries(idx)) {
    if (f.bookId === bookId && f.kind !== 'cover') {
      await store.remove(name);
      delete idx[name];
    }
  }
  await saveIndex();
}
