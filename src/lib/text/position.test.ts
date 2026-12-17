import { describe, expect, it } from 'vitest';
import { groupIntoBlocks } from './blocks';
import {
  bookProgressOf,
  charOffsetOf,
  describePosition,
  resolvePosition,
  sentenceAtOffset,
  sentenceInUnit,
  sentenceKey,
  unitIndexOfSentence,
  type ChapterText,
} from './position';

const CH: ChapterText[] = [
  { href: 'c1.xhtml', sentences: ['Primeira frase.', 'Segunda frase, um pouco maior.', 'Terceira.'] },
  { href: 'c2.xhtml', sentences: ['Outro capítulo começa.', 'Ele continua aqui.', 'E termina assim.', 'Fim.'] },
];

describe('impressão digital e deslocamentos', () => {
  it('impressão digital estável, ignora espaços extras e caixa, muda com o texto', () => {
    expect(sentenceKey('Olá,  mundo.')).toBe(sentenceKey(' olá, mundo. '));
    expect(sentenceKey('Olá, mundo.')).not.toBe(sentenceKey('Olá, mundo!'));
    expect(sentenceKey('a')).toMatch(/^[0-9a-f]{8}$/);
  });

  it('deslocamento em caracteres e frase que contém um deslocamento', () => {
    const s = CH[0]!.sentences;
    expect(charOffsetOf(s, 0)).toBe(0);
    expect(charOffsetOf(s, 1)).toBe(16);
    expect(sentenceAtOffset(s, 0)).toBe(0);
    expect(sentenceAtOffset(s, 16)).toBe(1);
    expect(sentenceAtOffset(s, 10_000)).toBe(2);
  });
});

describe('resolvePosition', () => {
  it('mesma segmentação: exata', () => {
    const saved = describePosition(CH, 1, 2);
    expect(resolvePosition(CH, saved)).toEqual({ chapterIndex: 1, sentenceIndex: 2, method: 'exact' });
  });

  it('segmentação diferente (frase dividida antes): reencontra pela impressão digital', () => {
    const saved = describePosition(CH, 1, 2);
    const other: ChapterText[] = [
      CH[0]!,
      { href: 'c2.xhtml', sentences: ['Outro capítulo', 'começa.', 'Ele continua aqui.', 'E termina assim.', 'Fim.'] },
    ];
    expect(resolvePosition(other, saved)).toEqual({ chapterIndex: 1, sentenceIndex: 3, method: 'key' });
  });

  it('texto da frase mudou: usa o deslocamento em caracteres', () => {
    const saved = describePosition(CH, 1, 2);
    const other: ChapterText[] = [
      CH[0]!,
      { href: 'c2.xhtml', sentences: ['Outro capítulo começa.', 'Ele continua aqui.', 'E termina assim!', 'Fim.'] },
    ];
    expect(resolvePosition(other, saved)).toMatchObject({ sentenceIndex: 2, method: 'chars' });
  });

  it('capítulo mudou de índice: localiza pelo href', () => {
    const saved = describePosition(CH, 1, 1);
    const reordered = [{ href: 'novo.xhtml', sentences: ['Novo.'] }, ...CH];
    expect(resolvePosition(reordered, saved)).toEqual({ chapterIndex: 2, sentenceIndex: 1, method: 'exact' });
  });

  it('valores fora do intervalo ou livro vazio: limita sem falhar', () => {
    expect(resolvePosition(CH, { chapterIndex: 99, sentenceIndex: 99, charOffset: 0 })).toMatchObject({
      chapterIndex: 1,
      sentenceIndex: 0,
    });
    expect(resolvePosition([], describePosition(CH, 1, 1))).toEqual({ chapterIndex: 0, sentenceIndex: 0, method: 'clamped' });
    expect(resolvePosition(CH, { chapterIndex: 0, sentenceIndex: 2, charOffset: Number.NaN })).toMatchObject({
      sentenceIndex: 2,
    });
  });
});

describe('progresso e frase dentro do bloco', () => {
  it('progresso por caracteres, 0 no início e < 1 na última frase', () => {
    expect(bookProgressOf(CH, 0, 0)).toBe(0);
    const p = bookProgressOf(CH, 1, 0);
    const total = charOffsetOf(CH[0]!.sentences, 3) + charOffsetOf(CH[1]!.sentences, 4);
    expect(p).toBeCloseTo(charOffsetOf(CH[0]!.sentences, 3) / total);
    expect(bookProgressOf(CH, 1, 3)).toBeLessThan(1);
    expect(bookProgressOf([], 0, 0)).toBe(0);
  });

  it('frase narrada dentro de um bloco pela fração do áudio', () => {
    const segs = CH[1]!.sentences.map((text) => ({ text, paragraphIndex: 0 }));
    const [block] = groupIntoBlocks(segs, 1000);
    expect(block!.count).toBe(4);
    expect(sentenceInUnit(block!, CH[1]!.sentences, 0)).toBe(0);
    expect(sentenceInUnit(block!, CH[1]!.sentences, 0.5)).toBe(1);
    expect(sentenceInUnit(block!, CH[1]!.sentences, 0.99)).toBe(3);
    expect(sentenceInUnit(block!, CH[1]!.sentences, 5)).toBe(3);
    expect(sentenceInUnit(block!, CH[1]!.sentences, Number.NaN)).toBe(0);
    expect(unitIndexOfSentence([{ text: '', first: 0, count: 2 }, { text: '', first: 2, count: 2 }], 3)).toBe(1);
  });
});
