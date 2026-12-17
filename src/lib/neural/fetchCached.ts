// Download de recursos dos modelos (Hugging Face, revisão fixa) com progresso e Cache Storage, para não baixar de
// novo nas próximas visitas. Usado pelos workers do Kokoro e do Pocket TTS.
//
// Integridade (Etapa 4): além da revisão fixa (commit), cada arquivo externo tem o SHA-256 esperado (o OID LFS
// publicado pelo Hugging Face). O arquivo baixado só é usado e guardado se o hash conferir. A entrada do cache
// leva o hash verificado num cabeçalho; entradas antigas, sem ele, são verificadas uma vez.
import { sha256Hex } from '../storage/hash';

const HASH_HEADER = 'x-content-sha256';

export class IntegrityError extends Error {
  constructor(file: string) {
    super(`O arquivo ${file} baixado não confere com o esperado (integridade). Tente novamente mais tarde.`);
    this.name = 'IntegrityError';
  }
}

const fileName = (url: string) => url.split('/').pop() ?? url;

/** Baixa um arquivo com progresso, usando a Cache Storage para não baixar de novo. */
export async function fetchCached(
  cacheName: string,
  url: string,
  onProgress: (loaded: number, total: number) => void,
  expectedSha256?: string,
): Promise<{ data: ArrayBuffer; fromCache: boolean }> {
  let cache: Cache | null = null;
  try {
    cache = await caches.open(cacheName);
    const hit = await cache.match(url);
    if (hit) {
      const data = await hit.arrayBuffer();
      const verified = !expectedSha256 || hit.headers.get(HASH_HEADER) === expectedSha256;
      if (verified || (await sha256Hex(data)) === expectedSha256) {
        if (!verified) await store(cache, url, data, expectedSha256); // marca como verificado
        onProgress(data.byteLength, data.byteLength);
        return { data, fromCache: true };
      }
      await cache.delete(url); // cache adulterado ou corrompido: baixa de novo
    }
  } catch {
    // Cache Storage indisponível (ex.: navegação privada): segue sem cache
  }

  const response = await fetch(url, { mode: 'cors', credentials: 'omit' });
  if (!response.ok) throw new Error(`Falha ao baixar ${fileName(url)} (HTTP ${response.status})`);
  const total = Number(response.headers.get('content-length')) || 0;
  const reader = response.body?.getReader();
  let data: ArrayBuffer;
  if (!reader) {
    data = await response.arrayBuffer();
  } else {
    const parts: Uint8Array[] = [];
    let loaded = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      loaded += value.byteLength;
      onProgress(loaded, total);
    }
    const out = new Uint8Array(loaded);
    let offset = 0;
    for (const p of parts) {
      out.set(p, offset);
      offset += p.byteLength;
    }
    data = out.buffer;
  }
  if (expectedSha256 && (await sha256Hex(data)) !== expectedSha256) throw new IntegrityError(fileName(url));
  if (cache) await store(cache, url, data, expectedSha256);
  return { data, fromCache: false };
}

async function store(cache: Cache, url: string, data: ArrayBuffer, sha256?: string) {
  try {
    const headers: Record<string, string> = { 'content-type': 'application/octet-stream' };
    if (sha256) headers[HASH_HEADER] = sha256;
    await cache.put(url, new Response(data, { headers }));
  } catch {
    // Cota excedida: funciona, mas baixará de novo na próxima visita.
  }
}
