// SpeechEngine genérico para modelos neurais locais (Kokoro-82M, Pocket TTS): gera o áudio num Web Worker e toca
// num elemento <audio> (WAV em memória). O que muda por modelo fica no perfil (`EngineProfile`): vozes, presets,
// se o modelo gera já na velocidade escolhida e o pós-processamento do áudio.
//
// Buffer adaptativo: o Narrator informa os próximos trechos; o motor gera apenas o suficiente para manter
// ~20–60 s de reprodução à frente (mais quando o dispositivo está perto do limite), respeitando um teto de
// memória. Nunca gera o livro inteiro. Pedidos fora da janela (mudança de posição/voz) são cancelados no worker.
//
// Velocidade: no Kokoro, trechos novos são gerados já na velocidade escolhida (o parâmetro `speed` do modelo, que
// também reduz o custo em velocidades altas); o Pocket TTS não tem esse parâmetro e gera sempre a 1x. Em ambos,
// o áudio já gerado é ajustado no player (playbackRate com o tom preservado), então mudar a velocidade nunca exige
// gerar de novo. Volume atua só no player.
import { wavBlob } from '../audio/wav';
import type { EngineCapabilities, SpeakHandlers, SpeakOptions, SpeechEngine, Voice } from '../speech/SpeechEngine';
import { DEFAULT_SEC_PER_CHAR } from '../text/timeline';
import type { FromWorker, GenerateResult, LoadInfo, LoadStage, ToWorker } from './protocol';

/** Velocidade de reprodução permitida (D05: máximo 2x). */
export const MIN_SPEED = 0.5;
export const MAX_SPEED = 2;

/** O que muda entre os modelos neurais. */
export type EngineProfile = {
  /** Nome para mensagens de erro. */
  name: string;
  voices: ReadonlyArray<{ id: string; name: string }>;
  defaultPresetId: string;
  /** Preset válido para o id pedido (o padrão, se desconhecido). */
  normalizePreset(id: string): string;
  /** true: gera na velocidade escolhida (Kokoro); false: gera a 1x e ajusta só no player (Pocket TTS). */
  generatesAtRate: boolean;
  /** Pós-processamento do PCM de um trecho (ex.: corte do silêncio excedente do Kokoro). */
  postprocess?(samples: Float32Array, sampleRate: number, text: string): { samples: Float32Array; trimmedMs: number };
};

