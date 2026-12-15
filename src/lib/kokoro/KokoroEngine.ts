// SpeechEngine baseado no Kokoro-82M: gera o áudio no Web Worker e toca via Web Audio.
// Mantém um pequeno cache de trechos gerados para que o próximo trecho (prefetch) toque sem espera.
import type { SpeakHandlers, SpeakOptions, SpeechEngine, Voice } from '../speech/SpeechEngine';
import {
  DEFAULT_PRESET_ID,
  KOKORO_MAX_SPEED,
  KOKORO_MIN_SPEED,
  KOKORO_PT_VOICES,
  presetById,
} from './config';
import type { FromWorker, GenerateResult, LoadInfo, LoadStage, ToWorker } from './protocol';

export type WorkerLike = {
  postMessage(message: ToWorker): void;
  onmessage: ((event: MessageEvent<FromWorker>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  terminate(): void;
};

export interface AudioOutput {
  /** Chamado de forma síncrona no gesto do usuário (desbloqueio de áudio no iOS). */
  unlock(): void;
  play(samples: Float32Array, sampleRate: number, volume: number, onEnded: () => void): void;
  stop(): void;
}

export type SegmentMetrics = {
  chars: number;
  phonemes: number;
  audioSec: number;
  phonemizeMs: number;
  inferenceMs: number;
  /** (fonemização + inferência) / duração do áudio. < 1 significa mais rápido que tempo real. */
  rtf: number;
  /** Do pedido de fala até o início da reprodução (≈0 quando o trecho foi pré-gerado). */
  latencyMs: number;
  prefetched: boolean;
  dropped: string[];
};

export type KokoroState = {
  presetId: string;
  status: 'idle' | 'loading' | 'ready' | 'error';
  progress?: { stage: LoadStage; loaded: number; total: number };
  error?: string;
  loadInfo?: LoadInfo;
  metrics: SegmentMetrics[];
};

type Pending = {
  id: number;
  key: string;
  promise: Promise<GenerateResult>;
  resolve: (r: GenerateResult) => void;
  reject: (e: Error) => void;
  done: boolean;
  requestedAt: number;
};

const CACHE_LIMIT = 6;
const METRICS_LIMIT = 30;

export const clampSpeed = (rate: number) => Math.min(KOKORO_MAX_SPEED, Math.max(KOKORO_MIN_SPEED, rate || 1));

export class KokoroEngine implements SpeechEngine {
  private worker: WorkerLike | null = null;
  private nextId = 1;
  private loadPromise: Promise<void> | null = null;
  private loadRequest: { id: number; resolve: () => void; reject: (e: Error) => void } | null = null;
  private requests = new Map<number, Pending>();
  private cache = new Map<string, Pending>(); // ordem de inserção = LRU simples
  private speakToken = 0;
  private listeners = new Set<() => void>();
  private state: KokoroState = { presetId: DEFAULT_PRESET_ID, status: 'idle', metrics: [] };
  private readonly createWorker: () => WorkerLike;
  private readonly audio: AudioOutput;
  private readonly now: () => number;

  constructor(createWorker: () => WorkerLike, audio: AudioOutput, now: () => number = () => performance.now()) {
    this.createWorker = createWorker;
    this.audio = audio;
    this.now = now;
  }

  // ---- estado observável (useSyncExternalStore) ----
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  getState = () => this.state;
  private set(patch: Partial<KokoroState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  // ---- SpeechEngine ----
  isAvailable(): boolean {
    return typeof Worker !== 'undefined' && typeof WebAssembly === 'object' && typeof AudioContext !== 'undefined';
  }

  getVoices(): Voice[] {
    return KOKORO_PT_VOICES.map((v, i) => ({ id: v.id, name: v.name, lang: 'pt-BR', isDefault: i === 0, localService: true }));
  }

  onVoicesChanged(): () => void {
    return () => {};
  }

  /** Troca o preset (dispositivo/precisão). Reinicia o worker se um modelo diferente já estiver carregado. */
  setPreset(presetId: string) {
    const id = presetById(presetId).id;
    if (id === this.state.presetId) return;
    this.reset();
    this.set({ presetId: id, status: 'idle', progress: undefined, error: undefined, loadInfo: undefined });
  }

  /** Carrega o modelo sob demanda (idempotente). */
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

  speak(text: string, options: SpeakOptions, handlers: SpeakHandlers): void {
    this.audio.unlock();
    this.audio.stop();
    const token = ++this.speakToken;
    const startedAt = this.now();
    const voice = this.resolveVoice(options.voiceId);
    const speed = clampSpeed(options.rate);
    const entry = this.request(text, voice, speed);
    const prefetched = entry.done;
    entry.promise.then(
      (result) => {
        if (token !== this.speakToken) return;
        this.recordMetrics(text, result, this.now() - startedAt, prefetched);
        handlers.onStart?.();
        this.audio.play(result.audio, result.sampleRate, options.volume, () => {
          if (token === this.speakToken) handlers.onEnd?.();
        });
      },
      (err: Error) => {
        if (token !== this.speakToken) return;
        handlers.onError?.(err.message || 'kokoro-error');
      },
    );
  }

  prefetch(text: string, options: SpeakOptions): void {
    this.request(text, this.resolveVoice(options.voiceId), clampSpeed(options.rate)).promise.catch(() => {});
  }

  cancel(): void {
    this.speakToken += 1;
    this.audio.stop();
    // Descarta gerações ainda na fila do worker; as concluídas ficam no cache.
    for (const pending of this.requests.values()) {
      if (pending.done) continue;
      this.worker?.postMessage({ type: 'cancel', id: pending.id });
      this.cache.delete(pending.key);
      this.requests.delete(pending.id);
      pending.reject(new Error('canceled'));
    }
  }

  /** Encerra o worker e libera memória (troca de preset ou erro irrecuperável). */
  reset() {
    this.cancel();
    this.worker?.terminate();
    this.worker = null;
    this.cache.clear();
    this.requests.clear();
    if (this.loadRequest) this.loadRequest.reject(new Error('canceled'));
    this.loadRequest = null;
    this.loadPromise = null;
  }

  // ---- internos ----
  private resolveVoice(voiceId?: string): string {
    return KOKORO_PT_VOICES.some((v) => v.id === voiceId) ? voiceId! : KOKORO_PT_VOICES[0].id;
  }

  private request(text: string, voice: string, speed: number): Pending {
    const key = `${voice}|${speed}|${text}`;
    const hit = this.cache.get(key);
    if (hit) {
      this.cache.delete(key);
      this.cache.set(key, hit); // marca como recente
      return hit;
    }
    const id = this.nextId++;
    let resolve!: (r: GenerateResult) => void;
    let reject!: (e: Error) => void;
    const promise = new Promise<GenerateResult>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    const pending: Pending = { id, key, promise, resolve, reject, done: false, requestedAt: this.now() };
    promise.catch(() => {});
    this.requests.set(id, pending);
    this.cache.set(key, pending);
    this.trimCache();
    this.load().then(
      () => {
        if (this.requests.has(id)) this.worker?.postMessage({ type: 'generate', id, text, voice, speed });
      },
      (err: Error) => {
        this.requests.delete(id);
        this.cache.delete(key);
        reject(err);
      },
    );
    return pending;
  }

  private trimCache() {
    while (this.cache.size > CACHE_LIMIT) {
      const oldest = this.cache.keys().next().value as string;
      this.cache.delete(oldest);
    }
  }

  private ensureWorker(): WorkerLike {
    if (this.worker) return this.worker;
    const worker = this.createWorker();
    worker.onmessage = (event) => this.onWorkerMessage(event.data);
    worker.onerror = (event) => this.fail(event.message || 'Falha no worker do Kokoro.');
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
        const message = msg.message;
        this.fail(message);
        this.worker?.terminate();
        this.worker = null;
      }
      return;
    }
    const pending = this.requests.get(msg.id);
    if (!pending) return;
    this.requests.delete(msg.id);
    if (msg.type === 'audio') {
      pending.done = true;
      pending.resolve(msg);
    } else if (msg.type === 'cancelled') {
      this.cache.delete(pending.key);
      pending.reject(new Error('canceled'));
    } else if (msg.type === 'error') {
      this.cache.delete(pending.key);
      pending.reject(new Error(msg.message));
    }
  }

  private recordMetrics(text: string, r: GenerateResult, latencyMs: number, prefetched: boolean) {
    const audioSec = r.audio.length / r.sampleRate;
    const m: SegmentMetrics = {
      chars: text.length,
      phonemes: r.phonemes.length,
      audioSec,
      phonemizeMs: r.phonemizeMs,
      inferenceMs: r.inferenceMs,
      rtf: audioSec > 0 ? (r.phonemizeMs + r.inferenceMs) / (audioSec * 1000) : Infinity,
      latencyMs,
      prefetched,
      dropped: r.dropped,
    };
    this.set({ metrics: [...this.state.metrics, m].slice(-METRICS_LIMIT) });
  }
}
