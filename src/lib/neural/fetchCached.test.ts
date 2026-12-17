import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KOKORO_PRESETS, KOKORO_PT_VOICES, KOKORO_VOICE_SHA256 } from '../kokoro/config';
import { POCKET_FILES, POCKET_VOICES } from '../pocket/config';
import { fetchCached, IntegrityError } from './fetchCached';

const bytes = new TextEncoder().encode('pesos do modelo').buffer as ArrayBuffer;
const sha = (b: ArrayBuffer) => createHash('sha256').update(new Uint8Array(b)).digest('hex');
const GOOD = sha(bytes);
const URL_ = 'https://huggingface.co/x/resolve/abc/model.onnx';

/** Cache Storage em memória (só o que fetchCached usa). */
function memoryCaches() {
  const store = new Map<string, Response>();
  const cache = {
    match: async (u: string) => store.get(u)?.clone(),
    put: async (u: string, r: Response) => void store.set(u, r),
    delete: async (u: string) => store.delete(u),
  };
  vi.stubGlobal('caches', { open: async () => cache });
  return store;
}

afterEach(() => vi.unstubAllGlobals());

describe('integridade dos arquivos dos modelos', () => {
  it('hash correto: usa e guarda no cache com o hash verificado', async () => {
    const store = memoryCaches();
    const fetchMock = vi.fn(async () => new Response(bytes));
    vi.stubGlobal('fetch', fetchMock);
    const r = await fetchCached('c', URL_, () => {}, GOOD);
    expect(r.fromCache).toBe(false);
    expect(store.get(URL_)!.headers.get('x-content-sha256')).toBe(GOOD);
    const again = await fetchCached('c', URL_, () => {}, GOOD);
    expect(again.fromCache).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('hash errado (arquivo trocado ou corrompido): erro e nada guardado', async () => {
    const store = memoryCaches();
    vi.stubGlobal('fetch', async () => new Response(new TextEncoder().encode('outro conteúdo')));
    await expect(fetchCached('c', URL_, () => {}, GOOD)).rejects.toBeInstanceOf(IntegrityError);
    expect(store.size).toBe(0);
  });

  it('cache adulterado: descartado e baixado de novo', async () => {
    const store = memoryCaches();
    store.set(URL_, new Response(new TextEncoder().encode('adulterado'), { headers: { 'x-content-sha256': 'zzz' } }));
    const fetchMock = vi.fn(async () => new Response(bytes));
    vi.stubGlobal('fetch', fetchMock);
    const r = await fetchCached('c', URL_, () => {}, GOOD);
    expect(r.fromCache).toBe(false);
    expect(sha(r.data)).toBe(GOOD);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('cache de versões anteriores (sem hash): verificado uma vez e marcado', async () => {
    const store = memoryCaches();
    store.set(URL_, new Response(bytes));
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const r = await fetchCached('c', URL_, () => {}, GOOD);
    expect(r.fromCache).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(store.get(URL_)!.headers.get('x-content-sha256')).toBe(GOOD);
  });

  it('sem Cache Storage: baixa e verifica mesmo assim', async () => {
    vi.stubGlobal('caches', undefined);
    vi.stubGlobal('fetch', async () => new Response(bytes));
    await expect(fetchCached('c', URL_, () => {}, GOOD)).resolves.toMatchObject({ fromCache: false });
  });

  it('todo arquivo externo dos dois modelos tem SHA-256 declarado', () => {
    const hex = /^[0-9a-f]{64}$/;
    for (const p of KOKORO_PRESETS) expect(p.sha256).toMatch(hex);
    for (const v of KOKORO_PT_VOICES) expect(KOKORO_VOICE_SHA256[v.id]).toMatch(hex);
    for (const f of Object.values(POCKET_FILES)) expect(f.sha256).toMatch(hex);
    for (const v of POCKET_VOICES) expect(v.sha256).toMatch(hex);
  });
});
