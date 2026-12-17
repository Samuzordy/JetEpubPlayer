/// <reference lib="webworker" />
// Web Worker do Pocket TTS: tokenização (SentencePiece) + inferência (ONNX Runtime Web, WASM) fora da thread da
// interface. O texto do livro nunca sai do navegador; só o modelo e os estados de voz são baixados (Hugging Face,
// revisões fixas) e guardados na Cache Storage.
//
// Por trecho do modelo (até 50 tokens): o texto vira embeddings (text_conditioner), condiciona o transformer a
// partir do estado da voz (flow_lm_main), e cada quadro de 80 ms é amostrado com 1 passo de fluxo (flow_lm_flow,
// temperatura 0,3) até o fim de fala (EOS) + alguns quadros de pausa; o decodificador Mimi transforma os latentes
// em áudio 24 kHz. Os trechos de uma unidade de narração são concatenados e devolvidos de uma vez.
import type * as Ort from 'onnxruntime-web';
import { fetchCached } from '../neural/fetchCached';
import type { FromWorker, LoadInfo, LoadStage, ToWorker } from '../neural/protocol';
import {
  POCKET_EOS_THRESHOLD,
  POCKET_FILES,
  POCKET_MAX_FRAMES,
  POCKET_MIN_FRAMES_BEFORE_EOS,
  POCKET_SAMPLE_RATE,
  POCKET_TEMPERATURE,
  pocketFileUrl,
  pocketVoiceUrl,
  POCKET_VOICES,
  type PocketGraph,
} from './config';
import { makeAxesSymbolic, type SymbolicAxis } from './onnxPatch';
import { SentencePiece } from './sentencepiece';
import {
  cacheCapacity,
  initialState,
  parseSafetensors,
  resizeCache,
  voiceFrames,
  voiceState,
  type BundleMeta,
  type SafeTensor,
  type StateEntry,
  type StateTensor,
} from './state';
import { chunkForPocket } from './text';

declare const self: DedicatedWorkerGlobalScope;

const CACHE_NAME = 'pocket-tts-assets-v1';
/** Quadros decodificados por vez pelo Mimi (como o export de referência). */
const DECODE_BLOCK = 12;
/** Cede ao event loop a cada N quadros, para os cancelamentos chegarem durante a geração. */
const YIELD_EVERY = 3;
/** Silêncio devolvido para uma unidade sem nada pronunciável (ex.: "* * *"). */
const EMPTY_UNIT_SECONDS = 0.3;

let ort: typeof Ort | null = null;
let sessions: Record<PocketGraph, Ort.InferenceSession> | null = null;
let tokenizer: SentencePiece | null = null;
let meta: BundleMeta | null = null;
let lastInfo: LoadInfo | null = null;
/** Voz em uso (compacta: ~6 MB, o cache KV do prompt de voz). */
let currentVoice: { name: string; tensors: Record<string, SafeTensor>; frames: number } | null = null;
const cancelled = new Set<number>();
let chain: Promise<void> = Promise.resolve();

const post = (msg: FromWorker, transfer: Transferable[] = []) => self.postMessage(msg, transfer);

class Cancelled extends Error {}

