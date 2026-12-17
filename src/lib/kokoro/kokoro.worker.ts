/// <reference lib="webworker" />
// Web Worker do Kokoro: fonemização (espeak-ng) + inferência (ONNX Runtime Web) fora da thread da interface.
// O texto do livro nunca sai do navegador; só o modelo e as vozes são baixados (Hugging Face, revisão fixa).
import espeakDataUrl from '@echogarden/espeak-ng-emscripten/espeak-ng.data?url';
import type * as Ort from 'onnxruntime-web';
import { KOKORO_SAMPLE_RATE, modelUrl, presetById, voiceUrl, type KokoroPreset } from './config';
import { loadEspeak } from './espeak';
import { phonemizeWith, type EspeakIpa } from './phonemize';
import type { FromWorker, LoadInfo, LoadStage, ToWorker } from './protocol';
import { styleForLength, tokenizePhonemes } from './tokenize';
import { pauseTargetsFor, trimSilence } from '../audio/silence';
import { splitLong } from '../text/segment';

declare const self: DedicatedWorkerGlobalScope;

const CACHE_NAME = 'kokoro-assets-v1';

let ort: typeof Ort | null = null;
let session: Ort.InferenceSession | null = null;
let espeak: EspeakIpa | null = null;
let loadedPreset: KokoroPreset | null = null;
let lastInfo: LoadInfo | null = null;
const voices = new Map<string, Float32Array>();
const cancelled = new Set<number>();
let chain: Promise<void> = Promise.resolve();

const post = (msg: FromWorker, transfer: Transferable[] = []) => self.postMessage(msg, transfer);

/** Baixa um arquivo com progresso, usando a Cache Storage para não baixar de novo. */
async function fetchCached(
  url: string,
  onProgress: (loaded: number, total: number) => void,
): Promise<{ data: ArrayBuffer; fromCache: boolean }> {
  let cache: Cache | null = null;
  try {
    cache = await caches.open(CACHE_NAME);
    const hit = await cache.match(url);
    if (hit) {
      const data = await hit.arrayBuffer();
      onProgress(data.byteLength, data.byteLength);
      return { data, fromCache: true };
    }
  } catch {
    // Cache Storage indisponível (ex.: navegação privada): segue sem cache
  }

  const response = await fetch(url, { mode: 'cors', credentials: 'omit' });
  if (!response.ok) throw new Error(`Falha ao baixar ${url.split('/').pop()} (HTTP ${response.status})`);
  const total = Number(response.headers.get('content-length')) || 0;
  const reader = response.body?.getReader();
  let data: ArrayBuffer;
  if (!reader) {
    data = await response.arrayBuffer();
  } else {
    const parts: Uint8Array[] = [];
    let loaded = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      loaded += value.byteLength;
      onProgress(loaded, total);
    }
    const out = new Uint8Array(loaded);
    let offset = 0;
    for (const p of parts) {
      out.set(p, offset);
      offset += p.byteLength;
    }
    data = out.buffer;
  }
  if (cache) {
    try {
      await cache.put(url, new Response(data, { headers: { 'content-type': 'application/octet-stream' } }));
    } catch {
      // Cota excedida: funciona, mas baixará de novo na próxima visita.
    }
  }
  return { data, fromCache: false };
}

async function handleLoad(id: number, presetId: string) {
  const preset = presetById(presetId);
  if (session && lastInfo && loadedPreset?.id === preset.id) return post({ type: 'loaded', id, info: lastInfo });
  // Trocar de preset reinicia o worker (feito pelo KokoroEngine); aqui só carregamos uma vez.
  const t0 = performance.now();
  const stageMs: Partial<Record<LoadStage, number>> = {};
  const stage = async <T>(name: LoadStage, fn: () => Promise<T>): Promise<T> => {
    const s = performance.now();
    post({ type: 'progress', id, stage: name, loaded: 0, total: 0 });
    const r = await fn();
    stageMs[name] = Math.round(performance.now() - s);
    return r;
  };

  espeak ??= await stage('phonemizer', async () => {
    const { data } = await fetchCached(new URL(espeakDataUrl, self.location.href).href, (loaded, total) =>
      post({ type: 'progress', id, stage: 'phonemizer', loaded, total }),
    );
    return loadEspeak(data);
  });
  ort = await stage('runtime', async () =>
    preset.device === 'webgpu' ? await import('onnxruntime-web/webgpu') : await import('onnxruntime-web/wasm'),
  );
  if (preset.device === 'webgpu' && !('gpu' in navigator && (await navigator.gpu.requestAdapter()))) {
    throw new Error('WebGPU indisponível neste navegador/dispositivo. Use o modo CPU (WASM).');
  }
  const threads = self.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1;
  ort.env.wasm.numThreads = threads;
  // Avisos esperados (ex.: nós de forma atribuídos à CPU no WebGPU) não devem poluir o console.
  ort.env.logLevel = 'error';

  const model = await stage('model', () =>
    fetchCached(modelUrl(preset), (loaded, total) => post({ type: 'progress', id, stage: 'model', loaded, total })),
  );
  const runtime = ort;
  session = await stage('session', () =>
    runtime.InferenceSession.create(new Uint8Array(model.data), {
      executionProviders: [preset.device],
      graphOptimizationLevel: 'all',
      logSeverityLevel: 3,
    }),
  );
  loadedPreset = preset;
  const info: LoadInfo = (lastInfo = {
    device: preset.device,
    presetId: preset.id,
    threads,
    crossOriginIsolated: self.crossOriginIsolated,
    modelBytes: model.data.byteLength,
    modelFromCache: model.fromCache,
    totalMs: Math.round(performance.now() - t0),
    stageMs,
  });
  post({ type: 'loaded', id, info });
}

