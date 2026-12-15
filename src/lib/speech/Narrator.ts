// Fila de narração: fala um segmento por vez, avança no `onEnd`, passa de capítulo e para no fim do livro.
// Cada fala carrega um número de "geração"; callbacks de gerações antigas (após stop/troca de livro)
// são ignorados, o que evita filas duplicadas e avanços fantasmas.
import { CANCELLATION_ERRORS, type SpeechEngine } from './SpeechEngine';

export type NarratorStatus = 'idle' | 'ready' | 'playing' | 'ended' | 'error';

export type Cursor = { chapterIndex: number; segmentIndex: number };

export type NarratorSnapshot = Cursor & {
  status: NarratorStatus;
  /** true depois que o navegador confirmou (onstart) que algum áudio começou nesta reprodução. */
  audioConfirmed: boolean;
  error?: string;
};

export type NarratorSettings = { voiceId?: string; lang?: string; rate: number; volume: number };

/** Segmentos concluídos sem `onstart` seguidos antes de considerar que não há áudio. */
const MAX_SILENT_SEGMENTS = 3;

export class Narrator {
  private chapters: string[][] = [];
  private generation = 0;
  private silentInARow = 0;
  private listeners = new Set<() => void>();
  private snapshot: NarratorSnapshot = {
    status: 'idle',
    chapterIndex: 0,
    segmentIndex: 0,
    audioConfirmed: false,
  };
  private settings: NarratorSettings = { rate: 1, volume: 1 };

  private engine: SpeechEngine;

  constructor(engine: SpeechEngine) {
    this.engine = engine;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): NarratorSnapshot => this.snapshot;

  private set(patch: Partial<NarratorSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((l) => l());
  }

  /** Carrega um livro (capítulos → textos dos segmentos). Interrompe qualquer fala anterior. */
  load(chapters: string[][], start: Cursor = { chapterIndex: 0, segmentIndex: 0 }) {
    this.invalidate();
    this.chapters = chapters.filter((c) => c.length > 0);
    const hasContent = this.chapters.length > 0;
    this.set({
      status: hasContent ? 'ready' : 'idle',
      ...this.clamp(start),
      audioConfirmed: false,
      error: undefined,
    });
  }

  /** Troca o motor de síntese. Interrompe a fala atual; o cursor é preservado. */
  setEngine(engine: SpeechEngine) {
    if (engine === this.engine) return;
    this.stop();
    this.engine = engine;
  }

  /** Atualiza voz/idioma/velocidade/volume; vale a partir do próximo trecho falado. */
  configure(settings: Partial<NarratorSettings>) {
    this.settings = { ...this.settings, ...settings };
  }

  /** Inicia a narração a partir do cursor. Deve ser chamado de forma síncrona no gesto do usuário. */
  play() {
    const { status } = this.snapshot;
    if (status === 'idle' || status === 'playing') return; // nunca duplica a fila
    if (!this.engine.isAvailable()) {
      this.set({ status: 'error', error: 'Este navegador não oferece síntese de voz (Web Speech API).' });
      return;
    }
    if (status === 'ended') this.set({ chapterIndex: 0, segmentIndex: 0 });
    this.silentInARow = 0;
    this.set({ status: 'playing', audioConfirmed: false, error: undefined });
    this.speakCurrent();
  }

  /** Para a fala e mantém o cursor no trecho atual (play recomeça esse trecho). */
  stop() {
    this.invalidate();
    if (this.snapshot.status === 'playing' || this.snapshot.status === 'error') {
      this.set({ status: this.chapters.length ? 'ready' : 'idle' });
    }
  }

  currentText(): string | undefined {
    return this.chapters[this.snapshot.chapterIndex]?.[this.snapshot.segmentIndex];
  }

  private invalidate() {
    this.generation += 1;
    this.engine.cancel();
  }

  private clamp(c: Cursor): Cursor {
    const chapterIndex = Math.min(Math.max(0, c.chapterIndex), Math.max(0, this.chapters.length - 1));
    const len = this.chapters[chapterIndex]?.length ?? 0;
    const segmentIndex = Math.min(Math.max(0, c.segmentIndex), Math.max(0, len - 1));
    return { chapterIndex, segmentIndex };
  }

  private speakCurrent() {
    const text = this.currentText();
    if (text === undefined) {
      this.set({ status: 'ended' });
      return;
    }
    const gen = ++this.generation;
    let started = false;
    const stale = () => gen !== this.generation;

    this.engine.speak(text, this.settings, {
      onStart: () => {
        if (stale()) return;
        started = true;
        this.silentInARow = 0;
        if (!this.snapshot.audioConfirmed) this.set({ audioConfirmed: true });
      },
      onEnd: () => {
        if (stale()) return;
        if (!started) {
          this.silentInARow += 1;
          if (this.silentInARow >= MAX_SILENT_SEGMENTS) {
            this.generation += 1;
            this.set({
              status: 'error',
              error: 'A síntese terminou sem produzir áudio. Verifique a voz selecionada e o volume do sistema.',
            });
            return;
          }
        }
        this.advance();
      },
      onError: (error) => {
        if (stale() || CANCELLATION_ERRORS.has(error)) return;
        this.generation += 1; // sem nova tentativa automática
        this.set({ status: 'error', error: `Falha na síntese de voz (${error}). Toque em play para tentar novamente.` });
      },
    });

    // Prepara o próximo trecho enquanto o atual é falado (motores que geram áudio, como o Kokoro).
    const next = this.peekNext();
    if (next !== undefined) this.engine.prefetch?.(next, this.settings);
  }

  private peekNext(): string | undefined {
    const { chapterIndex, segmentIndex } = this.snapshot;
    return this.chapters[chapterIndex]?.[segmentIndex + 1] ?? this.chapters[chapterIndex + 1]?.[0];
  }

  private advance() {
    const { chapterIndex, segmentIndex } = this.snapshot;
    const chapter = this.chapters[chapterIndex] ?? [];
    if (segmentIndex + 1 < chapter.length) {
      this.set({ segmentIndex: segmentIndex + 1 });
    } else if (chapterIndex + 1 < this.chapters.length) {
      this.set({ chapterIndex: chapterIndex + 1, segmentIndex: 0 });
    } else {
      this.set({ status: 'ended' });
      return;
    }
    this.speakCurrent();
  }
}
