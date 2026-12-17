// Fila de narração: fala um segmento por vez, avança no `onEnd`, passa de capítulo e para no fim do livro.
// Cada fala carrega um número de "geração"; callbacks de gerações antigas (após stop/pausa/busca/troca de livro,
// voz ou motor) são ignorados, o que evita filas duplicadas, avanços fantasmas e áudio antigo após mudar a posição.
import { Timeline } from '../text/timeline';
import { CANCELLATION_ERRORS, NO_CAPABILITIES, type EngineCapabilities, type SpeechEngine } from './SpeechEngine';

export type NarratorStatus = 'idle' | 'ready' | 'playing' | 'paused' | 'ended' | 'error';

export type Cursor = { chapterIndex: number; segmentIndex: number };

export type NarratorSnapshot = Cursor & {
  status: NarratorStatus;
  /** true depois que o motor confirmou (onstart) que algum áudio começou nesta reprodução. */
  audioConfirmed: boolean;
  /** true enquanto se espera o áudio do trecho atual (carregando modelo, gerando ou iniciando a fala). */
  buffering: boolean;
  /** Trocas de trecho em que o áudio seguinte demorou (dispositivo não acompanha a velocidade). */
  underruns: number;
  error?: string;
};

export type NarratorSettings = { voiceId?: string; lang?: string; rate: number; volume: number };

export type PositionInfo = {
  /** Segundos (a 1x) dentro do trecho atual; 0 se o motor não informa posição. */
  segmentOffset: number;
  /** Duração (real ou estimada) do trecho atual, a 1x. */
  segmentDuration: number;
  chapterElapsed: number;
  chapterDuration: number;
  bookElapsed: number;
  bookDuration: number;
  /** Progresso por caracteres (0–1). */
  chapterProgress: number;
  bookProgress: number;
};

/** Segmentos concluídos sem `onstart` seguidos antes de considerar que não há áudio. */
const MAX_SILENT_SEGMENTS = 3;
/** Quantos trechos à frente o motor pode considerar para pré-geração (ele decide quantos gerar). */
const LOOKAHEAD_SEGMENTS = 16;
/** Espera entre o fim de um trecho e o início do próximo acima da qual contamos uma falha de buffer. */
const UNDERRUN_MS = 400;

export class Narrator {
  private chapters: string[][] = [];
  private timeline = new Timeline([]);
  private generation = 0;
  private silentInARow = 0;
  private listeners = new Set<() => void>();
  private snapshot: NarratorSnapshot = {
    status: 'idle',
    chapterIndex: 0,
    segmentIndex: 0,
    audioConfirmed: false,
    buffering: false,
    underruns: 0,
  };
  private settings: NarratorSettings = { rate: 1, volume: 1 };
  /** Pausado com o áudio retido no motor (retomada no ponto exato). */
  private pausedInPlace = false;
  /** Onde (re)começar no trecho atual, em segundos a 1x: próximo play/resume ou trecho ainda sem áudio. */
  private resumeOffset = 0;
  /** O áudio do trecho atual começou (posição e pausa exata disponíveis). */
  private segmentStarted = false;
  private endedAt: number | null = null;

  private engine: SpeechEngine;
  private readonly now: () => number;

  constructor(engine: SpeechEngine, now: () => number = () => performance.now()) {
    this.engine = engine;
    this.now = now;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): NarratorSnapshot => this.snapshot;

  get capabilities(): EngineCapabilities {
    return this.engine.capabilities ?? NO_CAPABILITIES;
  }

  private set(patch: Partial<NarratorSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((l) => l());
  }

  /** Carrega um livro (capítulos → textos dos segmentos). Interrompe qualquer fala anterior. */
  load(chapters: string[][], start: Cursor = { chapterIndex: 0, segmentIndex: 0 }) {
    this.invalidate();
    this.engine.releaseBuffer?.();
    this.chapters = chapters.filter((c) => c.length > 0);
    this.timeline = new Timeline(this.chapters);
    this.resumeOffset = 0;
    const hasContent = this.chapters.length > 0;
    this.set({
      status: hasContent ? 'ready' : 'idle',
      ...this.clamp(start),
      audioConfirmed: false,
      buffering: false,
      underruns: 0,
      error: undefined,
    });
  }

