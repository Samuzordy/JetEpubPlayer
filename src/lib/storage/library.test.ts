// Biblioteca em IndexedDB (fake-indexeddb: implementação completa da API em memória, sem navegador).
import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StorageError, toStorageError } from './errors';
import { sha256Hex } from './hash';
import {
  DB_VERSION,
  isReadingPosition,
  LibraryStore,
  sortEntries,
  type BookRecord,
  type LibraryEntry,
  type ReadingPosition,
} from './library';

let dbCounter = 0;
const stores: LibraryStore[] = [];
function newStore(name = `teste-${++dbCounter}`) {
  const s = new LibraryStore(name);
  stores.push(s);
  return s;
}
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await Promise.all(stores.splice(0).map((s) => s.close()));
});

const fileBytes = (seed: number, n = 3000) => Uint8Array.from({ length: n }, (_, i) => (i * 13 + seed) & 0xff).buffer;

async function makeBook(seed: number, extra: Partial<BookRecord> = {}): Promise<{ record: BookRecord; data: ArrayBuffer }> {
  const data = fileBytes(seed);
  const record: BookRecord = {
    id: await sha256Hex(data),
    title: `Livro ${seed}`,
    author: `Autora ${seed}`,
    language: 'pt-BR',
    fileName: `livro-${seed}.epub`,
    size: data.byteLength,
    cover: { data: new Uint8Array([1, 2, 3]).buffer, type: 'image/png' },
    importedAt: 1000 + seed,
    ...extra,
  };
  return { record, data };
}

const position = (bookId: string, extra: Partial<ReadingPosition> = {}): ReadingPosition => ({
  bookId,
  chapterIndex: 1,
  chapterHref: 'cap2.xhtml',
  sentenceIndex: 4,
  sentenceKey: 'abcd1234',
  charOffset: 210,
  segmenterVersion: 1,
  audioOffset: 3.25,
  unitFirstSentence: 3,
  engine: 'kokoro',
  progress: 0.42,
  finished: false,
  updatedAt: 5000,
  ...extra,
});

describe('armazenamento e recuperação de EPUBs', () => {
  it('guarda e devolve o arquivo byte a byte, com metadados e capa', async () => {
    const store = newStore();
    const { record, data } = await makeBook(1);
    expect((await store.addBook(record, data)).status).toBe('added');
    const got = await store.getBook(record.id);
    expect(new Uint8Array(got.data)).toEqual(new Uint8Array(data));
    expect(got.book).toEqual(record);
    expect(new Uint8Array(got.book.cover!.data)).toEqual(new Uint8Array([1, 2, 3]));
    expect(got.position).toBeUndefined();
  });

  it('a listagem traz livros e posições, sem carregar os arquivos', async () => {
    const store = newStore();
    const a = await makeBook(1);
    const b = await makeBook(2);
    await store.addBook(a.record, a.data);
    await store.addBook(b.record, b.data);
    await store.savePosition(position(b.record.id));
    const { entries, skipped } = await store.listBooks();
    expect(skipped).toBe(0);
    expect(entries.map((e) => e.book.title).sort()).toEqual(['Livro 1', 'Livro 2']);
    expect(entries.find((e) => e.book.id === b.record.id)!.position!.progress).toBe(0.42);
    expect(entries.every((e) => !('data' in e.book))).toBe(true);
  });

  it('sobrevive a fechar e reabrir o banco (recarregar a página)', async () => {
    const name = `reload-${++dbCounter}`;
    const first = newStore(name);
    const { record, data } = await makeBook(3);
    await first.addBook(record, data);
    await first.savePosition(position(record.id));
    await first.setLastBookId(record.id);
    await first.close();

    const second = newStore(name);
    expect(await second.getLastBookId()).toBe(record.id);
    const got = await second.getBook(record.id);
    expect(got.position).toEqual(position(record.id));
    expect(new Uint8Array(got.data)).toEqual(new Uint8Array(data));
  });
});

