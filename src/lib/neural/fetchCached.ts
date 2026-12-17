// Download de recursos dos modelos (Hugging Face, revisão fixa) com progresso e Cache Storage, para não baixar de
// novo nas próximas visitas. Usado pelos workers do Kokoro e do Pocket TTS.

/** Baixa um arquivo com progresso, usando a Cache Storage para não baixar de novo. */
export async function fetchCached(
  cacheName: string,
  url: string,
  onProgress: (loaded: number, total: number) => void,
): Promise<{ data: ArrayBuffer; fromCache: boolean }> {
  let cache: Cache | null = null;
  try {
    cache = await caches.open(cacheName);
    const hit = await cache.match(url);
    if (hit) {
      const data = await hit.arrayBuffer();
      onProgress(data.byteLength, data.byteLength);
      return { data, fromCache: true };
    }
  } catch {
    // Cache Storage indisponível (ex.: navegação privada): segue sem cache
  }

  const response = await fetch(url, { mode: 'cors', credentials: 'omit' });
  if (!response.ok) throw new Error(`Falha ao baixar ${url.split('/').pop()} (HTTP ${response.status})`);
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
  if (cache) {
    try {
      await cache.put(url, new Response(data, { headers: { 'content-type': 'application/octet-stream' } }));
    } catch {
      // Cota excedida: funciona, mas baixará de novo na próxima visita.
    }
  }
  return { data, fromCache: false };
}
