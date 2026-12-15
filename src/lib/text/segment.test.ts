import { describe, expect, it } from 'vitest';
import { segmentParagraphs, splitLong } from './segment';

const PARAS = [
  'Era uma manhã fria em São Paulo. A coruja piou três vezes, e ninguém respondeu!',
  'Você já ouviu falar de ações? Pois é: acentos importam.',
];

describe.each([true, false])('segmentParagraphs (Intl.Segmenter=%s)', (useIntlSegmenter) => {
  it('divide por frases, preservando ordem, acentos e parágrafo de origem', () => {
    const segs = segmentParagraphs(PARAS, { locale: 'pt-BR', useIntlSegmenter });
    expect(segs).toEqual([
      { text: 'Era uma manhã fria em São Paulo.', paragraphIndex: 0 },
      { text: 'A coruja piou três vezes, e ninguém respondeu!', paragraphIndex: 0 },
      { text: 'Você já ouviu falar de ações?', paragraphIndex: 1 },
      { text: 'Pois é: acentos importam.', paragraphIndex: 1 },
    ]);
  });

  it('não perde texto (concatenação equivale ao original)', () => {
    const segs = segmentParagraphs(PARAS, { useIntlSegmenter });
    const join = (s: string) => s.replace(/\s+/g, '');
    expect(join(segs.map((s) => s.text).join(''))).toBe(join(PARAS.join('')));
  });

  it('ignora parágrafos vazios e é determinístico', () => {
    const a = segmentParagraphs(['  ', 'Oi.'], { useIntlSegmenter });
    expect(a).toEqual([{ text: 'Oi.', paragraphIndex: 1 }]);
    expect(segmentParagraphs(PARAS, { useIntlSegmenter })).toEqual(segmentParagraphs(PARAS, { useIntlSegmenter }));
  });
});

describe('splitLong', () => {
  it('limita o tamanho cortando em espaços, sem perder palavras', () => {
    const text = Array.from({ length: 80 }, (_, i) => `palavra${i + 1}`).join(' ');
    const parts = splitLong(text, 100);
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(100);
    expect(parts.join(' ')).toBe(text);
  });

  it('prefere cortar após vírgula', () => {
    const text = 'a'.repeat(60) + ', ' + 'b '.repeat(40);
    expect(splitLong(text.trim(), 100)[0]).toBe('a'.repeat(60) + ',');
  });

  it('corta palavras gigantes sem espaços no limite', () => {
    expect(splitLong('x'.repeat(250), 100).map((p) => p.length)).toEqual([100, 100, 50]);
  });
});
