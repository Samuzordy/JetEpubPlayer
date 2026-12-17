// Sessão de leitura do livro aberto: decide quando a posição muda de verdade e a entrega ao salvamento automático.
// Abrir um livro não conta como leitura: só salva depois que a narração começa ou a posição muda.
// Fora do React, para ser testável e para o salvamento não provocar renderizações.
import type { Cursor } from '../speech/Narrator';
import type { ReadingPosition } from '../storage/library';
import { PositionSaver, type SaverTimers } from '../storage/positionSaver';
import { unitIndexOfSentence } from '../text/position';
import { buildReadingPosition, type LiveState, type PreparedBook } from './book';

export type SessionSnapshot = {
  finished: boolean;
  /** Livro reaberto numa posição salva e ainda não tocado. */
  resumed: boolean;
  /** Última falha ao salvar (some na próxima gravação bem-sucedida). */
  saveError?: unknown;
};

export class ReadingSession {
  readonly bookId: string;
  private readonly book: PreparedBook;
  private readonly saver: PositionSaver<ReadingPosition>;
  private readonly restored: Cursor;
  private readonly restoredSentence: number;
  private readonly now: () => number;
  private dirty = false;
  private last: ReadingPosition | undefined;
  private snapshot: SessionSnapshot;
  private listeners = new Set<() => void>();

  constructor(options: {
    book: PreparedBook;
    bookId: string;
    saved: ReadingPosition | undefined;
    restored: Cursor;
    /** Frase da base reencontrada ao restaurar. */
    restoredSentence: number;
    write: (p: ReadingPosition) => Promise<unknown>;
    minIntervalMs?: number;
    timers?: SaverTimers;
  }) {
    this.book = options.book;
    this.bookId = options.bookId;
    this.last = options.saved;
    this.restored = { chapterIndex: options.restored.chapterIndex, segmentIndex: options.restored.segmentIndex };
    this.restoredSentence = options.restoredSentence;
    this.now = options.timers?.now ?? (() => Date.now());
    this.snapshot = {
      finished: options.saved?.finished ?? false,
      resumed: (options.saved?.progress ?? 0) > 0 && !(options.saved?.finished && options.saved.progress >= 1),
    };
    this.saver = new PositionSaver<ReadingPosition>(
      async (p) => {
        await options.write(p);
        if (this.snapshot.saveError !== undefined) this.set({ saveError: undefined });
      },
      { minIntervalMs: options.minIntervalMs, timers: options.timers, onError: (err) => this.set({ saveError: err }) },
    );
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): SessionSnapshot => this.snapshot;

  /** Última posição registrada (salva ou pendente). */
  get position(): ReadingPosition | undefined {
    return this.last;
  }

  /** Gravações efetivamente feitas. */
  get writes(): number {
    return this.saver.writes;
  }

  private set(patch: Partial<SessionSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((l) => l());
  }

  /** Registra o estado do player; `immediate` grava já (pausa, parar, aba oculta, troca de livro). */
  update(live: LiveState, immediate = false) {
    if (!this.dirty) {
      const moved = live.chapterIndex !== this.restored.chapterIndex || live.unitIndex !== this.restored.segmentIndex;
      // Trocar de motor muda o índice da unidade, não a frase: não conta como leitura.
      const sameSentence = moved && this.isRestoredSentence(live);
      if (live.status !== 'playing' && live.status !== 'ended' && (!moved || sameSentence)) return;
      this.dirty = true;
      if (this.snapshot.resumed) this.set({ resumed: false });
    }
    const position = buildReadingPosition(this.book, this.bookId, live, this.last, this.now());
    this.last = position;
    if (position.finished !== this.snapshot.finished) this.set({ finished: position.finished });
    this.saver.update(position);
    if (immediate) void this.saver.flush();
  }

  /** A unidade atual (de qualquer motor) contém a frase restaurada. */
  private isRestoredSentence(live: LiveState): boolean {
    const units = this.book.units[live.engine][live.chapterIndex] ?? [];
    return live.chapterIndex === this.restored.chapterIndex && unitIndexOfSentence(units, this.restoredSentence) === live.unitIndex;
  }

  flush(): Promise<void> {
    return this.saver.flush();
  }

  /** Grava o pendente e encerra. */
  async close(live?: LiveState): Promise<void> {
    if (live) this.update(live);
    await this.saver.flush();
    this.saver.dispose();
  }

  /** Encerra sem gravar (livro removido). */
  dispose() {
    this.saver.dispose();
  }
}
