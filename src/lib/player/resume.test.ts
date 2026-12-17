// @vitest-environment jsdom
// Fluxo completo: importar → ouvir → salvar → "recarregar a página" (novo banco/Narrator) → reabrir na mesma frase,
// sem tocar sozinho. Usa a fixture EPUB real, IndexedDB simulado (fake-indexeddb) e motores simulados.
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { buildFixtureEpub } from '../../test/fixtureEpub';
import { FakeEngine } from '../../test/fakeEngine';
import { parseEpubData } from '../epub/parseEpub';
import type { EngineKind } from '../speech/engines';
import { Narrator } from '../speech/Narrator';
import { sha256Hex } from '../storage/hash';
import { LibraryStore } from '../storage/library';
import { prepareBook, restoreCursor, unitTexts, type LiveState, type PreparedBook } from './book';
import { ReadingSession } from './readingSession';

let n = 0;
const opened: LibraryStore[] = [];
afterEach(async () => {
  await Promise.all(opened.splice(0).map((s) => s.close()));
});

async function fixture() {
  const u8 = await buildFixtureEpub();
  return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer;
}

/** O que o App faz ao abrir um livro: prepara, restaura (sem tocar) e cria a sessão de salvamento. */
async function openBook(store: LibraryStore, id: string, engineKind: EngineKind) {
  const { book: record, data, position } = await store.getBook(id);
  // No jsdom, o ArrayBuffer devolvido pelo IndexedDB simulado é de outro "realm" e o EPUB.js não o reconhece
  // (no navegador é o mesmo realm). Copiar para um buffer local resolve.
  const { cover: _c, ...parsed } = await parseEpubData(new Uint8Array(data).slice().buffer, record.title);
  void _c;
  const book = prepareBook(parsed);
  const engine = new FakeEngine(engineKind !== 'webspeech');
  let clock = 0;
  const narrator = new Narrator(engine, () => clock);
  const restored = restoreCursor(book, engineKind, position);
  narrator.load(unitTexts(book.units[engineKind]), restored.cursor);
  if (restored.offset > 0) narrator.seek(restored.cursor, restored.offset);
  const session = new ReadingSession({
    book,
    bookId: id,
    saved: position,
    restored: restored.cursor,
    restoredSentence: restored.sentenceIndex,
    write: (p) => store.savePosition(p),
    minIntervalMs: 0,
  });
  const liveState = (): LiveState => {
    const s = narrator.getSnapshot();
    const pos = narrator.getPosition();
    return {
      engine: engineKind,
      status: s.status,
      chapterIndex: s.chapterIndex,
      unitIndex: s.segmentIndex,
      segmentOffset: pos.segmentOffset,
      segmentDuration: pos.segmentDuration,
      seekable: narrator.capabilities.seekWithinSegment,
    };
  };
  return { book, engine, narrator, session, liveState, restored, tick: (ms: number) => (clock += ms) };
}

async function importFixture(name: string) {
  const store = new LibraryStore(name);
  opened.push(store);
  const data = await fixture();
  const id = await sha256Hex(data);
  const { cover, ...parsed } = await parseEpubData(data);
  await store.addBook(
    {
      id,
      title: parsed.title,
      author: parsed.author,
      language: parsed.language,
      fileName: 'livro-sintetico.epub',
      size: data.byteLength,
      cover: cover ? { data: await cover.arrayBuffer(), type: cover.type } : undefined,
      importedAt: 1,
    },
    data,
  );
  return { store, id };
}

async function reload(name: string) {
  const store = new LibraryStore(name);
  opened.push(store);
  return store;
}

/** Narra `count` unidades (início e fim de cada uma), salvando como o App faz a cada troca. */
function listen(ctx: Awaited<ReturnType<typeof openBook>>, count: number) {
  ctx.narrator.play();
  ctx.session.update(ctx.liveState());
  for (let i = 0; i < count; i++) {
    ctx.engine.start({ duration: 6 });
    ctx.tick(6000);
    ctx.engine.end();
    ctx.session.update(ctx.liveState());
  }
}

const sentenceAt = (book: PreparedBook, engine: EngineKind, c: number, s: number) => book.units[engine][c]![s]!.first;