describe('duplicatas', () => {
  it('o mesmo arquivo (mesmo hash) não é guardado duas vezes', async () => {
    const store = newStore();
    const { record, data } = await makeBook(4);
    await store.addBook(record, data);
    const again = await store.addBook({ ...record, title: 'Outro nome', importedAt: 99999 }, data.slice(0));
    expect(again.status).toBe('duplicate');
    expect(again.book.title).toBe('Livro 4'); // mantém o registro original
    expect((await store.listBooks()).entries).toHaveLength(1);
    expect(await store.hasBook(record.id)).toBe(true);
  });

  it('se o arquivo de um livro existente sumiu, a reimportação o repõe', async () => {
    const name = `repara-${++dbCounter}`;
    const store = newStore(name);
    const { record, data } = await makeBook(5);
    await store.addBook(record, data);
    await store.close();
    const raw = await openDB(name, DB_VERSION);
    await raw.delete('files', record.id);
    raw.close();
    await expect(store.getBook(record.id)).rejects.toMatchObject({ kind: 'corrupt' });
    expect((await store.addBook(record, data)).status).toBe('duplicate');
    expect(new Uint8Array((await store.getBook(record.id)).data)).toEqual(new Uint8Array(data));
  });
});

describe('exclusão', () => {
  it('remove livro, arquivo, posição e a referência de último livro', async () => {
    const name = `remove-${++dbCounter}`;
    const store = newStore(name);
    const a = await makeBook(6);
    const b = await makeBook(7);
    await store.addBook(a.record, a.data);
    await store.addBook(b.record, b.data);
    await store.savePosition(position(a.record.id));
    await store.setLastBookId(a.record.id);
    await store.removeBook(a.record.id);

    expect((await store.listBooks()).entries.map((e) => e.book.id)).toEqual([b.record.id]);
    expect(await store.getLastBookId()).toBeUndefined();
    expect(await store.getPosition(a.record.id)).toBeUndefined();
    await store.close();
    const raw = await openDB(name, DB_VERSION);
    expect(await raw.get('files', a.record.id)).toBeUndefined();
    expect(await raw.get('files', b.record.id)).toBeDefined();
    raw.close();
  });

  it('remover outro livro mantém o último livro aberto; salvar após remover é ignorado', async () => {
    const store = newStore();
    const a = await makeBook(8);
    const b = await makeBook(9);
    await store.addBook(a.record, a.data);
    await store.addBook(b.record, b.data);
    await store.setLastBookId(b.record.id);
    await store.removeBook(a.record.id);
    expect(await store.getLastBookId()).toBe(b.record.id);
    // Salvamento pendente que chega depois da remoção não recria a posição (sem registros órfãos).
    expect(await store.savePosition(position(a.record.id))).toBe(false);
    expect(await store.getPosition(a.record.id)).toBeUndefined();
  });
});

describe('integridade', () => {
  it('detecta arquivo guardado alterado (hash não confere)', async () => {
    const name = `corrompe-${++dbCounter}`;
    const store = newStore(name);
    const { record, data } = await makeBook(10);
    await store.addBook(record, data);
    await store.close();
    const raw = await openDB(name, DB_VERSION);
    const bad = new Uint8Array(data.slice(0));
    bad[100] = bad[100]! ^ 0xff;
    await raw.put('files', { id: record.id, data: bad.buffer });
    raw.close();
    await expect(store.getBook(record.id)).rejects.toMatchObject({ name: 'StorageError', kind: 'corrupt' });
    // Sem verificação, abre (usado só quando explicitamente desligado).
    await expect(store.getBook(record.id, { verify: false })).resolves.toBeDefined();
  });

  it('registros inválidos são ignorados na listagem e posições inválidas descartadas', async () => {
    const name = `invalidos-${++dbCounter}`;
    const store = newStore(name);
    const ok = await makeBook(11);
    await store.addBook(ok.record, ok.data);
    await store.close();
    const raw = await openDB(name, DB_VERSION);
    await raw.put('books', { id: 'x'.repeat(64), title: 42 });
    await raw.put('positions', { ...position(ok.record.id), progress: 7 });
    raw.close();
    const { entries, skipped } = await store.listBooks();
    expect(skipped).toBe(1);
    expect(entries).toHaveLength(1);
    expect(entries[0]!.position).toBeUndefined();
    expect(await store.getPosition(ok.record.id)).toBeUndefined();
  });

  it('não grava posição inválida', async () => {
    const store = newStore();
    const { record, data } = await makeBook(12);
    await store.addBook(record, data);
    await expect(store.savePosition({ ...position(record.id), chapterIndex: -1 })).rejects.toBeInstanceOf(StorageError);
    expect(isReadingPosition({ ...position(record.id), engine: 'outro' })).toBe(false);
    expect(isReadingPosition({ ...position(record.id), audioOffset: Number.NaN })).toBe(false);
    expect(isReadingPosition(position(record.id))).toBe(true);
  });
});

