// Biblioteca local em IndexedDB: livros (metadados + capa), arquivos EPUB e posições de leitura.
// Os bytes do EPUB ficam num store separado: listar a biblioteca não carrega os livros na memória.
// Áudio gerado nunca é guardado aqui (os modelos ficam na Cache Storage, gerida pelos motores).
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { isEngineKind, type EngineKind } from '../speech/engines';
import type { TextPosition } from '../text/position';
import { StorageError, toStorageError, UNAVAILABLE_MESSAGE } from './errors';
import { sha256Hex } from './hash';

export const DB_NAME = 'epub-player';
/** Versão do esquema. Ao mudar stores/índices, incrementar e migrar em `upgrade`. */
export const DB_VERSION = 1;

export type StoredCover = { data: ArrayBuffer; type: string };

export type BookRecord = {
  /** SHA-256 (hex) dos bytes do arquivo. */
  id: string;
  title: string;
  author?: string;
  language?: string;
  fileName: string;
  /** Tamanho do arquivo em bytes. */
  size: number;
  cover?: StoredCover;
  importedAt: number;
};

export type ReadingPosition = TextPosition & {
  bookId: string;
  /** `SEGMENTER_VERSION` usada ao salvar (informativo: a posição é reencontrada mesmo se mudar). */
  segmenterVersion: number;
  /** Segundos (a 1x) dentro da unidade de narração, quando o motor informa a posição do áudio. */
  audioOffset?: number;
  /** Primeira frase da unidade a que `audioOffset` se refere. */
  unitFirstSentence?: number;
  engine?: EngineKind;
  /** Progresso do livro por caracteres (0–1). */
  progress: number;
  finished: boolean;
  /** Última leitura. */
  updatedAt: number;
};

export type LibraryEntry = { book: BookRecord; position?: ReadingPosition };

type FileRecord = { id: string; data: ArrayBuffer };
type MetaRecord = { key: string; value: string };

interface LibrarySchema extends DBSchema {
  books: { key: string; value: BookRecord };
  files: { key: string; value: FileRecord };
  positions: { key: string; value: ReadingPosition };
  meta: { key: string; value: MetaRecord };
}

const LAST_BOOK_KEY = 'lastBookId';

export type AddResult = { status: 'added' | 'duplicate'; book: BookRecord };

export class LibraryStore {
  private dbPromise: Promise<IDBPDatabase<LibrarySchema>> | null = null;
  private readonly name: string;

  constructor(name = DB_NAME) {
    this.name = name;
  }

  /** Abre (ou cria) o banco. Falhas viram `StorageError('unavailable')`; uma nova chamada tenta de novo. */
  open(): Promise<IDBPDatabase<LibrarySchema>> {
    if (!this.dbPromise) {
      this.dbPromise = this.doOpen().catch((err: unknown) => {
        this.dbPromise = null;
        throw err instanceof StorageError ? err : new StorageError('unavailable', UNAVAILABLE_MESSAGE, { cause: err });
      });
    }
    return this.dbPromise;
  }

  private async doOpen(): Promise<IDBPDatabase<LibrarySchema>> {
    if (typeof indexedDB === 'undefined' || !indexedDB) throw new StorageError('unavailable', UNAVAILABLE_MESSAGE);
    const db = await openDB<LibrarySchema>(this.name, DB_VERSION, {
      upgrade(database, oldVersion) {
        if (oldVersion < 1) {
          database.createObjectStore('books', { keyPath: 'id' });
          database.createObjectStore('files', { keyPath: 'id' });
          database.createObjectStore('positions', { keyPath: 'bookId' });
          database.createObjectStore('meta', { keyPath: 'key' });
        }
      },
      // Outra aba abriu uma versão mais nova do esquema: fecha esta conexão para não bloquear a migração.
      blocking: () => {
        db.close();
        this.dbPromise = null;
      },
    });
    return db;
  }

  async close(): Promise<void> {
    const p = this.dbPromise;
    this.dbPromise = null;
    if (p) (await p.catch(() => null))?.close();
  }

  /**
   * Guarda um livro. Se o mesmo arquivo (mesmo hash) já existe, não duplica: devolve o registro existente
   * (e repõe o arquivo se ele estiver faltando). Livro e arquivo são gravados na mesma transação.
   */
  async addBook(book: BookRecord, data: ArrayBuffer): Promise<AddResult> {
    const db = await this.open();
    const tx = db.transaction(['books', 'files'], 'readwrite');
    try {
      const books = tx.objectStore('books');
      const files = tx.objectStore('files');
      const existing = await books.get(book.id);
      let result: AddResult;
      if (existing && isBookRecord(existing)) {
        if (!(await files.getKey(book.id))) await files.put({ id: book.id, data });
        result = { status: 'duplicate', book: existing };
      } else {
        await books.put(book);
        await files.put({ id: book.id, data });
        result = { status: 'added', book };
      }
      await tx.done;
      return result;
    } catch (err) {
      abortQuietly(tx);
      throw toStorageError(err, 'salvar o livro');
    }
  }

