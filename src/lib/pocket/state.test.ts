import { describe, expect, it } from 'vitest';
import { cacheCapacity, initialState, parseSafetensors, resizeCache, voiceFrames, voiceState, type StateEntry } from './state';

/** .safetensors mínimo montado no teste (cabeçalho JSON + dados). */
function safetensors(tensors: Record<string, { dtype: 'F32' | 'I64'; shape: number[]; data: Float32Array | BigInt64Array }>) {
  let offset = 0;
  const header: Record<string, unknown> = {};
  for (const [k, t] of Object.entries(tensors)) {
    header[k] = { dtype: t.dtype, shape: t.shape, data_offsets: [offset, offset + t.data.byteLength] };
    offset += t.data.byteLength;
  }
  const json = new TextEncoder().encode(JSON.stringify(header));
  const buf = new Uint8Array(8 + json.length + offset);
  new DataView(buf.buffer).setBigUint64(0, BigInt(json.length), true);
  buf.set(json, 8);
  let pos = 8 + json.length;
  for (const t of Object.values(tensors)) {
    buf.set(new Uint8Array(t.data.buffer), pos);
    pos += t.data.byteLength;
  }
  return buf.buffer;
}

const manifest: StateEntry[] = [
  { input_name: 'state_0', output_name: 'out_state_0', module: 'l0', key: 'cache', dtype: 'float32', fill: 'nan', shape: [2, 1, 10, 2, 2] },
  { input_name: 'state_1', output_name: 'out_state_1', module: 'l0', key: 'current_end', dtype: 'float32', fill: 'empty', shape: [0] },
  { input_name: 'state_2', output_name: 'out_state_2', module: 'l0', key: 'step', dtype: 'int64', fill: 'zeros', shape: [1] },
];

describe('estados do Pocket TTS', () => {
  const frames = 3;
  const cache = Float32Array.from({ length: 2 * frames * 4 }, (_, i) => i + 1);
  const voice = parseSafetensors(
    safetensors({
      'l0/cache': { dtype: 'F32', shape: [2, 1, frames, 2, 2], data: cache },
      'l0/offset': { dtype: 'I64', shape: [1], data: BigInt64Array.from([3n]) },
    }),
  );

  it('lê .safetensors e o tamanho do prompt de voz', () => {
    expect(voice['l0/cache']!.shape).toEqual([2, 1, 3, 2, 2]);
    expect(voiceFrames(manifest, voice)).toBe(3);
  });

  it('estado da voz: cache no início (resto vazio) e passo = offset', () => {
    const s = voiceState(manifest, voice);
    const c = s.state_0!.data as Float32Array;
    expect(s.state_0!.dims).toEqual([2, 1, 10, 2, 2]);
    expect([...c.subarray(0, 12)]).toEqual([...cache.subarray(0, 12)]); // K
    expect(Number.isNaN(c[12]!)).toBe(true);
    expect([...c.subarray(40, 52)]).toEqual([...cache.subarray(12, 24)]); // V começa na capacidade
    expect((s.state_2!.data as BigInt64Array)[0]).toBe(3n);
    expect(s.state_1!.dims).toEqual([0]);
  });

  it('capacidade menor (eixo dinâmico) e crescimento preservam o prefixo', () => {
    const small = voiceState(manifest, voice, 4);
    expect(small.state_0!.dims).toEqual([2, 1, 4, 2, 2]);
    const grown = resizeCache(small.state_0!.data as Float32Array, small.state_0!.dims, 8);
    const g = grown.data as Float32Array;
    expect([...g.subarray(0, 12)]).toEqual([...cache.subarray(0, 12)]);
    expect([...g.subarray(32, 44)]).toEqual([...cache.subarray(12, 24)]);
    expect(Number.isNaN(g[12]!)).toBe(true);
    expect(() => voiceState(manifest, voice, 2)).toThrow(/incompatível/);
  });

  it('capacidade arredondada a 64 e limitada ao máximo do grafo', () => {
    expect(cacheCapacity(1, 1000)).toBe(64);
    expect(cacheCapacity(190, 1000)).toBe(192);
    expect(cacheCapacity(999, 1000)).toBe(1000);
  });

  it('estado inicial segue o manifesto (vazio, zeros, uns)', () => {
    const s = initialState([
      ...manifest,
      { input_name: 'b', output_name: 'ob', module: 'm', key: 'first', dtype: 'bool', fill: 'ones', shape: [1] },
    ]);
    expect(Number.isNaN((s.state_0!.data as Float32Array)[0]!)).toBe(true);
    expect([...(s.b!.data as Uint8Array)]).toEqual([1]);
  });
});
