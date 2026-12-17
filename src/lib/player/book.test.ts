// @vitest-environment jsdom
// Posição entre motores e entre sessões, com a fixture EPUB real e a segmentação real de cada motor.
import { beforeAll, describe, expect, it } from 'vitest';
import { buildFixtureEpub } from '../../test/fixtureEpub';
import { parseEpubData } from '../epub/parseEpub';
import { ENGINE_KINDS, type EngineKind } from '../speech/engines';
import { buildReadingPosition, convertCursor, currentSentence, prepareBook, restoreCursor, type LiveState, type PreparedBook } from './book';

let book: PreparedBook;
beforeAll(async () => {
  const u8 = await buildFixtureEpub();
  const { cover: _cover, ...parsed } = await parseEpubData(u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer);
  void _cover;
  book = prepareBook(parsed);
});

const live = (engine: EngineKind, chapterIndex: number, unitIndex: number, extra: Partial<LiveState> = {}): LiveState => ({
  engine,
  status: 'paused',
  chapterIndex,
  unitIndex,
  segmentOffset: 0,
  segmentDuration: 10,
  seekable: engine !== 'webspeech',
  ...extra,
});

describe('livro preparado', () => {
  it('as três segmentações cobrem as mesmas frases da base, na ordem', () => {
    for (const engine of ENGINE_KINDS) {
      book.units[engine].forEach((units, c) => {
        const covered = units.flatMap((u) => Array.from({ length: u.count }, (_, i) => u.first + i));
        expect(covered).toEqual(book.chapterTexts[c]!.sentences.map((_, i) => i));
      });
    }
    // A fixture tem blocos com várias frases no Kokoro (senão o teste não exercitaria a conversão).
    expect(book.units.kokoro.flat().some((u) => u.count > 1)).toBe(true);
  });
});

describe('troca entre os três motores', () => {
  it('cada par de motores preserva a frase (ida e volta)', () => {
    for (const from of ENGINE_KINDS) {
      for (const to of ENGINE_KINDS) {
        book.units[from].forEach((units, c) => {
          units.forEach((unit, ui) => {
            const target = convertCursor(book, live(from, c, ui), to).cursor;
            const toUnit = book.units[to][c]![target.segmentIndex]!;
            expect(toUnit.first).toBeLessThanOrEqual(unit.first);
            expect(toUnit.first + toUnit.count).toBeGreaterThan(unit.first);
            const back = convertCursor(book, live(to, c, target.segmentIndex), from).cursor;
            expect(book.units[from][c]![back.segmentIndex]!.first).toBeLessThanOrEqual(unit.first);
          });
        });
      }
    }
  });

  it('do meio de um bloco do Kokoro para a voz do navegador: vai para a frase narrada, não o início do bloco', () => {
    const c = book.units.kokoro.findIndex((ch) => ch.some((u) => u.count > 1));
    const ui = book.units.kokoro[c]!.findIndex((u) => u.count > 1);
    const unit = book.units.kokoro[c]![ui]!;
    const state = live('kokoro', c, ui, { segmentOffset: 9.9, segmentDuration: 10 });
    const sentence = currentSentence(book, state);
    expect(sentence).toBe(unit.first + unit.count - 1);
    expect(convertCursor(book, state, 'webspeech').cursor).toEqual({ chapterIndex: c, segmentIndex: sentence });
  });

  it('trocas sucessivas sem ouvir preservam a frase (âncora): voz do navegador → Kokoro → Pocket → voz do navegador', () => {
    const c = book.units.kokoro.findIndex((ch) => ch.some((u) => u.count > 1));
    const block = book.units.kokoro[c]!.find((u) => u.count > 1)!;
    const sentence = block.first + block.count - 1; // última frase de um bloco do Kokoro
    let anchor = { chapterIndex: c, sentenceIndex: sentence };
    let state = live('webspeech', c, sentence);
    for (const to of ['kokoro', 'pocket', 'webspeech'] as const) {
      const r = convertCursor(book, state, to, anchor);
      anchor = { chapterIndex: c, sentenceIndex: r.sentenceIndex };
      state = live(to, c, r.cursor.segmentIndex);
    }
    expect(state.unitIndex).toBe(sentence);
    // Sem âncora, a volta cairia no início do bloco (comportamento anterior).
    const kState = live('kokoro', c, book.units.kokoro[c]!.indexOf(block));
    expect(convertCursor(book, kState, 'webspeech').cursor.segmentIndex).toBe(block.first);
    // Com o áudio já andando no bloco, vale a posição do áudio, não a âncora.
    const playingState = { ...kState, segmentOffset: 0.1, segmentDuration: 100 };
    expect(convertCursor(book, playingState, 'webspeech', anchor).cursor.segmentIndex).toBe(block.first);
  });
});

