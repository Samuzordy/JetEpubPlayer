// Posição de leitura estável, independente do motor de narração.
// A base é a frase da segmentação (`segmentParagraphs`): Web Speech fala frases e Kokoro/Pocket falam blocos que
// sempre começam numa frase. Salvamos a frase, uma impressão digital do texto dela e o deslocamento em caracteres
// no capítulo. Ao reabrir, a frase é reencontrada mesmo que a segmentação mude (outro navegador, outra versão do
// `Intl.Segmenter` ou do algoritmo): primeiro pelo índice + impressão digital, depois pela impressão digital mais
// próxima e, por fim, pelo deslocamento em caracteres.
import type { Unit } from './blocks';

export type TextPosition = {
  chapterIndex: number;
  /** href do capítulo no spine: confirma o capítulo se a lista de capítulos mudar. */
  chapterHref?: string;
  /** Índice da frase da base no capítulo. */
  sentenceIndex: number;
  /** Impressão digital do texto da frase (FNV-1a de 32 bits, hex). */
  sentenceKey?: string;
  /** Caracteres do início do capítulo até o início da frase. */
  charOffset: number;
};

export type ChapterText = { href?: string; sentences: string[] };

export type ResolvedPosition = {
  chapterIndex: number;
  sentenceIndex: number;
  /** Como a frase foi reencontrada. `exact`: índice e texto conferem. */
  method: 'exact' | 'key' | 'chars' | 'clamped';
};

const normalize = (s: string) => s.normalize('NFC').replace(/\s+/gu, ' ').trim().toLowerCase();

/** Impressão digital curta da frase (não guarda o texto do livro na posição). */
export function sentenceKey(text: string): string {
  let h = 0x811c9dc5;
  const s = normalize(text);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** Deslocamento (caracteres) do início da frase `index` no capítulo; frases separadas por um espaço. */
export function charOffsetOf(sentences: string[], index: number): number {
  let off = 0;
  for (let i = 0; i < Math.min(index, sentences.length); i++) off += sentences[i]!.length + 1;
  return off;
}

/** Frase que contém o deslocamento `offset` (ou a última). */
export function sentenceAtOffset(sentences: string[], offset: number): number {
  let off = 0;
  for (let i = 0; i < sentences.length; i++) {
    off += sentences[i]!.length + 1;
    if (offset < off) return i;
  }
  return Math.max(0, sentences.length - 1);
}

/** Monta a posição salvável da frase `sentenceIndex` do capítulo `chapterIndex`. */
export function describePosition(chapters: ChapterText[], chapterIndex: number, sentenceIndex: number): TextPosition {
  const chapter = chapters[chapterIndex];
  const sentences = chapter?.sentences ?? [];
  const text = sentences[sentenceIndex];
  return {
    chapterIndex,
    chapterHref: chapter?.href,
    sentenceIndex,
    sentenceKey: text === undefined ? undefined : sentenceKey(text),
    charOffset: charOffsetOf(sentences, sentenceIndex),
  };
}

/** Reencontra uma posição salva nos capítulos atuais. Nunca falha: no pior caso, limita aos extremos. */
export function resolvePosition(chapters: ChapterText[], saved: TextPosition): ResolvedPosition {
  if (chapters.length === 0) return { chapterIndex: 0, sentenceIndex: 0, method: 'clamped' };
  let chapterIndex = clampInt(saved.chapterIndex, 0, chapters.length - 1);
  let chapterMoved = saved.chapterIndex !== chapterIndex;
  if (saved.chapterHref && chapters[chapterIndex]?.href !== saved.chapterHref) {
    const byHref = chapters.findIndex((c) => c.href === saved.chapterHref);
    if (byHref >= 0) chapterIndex = byHref;
    else chapterMoved = true;
  }
  const sentences = chapters[chapterIndex]!.sentences;
  const last = Math.max(0, sentences.length - 1);
  const wanted = clampInt(saved.sentenceIndex, 0, last);

  if (saved.sentenceKey) {
    if (!chapterMoved && wanted === saved.sentenceIndex && sentenceKey(sentences[wanted] ?? '') === saved.sentenceKey) {
      return { chapterIndex, sentenceIndex: wanted, method: 'exact' };
    }
    // Procura a mesma frase mais próxima do índice salvo (a segmentação pode ter deslocado os índices).
    let best = -1;
    for (let i = 0; i < sentences.length; i++) {
      if (sentenceKey(sentences[i]!) !== saved.sentenceKey) continue;
      if (best < 0 || Math.abs(i - wanted) < Math.abs(best - wanted)) best = i;
    }
    if (best >= 0) return { chapterIndex, sentenceIndex: best, method: 'key' };
  }
  if (!chapterMoved && Number.isFinite(saved.charOffset) && saved.charOffset >= 0) {
    return { chapterIndex, sentenceIndex: sentenceAtOffset(sentences, saved.charOffset), method: 'chars' };
  }
  return { chapterIndex, sentenceIndex: chapterMoved ? 0 : wanted, method: 'clamped' };
}

/** Progresso do livro (0–1) por caracteres, no início da frase indicada. */
export function bookProgressOf(chapters: ChapterText[], chapterIndex: number, sentenceIndex: number): number {
  let total = 0;
  let before = 0;
  chapters.forEach((c, i) => {
    const len = charOffsetOf(c.sentences, c.sentences.length);
    total += len;
    if (i < chapterIndex) before += len;
    else if (i === chapterIndex) before += charOffsetOf(c.sentences, sentenceIndex);
  });
  return total > 0 ? Math.min(1, before / total) : 0;
}

/**
 * Frase da base sendo narrada dentro de uma unidade (bloco), pela fração do áudio já tocada.
 * Proporcional aos caracteres: aproximado, mas sempre uma frase do bloco.
 */
export function sentenceInUnit(unit: Unit, sentences: string[], fraction: number): number {
  if (unit.count <= 1 || !(fraction > 0)) return unit.first;
  const parts = sentences.slice(unit.first, unit.first + unit.count);
  const total = parts.reduce((n, s) => n + s.length + 1, 0);
  const target = Math.min(1, fraction) * total;
  let off = 0;
  for (let i = 0; i < parts.length; i++) {
    off += parts[i]!.length + 1;
    if (target < off) return unit.first + i;
  }
  return unit.first + parts.length - 1;
}

/** Índice da unidade que contém a frase `sentenceIndex`. */
export function unitIndexOfSentence(units: Unit[], sentenceIndex: number): number {
  let result = 0;
  for (let i = 0; i < units.length; i++) {
    if (units[i]!.first <= sentenceIndex) result = i;
    else break;
  }
  return result;
}

function clampInt(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}