  /** Troca o motor de síntese. Interrompe a fala atual; o cursor é preservado. */
  setEngine(engine: SpeechEngine) {
    if (engine === this.engine) return;
    this.stop();
    this.engine = engine;
  }

  /** Atualiza voz/idioma/velocidade/volume sem efeito imediato (vale no próximo trecho falado). */
  configure(settings: Partial<NarratorSettings>) {
    this.settings = { ...this.settings, ...settings };
  }

  /**
   * Velocidade. Motores com `liveRate` (Kokoro) aplicam ao áudio em reprodução; os demais (Web Speech)
   * reiniciam o trecho atual com a nova velocidade, de forma previsível.
   */
  setRate(rate: number) {
    if (rate === this.settings.rate) return;
    this.settings = { ...this.settings, rate };
    const { status } = this.snapshot;
    if (this.capabilities.liveRate) {
      this.engine.setRate?.(rate);
      if (status === 'playing' || status === 'paused') this.prefetchAhead(); // buffer depende da velocidade
    } else if (status === 'playing') {
      this.restartCurrent(0);
    } else if (status === 'paused') {
      this.dropPausedAudio(0);
    }
  }

  /** Volume 0–1. Sem `liveVolume` (Web Speech), vale a partir do próximo trecho. */
  setVolume(volume: number) {
    this.settings = { ...this.settings, volume };
    if (this.capabilities.liveVolume) this.engine.setVolume?.(volume);
  }

  /** Troca de voz: reinicia o trecho atual com a nova voz (o áudio antigo e a pré-geração são descartados). */
  setVoice(voiceId: string | undefined, lang?: string) {
    if (voiceId === this.settings.voiceId && lang === this.settings.lang) return;
    this.settings = { ...this.settings, voiceId, lang };
    if (this.snapshot.status === 'playing') this.restartCurrent(0);
    else if (this.snapshot.status === 'paused') this.dropPausedAudio(0);
  }

  /** Inicia (ou retoma) a narração. Deve ser chamado de forma síncrona no gesto do usuário. */
  play() {
    const { status } = this.snapshot;
    if (status === 'paused') {
      this.resume();
      return;
    }
    if (status === 'idle' || status === 'playing') return; // nunca duplica a fila
    if (!this.engine.isAvailable()) {
      this.set({ status: 'error', error: 'Este navegador não oferece síntese de voz (Web Speech API).' });
      return;
    }
    if (status === 'ended') {
      this.resumeOffset = 0;
      this.set({ chapterIndex: 0, segmentIndex: 0 });
    }
    this.silentInARow = 0;
    this.set({ status: 'playing', audioConfirmed: false, error: undefined });
    this.speakCurrent(this.resumeOffset);
  }

  /** Pausa. Com `exactPause` e áudio tocando, retém o áudio; senão, a retomada recomeça o trecho (ou o offset). */
  pause() {
    if (this.snapshot.status !== 'playing') return;
    if (this.segmentStarted && this.capabilities.exactPause && this.engine.pause?.()) {
      this.pausedInPlace = true;
      this.set({ status: 'paused' });
      return;
    }
    const offset = this.capabilities.seekWithinSegment ? this.currentOffset() : 0;
    this.invalidate();
    this.resumeOffset = offset;
    this.set({ status: 'paused', buffering: false });
  }

  resume() {
    if (this.snapshot.status !== 'paused') return;
    if (this.pausedInPlace) {
      this.pausedInPlace = false;
      this.engine.resume?.();
      this.set({ status: 'playing' });
      return;
    }
    this.silentInARow = 0;
    this.set({ status: 'playing', audioConfirmed: false, error: undefined });
    this.speakCurrent(this.resumeOffset);
  }

  toggle() {
    if (this.snapshot.status === 'playing') this.pause();
    else this.play();
  }

  /** Para a fala e mantém o cursor no trecho atual (play recomeça esse trecho). */
  stop() {
    this.invalidate();
    this.resumeOffset = 0;
    const { status } = this.snapshot;
    if (status === 'playing' || status === 'paused' || status === 'error') {
      this.set({ status: this.chapters.length ? 'ready' : 'idle', buffering: false });
    }
  }