  async hasBook(id: string): Promise<boolean> {
    const db = await this.open();
    try {
      return (await db.getKey('books', id)) !== undefined;
    } catch (err) {
      throw toStorageError(err, 'consultar a biblioteca');
    }
  }

  /** Lista livros com a posição de leitura. Registros inválidos são ignorados (e contados). */
  async listBooks(): Promise<{ entries: LibraryEntry[]; skipped: number }> {
    const db = await this.open();
    try {
      const tx = db.transaction(['books', 'positions'], 'readonly');
      const [books, positions] = await Promise.all([tx.objectStore('books').getAll(), tx.objectStore('positions').getAll()]);
      await tx.done;
      const byBook = new Map<string, ReadingPosition>();
      for (const p of positions) if (isReadingPosition(p)) byBook.set(p.bookId, p);
      const entries: LibraryEntry[] = [];
      let skipped = 0;
      for (const b of books) {
        if (!isBookRecord(b)) {
          skipped += 1;
          continue;
        }
        entries.push({ book: b, position: byBook.get(b.id) });
      }
      return { entries, skipped };
    } catch (err) {
      throw toStorageError(err, 'ler a biblioteca');
    }
  }

  /**
   * Lê um livro para abrir. Com `verify`, confere o hash dos bytes guardados (integridade).
   * Arquivo ausente ou alterado → `StorageError('corrupt')`.
   */
  async getBook(id: string, { verify = true } = {}): Promise<{ book: BookRecord; data: ArrayBuffer; position?: ReadingPosition }> {
    const db = await this.open();
    let book: BookRecord | undefined;
    let file: FileRecord | undefined;
    let position: ReadingPosition | undefined;
    try {
      const tx = db.transaction(['books', 'files', 'positions'], 'readonly');
      [book, file, position] = await Promise.all([
        tx.objectStore('books').get(id),
        tx.objectStore('files').get(id),
        tx.objectStore('positions').get(id),
      ]);
      await tx.done;
    } catch (err) {
      throw toStorageError(err, 'abrir o livro');
    }
    if (!book || !isBookRecord(book)) throw new StorageError('corrupt', 'Este livro não está mais na biblioteca.');
    if (!file || !(isArrayBuffer(file.data))) {
      throw new StorageError('corrupt', 'O arquivo deste livro não foi encontrado no armazenamento. Remova-o e importe de novo.');
    }
    if (verify && (await sha256Hex(file.data)) !== id) {
      throw new StorageError('corrupt', 'O arquivo guardado deste livro está corrompido. Remova-o e importe de novo.');
    }
    return { book, data: file.data, position: position && isReadingPosition(position) ? position : undefined };
  }

  /** Remove livro, arquivo e posição numa única transação. */
  async removeBook(id: string): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(['books', 'files', 'positions', 'meta'], 'readwrite');
    try {
      await Promise.all([
        tx.objectStore('books').delete(id),
        tx.objectStore('files').delete(id),
        tx.objectStore('positions').delete(id),
      ]);
      const meta = tx.objectStore('meta');
      if ((await meta.get(LAST_BOOK_KEY))?.value === id) await meta.delete(LAST_BOOK_KEY);
      await tx.done;
    } catch (err) {
      abortQuietly(tx);
      throw toStorageError(err, 'remover o livro');
    }
  }

  /** Salva a posição. Ignorada se o livro não existe mais (ex.: removido com um salvamento pendente). */
  async savePosition(position: ReadingPosition): Promise<boolean> {
    if (!isReadingPosition(position)) throw new StorageError('unknown', 'Posição de leitura inválida.');
    const db = await this.open();
    const tx = db.transaction(['books', 'positions'], 'readwrite');
    try {
      const exists = (await tx.objectStore('books').getKey(position.bookId)) !== undefined;
      if (exists) await tx.objectStore('positions').put(position);
      await tx.done;
      return exists;
    } catch (err) {
      abortQuietly(tx);
      throw toStorageError(err, 'salvar o progresso');
    }
  }

  async getPosition(bookId: string): Promise<ReadingPosition | undefined> {
    const db = await this.open();
    try {
      const p = await db.get('positions', bookId);
      return p && isReadingPosition(p) ? p : undefined;
    } catch (err) {
      throw toStorageError(err, 'ler o progresso');
    }
  }

  async setLastBookId(id: string): Promise<void> {
    const db = await this.open();
    try {
      await db.put('meta', { key: LAST_BOOK_KEY, value: id });
    } catch (err) {
      throw toStorageError(err, 'salvar o último livro aberto');
    }
  }

  async getLastBookId(): Promise<string | undefined> {
    const db = await this.open();
    try {
      return (await db.get('meta', LAST_BOOK_KEY))?.value;
    } catch (err) {
      throw toStorageError(err, 'ler o último livro aberto');
    }
  }
}

