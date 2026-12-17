import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sha256Hex, sha256HexSync } from './hash';

const nodeSha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const bytes = (n: number, seed = 7) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed * 17) & 0xff);

describe('SHA-256 do arquivo (identificação do livro)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('vetores conhecidos (FIPS 180-4)', () => {
    expect(sha256HexSync(new Uint8Array())).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256HexSync(new TextEncoder().encode('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('implementação própria = node:crypto em tamanhos de borda de bloco e arquivos maiores', () => {
    for (const n of [1, 55, 56, 63, 64, 65, 119, 120, 128, 1000, 100_003]) {
      expect(sha256HexSync(bytes(n)), `n=${n}`).toBe(nodeSha(bytes(n)));
    }
    // Subarray com deslocamento (view sobre um buffer maior).
    const big = bytes(500);
    expect(sha256HexSync(big.subarray(13, 300))).toBe(nodeSha(big.subarray(13, 300)));
  });

  it('crypto.subtle e o fallback dão o mesmo id; o original não é alterado', async () => {
    const data = bytes(4096);
    const copy = data.slice();
    const viaSubtle = await sha256Hex(data.buffer);
    vi.stubGlobal('crypto', {}); // contexto inseguro (http://IP): sem subtle
    const viaFallback = await sha256Hex(data.buffer);
    expect(viaSubtle).toBe(nodeSha(data));
    expect(viaFallback).toBe(viaSubtle);
    expect(data).toEqual(copy);
  });

  it('arquivos diferentes → ids diferentes', async () => {
    const a = bytes(2000, 1);
    const b = a.slice();
    b[1999] = b[1999]! ^ 1;
    expect(await sha256Hex(a)).not.toBe(await sha256Hex(b));
  });
});