  /** Vai para um trecho (e offset em segundos a 1x). Mantém o estado: tocando continua tocando. */
  seek(target: Cursor, offset = 0) {
    if (!this.chapters.length) return;
    const cursor = this.clamp(target);
    const safeOffset = this.capabilities.seekWithinSegment ? Math.max(0, offset) : 0;
    const { status } = this.snapshot;
    if (status === 'playing') {
      this.set(cursor);
      this.restartCurrent(safeOffset);
    } else if (status === 'paused') {
      this.set(cursor);
      this.dropPausedAudio(safeOffset);
    } else {
      this.invalidate();
      this.resumeOffset = safeOffset;
      this.set({ ...cursor, status: status === 'ended' || status === 'error' ? 'ready' : status });
    }
  }

  /** Avança/retrocede `seconds` (a 1x), atravessando trechos e capítulos pela linha do tempo. */
  skip(seconds: number) {
    if (!this.chapters.length) return;
    const from = { chapterIndex: this.snapshot.chapterIndex, segmentIndex: this.snapshot.segmentIndex };
    const canSeek = this.capabilities.seekWithinSegment;
    const target = this.timeline.locate(from, this.currentOffset(), seconds);
    const sameSegment = target.chapterIndex === from.chapterIndex && target.segmentIndex === from.segmentIndex;
    if (sameSegment && canSeek && this.segmentStarted && this.engine.seekTo?.(target.offset)) return;
    if (sameSegment && !canSeek && seconds > 0) {
      // Sem posição dentro do trecho (Web Speech): avançar sempre leva ao próximo trecho.
      const next = this.timeline.locate(from, 0, this.timeline.duration(from.chapterIndex, from.segmentIndex));
      this.seek(next, 0);
      return;
    }
    this.seek(target, target.offset);
  }

  goToChapter(index: number) {
    this.seek({ chapterIndex: index, segmentIndex: 0 });
  }

  nextChapter() {
    if (this.snapshot.chapterIndex + 1 < this.chapters.length) this.goToChapter(this.snapshot.chapterIndex + 1);
  }

  /** Capítulo anterior (no primeiro capítulo, volta ao início dele). */
  previousChapter() {
    this.goToChapter(Math.max(0, this.snapshot.chapterIndex - 1));
  }

  currentText(): string | undefined {
    return this.chapters[this.snapshot.chapterIndex]?.[this.snapshot.segmentIndex];
  }

  /** Tempos (estimados onde ainda não há duração real) e progresso por caracteres. */
  getPosition(): PositionInfo {
    const { chapterIndex: c, segmentIndex: s } = this.snapshot;
    const offset = this.currentOffset();
    const progress = this.timeline.charProgress(c, s);
    return {
      segmentOffset: offset,
      segmentDuration: this.timeline.duration(c, s),
      chapterElapsed: this.timeline.elapsedInChapter(c, s, offset),
      chapterDuration: this.timeline.chapterDuration(c),
      bookElapsed: this.timeline.elapsedInBook(c, s, offset),
      bookDuration: this.timeline.bookDuration(),
      chapterProgress: progress.chapter,
      bookProgress: progress.book,
    };
  }

  // ---- internos ----

  private invalidate() {
    this.generation += 1;
    this.pausedInPlace = false;
    this.segmentStarted = false;
    this.endedAt = null;
    this.engine.cancel();
  }

  /** Posição atual dentro do trecho (segundos a 1x). */
  private currentOffset(): number {
    if (this.segmentStarted) {
      if (!this.capabilities.seekWithinSegment) return 0;
      const pos = this.engine.getPosition?.();
      return pos !== undefined && Number.isFinite(pos) ? pos : 0;
    }
    return this.resumeOffset;
  }

  private restartCurrent(offset: number) {
    this.invalidate();
    this.silentInARow = 0;
    this.set({ audioConfirmed: false, error: undefined });
    this.speakCurrent(offset);
  }

  /** Em pausa: descarta o áudio retido; o resume recomeça do cursor/offset informado. */
  private dropPausedAudio(offset: number) {
    this.invalidate();
    this.resumeOffset = offset;
    this.set({ buffering: false });
  }

  private clamp(c: Cursor): Cursor {
    const chapterIndex = Math.min(Math.max(0, c.chapterIndex), Math.max(0, this.chapters.length - 1));
    const len = this.chapters[chapterIndex]?.length ?? 0;
    const segmentIndex = Math.min(Math.max(0, c.segmentIndex), Math.max(0, len - 1));
    return { chapterIndex, segmentIndex };
  }

