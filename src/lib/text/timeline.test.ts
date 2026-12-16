import { describe, expect, it } from 'vitest';
import { DEFAULT_SEC_PER_CHAR, formatTime, Timeline } from './timeline';

const t10 = 'x'.repeat(10);
const t100 = 'y'.repeat(100);

describe('Timeline', () => {
  it('estima durações por caracteres até haver medições', () => {
    const tl = new Timeline([[t10, t100], [t100]]);
    expect(tl.duration(0, 1)).toBeCloseTo(100 * DEFAULT_SEC_PER_CHAR);
    expect(tl.chapterDuration(0)).toBeCloseTo(110 * DEFAULT_SEC_PER_CHAR);
    expect(tl.bookDuration()).toBeCloseTo(210 * DEFAULT_SEC_PER_CHAR);
    expect(tl.isKnown(0, 0)).toBe(false);
  });

  it('usa durações reais e aprende a taxa segundos/caractere', () => {
    const tl = new Timeline([[t100, t100], [t100]]);
    tl.setDuration(0, 0, 5);
    expect(tl.duration(0, 0)).toBe(5);
    expect(tl.secPerChar()).toBe(DEFAULT_SEC_PER_CHAR); // amostra pequena (100 caracteres)
    tl.setDuration(0, 1, 5);
    expect(tl.secPerChar()).toBeCloseTo(0.05); // 10 s / 200 caracteres
    expect(tl.chapterDuration(0)).toBe(10);
    expect(tl.bookDuration()).toBeCloseTo(15);
    tl.setDuration(0, 1, 7); // substituir não duplica a soma
    expect(tl.chapterDuration(0)).toBe(12);
  });

  it('ignora durações inválidas', () => {
    const tl = new Timeline([[t10]]);
    tl.setDuration(0, 0, NaN);
    tl.setDuration(0, 0, -1);
    tl.setDuration(5, 0, 3);
    expect(tl.isKnown(0, 0)).toBe(false);
  });

  it('calcula tempo decorrido e progresso por caracteres', () => {
    const tl = new Timeline([[t100, t100], [t100, t100]]);
    for (const [c, s] of [[0, 0], [0, 1], [1, 0], [1, 1]] as const) tl.setDuration(c, s, 10);
    expect(tl.elapsedInChapter(0, 1, 2.5)).toBe(12.5);
    expect(tl.elapsedInBook(1, 1, 1)).toBe(31);
    expect(tl.charProgress(1, 1)).toEqual({ chapter: 0.5, book: 0.75 });
  });

  it('localiza ±segundos atravessando trechos e capítulos, limitado às bordas', () => {
    const tl = new Timeline([[t100, t100], [t100, t100]]);
    for (const [c, s] of [[0, 0], [0, 1], [1, 0], [1, 1]] as const) tl.setDuration(c, s, 10);
    const at = (c: number, s: number) => ({ chapterIndex: c, segmentIndex: s });
    expect(tl.locate(at(0, 0), 3, 5)).toEqual({ ...at(0, 0), offset: 8 });
    expect(tl.locate(at(0, 0), 3, 15)).toEqual({ ...at(0, 1), offset: 8 });
    expect(tl.locate(at(0, 1), 8, 15)).toEqual({ ...at(1, 1), offset: 3 });
    expect(tl.locate(at(1, 0), 3, -15)).toEqual({ ...at(0, 0), offset: 8 });
    expect(tl.locate(at(0, 0), 3, -15)).toEqual({ ...at(0, 0), offset: 0 });
    expect(tl.locate(at(1, 0), 3, 60)).toEqual({ ...at(1, 1), offset: 9 }); // fim do livro: 1 s antes do final
  });
});

describe('formatTime', () => {
  it('formata minutos e horas', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(75.9)).toBe('1:15');
    expect(formatTime(3725)).toBe('1:02:05');
    expect(formatTime(NaN)).toBe('0:00');
    expect(formatTime(-5)).toBe('0:00');
  });
});
