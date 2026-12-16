import { describe, expect, it } from 'vitest';
import { encodeWav, wavBlob } from './wav';

describe('encodeWav', () => {
  it('gera cabeçalho WAV PCM 16 bits mono e amostras com saturação', () => {
    const buf = encodeWav(new Float32Array([0, 1, -1, 2, -2, 0.5]), 24000);
    const v = new DataView(buf);
    const str = (o: number) => String.fromCharCode(...new Uint8Array(buf, o, 4));
    expect(buf.byteLength).toBe(44 + 6 * 2);
    expect([str(0), str(8), str(12), str(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data']);
    expect(v.getUint32(4, true)).toBe(36 + 12);
    expect(v.getUint16(20, true)).toBe(1); // PCM
    expect(v.getUint16(22, true)).toBe(1); // mono
    expect(v.getUint32(24, true)).toBe(24000);
    expect(v.getUint32(28, true)).toBe(48000);
    expect(v.getUint16(34, true)).toBe(16);
    expect(v.getUint32(40, true)).toBe(12);
    const samples = Array.from({ length: 6 }, (_, i) => v.getInt16(44 + i * 2, true));
    expect(samples).toEqual([0, 32767, -32768, 32767, -32768, 16383]);
  });

  it('cria Blob audio/wav', () => {
    const blob = wavBlob(new Float32Array(24000), 24000);
    expect(blob.type).toBe('audio/wav');
    expect(blob.size).toBe(44 + 48000);
  });
});