export type WorkerLike = {
  postMessage(message: ToWorker): void;
  onmessage: ((event: MessageEvent<FromWorker>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  terminate(): void;
};

export type PlayRequest = {
  wav: Blob;
  /** playbackRate do elemento (velocidade desejada ÷ velocidade em que o trecho foi gerado). */
  rate: number;
  volume: number;
  /** Segundos do arquivo onde começar. */
  startAt: number;
  onEnded: () => void;
  onError: (error: string) => void;
  onInterrupt: () => void;
};

export interface AudioOutput {
  /** Chamado de forma síncrona no gesto do usuário (desbloqueio de áudio no iOS). */
  unlock(): void;
  play(request: PlayRequest): void;
  pause(): void;
  resume(): void;
  stop(): void;
  setRate(rate: number): void;
  setVolume(volume: number): void;
  /** Segundos do arquivo atual. */
  currentTime(): number;
  seek(seconds: number): void;
  volumeControllable(): boolean;
}

export type SegmentMetrics = {
  chars: number;
  phonemes: number;
  audioSec: number;
  /** Velocidade com que o trecho foi gerado (parâmetro do modelo). */
  speed: number;
  phonemizeMs: number;
  inferenceMs: number;
  /** (fonemização + inferência) / duração do áudio gerado. < 1 significa mais rápido que tempo real. */
  rtf: number;
  /** Do pedido de fala até o início da reprodução (≈0 quando o trecho foi pré-gerado). */
  latencyMs: number;
  prefetched: boolean;
  dropped: string[];
  /** Silêncio do modelo removido nas pontas (ms do arquivo). */
  trimmedMs: number;
};

export type BufferInfo = {
  /** Trechos prontos à frente do atual e segundos de reprodução (na velocidade atual) que eles cobrem. */
  readyAhead: number;
  readySeconds: number;
  /** Trechos ainda em geração/fila. */
  pending: number;
  /** Alvo atual de segundos à frente (adaptativo). */
  targetSeconds: number;
  /** Áudio total em memória (segundos de WAV 16 bits). */
  cachedSeconds: number;
};

export type EngineState = {
  presetId: string;
  status: 'idle' | 'loading' | 'ready' | 'error';
  progress?: { stage: LoadStage; loaded: number; total: number };
  error?: string;
  loadInfo?: LoadInfo;
  metrics: SegmentMetrics[];
  /**
   * Fração do tempo de reprodução que a geração consome na velocidade atual (últimos trechos).
   * > 1: o dispositivo não acompanha (haverá pausas); perto de 1: no limite.
   */
  load?: number;
  buffer?: BufferInfo;
};

type Clip = {
  wav: Blob;
  /** Duração do arquivo gerado, em segundos. */
  seconds: number;
  /** Velocidade de geração. Duração "a 1x" = seconds × speed. */
  speed: number;
  result: Omit<GenerateResult, 'audio'>;
  trimmedMs: number;
};

type Entry = {
  id: number;
  key: string;
  text: string;
  speed: number;
  promise: Promise<Clip>;
  resolve: (c: Clip) => void;
  reject: (e: Error) => void;
  done: boolean;
  clip?: Clip;
};

// Política do buffer (segundos de reprodução na velocidade atual).
const AHEAD_BASE_SEC = 20;
const AHEAD_MAX_SEC = 60;
const MIN_AHEAD_SEGMENTS = 2;
const MAX_AHEAD_SEGMENTS = 8; // blocos de até ~15 s
// Teto de memória: 180 s de WAV mono 16 bits a 24 kHz ≈ 8,6 MB (pensando no iPhone).
const CACHE_MAX_SECONDS = 180;
const CACHE_MAX_ENTRIES = 40;
const METRICS_LIMIT = 30;
/** Início a frio: espera no máximo isto pelo próximo bloco antes de começar a tocar. */
const MAX_INITIAL_WAIT_MS = 20_000;
/** Folga exigida: o áudio pronto deve durar 25% mais do que a geração estimada do próximo bloco. */
const RUNWAY_MARGIN = 1.25;
/** Tamanho mínimo do clipe para usar sua duração por caractere na estimativa do início a frio. */
const MIN_CHARS_FOR_CLIP_RATE = 40;
const LOAD_WINDOW = 5;

export const NEURAL_CAPABILITIES: EngineCapabilities = {
  exactPause: true,
  liveRate: true,
  liveVolume: true,
  seekWithinSegment: true,
};

export const clampSpeed = (rate: number) => Math.min(MAX_SPEED, Math.max(MIN_SPEED, rate || 1));

/** Carga de geração na velocidade `rate`: tempo gerando ÷ tempo tocando, nos últimos trechos. */
export function generationLoad(metrics: SegmentMetrics[], rate: number): number | undefined {
  const recent = metrics.slice(-LOAD_WINDOW).filter((m) => m.audioSec > 0);
  if (!recent.length) return undefined;
  const genMs = recent.reduce((a, m) => a + m.phonemizeMs + m.inferenceMs, 0);
  const playMs = recent.reduce((a, m) => a + ((m.audioSec * m.speed) / clampSpeed(rate)) * 1000, 0);
  return playMs > 0 ? genMs / playMs : undefined;
}

export class NeuralEngine implements SpeechEngine {
  readonly capabilities = NEURAL_CAPABILITIES;
  private worker: WorkerLike | null = null;
  private nextId = 1;
  private loadPromise: Promise<void> | null = null;
  private loadRequest: { id: number; resolve: () => void; reject: (e: Error) => void } | null = null;
  private requests = new Map<number, Entry>();
  private cache = new Map<string, Entry>(); // ordem de inserção = LRU simples
  private protectedKeys = new Set<string>();
  private currentKey: string | null = null;
  /** Primeiro bloco depois do atual (da última janela de pré-geração). */
  private nextKey: string | null = null;
  private speakToken = 0;
  private active: { clip: Clip; token: number } | null = null;
  private rate = 1;
  private volume = 1;
  private learnedChars = 0;
  private learnedSeconds = 0;
  private listeners = new Set<() => void>();
  private state: EngineState;
  private readonly createWorker: () => WorkerLike;
  private readonly audio: AudioOutput;
  private readonly now: () => number;
  readonly profile: EngineProfile;

  constructor(
    createWorker: () => WorkerLike,
    audio: AudioOutput,
    profile: EngineProfile,
    now: () => number = () => performance.now(),
  ) {
    this.createWorker = createWorker;
    this.audio = audio;
    this.profile = profile;
    this.now = now;
    this.state = { presetId: profile.defaultPresetId, status: 'idle', metrics: [] };
  }

  // ---- estado observável (useSyncExternalStore) ----
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  getState = () => this.state;
  private set(patch: Partial<EngineState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  // ---- SpeechEngine ----
  isAvailable(): boolean {
    return typeof Worker !== 'undefined' && typeof WebAssembly === 'object' && typeof Audio !== 'undefined';
  }

  getVoices(): Voice[] {
    return this.profile.voices.map((v, i) => ({ id: v.id, name: v.name, lang: 'pt-BR', isDefault: i === 0, localService: true }));
  }

  onVoicesChanged(): () => void {
    return () => {};
  }

  volumeControllable(): boolean {
    return this.audio.volumeControllable();
  }

  /** Troca o preset (dispositivo/precisão). Reinicia o worker se um modelo diferente já estiver carregado. */
  setPreset(presetId: string) {
    const id = this.profile.normalizePreset(presetId);
    if (id === this.state.presetId) return;
    this.reset();
    this.set({ presetId: id, status: 'idle', progress: undefined, error: undefined, loadInfo: undefined, load: undefined });
  }

  /** Carrega o modelo sob demanda (idempotente: nunca baixa nem inicializa duas vezes). */
  load(): Promise<void> {
    if (this.loadPromise) return this.loadPromise;
    const worker = this.ensureWorker();
    const id = this.nextId++;
    this.set({ status: 'loading', error: undefined, progress: undefined });
    this.loadPromise = new Promise<void>((resolve, reject) => {
      this.loadRequest = { id, resolve, reject };
    });
    this.loadPromise.catch(() => {}); // erro é exposto via estado; quem aguarda trata
    worker.postMessage({ type: 'load', id, presetId: this.state.presetId });
    return this.loadPromise;
  }

  speak(text: string, options: SpeakOptions, handlers: SpeakHandlers, startAt = 0): void {
    this.audio.unlock();
    this.audio.stop();
    const token = ++this.speakToken;
    this.active = null;
    this.rate = clampSpeed(options.rate);
    this.volume = options.volume;
    const startedAt = this.now();
    const entry = this.request(text, this.resolveVoice(options.voiceId), this.genSpeed(this.rate));
    this.currentKey = entry.key;
    this.protectedKeys.add(entry.key);
    const prefetched = entry.done;
    entry.promise.then(
      async (clip) => {
        if (token !== this.speakToken) return;
        // Início a frio (play, busca, troca de voz): garante folga antes de começar, para não parar logo depois.
        if (!prefetched) await this.waitForRunway(clip, text, startAt);
        if (token !== this.speakToken) return;
        this.recordMetrics(text, clip, this.now() - startedAt, prefetched);
        this.active = { clip, token };
        handlers.onStart?.({ duration: clip.seconds * clip.speed });
        if (token !== this.speakToken) return;
        const isCurrent = () => token === this.speakToken;
        this.audio.play({
          wav: clip.wav,
          rate: this.rate / clip.speed,
          volume: this.volume,
          startAt: Math.min(Math.max(0, startAt / clip.speed), Math.max(0, clip.seconds - 0.05)),
          onEnded: () => {
            if (!isCurrent()) return;
            this.active = null;
            handlers.onEnd?.();
          },
          onError: (error) => {
            if (isCurrent()) handlers.onError?.(error);
          },
          onInterrupt: () => {
            if (isCurrent()) handlers.onInterrupt?.();
          },
        });
      },
      (err: Error) => {
        if (token !== this.speakToken) return;
        handlers.onError?.(err.message || 'neural-error');
      },
    );
  }

  /**
   * Mantém pré-gerados os próximos trechos até cobrir o alvo de segundos à frente (adaptativo pela velocidade
   * e pela carga medida do dispositivo). Gerações pendentes fora da nova janela são canceladas.
   */
  prefetch(upcoming: string[], options: SpeakOptions): void {
    const voice = this.resolveVoice(options.voiceId);
    const rate = clampSpeed(options.rate);
    const target = this.aheadTarget(rate);
    this.nextKey = upcoming.length ? `${voice}|${upcoming[0]}` : null;
    const keep = new Set<string>();
    if (this.currentKey) keep.add(this.currentKey);
    let seconds = 0;
    for (let i = 0; i < upcoming.length && i < MAX_AHEAD_SEGMENTS; i++) {
      if (i >= MIN_AHEAD_SEGMENTS && seconds >= target) break;
      const text = upcoming[i]!;
      const entry = this.request(text, voice, this.genSpeed(rate));
      keep.add(entry.key);
      seconds += entry.clip ? (entry.clip.seconds * entry.clip.speed) / rate : (text.length * this.secPerChar()) / rate;
    }
    for (const pending of [...this.requests.values()]) {
      if (!pending.done && !keep.has(pending.key)) this.cancelPending(pending);
    }
    this.protectedKeys = keep;
    this.trimCache();
    this.updateBufferInfo(upcoming, voice, rate, target);
  }

  cancel(): void {
    this.speakToken += 1;
    this.active = null;
    this.currentKey = null;
    this.audio.stop();
    // Descarta gerações ainda na fila do worker; as concluídas ficam no cache.
    for (const pending of [...this.requests.values()]) {
      if (!pending.done) this.cancelPending(pending);
    }
  }

  pause(): boolean {
    if (!this.active) return false;
    this.audio.pause();
    return true;
  }

  resume(): void {
    if (this.active) this.audio.resume();
  }

  setRate(rate: number): void {
    this.rate = clampSpeed(rate);
    if (this.active) this.audio.setRate(this.rate / this.active.clip.speed);
    this.set({ load: generationLoad(this.state.metrics, this.rate) });
  }

  setVolume(volume: number): void {
    this.volume = volume;
    this.audio.setVolume(volume);
  }

  getPosition(): number | undefined {
    return this.active ? this.audio.currentTime() * this.active.clip.speed : undefined;
  }

  seekTo(seconds: number): boolean {
    if (!this.active) return false;
    const { clip } = this.active;
    this.audio.seek(Math.min(Math.max(0, seconds / clip.speed), Math.max(0, clip.seconds - 0.05)));
    return true;
  }

  /** Libera todo o áudio pré-gerado (troca de livro). O modelo continua carregado. */
  releaseBuffer(): void {
    this.cancel();
    this.cache.clear();
    this.protectedKeys.clear();
    this.set({ buffer: undefined });
  }

  /** Encerra o worker e libera memória (troca de preset ou de motor, nova tentativa após erro). */
  reset() {
    this.releaseBuffer();
    this.worker?.terminate();
    this.worker = null;
    this.requests.clear();
    if (this.loadRequest) this.loadRequest.reject(new Error('canceled'));
    this.loadRequest = null;
    this.loadPromise = null;
    // Modelo fora da memória: a interface não deve mais dizer "pronto" (carrega de novo no próximo uso).
    this.set({ status: 'idle', progress: undefined, error: undefined, loadInfo: undefined, load: undefined });
  }

  // ---- internos ----
  private resolveVoice(voiceId?: string): string {
    const voices = this.profile.voices;
    return voices.some((v) => v.id === voiceId) ? voiceId! : voices[0]!.id;
  }

  /** Velocidade de geração pedida ao modelo para a velocidade de reprodução `rate`. */
  private genSpeed(rate: number): number {
    return this.profile.generatesAtRate ? rate : 1;
  }

  /**
   * Espera o próximo bloco se o áudio pronto (o bloco atual) acabar antes da geração estimada dele.
   * Ex.: bloco atual curto ("Ou então...") seguido de um parágrafo longo num dispositivo lento.
   */
  private async waitForRunway(clip: Clip, text: string, startAt: number): Promise<void> {
    const next = this.nextKey ? this.cache.get(this.nextKey) : undefined;
    if (!next || next.done) return;
    const genPerSecond = (clip.result.phonemizeMs + clip.result.inferenceMs) / 1000 / Math.max(0.05, clip.seconds);
    const playSeconds = Math.max(0, clip.seconds - startAt / clip.speed) / (this.rate / clip.speed);
    // No início a frio ainda não há média aprendida: o próprio clipe dá a duração por caractere
    // desta voz (a fala do Kokoro fica perto de 0,06 s/caractere; o padrão de 0,07 superestima).
    const spc =
      this.learnedChars >= 150
        ? this.secPerChar()
        : text.length >= MIN_CHARS_FOR_CLIP_RATE
          ? (clip.seconds * clip.speed) / text.length
          : DEFAULT_SEC_PER_CHAR;
    const nextGenSeconds = ((next.text.length * spc) / next.speed) * genPerSecond;
    if (playSeconds >= nextGenSeconds * RUNWAY_MARGIN) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      next.promise.catch(() => {}),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, MAX_INITIAL_WAIT_MS);
      }),
    ]);
    clearTimeout(timer);
  }

  private secPerChar(): number {
    return this.learnedChars >= 150 ? this.learnedSeconds / this.learnedChars : DEFAULT_SEC_PER_CHAR;
  }

  /** Segundos de reprodução a manter prontos: mais folga quando a geração está perto do limite. */
  private aheadTarget(rate: number): number {
    const load = generationLoad(this.state.metrics, rate);
    if (load === undefined) return AHEAD_BASE_SEC * 1.5;
    return Math.min(AHEAD_MAX_SEC, AHEAD_BASE_SEC / Math.max(0.25, 1 - Math.min(load, 0.75)));
  }

  /** Áudio de um trecho: do cache (qualquer velocidade serve) ou um novo pedido ao worker. */
  private request(text: string, voice: string, speed: number): Entry {
    const key = `${voice}|${text}`;
    const hit = this.cache.get(key);
    if (hit) {
      this.cache.delete(key);
      this.cache.set(key, hit); // marca como recente
      return hit;
    }
    const id = this.nextId++;
    let resolve!: (c: Clip) => void;
    let reject!: (e: Error) => void;
    const promise = new Promise<Clip>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    promise.catch(() => {});
    const entry: Entry = { id, key, text, speed, promise, resolve, reject, done: false };
    this.requests.set(id, entry);
    this.cache.set(key, entry);
    this.load().then(
      () => {
        if (this.requests.get(id) === entry) this.worker?.postMessage({ type: 'generate', id, text, voice, speed });
      },
      (err: Error) => {
        this.requests.delete(id);
        if (this.cache.get(key) === entry) this.cache.delete(key);
        reject(err);
      },
    );
    return entry;
  }

  private cancelPending(entry: Entry) {
    this.worker?.postMessage({ type: 'cancel', id: entry.id });
    if (this.cache.get(entry.key) === entry) this.cache.delete(entry.key);
    this.requests.delete(entry.id);
    entry.reject(new Error('canceled'));
  }

  /** Remove os trechos menos recentes fora da janela até respeitar o teto de memória. */
  private trimCache() {
    let seconds = 0;
    for (const e of this.cache.values()) seconds += e.clip?.seconds ?? 0;
    for (const [key, entry] of [...this.cache]) {
      if (this.cache.size <= CACHE_MAX_ENTRIES && seconds <= CACHE_MAX_SECONDS) break;
      if (this.protectedKeys.has(key) || !entry.done) continue;
      this.cache.delete(key);
      seconds -= entry.clip?.seconds ?? 0;
    }
  }

  private updateBufferInfo(upcoming: string[], voice: string, rate: number, target: number) {
    let readyAhead = 0;
    let readySeconds = 0;
    for (const text of upcoming) {
      const clip = this.cache.get(`${voice}|${text}`)?.clip;
      if (!clip) break;
      readyAhead += 1;
      readySeconds += (clip.seconds * clip.speed) / rate;
    }
    let cachedSeconds = 0;
    for (const e of this.cache.values()) cachedSeconds += e.clip?.seconds ?? 0;
    let pending = 0;
    for (const e of this.requests.values()) if (!e.done) pending += 1;
    this.set({ buffer: { readyAhead, readySeconds, pending, targetSeconds: target, cachedSeconds } });
  }

  private ensureWorker(): WorkerLike {
    if (this.worker) return this.worker;
    const worker = this.createWorker();
    worker.onmessage = (event) => this.onWorkerMessage(event.data);
    worker.onerror = (event) => this.fail(event.message || `Falha no worker do ${this.profile.name}.`);
    this.worker = worker;
    return worker;
  }

  private fail(message: string) {
    if (this.loadRequest) {
      this.loadRequest.reject(new Error(message));
      this.loadRequest = null;
      this.loadPromise = null;
      this.set({ status: 'error', error: message });
    }
    for (const pending of this.requests.values()) pending.reject(new Error(message));
    this.requests.clear();
    this.cache.clear();
  }

  private onWorkerMessage(msg: FromWorker) {
    if (this.loadRequest && msg.id === this.loadRequest.id) {
      if (msg.type === 'progress') {
        this.set({ progress: { stage: msg.stage, loaded: msg.loaded, total: msg.total } });
      } else if (msg.type === 'loaded') {
        this.loadRequest.resolve();
        this.loadRequest = null;
        this.set({ status: 'ready', loadInfo: msg.info, progress: undefined });
      } else if (msg.type === 'error') {
        // Libera o worker com falha para permitir nova tentativa.
        this.fail(msg.message);
        this.worker?.terminate();
        this.worker = null;
      }
      return;
    }
    const entry = this.requests.get(msg.id);
    if (!entry) return; // cancelado: o resultado tardio é descartado
    this.requests.delete(msg.id);
    if (msg.type === 'audio') {
      const { audio: raw, ...result } = msg;
      const processed = this.profile.postprocess?.(raw, msg.sampleRate, entry.text) ?? { samples: raw, trimmedMs: 0 };
      const audio = processed.samples;
      const seconds = audio.length / msg.sampleRate;
      const trimmedMs = processed.trimmedMs;
      const clip: Clip = { wav: wavBlob(audio, msg.sampleRate), seconds, speed: entry.speed, result, trimmedMs };
      entry.done = true;
      entry.clip = clip;
      this.learnedChars += entry.text.length;
      this.learnedSeconds += seconds * entry.speed;
      entry.resolve(clip);
      this.trimCache();
    } else if (msg.type === 'cancelled') {
      if (this.cache.get(entry.key) === entry) this.cache.delete(entry.key);
      entry.reject(new Error('canceled'));
    } else if (msg.type === 'error') {
      if (this.cache.get(entry.key) === entry) this.cache.delete(entry.key);
      entry.reject(new Error(msg.message));
    }
  }

  private recordMetrics(text: string, clip: Clip, latencyMs: number, prefetched: boolean) {
    const r = clip.result;
    const m: SegmentMetrics = {
      chars: text.length,
      phonemes: r.inputUnits ?? r.phonemes.length,
      audioSec: clip.seconds,
      speed: clip.speed,
      phonemizeMs: r.phonemizeMs,
      inferenceMs: r.inferenceMs,
      rtf: clip.seconds > 0 ? (r.phonemizeMs + r.inferenceMs) / (clip.seconds * 1000) : Infinity,
      latencyMs,
      prefetched,
      dropped: r.dropped,
      trimmedMs: clip.trimmedMs,
    };
    const metrics = [...this.state.metrics, m].slice(-METRICS_LIMIT);
    this.set({ metrics, load: generationLoad(metrics, this.rate) });
  }
}
