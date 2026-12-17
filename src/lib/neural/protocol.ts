// Mensagens entre a thread principal (NeuralEngine) e os Web Workers dos modelos neurais
// (kokoro.worker.ts, pocket.worker.ts). O protocolo é o mesmo para os dois modelos.

export type LoadStage = 'phonemizer' | 'tokenizer' | 'runtime' | 'model' | 'session' | 'voice';

export type Device = 'wasm' | 'webgpu';

export type ToWorker =
  | { type: 'load'; id: number; presetId: string }
  | { type: 'generate'; id: number; text: string; voice: string; speed: number }
  | { type: 'cancel'; id: number };

export type LoadInfo = {
  device: Device;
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
  /** Kokoro: fonemas gerados. Pocket TTS: vazio (o modelo recebe tokens de texto). */
  phonemes: string;
  /** Unidades de entrada do modelo (fonemas no Kokoro, tokens de texto no Pocket TTS). */
  inputUnits?: number;
  dropped: string[];
  truncated: boolean;
  /** Preparação do texto (fonemização no Kokoro, tokenização no Pocket TTS). */
  phonemizeMs: number;
  inferenceMs: number;
  /** Detalhe da inferência por etapa (ms), quando o modelo informa. */
  timings?: Record<string, number>;
};

export type FromWorker =
  | { type: 'progress'; id: number; stage: LoadStage; loaded: number; total: number }
  | { type: 'loaded'; id: number; info: LoadInfo }
  | ({ type: 'audio'; id: number } & GenerateResult)
  | { type: 'cancelled'; id: number }
  | { type: 'error'; id: number; message: string };
