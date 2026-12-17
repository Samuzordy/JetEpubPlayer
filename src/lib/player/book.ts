// Livro preparado para narração e conversão de posição entre motores e entre sessões.
// Funções puras (testáveis): a UI só orquestra.
import type { ParsedBook } from '../epub/parseEpub';
import type { EngineKind } from '../speech/engines';
import type { Cursor, NarratorStatus } from '../speech/Narrator';
import type { ReadingPosition } from '../storage/library';
import { groupIntoBlocks, POCKET_BLOCK_MAX_CHARS, sentenceUnits, type Unit } from '../text/blocks';
import {
  bookProgressOf,
  describePosition,
  resolvePosition,
  sentenceInUnit,
  unitIndexOfSentence,
  type ChapterText,
  type ResolvedPosition,
} from '../text/position';
import { segmentParagraphs, SEGMENTER_VERSION } from '../text/segment';

export type PreparedBook = Omit<ParsedBook, 'cover'> & {
  /** Frases da base por capítulo (posição estável). */
  chapterTexts: ChapterText[];
  /** Unidades de narração por motor: frases (Web Speech) e blocos de frases (Kokoro, Pocket TTS). */
  units: Record<EngineKind, Unit[][]>;
};

export function prepareBook(parsed: Omit<ParsedBook, 'cover'>): PreparedBook {
  const sentences = parsed.chapters.map((c) => segmentParagraphs(c.paragraphs, { locale: parsed.language }));
  return {
    ...parsed,
    chapterTexts: parsed.chapters.map((c, i) => ({ href: c.href, sentences: sentences[i]!.map((s) => s.text) })),
    units: {
      webspeech: sentences.map(sentenceUnits),
      kokoro: sentences.map((c) => groupIntoBlocks(c)),
      pocket: sentences.map((c) => groupIntoBlocks(c, POCKET_BLOCK_MAX_CHARS)),
    },
  };
}

export const unitTexts = (units: Unit[][]) => units.map((c) => c.map((u) => u.text));

/** Estado atual do player, como o Narrator o expõe. */
export type LiveState = {
  engine: EngineKind;
  status: NarratorStatus;
  chapterIndex: number;
  /** Índice da unidade do motor atual. */
  unitIndex: number;
  /** Segundos (a 1x) dentro da unidade; 0 se o motor não informa. */
  segmentOffset: number;
  /** Duração (real ou estimada) da unidade, a 1x. */
  segmentDuration: number;
  /** O motor informa a posição do áudio e permite buscar nela (Kokoro, Pocket TTS). */
  seekable: boolean;
};

/** Frase da base sendo narrada agora (dentro do bloco, estimada pela fração do áudio tocada). */
export function currentSentence(book: PreparedBook, live: LiveState): number {
  const unit = book.units[live.engine][live.chapterIndex]?.[live.unitIndex];
  if (!unit) return 0;
  const fraction = live.segmentDuration > 0 ? live.segmentOffset / live.segmentDuration : 0;
  return sentenceInUnit(unit, book.chapterTexts[live.chapterIndex]?.sentences ?? [], fraction);
}

/** Frase de referência enquanto a narração não avançou (posição restaurada ou convertida de outro motor). */
export type Anchor = { chapterIndex: number; sentenceIndex: number };

/**
 * Converte a posição atual para as unidades de outro motor, pela frase da base.
 * `anchor`: se o áudio ainda não andou dentro da unidade atual e ela contém a âncora, usa a âncora. Assim,
 * trocar de motor várias vezes sem ouvir não "volta" para o início dos blocos maiores.
 */
export function convertCursor(
  book: PreparedBook,
  live: LiveState,
  to: EngineKind,
  anchor?: Anchor | null,
): { cursor: Cursor; sentenceIndex: number } {
  let sentence = currentSentence(book, live);
  const unit = book.units[live.engine][live.chapterIndex]?.[live.unitIndex];
  if (
    anchor &&
    unit &&
    live.segmentOffset === 0 &&
    anchor.chapterIndex === live.chapterIndex &&
    anchor.sentenceIndex >= unit.first &&
    anchor.sentenceIndex < unit.first + unit.count
  ) {
    sentence = anchor.sentenceIndex;
  }
  return {
    cursor: {
      chapterIndex: live.chapterIndex,
      segmentIndex: unitIndexOfSentence(book.units[to][live.chapterIndex] ?? [], sentence),
    },
    sentenceIndex: sentence,
  };
}

/** Posição salvável. No fim do livro marca concluído (progresso 100%). */
export function buildReadingPosition(
  book: PreparedBook,
  bookId: string,
  live: LiveState,
  previous: ReadingPosition | undefined,
  now: number,
): ReadingPosition {
  const ended = live.status === 'ended';
  let chapterIndex = live.chapterIndex;
  let sentenceIndex = currentSentence(book, live);
  if (ended) {
    chapterIndex = Math.max(0, book.chapterTexts.length - 1);
    sentenceIndex = Math.max(0, (book.chapterTexts[chapterIndex]?.sentences.length ?? 1) - 1);
  }
  const unit = book.units[live.engine][live.chapterIndex]?.[live.unitIndex];
  const withAudio = !ended && live.seekable && live.segmentOffset > 0 && unit !== undefined;
  return {
    bookId,
    ...describePosition(book.chapterTexts, chapterIndex, sentenceIndex),
    segmenterVersion: SEGMENTER_VERSION,
    audioOffset: withAudio ? Math.round(live.segmentOffset * 100) / 100 : undefined,
    unitFirstSentence: withAudio ? unit.first : undefined,
    engine: live.engine,
    progress: ended ? 1 : bookProgressOf(book.chapterTexts, chapterIndex, sentenceIndex),
    finished: ended || (previous?.finished ?? false),
    updatedAt: now,
  };
}

export type RestoredCursor = {
  cursor: Cursor;
  /** Frase da base reencontrada (no capítulo do cursor). */
  sentenceIndex: number;
  /** Segundos (a 1x) dentro da unidade; só quando a posição do áudio é recuperável com segurança. */
  offset: number;
  method: ResolvedPosition['method'] | 'start';
};

/**
 * Onde retomar ao reabrir o livro com o motor `engine`. A frase é reencontrada mesmo com outra segmentação;
 * a posição dentro do áudio só é usada se for o mesmo motor e a mesma unidade (senão, recomeça a unidade que
 * contém a frase). Livro concluído reabre do início.
 */
export function restoreCursor(book: PreparedBook, engine: EngineKind, saved: ReadingPosition | undefined): RestoredCursor {
  const start: RestoredCursor = { cursor: { chapterIndex: 0, segmentIndex: 0 }, sentenceIndex: 0, offset: 0, method: 'start' };
  if (!saved || (saved.finished && saved.progress >= 1)) return start;
  const resolved = resolvePosition(book.chapterTexts, saved);
  const units = book.units[engine][resolved.chapterIndex] ?? [];
  const segmentIndex = unitIndexOfSentence(units, resolved.sentenceIndex);
  const sameUnit =
    resolved.method === 'exact' &&
    saved.engine === engine &&
    saved.audioOffset !== undefined &&
    saved.unitFirstSentence === units[segmentIndex]?.first;
  return {
    cursor: { chapterIndex: resolved.chapterIndex, segmentIndex },
    sentenceIndex: resolved.sentenceIndex,
    offset: sameUnit ? saved.audioOffset! : 0,
    method: resolved.method,
  };
}