describe('retomada após recarregamento', () => {
  it('reabre na mesma frase, pronto e sem iniciar a reprodução', async () => {
    const name = `resume-${++n}`;
    const { store, id } = await importFixture(name);
    const first = await openBook(store, id, 'kokoro');
    listen(first, 3);
    first.narrator.pause();
    first.session.update(first.liveState(), true);
    await first.session.close(first.liveState());
    const before = first.narrator.getSnapshot();
    const beforeSentence = sentenceAt(first.book, 'kokoro', before.chapterIndex, before.segmentIndex);
    await store.close();

    const second = await openBook(await reload(name), id, 'kokoro');
    const after = second.narrator.getSnapshot();
    expect(after.status).toBe('ready'); // não toca sozinho
    expect(second.engine.spoken).toHaveLength(0);
    expect({ c: after.chapterIndex, s: after.segmentIndex }).toEqual({ c: before.chapterIndex, s: before.segmentIndex });
    expect(sentenceAt(second.book, 'kokoro', after.chapterIndex, after.segmentIndex)).toBe(beforeSentence);
    expect(second.restored.method).toBe('exact');
    expect(second.session.getSnapshot().resumed).toBe(true);
  });

  it('pausa no meio do áudio (Kokoro/Pocket): retoma no mesmo ponto do trecho', async () => {
    const name = `resume-audio-${++n}`;
    const { store, id } = await importFixture(name);
    const first = await openBook(store, id, 'pocket');
    listen(first, 1);
    first.engine.start({ duration: 8 });
    first.engine.position = 2.5;
    first.narrator.pause();
    first.session.update(first.liveState(), true);
    await first.session.close();
    await store.close();

    const second = await openBook(await reload(name), id, 'pocket');
    expect(second.restored.offset).toBe(2.5);
    expect(second.narrator.getPosition().segmentOffset).toBe(2.5);
    second.narrator.play();
    expect(second.engine.last.startAt).toBe(2.5);
  });

  it('salva com um motor e retoma com outro (Kokoro → voz do navegador → Pocket)', async () => {
    const name = `resume-engines-${++n}`;
    const { store, id } = await importFixture(name);
    const a = await openBook(store, id, 'kokoro');
    listen(a, 4);
    a.narrator.stop();
    await a.session.close(a.liveState());
    const savedA = (await store.getPosition(id))!;

    const b = await openBook(await reload(name), id, 'webspeech');
    const sb = b.narrator.getSnapshot();
    expect(sentenceAt(b.book, 'webspeech', sb.chapterIndex, sb.segmentIndex)).toBe(savedA.sentenceIndex);
    listen(b, 2);
    b.narrator.stop();
    await b.session.close(b.liveState());
    const savedB = (await store.getPosition(id))!;
    expect(savedB.engine).toBe('webspeech');
    expect(savedB.progress).toBeGreaterThan(savedA.progress);

    const c = await openBook(await reload(name), id, 'pocket');
    const sc = c.narrator.getSnapshot();
    const unit = c.book.units.pocket[sc.chapterIndex]![sc.segmentIndex]!;
    expect(sc.chapterIndex).toBe(savedB.chapterIndex);
    expect(unit.first <= savedB.sentenceIndex && savedB.sentenceIndex < unit.first + unit.count).toBe(true);
  });

  it('abrir o livro sem ouvir não grava nada (nem muda a data da última leitura)', async () => {
    const name = `resume-idle-${++n}`;
    const { store, id } = await importFixture(name);
    const ctx = await openBook(store, id, 'kokoro');
    ctx.session.update(ctx.liveState(), true);
    await ctx.session.close(ctx.liveState());
    expect(ctx.session.writes).toBe(0);
    expect(await store.getPosition(id)).toBeUndefined();
  });

  it('ouvir até o fim marca o livro como concluído; ao reabrir, começa do início', async () => {
    const name = `resume-end-${++n}`;
    const { store, id } = await importFixture(name);
    const ctx = await openBook(store, id, 'webspeech');
    const total = ctx.book.units.webspeech.reduce((a, ch) => a + ch.length, 0);
    listen(ctx, total);
    expect(ctx.narrator.getSnapshot().status).toBe('ended');
    expect(ctx.session.getSnapshot().finished).toBe(true);
    await ctx.session.close(ctx.liveState());
    expect(await store.getPosition(id)).toMatchObject({ finished: true, progress: 1 });

    const again = await openBook(await reload(name), id, 'webspeech');
    expect(again.narrator.getSnapshot()).toMatchObject({ chapterIndex: 0, segmentIndex: 0, status: 'ready' });
    expect(again.session.getSnapshot().finished).toBe(true);
  });

  it('falha ao salvar não interrompe a narração e é informada; volta a salvar depois', async () => {
    const name = `resume-fail-${++n}`;
    const { store, id } = await importFixture(name);
    const ctx = await openBook(store, id, 'kokoro');
    let failing = true;
    const session = new ReadingSession({
      book: ctx.book,
      bookId: id,
      saved: undefined,
      restored: { chapterIndex: 0, segmentIndex: 0 },
      restoredSentence: 0,
      write: async (p) => {
        if (failing) throw new DOMException('cheio', 'QuotaExceededError');
        await store.savePosition(p);
      },
      minIntervalMs: 0,
    });
    ctx.narrator.play();
    ctx.engine.start({ duration: 5 });
    session.update(ctx.liveState(), true);
    await session.flush();
    expect(session.getSnapshot().saveError).toBeInstanceOf(DOMException);
    expect(ctx.narrator.getSnapshot().status).toBe('playing');
    failing = false;
    ctx.engine.end();
    session.update(ctx.liveState(), true);
    await session.flush();
    expect(session.getSnapshot().saveError).toBeUndefined();
    expect(await store.getPosition(id)).toBeDefined();
  });
});