describe('falhas no IndexedDB', () => {
  it('IndexedDB ausente (navegador antigo/modo restrito) → erro "unavailable", sem exceção genérica', async () => {
    vi.stubGlobal('indexedDB', undefined);
    const store = newStore();
    await expect(store.listBooks()).rejects.toMatchObject({ name: 'StorageError', kind: 'unavailable' });
  });

  it('falha ao abrir o banco → "unavailable"; nova tentativa funciona depois', async () => {
    const real = indexedDB;
    const failing = {
      open: () => {
        throw new DOMException('bloqueado', 'SecurityError');
      },
    };
    vi.stubGlobal('indexedDB', failing);
    const store = newStore();
    await expect(store.getLastBookId()).rejects.toMatchObject({ kind: 'unavailable' });
    vi.stubGlobal('indexedDB', real);
    expect(await store.getLastBookId()).toBeUndefined();
  });

  it('quota excedida ao salvar o livro → erro "quota" e nada fica pela metade (transação única)', async () => {
    const store = newStore();
    const { record, data } = await makeBook(13);
    await store.open();
    const realPut = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
      if (this.name === 'files') throw new DOMException('sem espaço', 'QuotaExceededError');
      return realPut.apply(this, args as Parameters<IDBObjectStore['put']>);
    });
    const err = await store.addBook(record, data).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StorageError);
    expect((err as StorageError).kind).toBe('quota');
    expect((err as StorageError).message).toMatch(/Sem espaço/);
    vi.restoreAllMocks();
    expect((await store.listBooks()).entries).toHaveLength(0); // o livro não ficou sem arquivo
  });

  it('quota ao salvar a posição → "quota"', async () => {
    const store = newStore();
    const { record, data } = await makeBook(14);
    await store.addBook(record, data);
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('cheio', 'QuotaExceededError');
    });
    await expect(store.savePosition(position(record.id))).rejects.toMatchObject({ kind: 'quota' });
  });

  it('classificação de erros: quota por nome/código legado; outros → "unknown"', () => {
    expect(toStorageError({ name: 'NS_ERROR_DOM_QUOTA_REACHED' }, 'x').kind).toBe('quota');
    expect(toStorageError({ code: 22 }, 'x').kind).toBe('quota');
    expect(toStorageError(new Error('a', { cause: new DOMException('q', 'QuotaExceededError') }), 'x').kind).toBe('quota');
    expect(toStorageError(new Error('outro'), 'ler').kind).toBe('unknown');
  });
});

describe('ordenação da biblioteca', () => {
  const entry = (title: string, author: string | undefined, importedAt: number, updatedAt?: number): LibraryEntry => ({
    book: { id: title, title, author, fileName: '', size: 0, importedAt },
    position: updatedAt === undefined ? undefined : position(title, { updatedAt }),
  });
  const list = [
    entry('Óculos', 'Zélia', 10, 500),
    entry('abacate', 'Álvaro', 20),
    entry('Livro 10', undefined, 30, 100),
    entry('Livro 2', 'beatriz', 40, 900),
  ];

  it('por última leitura (sem leitura: data de importação)', () => {
    expect(sortEntries(list, 'recent').map((e) => e.book.title)).toEqual(['Livro 2', 'Óculos', 'Livro 10', 'abacate']);
  });
  it('por título, em português (acentos, caixa e números)', () => {
    expect(sortEntries(list, 'title').map((e) => e.book.title)).toEqual(['abacate', 'Livro 2', 'Livro 10', 'Óculos']);
  });
  it('por autor; sem autor no fim', () => {
    expect(sortEntries(list, 'author').map((e) => e.book.author)).toEqual(['Álvaro', 'beatriz', 'Zélia', undefined]);
  });
  it('não altera a lista original', () => {
    const copy = [...list];
    sortEntries(list, 'title');
    expect(list).toEqual(copy);
  });
});
