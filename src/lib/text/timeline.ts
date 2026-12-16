// Linha do tempo do livro em "segundos a 1x". Durações reais vêm do motor (Kokoro informa a duração do áudio
// gerado; na Web Speech medimos o tempo de fala). Trechos ainda não ouvidos/gerados são ESTIMADOS por caracteres,
// com a taxa segundos/caractere aprendida das durações reais. Usado para tempo decorrido, duração estimada e ±15 s.
import type { Cursor } from '../speech/Narrator';

/** Taxa padrão antes de haver medições (≈ 14 caracteres/s, fala pt-BR a 1x). */
export const DEFAULT_SEC_PER_CHAR = 0.07;
/** Caracteres medidos necessários para confiar na taxa aprendida. */
const MIN_LEARNED_CHARS = 150;

export type Located = Cursor & { offset: number };

export class Timeline {
  private readonly chars: number[][];
  private readonly chapterChars: number[];
  private readonly totalChars: number;
  private known = new Map<string, number>();
  private knownDur: number[];
  private knownChars: number[];
  private totalKnownDur = 0;
  private totalKnownChars = 0;
  private readonly defaultSpc: number;

  constructor(chapters: string[][], defaultSecPerChar = DEFAULT_SEC_PER_CHAR) {
    this.chars = chapters.map((c) => c.map((t) => t.length));
    this.chapterChars = this.chars.map((c) => c.reduce((a, b) => a + b, 0));
    this.totalChars = this.chapterChars.reduce((a, b) => a + b, 0);
    this.knownDur = this.chars.map(() => 0);
    this.knownChars = this.chars.map(() => 0);
    this.defaultSpc = defaultSecPerChar;
  }

  /** Segundos por caractere: aprendido das durações reais quando há amostra suficiente. */
  secPerChar(): number {
    return this.totalKnownChars >= MIN_LEARNED_CHARS ? this.totalKnownDur / this.totalKnownChars : this.defaultSpc;
  }

  setDuration(c: number, s: number, seconds: number) {
    const len = this.chars[c]?.[s];
    if (len === undefined || !(seconds > 0) || !Number.isFinite(seconds)) return;
    const key = `${c}:${s}`;
    const prev = this.known.get(key);
    if (prev !== undefined) {
      this.knownDur[c]! -= prev;
      this.totalKnownDur -= prev;
    } else {
      this.knownChars[c]! += len;
      this.totalKnownChars += len;
    }
    this.known.set(key, seconds);
    this.knownDur[c]! += seconds;
    this.totalKnownDur += seconds;
  }

  isKnown(c: number, s: number): boolean {
    return this.known.has(`${c}:${s}`);
  }

  duration(c: number, s: number): number {
    return this.known.get(`${c}:${s}`) ?? (this.chars[c]?.[s] ?? 0) * this.secPerChar();
  }

  chapterDuration(c: number): number {
    return (this.knownDur[c] ?? 0) + ((this.chapterChars[c] ?? 0) - (this.knownChars[c] ?? 0)) * this.secPerChar();
  }

  bookDuration(): number {
    return this.totalKnownDur + (this.totalChars - this.totalKnownChars) * this.secPerChar();
  }

  /** Segundos desde o início do capítulo até (trecho, offset). */
  elapsedInChapter(c: number, s: number, offset = 0): number {
    let t = 0;
    for (let i = 0; i < s; i++) t += this.duration(c, i);
    return t + offset;
  }

  elapsedInBook(c: number, s: number, offset = 0): number {
    let t = 0;
    for (let i = 0; i < c; i++) t += this.chapterDuration(i);
    return t + this.elapsedInChapter(c, s, offset);
  }

  /** Progresso por caracteres (R09): fração do capítulo e do livro antes do trecho atual. */
  charProgress(c: number, s: number): { chapter: number; book: number } {
    const before = (this.chars[c] ?? []).slice(0, s).reduce((a, b) => a + b, 0);
    const prevChapters = this.chapterChars.slice(0, c).reduce((a, b) => a + b, 0);
    const chapterTotal = this.chapterChars[c] ?? 0;
    return {
      chapter: chapterTotal ? before / chapterTotal : 0,
      book: this.totalChars ? (prevChapters + before) / this.totalChars : 0,
    };
  }

  /**
   * Localiza o trecho e o offset que ficam `delta` segundos depois (ou antes, se negativo) de (c, s, offset),
   * atravessando capítulos. Limita ao início do livro e ao último trecho.
   */
  locate(from: Cursor, offset: number, delta: number): Located {
    let c = from.chapterIndex;
    let s = from.segmentIndex;
    let t = offset + delta;
    while (t < 0) {
      if (s > 0) s -= 1;
      else if (c > 0) {
        c -= 1;
        s = (this.chars[c]?.length ?? 1) - 1;
      } else return { chapterIndex: 0, segmentIndex: 0, offset: 0 };
      t += this.duration(c, s);
    }
    for (;;) {
      const d = this.duration(c, s);
      if (t < d) return { chapterIndex: c, segmentIndex: s, offset: t };
      const lastInChapter = s + 1 >= (this.chars[c]?.length ?? 0);
      if (!lastInChapter) s += 1;
      else if (c + 1 < this.chars.length) {
        c += 1;
        s = 0;
      } else return { chapterIndex: c, segmentIndex: s, offset: Math.max(0, d - 1) };
      t -= d;
    }
  }
}

/** 75 → "1:15"; 3725 → "1:02:05". */
export function formatTime(seconds: number): string {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}