describe('posição salva e retomada por motor', () => {
  it('posição salva por um motor é retomada em qualquer outro na unidade com a mesma frase', () => {
    for (const saver of ENGINE_KINDS) {
      for (const reader of ENGINE_KINDS) {
        const c = book.chapterTexts.length - 1;
        const ui = Math.floor(book.units[saver][c]!.length / 2);
        const saved = buildReadingPosition(book, 'id', live(saver, c, ui), undefined, 1);
        const { cursor, sentenceIndex } = restoreCursor(book, reader, saved);
        expect(sentenceIndex).toBe(saved.sentenceIndex);
        const unit = book.units[reader][cursor.chapterIndex]![cursor.segmentIndex]!;
        expect(cursor.chapterIndex).toBe(c);
        expect(unit.first <= saved.sentenceIndex && saved.sentenceIndex < unit.first + unit.count).toBe(true);
      }
    }
  });

  it('a posição dentro do áudio só é retomada no mesmo motor e na mesma unidade', () => {
    const c = 0;
    const state = live('kokoro', c, 0, { segmentOffset: 1.234, segmentDuration: 60 });
    const saved = buildReadingPosition(book, 'id', state, undefined, 1);
    expect(saved).toMatchObject({ audioOffset: 1.23, unitFirstSentence: 0, engine: 'kokoro' });
    expect(restoreCursor(book, 'kokoro', saved).offset).toBe(1.23);
    expect(restoreCursor(book, 'pocket', saved).offset).toBe(0);
    expect(restoreCursor(book, 'webspeech', saved).offset).toBe(0);
    // Voz do navegador não informa posição no áudio: nada de offset salvo.
    expect(buildReadingPosition(book, 'id', live('webspeech', 0, 2, { segmentOffset: 4 }), undefined, 1).audioOffset).toBeUndefined();
  });

  it('progresso cresce ao avançar e o fim do livro marca concluído (100%)', () => {
    const p1 = buildReadingPosition(book, 'id', live('webspeech', 0, 1), undefined, 1);
    const p2 = buildReadingPosition(book, 'id', live('webspeech', 1, 0), p1, 2);
    expect(p2.progress).toBeGreaterThan(p1.progress);
    expect(p2.finished).toBe(false);
    const end = buildReadingPosition(book, 'id', live('kokoro', 1, 0, { status: 'ended' }), p2, 3);
    expect(end).toMatchObject({ progress: 1, finished: true, audioOffset: undefined });
    // Ouvir de novo depois de concluir mantém o indicador.
    expect(buildReadingPosition(book, 'id', live('kokoro', 0, 0), end, 4).finished).toBe(true);
  });

  it('livro concluído reabre do início; sem posição salva, também', () => {
    const end = buildReadingPosition(book, 'id', live('kokoro', 1, 0, { status: 'ended' }), undefined, 3);
    expect(restoreCursor(book, 'kokoro', end)).toMatchObject({ cursor: { chapterIndex: 0, segmentIndex: 0 }, method: 'start' });
    expect(restoreCursor(book, 'pocket', undefined).method).toBe('start');
  });
});
