import { auth } from './firebase';

/**
 * Sends an authenticated JSON request with the current Firebase ID token,
 * offline detection, and a clean timeout so failed requests fail fast.
 */
export async function authedFetch(
  url: string,
  options: RequestInit & { timeoutMs?: number } = {},
): Promise<Response> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('You appear to be offline. Please check your internet connection and try again.');
  }

  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in to continue.');
  }

  const token = await currentUser.getIdToken();
  const { timeoutMs = 45_000, headers, ...rest } = options;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, {
      ...rest,
      signal: rest.signal ?? controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(headers || {}),
        Authorization: `Bearer ${token}`,
      },
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('The request timed out. Please try again.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Sends a sanitized client runtime error to the server log endpoint without
 * ever throwing or blocking the UI.
 */
export function reportClientError(payload: {
  source: 'error-boundary' | 'window-error' | 'unhandled-rejection';
  message: string;
  route?: string;
}): void {
  try {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const body = JSON.stringify({
      source: payload.source,
      message: payload.message.slice(0, 500),
      route: (payload.route || (typeof window !== 'undefined' ? window.location.pathname : '/')).slice(0, 160),
    });
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      navigator.sendBeacon('/api/client-error', new Blob([body], { type: 'application/json' }));
      return;
    }
    void fetch('/api/client-error', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {
      // swallow monitoring failures
    });
  } catch {
    // swallow monitoring failures
  }
}
