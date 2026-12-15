// Mensagens entre a thread principal (KokoroEngine) e o Web Worker (kokoro.worker.ts).
import type { KokoroDevice } from './config';

export type LoadStage = 'phonemizer' | 'runtime' | 'model' | 'session';

export type ToWorker =
  | { type: 'load'; id: number; presetId: string }
  | { type: 'generate'; id: number; text: string; voice: string; speed: number }
  | { type: 'cancel'; id: number };

export type LoadInfo = {
  device: KokoroDevice;
  presetId: string;
  threads: number;
  crossOriginIsolated: boolean;
  modelBytes: number;
  modelFromCache: boolean;
  totalMs: number;
  stageMs: Partial<Record<LoadStage, number>>;
};

export type GenerateResult = {
  audio: Float32Array;
  sampleRate: number;
  phonemes: string;
  dropped: string[];
  truncated: boolean;
  phonemizeMs: number;
  inferenceMs: number;
};

export type FromWorker =
  | { type: 'progress'; id: number; stage: LoadStage; loaded: number; total: number }
  | { type: 'loaded'; id: number; info: LoadInfo }
  | ({ type: 'audio'; id: number } & GenerateResult)
  | { type: 'cancelled'; id: number }
  | { type: 'error'; id: number; message: string };