/**
 * Desfaz a transação após uma falha (ex.: exceção síncrona em `put`), para não deixar um livro sem arquivo.
 * Se ela já terminou ou foi abortada pelo navegador, não há o que fazer.
 */
function abortQuietly(tx: { abort(): void; done: Promise<void> }) {
  tx.done.catch(() => {}); // a rejeição de `done` após o abort é esperada
  try {
    tx.abort();
  } catch {
    // já finalizada
  }
}

// ---- validação dos registros (dados podem ter sido gravados por versões antigas ou corrompidos) ----

/** Independe do "realm" (iframes, workers, ambientes de teste), ao contrário de `instanceof`. */
const isArrayBuffer = (x: unknown): x is ArrayBuffer => Object.prototype.toString.call(x) === '[object ArrayBuffer]';
const isNonNegInt = (x: unknown) => typeof x === 'number' && Number.isInteger(x) && x >= 0;
const isFiniteNum = (x: unknown) => typeof x === 'number' && Number.isFinite(x);
const optString = (x: unknown) => x === undefined || typeof x === 'string';

export function isBookRecord(x: unknown): x is BookRecord {
  if (!x || typeof x !== 'object') return false;
  const b = x as Partial<BookRecord>;
  const coverOk =
    b.cover === undefined || (b.cover !== null && isArrayBuffer(b.cover.data) && typeof b.cover.type === 'string');
  return (
    typeof b.id === 'string' &&
    /^[0-9a-f]{64}$/.test(b.id) &&
    typeof b.title === 'string' &&
    optString(b.author) &&
    optString(b.language) &&
    typeof b.fileName === 'string' &&
    isNonNegInt(b.size) &&
    isFiniteNum(b.importedAt) &&
    coverOk
  );
}

export function isReadingPosition(x: unknown): x is ReadingPosition {
  if (!x || typeof x !== 'object') return false;
  const p = x as Partial<ReadingPosition>;
  return (
    typeof p.bookId === 'string' &&
    isNonNegInt(p.chapterIndex) &&
    isNonNegInt(p.sentenceIndex) &&
    isNonNegInt(p.charOffset) &&
    isNonNegInt(p.segmenterVersion) &&
    optString(p.chapterHref) &&
    optString(p.sentenceKey) &&
    (p.audioOffset === undefined || (isFiniteNum(p.audioOffset) && p.audioOffset >= 0)) &&
    (p.unitFirstSentence === undefined || isNonNegInt(p.unitFirstSentence)) &&
    (p.engine === undefined || isEngineKind(p.engine)) &&
    isFiniteNum(p.progress) &&
    p.progress! >= 0 &&
    p.progress! <= 1 &&
    typeof p.finished === 'boolean' &&
    isFiniteNum(p.updatedAt)
  );
}

// ---- ordenação ----

export type SortKey = 'recent' | 'title' | 'author';

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });

/** Data da última leitura (ou da importação, se nunca foi aberto). */
export const lastActivity = (e: LibraryEntry) => e.position?.updatedAt ?? e.book.importedAt;

export function sortEntries(entries: LibraryEntry[], key: SortKey): LibraryEntry[] {
  const byTitle = (a: LibraryEntry, b: LibraryEntry) => collator.compare(a.book.title, b.book.title);
  const sorted = [...entries];
  if (key === 'recent') sorted.sort((a, b) => lastActivity(b) - lastActivity(a) || byTitle(a, b));
  else if (key === 'title') sorted.sort(byTitle);
  else {
    // Sem autor vai para o fim.
    sorted.sort((a, b) => {
      const aa = a.book.author, ba = b.book.author;
      if (!aa !== !ba) return aa ? -1 : 1;
      return (aa && ba ? collator.compare(aa, ba) : 0) || byTitle(a, b);
    });
  }
  return sorted;
}