async function handleLoad(id: number, presetId: string) {
  if (sessions && lastInfo) return post({ type: 'loaded', id, info: lastInfo });
  const t0 = performance.now();
  const stageMs: Partial<Record<LoadStage, number>> = {};
  const stage = async <T>(name: LoadStage, fn: () => Promise<T>): Promise<T> => {
    const s = performance.now();
    post({ type: 'progress', id, stage: name, loaded: 0, total: 0 });
    const r = await fn();
    stageMs[name] = Math.round(performance.now() - s);
    return r;
  };
  let fromCache = true;
  let modelBytes = 0;

  const runtime = (ort = await stage('runtime', () => import('onnxruntime-web/wasm')));
  const threads = self.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1;
  runtime.env.wasm.numThreads = threads;
  runtime.env.logLevel = 'error';

  await stage('tokenizer', async () => {
    const [bundle, tok] = await Promise.all(
      (['bundle', 'tokenizer'] as const).map((k) =>
        fetchCached(CACHE_NAME, pocketFileUrl(POCKET_FILES[k].file), () => {}, POCKET_FILES[k].sha256),
      ),
    );
    fromCache &&= bundle!.fromCache && tok!.fromCache;
    modelBytes += bundle!.data.byteLength + tok!.data.byteLength;
    meta = JSON.parse(new TextDecoder().decode(bundle!.data)) as BundleMeta;
    tokenizer = new SentencePiece(new Uint8Array(tok!.data));
  });

  const graphs: PocketGraph[] = ['textConditioner', 'flowMain', 'flowStep', 'decoder'];
  const total = graphs.reduce((a, g) => a + POCKET_FILES[g].bytes, 0);
  const loaded: Record<string, number> = {};
  const buffers = await stage('model', () =>
    Promise.all(
      graphs.map(async (g) => {
        const r = await fetchCached(
          CACHE_NAME,
          pocketFileUrl(POCKET_FILES[g].file),
          (l) => {
            loaded[g] = l;
            post({ type: 'progress', id, stage: 'model', loaded: Object.values(loaded).reduce((a, b) => a + b, 0), total });
          },
          POCKET_FILES[g].sha256,
        );
        fromCache &&= r.fromCache;
        modelBytes += r.data.byteLength;
        return r.data;
      }),
    ),
  );

  const bundle = meta!;
  sessions = await stage('session', async () => {
    const out = {} as Record<PocketGraph, Ort.InferenceSession>;
    // Uma sessão por vez: criar em paralelo multiplica o pico de memória (ruim no iPhone).
    for (let i = 0; i < graphs.length; i++) {
      const g = graphs[i]!;
      const bytes = patchGraph(g, new Uint8Array(buffers[i]!), bundle);
      out[g] = await runtime.InferenceSession.create(bytes, {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
        logSeverityLevel: 3,
      });
      buffers[i] = new ArrayBuffer(0);
    }
    return out;
  });

  const info: LoadInfo = (lastInfo = {
    device: 'wasm',
    presetId,
    threads,
    crossOriginIsolated: self.crossOriginIsolated,
    modelBytes,
    modelFromCache: fromCache,
    totalMs: Math.round(performance.now() - t0),
    stageMs,
  });
  post({ type: 'loaded', id, info });
}

/** Caches do transformer: posições declaradas fixas em 1000 viram eixo dinâmico (ver onnxPatch.ts). */
const isFlowCache = (e: StateEntry) => e.key === 'cache';
/** Caches do codificador Mimi presentes no grafo do decodificador: só passam adiante (Identity), vão vazios. */
const isPassthroughCache = (e: StateEntry) => e.key === 'cache' && e.module.startsWith('encoder_transformer');

function patchGraph(graph: PocketGraph, bytes: Uint8Array, bundle: BundleMeta): Uint8Array {
  const targets = new Map<string, SymbolicAxis>();
  if (graph === 'flowMain') {
    for (const e of bundle.flow_lm_state_manifest.filter(isFlowCache)) {
      targets.set(e.input_name, { axis: 2, param: 'cache_len' }).set(e.output_name, { axis: 2, param: 'cache_len' });
    }
  } else if (graph === 'decoder') {
    for (const e of bundle.mimi_state_manifest.filter(isPassthroughCache)) {
      targets.set(e.input_name, { axis: 3, param: 'unused_len' }).set(e.output_name, { axis: 3, param: 'unused_len' });
    }
  }
  return targets.size ? makeAxesSymbolic(bytes, targets) : bytes;
}

async function getVoice(name: string) {
  if (currentVoice?.name === name) return currentVoice;
  if (!meta) throw new Error('Modelo Pocket TTS não carregado.');
  currentVoice = null;
  const voice = POCKET_VOICES.find((v) => v.id === name);
  if (!voice) throw new Error(`Voz desconhecida: ${name}`);
  const { data } = await fetchCached(CACHE_NAME, pocketVoiceUrl(name), () => {}, voice.sha256);
  const tensors = parseSafetensors(data);
  currentVoice = { name, tensors, frames: voiceFrames(meta.flow_lm_state_manifest, tensors) };
  return currentVoice;
}

const yieldToEventLoop = () =>
  new Promise<void>((resolve) => {
    // MessageChannel não sofre o atraso mínimo de 4 ms do setTimeout aninhado.
    const channel = new MessageChannel();
    channel.port1.onmessage = () => resolve();
    channel.port2.postMessage(null);
  });

function toOrt(runtime: typeof Ort, t: StateTensor): Ort.Tensor {
  return new runtime.Tensor(t.dtype, t.data, t.dims);
}

function gaussian(std: number): number {
  let u = 0;
  while (u === 0) u = Math.random();
  const v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v) * std;
}

