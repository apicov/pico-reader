/**
 * The web app's updates: the banner shows only once a new version waits, Reload switches to it, and a file that
 * fails to load after a deploy reloads the page once (not in a loop)
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { UpdateBanner } from './UpdateBanner';
import { installAppUpdates, installChunkErrorReload } from '@/services/appUpdate';

type Options = { onNeedRefresh?: () => void; onRegisteredSW?: (url: string, registration: ServiceWorkerRegistration) => void };
const sw = vi.hoisted(() => ({
  options: null as null | Options,
  update: vi.fn(async () => {}),
  checkForUpdate: vi.fn(async () => {}),
  waiting: null as null | EventTarget & { state: string },
}));
vi.mock('virtual:pwa-register', () => ({
  registerSW: (options: Options) => {
    sw.options = options;
    options.onRegisteredSW?.('/sw.js', { update: sw.checkForUpdate, waiting: sw.waiting } as unknown as ServiceWorkerRegistration);
    return sw.update;
  },
}));

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
});

describe('UpdateBanner', () => {
  it('stays hidden until a new version is waiting, then Reload applies it', async () => {
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { serviceWorker: { controller: {} } }));
    render(<UpdateBanner />);
    installAppUpdates();
    await waitFor(() => expect(sw.options).not.toBeNull());
    expect(screen.queryByText('New version')).toBeNull();

    act(() => sw.options!.onNeedRefresh!());
    fireEvent.click(await screen.findByRole('button', { name: 'Reload' }));
    expect(sw.update).toHaveBeenCalledWith(true);
    vi.unstubAllGlobals();
  });

  it('Later hides it', async () => {
    render(<UpdateBanner />);
    installAppUpdates();
    await waitFor(() => expect(sw.options).not.toBeNull());
    act(() => sw.options!.onNeedRefresh!());
    fireEvent.click(await screen.findByRole('button', { name: 'Later' }));
    await waitFor(() => expect(screen.queryByText('New version')).toBeNull());
  });

  it('on a page the service worker does not control yet, Reload reloads once the new version is active', async () => {
    const waiting = Object.assign(new EventTarget(), { state: 'installed' });
    sw.waiting = waiting;
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { serviceWorker: { controller: null } }));
    const reload = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload });
    render(<UpdateBanner />);
    installAppUpdates();
    await waitFor(() => expect(sw.options).not.toBeNull());

    act(() => sw.options!.onNeedRefresh!());
    fireEvent.click(await screen.findByRole('button', { name: 'Reload' }));
    expect(reload).not.toHaveBeenCalled();

    waiting.state = 'activated';
    waiting.dispatchEvent(new Event('statechange'));
    expect(reload).toHaveBeenCalledTimes(1);
    sw.waiting = null;
    vi.unstubAllGlobals();
  });

  it('on such a page with the new version already active, Reload just reloads', async () => {
    sw.waiting = null;
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { serviceWorker: { controller: null } }));
    const reload = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload });
    render(<UpdateBanner />);
    installAppUpdates();
    await waitFor(() => expect(sw.options).not.toBeNull());
    act(() => sw.options!.onNeedRefresh!());
    sw.update.mockClear();

    fireEvent.click(await screen.findByRole('button', { name: 'Reload' }));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(sw.update).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('asks the server for a new version when the app returns to the foreground', async () => {
    sw.options = null;
    sw.checkForUpdate.mockClear();
    installAppUpdates();
    await waitFor(() => expect(sw.options).not.toBeNull());

    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(sw.checkForUpdate).not.toHaveBeenCalled();

    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(sw.checkForUpdate).toHaveBeenCalled();
  });
});

describe('installChunkErrorReload', () => {
  it('reloads once when a screen fails to load, not again right after', () => {
    const reload = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload });
    installChunkErrorReload();

    const first = new Event('vite:preloadError', { cancelable: true });
    window.dispatchEvent(first);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(first.defaultPrevented).toBe(true);

    const second = new Event('vite:preloadError', { cancelable: true });
    window.dispatchEvent(second);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(second.defaultPrevented).toBe(false);
  });
});