  private speakCurrent(startAt = 0) {
    const text = this.currentText();
    if (text === undefined) {
      this.set({ status: 'ended', buffering: false });
      return;
    }
    const gen = ++this.generation;
    const { chapterIndex, segmentIndex } = this.snapshot;
    const rate = this.settings.rate;
    let started = false;
    let startedAt = 0;
    // A duração medida (Web Speech) só vale se o trecho tocou inteiro, do início, sem interrupção.
    let measurable = startAt === 0;
    const stale = () => gen !== this.generation;
    this.segmentStarted = false;
    this.resumeOffset = startAt; // posição exibida/retomada enquanto o áudio não começa
    if (!this.snapshot.buffering) this.set({ buffering: true });

    this.engine.speak(
      text,
      this.settings,
      {
        onStart: (info) => {
          if (stale()) return;
          started = true;
          this.segmentStarted = true;
          this.silentInARow = 0;
          startedAt = this.now();
          if (info?.duration) {
            this.timeline.setDuration(chapterIndex, segmentIndex, info.duration);
            measurable = false;
          }
          const gap = this.endedAt === null ? 0 : startedAt - this.endedAt;
          this.endedAt = null;
          this.set({
            audioConfirmed: true,
            buffering: false,
            underruns: this.snapshot.underruns + (gap > UNDERRUN_MS ? 1 : 0),
          });
        },
        onEnd: () => {
          if (stale()) return;
          if (!started) {
            this.silentInARow += 1;
            if (this.silentInARow >= MAX_SILENT_SEGMENTS) {
              this.generation += 1;
              this.set({
                status: 'error',
                buffering: false,
                error: 'A síntese terminou sem produzir áudio. Verifique a voz selecionada e o volume do sistema.',
              });
              return;
            }
          } else if (measurable && rate === this.settings.rate) {
            // Motores sem duração (Web Speech): tempo de fala × velocidade ≈ duração a 1x.
            this.timeline.setDuration(chapterIndex, segmentIndex, ((this.now() - startedAt) / 1000) * rate);
          }
          this.segmentStarted = false;
          this.endedAt = this.now();
          this.advance();
        },
        onError: (error) => {
          if (stale() || CANCELLATION_ERRORS.has(error)) return;
          this.generation += 1; // sem nova tentativa automática
          this.segmentStarted = false;
          this.set({
            status: 'error',
            buffering: false,
            error:
              error === 'not-allowed'
                ? 'O navegador bloqueou a reprodução. Toque em Play para continuar.'
                : `Falha na síntese de voz (${error}). Toque em Play para tentar novamente.`,
          });
        },
        onInterrupt: () => {
          if (stale() || this.snapshot.status !== 'playing') return;
          measurable = false;
          this.pausedInPlace = true;
          this.set({ status: 'paused' });
        },
      },
      startAt,
    );

    // Prepara os próximos trechos enquanto o atual é falado (motores que geram áudio, como o Kokoro).
    this.prefetchAhead();
  }

  private prefetchAhead() {
    if (!this.engine.prefetch) return;
    const upcoming = this.upcoming(LOOKAHEAD_SEGMENTS);
    if (upcoming.length) this.engine.prefetch(upcoming, this.settings);
  }

  /** Próximos `count` textos depois do trecho atual, atravessando capítulos. */
  private upcoming(count: number): string[] {
    const out: string[] = [];
    let c = this.snapshot.chapterIndex;
    let s = this.snapshot.segmentIndex + 1;
    while (out.length < count && c < this.chapters.length) {
      const chapter = this.chapters[c]!;
      if (s < chapter.length) {
        out.push(chapter[s]!);
        s += 1;
      } else {
        c += 1;
        s = 0;
      }
    }
    return out;
  }

  private advance() {
    const { chapterIndex, segmentIndex } = this.snapshot;
    const chapter = this.chapters[chapterIndex] ?? [];
    if (segmentIndex + 1 < chapter.length) {
      this.set({ segmentIndex: segmentIndex + 1 });
    } else if (chapterIndex + 1 < this.chapters.length) {
      this.set({ chapterIndex: chapterIndex + 1, segmentIndex: 0 });
    } else {
      this.set({ status: 'ended', buffering: false });
      return;
    }
    this.speakCurrent();
  }
}
