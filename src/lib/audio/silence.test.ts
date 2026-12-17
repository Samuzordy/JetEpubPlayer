import { describe, expect, it } from 'vitest';
import { pauseTargetsFor, trimSilence } from './silence';

const SR = 24000;
/** silêncio (ms) + tom (ms, amplitude) + silêncio (ms) */
function clip(leadMs: number, toneMs: number, trailMs: number, amp = 0.3): Float32Array {
  const n = (ms: number) => Math.round((SR * ms) / 1000);
  const out = new Float32Array(n(leadMs) + n(toneMs) + n(trailMs));
  for (let i = 0; i < n(toneMs); i++) out[n(leadMs) + i] = amp * Math.sin((2 * Math.PI * 220 * i) / SR);
  return out;
}
const ms = (a: Float32Array) => Math.round((a.length / SR) * 1000);

describe('trimSilence', () => {
  it('reduz o silêncio do modelo às pausas-alvo sem tocar no som', () => {
    const input = clip(210, 1000, 450);
    const r = trimSilence(input, SR, { leadMs: 40, trailMs: 280 });
    expect(ms(r.samples)).toBeGreaterThanOrEqual(1000 + 40 + 280 - 10);
    expect(ms(r.samples)).toBeLessThanOrEqual(1000 + 40 + 280 + 10);
    expect(r.removedLeadMs).toBeGreaterThan(150);
    expect(r.removedTrailMs).toBeGreaterThan(150);
    // a energia do tom é preservada (nenhum fonema cortado; só fades em silêncio)
    const energy = (a: Float32Array) => a.reduce((s, x) => s + x * x, 0);
    expect(energy(r.samples)).toBeCloseTo(energy(input), 3);
  });

  it('nunca acrescenta silêncio nem mexe quando já está abaixo do alvo', () => {
    const input = clip(20, 500, 100);
    const r = trimSilence(input, SR, { leadMs: 40, trailMs: 280 });
    expect(r.samples).toBe(input);
    expect(r.removedLeadMs + r.removedTrailMs).toBe(0);
  });

  it('preserva sons fracos (consoantes) acima do limiar', () => {
    const input = clip(300, 200, 300, 0.012); // ~ −41 dBFS de pico
    const r = trimSilence(input, SR, { leadMs: 40, trailMs: 100 });
    expect(ms(r.samples)).toBeGreaterThanOrEqual(200 + 40 + 100 - 10);
  });

  it('áudio todo em silêncio fica intacto', () => {
    const input = new Float32Array(SR);
    expect(trimSilence(input, SR, { leadMs: 40, trailMs: 280 }).samples).toBe(input);
  });

  it('pausa-alvo conforme o fim do texto', () => {
    expect(pauseTargetsFor('Fim da frase.').trailMs).toBe(280);
    expect(pauseTargetsFor('—Será? ')).toEqual({ leadMs: 40, trailMs: 280 });
    expect(pauseTargetsFor('disse ele: «manha».').trailMs).toBe(280);
    expect(pauseTargetsFor('e então,').trailMs).toBe(140);
    expect(pauseTargetsFor('Convivas de boa memoria').trailMs).toBe(200);
  });
});
