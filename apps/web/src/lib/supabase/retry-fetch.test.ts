import { describe, expect, it, vi } from 'vitest';
import { retryingFetch } from './retry-fetch';

const res = (status: number) => new Response(JSON.stringify({ message: status === 502 ? 'An invalid response was received from the upstream server' : 'ok' }), { status });

/** A fake fetch that answers with each status (or throws) in turn. */
function fake(...answers: (number | Error)[]) {
  return vi.fn<typeof fetch>(() => {
    const a = answers.shift();
    if (a === undefined) return Promise.reject(new Error('no more answers'));
    if (a instanceof Error) return Promise.reject(a);
    return Promise.resolve(res(a));
  });
}

const url = 'http://127.0.0.1:54321/rest/v1/group_chats?select=id';

describe('retryingFetch', () => {
  it('sends a read again once after a 502, 503 or 504, and returns the second answer', async () => {
    for (const status of [502, 503, 504]) {
      const f = fake(status, 200);
      const r = await retryingFetch(f, 0)(url, { method: 'GET' });
      expect(r.status).toBe(200);
      expect(f).toHaveBeenCalledTimes(2);
    }
    const head = fake(502, 200);
    expect((await retryingFetch(head, 0)(url, { method: 'HEAD' })).status).toBe(200);
    // No method given means GET.
    const plain = fake(502, 200);
    expect((await retryingFetch(plain, 0)(url)).status).toBe(200);
  });

  it('retries only once: a second gateway error is returned as it is', async () => {
    const f = fake(502, 502, 200);
    expect((await retryingFetch(f, 0)(url, { method: 'GET' })).status).toBe(502);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('sends a read again once after a dropped connection', async () => {
    const f = fake(new TypeError('fetch failed'), 200);
    expect((await retryingFetch(f, 0)(url, { method: 'GET' })).status).toBe(200);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('never retries a write, which may already have been applied', async () => {
    for (const method of ['POST', 'PATCH', 'PUT', 'DELETE', 'post']) {
      const f = fake(502, 200);
      expect((await retryingFetch(f, 0)(url, { method })).status).toBe(502);
      expect(f).toHaveBeenCalledTimes(1);
    }
    const thrown = fake(new TypeError('fetch failed'), 200);
    await expect(retryingFetch(thrown, 0)(url, { method: 'POST' })).rejects.toThrow('fetch failed');
    expect(thrown).toHaveBeenCalledTimes(1);
  });

  it('does not retry other answers (success, 4xx, 500)', async () => {
    for (const status of [200, 400, 401, 404, 500]) {
      const f = fake(status, 200);
      expect((await retryingFetch(f, 0)(url, { method: 'GET' })).status).toBe(status);
      expect(f).toHaveBeenCalledTimes(1);
    }
  });

  it('does not retry an aborted read', async () => {
    const ac = new AbortController();
    ac.abort();
    const abortErr = Object.assign(new Error('aborted'), { name: 'AbortError' });
    const f = fake(abortErr, 200);
    await expect(retryingFetch(f, 0)(url, { method: 'GET', signal: ac.signal })).rejects.toThrow('aborted');
    expect(f).toHaveBeenCalledTimes(1);
    const g = fake(502, 200);
    expect((await retryingFetch(g, 0)(url, { method: 'GET', signal: ac.signal })).status).toBe(502);
    expect(g).toHaveBeenCalledTimes(1);
  });

  it('marks the second try (X-Retry-Count: 1) and keeps the first try\'s headers, so a memoized fetch cannot return the cached 502', async () => {
    const f = fake(502, 200);
    await retryingFetch(f, 0)(url, { method: 'GET', headers: { apikey: 'k', Authorization: 'Bearer t' } });
    const first = new Headers(f.mock.calls[0]![1]?.headers);
    const second = new Headers(f.mock.calls[1]![1]?.headers);
    expect(first.has('X-Retry-Count')).toBe(false);
    expect(second.get('X-Retry-Count')).toBe('1');
    expect(second.get('apikey')).toBe('k');
    expect(second.get('Authorization')).toBe('Bearer t');
    expect(f.mock.calls[1]![1]?.method).toBe('GET');
    // A Request's own headers are kept too.
    const g = fake(502, 200);
    await retryingFetch(g, 0)(new Request(url, { headers: { apikey: 'r' } }));
    const retried = new Headers(g.mock.calls[1]![1]?.headers);
    expect(retried.get('apikey')).toBe('r');
    expect(retried.get('X-Retry-Count')).toBe('1');
  });

  it('cancels the failed answer\'s body before trying again', async () => {
    const cancel = vi.fn(() => Promise.resolve());
    const failed = new Response('bad gateway', { status: 502 });
    Object.defineProperty(failed, 'body', { value: { cancel } });
    const f = vi.fn<typeof fetch>().mockResolvedValueOnce(failed).mockResolvedValueOnce(res(200));
    expect((await retryingFetch(f, 0)(url)).status).toBe(200);
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('after a 502 or 504 the repeat is the last send: a repeat that gets a 503, a 520 or no answer hands back the first answer, whole', async () => {
    for (const first of [502, 504]) {
      for (const second of [503, 520, new TypeError('fetch failed')]) {
        const f = fake(first, second, 200);
        const r = await retryingFetch(f, 0)(url, { method: 'GET' });
        expect(r.status).toBe(first);
        expect(await r.json()).toEqual({ message: first === 502 ? 'An invalid response was received from the upstream server' : 'ok' });
        expect(f).toHaveBeenCalledTimes(2);
        // The same in the browser, where the library would otherwise start its own round on top.
        const g = fake(first, second, 200);
        expect((await retryingFetch(g, 0, { leaveToLibrary: true })(url, { method: 'GET' })).status).toBe(first);
        expect(g).toHaveBeenCalledTimes(2);
      }
    }
    // Any other second answer is the answer.
    for (const second of [200, 401, 404, 500, 502, 504]) {
      const f = fake(502, second);
      expect((await retryingFetch(f, 0)(url)).status).toBe(second);
    }
    // After a 503 or no answer first (the server's own repeat), the second answer stands as it is.
    expect((await retryingFetch(fake(503, 503), 0)(url)).status).toBe(503);
    await expect(retryingFetch(fake(new TypeError('fetch failed'), new TypeError('again')), 0)(url)).rejects.toThrow('again');
  });

  it('an abort during the repeat stays an abort', async () => {
    const abortErr = Object.assign(new Error('aborted'), { name: 'AbortError' });
    for (const opts of [{}, { leaveToLibrary: true }]) {
      const f = fake(502, abortErr);
      await expect(retryingFetch(f, 0, opts)(url)).rejects.toThrow('aborted');
      const ac = new AbortController();
      const g = vi.fn<typeof fetch>()
        .mockResolvedValueOnce(res(502))
        .mockImplementationOnce(() => { ac.abort(); return Promise.reject(new TypeError('fetch failed')); });
      await expect(retryingFetch(g, 0, opts)(url, { signal: ac.signal })).rejects.toThrow('fetch failed');
    }
  });

  it('never repeats a request the library is already repeating (it carries X-Retry-Count)', async () => {
    for (const opts of [{}, { leaveToLibrary: true }]) {
      for (const answer of [502, 503, 504]) {
        const f = fake(answer, 200);
        expect((await retryingFetch(f, 0, opts)(url, { method: 'GET', headers: { 'X-Retry-Count': '2' } })).status).toBe(answer);
        expect(f).toHaveBeenCalledTimes(1);
        const g = fake(answer, 200);
        expect((await retryingFetch(g, 0, opts)(new Request(url, { headers: { 'x-retry-count': '1' } }))).status).toBe(answer);
        expect(g).toHaveBeenCalledTimes(1);
      }
      const dropped = fake(new TypeError('fetch failed'), 200);
      await expect(retryingFetch(dropped, 0, opts)(url, { headers: { 'X-Retry-Count': '1' } })).rejects.toThrow('fetch failed');
      expect(dropped).toHaveBeenCalledTimes(1);
    }
    // Still marked no-store: it is a database read.
    const f = fake(200);
    await retryingFetch(f, 0)(url, { headers: { 'X-Retry-Count': '1' }, cache: 'force-cache' });
    expect(f.mock.calls[0]![1]?.cache).toBe('no-store');
  });

  it('reads the method from a Request', async () => {
    const f = fake(502, 200);
    expect((await retryingFetch(f, 0)(new Request(url, { method: 'POST', body: '{}' }))).status).toBe(502);
    expect(f).toHaveBeenCalledTimes(1);
    const g = fake(502, 200);
    expect((await retryingFetch(g, 0)(new Request(url))).status).toBe(200);
  });

  it('marks a database read no-store on both tries, so no cache can hand one person another person\'s answer', async () => {
    const f = fake(502, 200);
    await retryingFetch(f, 0)('https://x.supabase.co/rest/v1/rpc/coach_home_overview?p_workspace=1', { method: 'GET', cache: 'force-cache' });
    expect(f.mock.calls.map((c) => c[1]?.cache)).toEqual(['no-store', 'no-store']);
    const asked = fake(200);
    await retryingFetch(asked, 0)(new Request(url));
    expect(asked.mock.calls[0]![1]?.cache).toBe('no-store');
    // Pictures may be kept by the browser as before.
    const picture = fake(200);
    await retryingFetch(picture, 0)('https://x.supabase.co/storage/v1/object/sign/a.jpg?token=t');
    expect(picture.mock.calls[0]![1]?.cache).toBeUndefined();
  });
});