type ChunkResult = { audio: Float32Array[]; tokens: number; tokenizeMs: number };

/** Tempo acumulado por grafo no trecho atual (métricas técnicas). */
const timings = { mainMs: 0, flowMs: 0, decodeMs: 0, frames: 0 };
async function timed<T>(key: 'mainMs' | 'flowMs' | 'decodeMs', fn: () => Promise<T>): Promise<T> {
  const t = performance.now();
  const r = await fn();
  timings[key] += performance.now() - t;
  return r;
}

/** Gera um trecho do modelo a partir do estado da voz. */
async function generateChunk(
  id: number,
  text: string,
  framesAfterEos: number,
  voice: { tensors: Record<string, SafeTensor>; frames: number },
): Promise<ChunkResult> {
  const runtime = ort!;
  const s = sessions!;
  const m = meta!;
  const t0 = performance.now();
  const ids = tokenizer!.encode(text);
  const tokenizeMs = performance.now() - t0;

  const flowManifest = m.flow_lm_state_manifest;
  const mimiManifest = m.mimi_state_manifest;
  const maxCache = flowManifest.find(isFlowCache)!.shape[2]!;
  // Cache inicial: voz + texto + duração provável (~3 quadros por token) + folga; cresce se precisar.
  let step = voice.frames;
  const initial = voiceState(flowManifest, voice.tensors, cacheCapacity(step + ids.length * 4 + 64, maxCache));
  let flowState: Record<string, Ort.Tensor> = {};
  for (const e of flowManifest) flowState[e.input_name] = toOrt(runtime, initial[e.input_name]!);
  /** Garante espaço para `len` posições a partir do passo atual (copia o prefixo para um cache maior). */
  const ensureCapacity = (len: number): boolean => {
    const cap = flowState[flowManifest.find(isFlowCache)!.input_name]!.dims[2]!;
    if (step + len <= cap) return true;
    if (step + len > maxCache) return false;
    const next = cacheCapacity(step + len + 64, maxCache);
    for (const e of flowManifest.filter(isFlowCache)) {
      const t = flowState[e.input_name]!;
      flowState[e.input_name] = toOrt(runtime, resizeCache(t.data as Float32Array, [...t.dims], next));
    }
    return true;
  };
  const mimiInit = initialState(
    mimiManifest.map((e) => (isPassthroughCache(e) ? { ...e, shape: e.shape.map((d, i) => (i === 3 ? 0 : d)) } : e)),
  );
  let mimiState: Record<string, Ort.Tensor> = {};
  for (const e of mimiManifest) mimiState[e.input_name] = toOrt(runtime, mimiInit[e.input_name]!);
  const nextState = (manifest: typeof flowManifest, out: Ort.InferenceSession.OnnxValueMapType) => {
    const next: Record<string, Ort.Tensor> = {};
    for (const e of manifest) next[e.input_name] = out[e.output_name] as Ort.Tensor;
    return next;
  };

  const tokens = new runtime.Tensor('int64', BigInt64Array.from(ids, (n) => BigInt(n)), [1, ids.length]);
  const embeddings = (await s.textConditioner.run({ token_ids: tokens })).embeddings as Ort.Tensor;
  const emptySeq = new runtime.Tensor('float32', new Float32Array(0), [1, 0, m.latent_dim]);
  const emptyText = new runtime.Tensor('float32', new Float32Array(0), [1, 0, m.conditioning_dim]);
  if (!ensureCapacity(ids.length)) throw new Error('Trecho longo demais para o contexto do modelo.');
  flowState = nextState(flowManifest, await s.flowMain.run({ sequence: emptySeq, text_embeddings: embeddings, ...flowState }));
  step += ids.length;

  const sTensor = new runtime.Tensor('float32', new Float32Array([0]), [1, 1]);
  const tTensor = new runtime.Tensor('float32', new Float32Array([1]), [1, 1]);
  const std = Math.sqrt(POCKET_TEMPERATURE);
  let current = new runtime.Tensor('float32', new Float32Array(m.latent_dim).fill(NaN), [1, 1, m.latent_dim]);
  const pending: Float32Array[] = [];
  const audio: Float32Array[] = [];
  let eosStep: number | null = null;

  const decode = async () => {
    if (!pending.length) return;
    const latents = new Float32Array(pending.length * m.latent_dim);
    pending.forEach((l, i) => latents.set(l, i * m.latent_dim));
    const out = await timed('decodeMs', () => s.decoder.run({
      latent: new runtime.Tensor('float32', latents, [1, pending.length, m.latent_dim]),
      ...mimiState,
    }));
    mimiState = nextState(mimiManifest, out);
    audio.push(new Float32Array((out.audio_frame as Ort.Tensor).data as Float32Array));
    pending.length = 0;
  };

  for (let step = 0; step < POCKET_MAX_FRAMES; step++) {
    if (step % YIELD_EVERY === 0) {
      await yieldToEventLoop();
      if (cancelled.has(id)) throw new Cancelled();
    }
    if (!ensureCapacity(1)) break; // contexto do modelo esgotado (não acontece com trechos de até 50 tokens)
    const out = await timed('mainMs', () => s.flowMain.run({ sequence: current, text_embeddings: emptyText, ...flowState }));
    timings.frames += 1;
    step += 1;
    flowState = nextState(flowManifest, out);
    const eosLogit = ((out.eos_logit as Ort.Tensor).data as Float32Array)[0]!;
    if (eosStep === null && step >= POCKET_MIN_FRAMES_BEFORE_EOS && eosLogit > POCKET_EOS_THRESHOLD) eosStep = step;
    if (eosStep !== null && step >= eosStep + framesAfterEos) break;

    const x = new Float32Array(m.latent_dim);
    for (let i = 0; i < x.length; i++) x[i] = gaussian(std);
    const flow = await timed('flowMs', () => s.flowStep.run({
      c: out.conditioning as Ort.Tensor,
      s: sTensor,
      t: tTensor,
      x: new runtime.Tensor('float32', x, [1, m.latent_dim]),
    }));
    const dir = (flow.flow_dir as Ort.Tensor).data as Float32Array;
    for (let i = 0; i < x.length; i++) x[i]! += dir[i]!;
    pending.push(x);
    current = new runtime.Tensor('float32', x, [1, 1, m.latent_dim]);
    if (pending.length >= DECODE_BLOCK) await decode();
  }
  await decode();
  return { audio, tokens: ids.length, tokenizeMs };
}