async function getVoice(name: string): Promise<Float32Array> {
  const cached = voices.get(name);
  if (cached) return cached;
  const { data } = await fetchCached(voiceUrl(name), () => {});
  const voice = new Float32Array(data);
  voices.set(name, voice);
  return voice;
}

type Synth = { audio: Float32Array; phonemes: string; dropped: string[]; truncated: boolean; phonemizeMs: number; inferenceMs: number };

/**
 * Gera o áudio de um texto. Se os fonemas passarem do limite do modelo (510; ex.: números por extenso),
 * divide o texto em pontuação/espaço e concatena os pedaços, em vez de truncar (o que cortaria palavras).
 */
async function synthesize(text: string, voice: string, speed: number, depth = 0): Promise<Synth> {
  if (!session || !ort || !espeak) throw new Error('Modelo Kokoro não carregado.');
  const t0 = performance.now();
  const phonemes = phonemizeWith(espeak, text);
  const { ids, dropped, truncated } = tokenizePhonemes(phonemes);
  const t1 = performance.now();
  if (truncated && depth < 4) {
    const pieces = splitLong(text, Math.ceil(text.length / 2) + 10);
    if (pieces.length > 1) {
      const parts: Synth[] = [];
      for (const piece of pieces) parts.push(await synthesize(piece, voice, speed, depth + 1));
      // Junta os pedaços com as mesmas pausas de fronteira usadas entre blocos (sem silêncio extra do modelo).
      const trimmed = parts.map((p, i) => trimSilence(p.audio, KOKORO_SAMPLE_RATE, pauseTargetsFor(pieces[i]!)).samples);
      const audio = new Float32Array(trimmed.reduce((n, a) => n + a.length, 0));
      let offset = 0;
      for (const a of trimmed) {
        audio.set(a, offset);
        offset += a.length;
      }
      return {
        audio,
        phonemes: parts.map((p) => p.phonemes).join(' '),
        dropped: parts.flatMap((p) => p.dropped),
        truncated: parts.some((p) => p.truncated),
        phonemizeMs: parts.reduce((n, p) => n + p.phonemizeMs, t1 - t0),
        inferenceMs: parts.reduce((n, p) => n + p.inferenceMs, 0),
      };
    }
  }
  const style = styleForLength(await getVoice(voice), ids.length);
  const t2 = performance.now();
  const output = await session.run({
    input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, (n) => BigInt(n)), [1, ids.length]),
    style: new ort.Tensor('float32', style, [1, style.length]),
    speed: new ort.Tensor('float32', new Float32Array([speed]), [1]),
  });
  const waveform = output[session.outputNames[0]!];
  if (!waveform) throw new Error('Saída do modelo vazia.');
  const audio = new Float32Array(waveform.data as Float32Array); // cópia transferível
  return { audio, phonemes, dropped, truncated, phonemizeMs: t1 - t0, inferenceMs: performance.now() - t2 };
}

async function handleGenerate(id: number, text: string, voice: string, speed: number) {
  if (cancelled.delete(id)) return post({ type: 'cancelled', id });
  const r = await synthesize(text, voice, speed);
  post({ type: 'audio', id, sampleRate: KOKORO_SAMPLE_RATE, ...r }, [r.audio.buffer]);
}

const yieldToEventLoop = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

self.onmessage = (event: MessageEvent<ToWorker>) => {
  const msg = event.data;
  if (msg.type === 'cancel') {
    cancelled.add(msg.id);
    return;
  }
  // Uma operação por vez: a sessão ONNX não aceita execuções concorrentes.
  chain = chain.then(async () => {
    // A inferência WASM bloqueia esta thread e a fila avança por microtarefas: sem ceder ao event loop,
    // as mensagens `cancel` só seriam lidas quando a fila esvaziasse (trechos obsoletos seriam gerados).
    await yieldToEventLoop();
    try {
      if (msg.type === 'load') {
        await handleLoad(msg.id, msg.presetId);
      } else if (cancelled.delete(msg.id)) {
        post({ type: 'cancelled', id: msg.id });
      } else {
        await handleGenerate(msg.id, msg.text, msg.voice, msg.speed);
      }
    } catch (err) {
      post({ type: 'error', id: msg.id, message: err instanceof Error ? err.message : String(err) });
    }
  });
};