async function handleGenerate(id: number, text: string, voiceName: string) {
  if (!sessions || !tokenizer || !meta || !ort) throw new Error('Modelo Pocket TTS não carregado.');
  const t0 = performance.now();
  const tk = tokenizer;
  const chunks = chunkForPocket(text, (s) => tk.encode(s).length);
  const prepMs = performance.now() - t0;
  const voice = await getVoice(voiceName);
  timings.mainMs = timings.flowMs = timings.decodeMs = timings.frames = 0;
  const parts: Float32Array[] = [];
  let tokens = 0;
  let tokenizeMs = prepMs;
  try {
    for (const chunk of chunks) {
      const r = await generateChunk(id, chunk.text, chunk.framesAfterEos, voice);
      parts.push(...r.audio);
      tokens += r.tokens;
      tokenizeMs += r.tokenizeMs;
    }
  } catch (err) {
    if (err instanceof Cancelled) {
      cancelled.delete(id);
      return post({ type: 'cancelled', id });
    }
    throw err;
  }
  if (!parts.length) parts.push(new Float32Array(Math.round(EMPTY_UNIT_SECONDS * POCKET_SAMPLE_RATE)));
  const audio = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    audio.set(p, offset);
    offset += p.length;
  }
  const totalMs = performance.now() - t0;
  post(
    {
      type: 'audio',
      id,
      sampleRate: POCKET_SAMPLE_RATE,
      audio,
      phonemes: '',
      inputUnits: tokens,
      dropped: [],
      truncated: false,
      phonemizeMs: tokenizeMs,
      inferenceMs: totalMs - tokenizeMs,
      timings: { ...timings },
    },
    [audio.buffer],
  );
}

self.onmessage = (event: MessageEvent<ToWorker>) => {
  const msg = event.data;
  if (msg.type === 'cancel') {
    cancelled.add(msg.id);
    return;
  }
  // Uma operação por vez: as sessões ONNX não aceitam execuções concorrentes.
  chain = chain.then(async () => {
    await yieldToEventLoop();
    try {
      if (msg.type === 'load') {
        await handleLoad(msg.id, msg.presetId);
      } else if (cancelled.delete(msg.id)) {
        post({ type: 'cancelled', id: msg.id });
      } else {
        await handleGenerate(msg.id, msg.text, msg.voice);
      }
    } catch (err) {
      post({ type: 'error', id: msg.id, message: err instanceof Error ? err.message : String(err) });
    }
  });
};
