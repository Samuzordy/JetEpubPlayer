// Estados dos grafos ONNX do Pocket TTS (cache KV do transformer e estado de streaming do decodificador Mimi),
// descritos no bundle.json do export, e leitura dos estados de voz oficiais (.safetensors da Kyutai).

export type StateDtype = 'float32' | 'int64' | 'bool';

export type StateEntry = {
  input_name: string;
  output_name: string;
  module: string;
  key: string;
  dtype: StateDtype;
  fill: 'nan' | 'zeros' | 'ones' | 'empty';
  shape: number[];
};

export type BundleMeta = {
  bundle_name: string;
  sample_rate: number;
  samples_per_frame: number;
  latent_dim: number;
  conditioning_dim: number;
  max_token_per_chunk: number;
  flow_lm_state_manifest: StateEntry[];
  mimi_state_manifest: StateEntry[];
};

export type TensorData = Float32Array | BigInt64Array | Uint8Array;
export type StateTensor = { dtype: StateDtype; data: TensorData; dims: number[] };
export type StateMap = Record<string, StateTensor>;

const size = (shape: number[]) => shape.reduce((a, b) => a * b, 1);

export function filledTensor(entry: StateEntry): StateTensor {
  const n = size(entry.shape);
  let data: TensorData;
  if (entry.dtype === 'int64') data = new BigInt64Array(n);
  else if (entry.dtype === 'bool') data = new Uint8Array(n).fill(entry.fill === 'ones' ? 1 : 0);
  else {
    const f = new Float32Array(n);
    if (entry.fill === 'nan') f.fill(NaN);
    else if (entry.fill === 'ones') f.fill(1);
    data = f;
  }
  return { dtype: entry.dtype, data, dims: entry.shape.slice() };
}

/** Estado inicial (vazio) descrito por um manifesto. */
export function initialState(manifest: StateEntry[]): StateMap {
  const state: StateMap = {};
  for (const e of manifest) state[e.input_name] = filledTensor(e);
  return state;
}

export type SafeTensor = { dtype: string; shape: number[]; data: Float32Array | BigInt64Array };

/** Lê um arquivo .safetensors (cabeçalho JSON + dados little-endian). Suporta F32 e I64. */
export function parseSafetensors(buffer: ArrayBuffer): Record<string, SafeTensor> {
  const view = new DataView(buffer);
  const headerLen = Number(view.getBigUint64(0, true));
  if (headerLen <= 0 || headerLen > buffer.byteLength - 8) throw new Error('Arquivo de voz inválido (safetensors)');
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, headerLen))) as Record<
    string,
    { dtype: string; shape: number[]; data_offsets: [number, number] }
  >;
  const base = 8 + headerLen;
  const out: Record<string, SafeTensor> = {};
  for (const [name, t] of Object.entries(header)) {
    if (name === '__metadata__') continue;
    const [begin, end] = t.data_offsets;
    const bytes = buffer.slice(base + begin, base + end);
    if (t.dtype === 'F32') out[name] = { dtype: t.dtype, shape: t.shape, data: new Float32Array(bytes) };
    else if (t.dtype === 'I64') out[name] = { dtype: t.dtype, shape: t.shape, data: new BigInt64Array(bytes) };
    else throw new Error(`Tipo de tensor não suportado no arquivo de voz: ${t.dtype}`);
  }
  return out;
}

/** Quadros do prompt de voz (tamanho do cache KV gravado no arquivo). */
export function voiceFrames(manifest: StateEntry[], voice: Record<string, SafeTensor>): number {
  const first = manifest.find((e) => e.key === 'cache');
  const src = first && voice[`${first.module}/cache`];
  if (!src) throw new Error('Voz sem cache de atenção');
  return src.shape[2]!;
}

/** Capacidade de cache (múltiplo de 64, no máximo `max`) para `needed` posições. */
export const cacheCapacity = (needed: number, max: number) => Math.min(max, Math.ceil(needed / 64) * 64);

/**
 * Copia um cache [2, 1, capacidade, cabeças, dim] para uma nova capacidade, preservando o prefixo preenchido
 * (posições novas ficam NaN = vazias; o grafo nunca as lê).
 */
export function resizeCache(data: Float32Array, dims: number[], capacity: number): StateTensor {
  const [kv, batch, oldCap, heads, dim] = dims as [number, number, number, number, number];
  const row = heads * dim;
  const keep = Math.min(oldCap, capacity) * row;
  const out = new Float32Array(kv * batch * capacity * row).fill(NaN);
  for (let k = 0; k < kv * batch; k++) {
    out.set(data.subarray(k * oldCap * row, k * oldCap * row + keep), k * capacity * row);
  }
  return { dtype: 'float32', data: out, dims: [kv, batch, capacity, heads, dim] };
}

/**
 * Estado do transformer condicionado pela voz: o cache KV da voz (T quadros) vai para o início de um cache de
 * `capacity` posições (padrão: o tamanho declarado no grafo, 1000; com o eixo dinâmico, só o necessário) e o
 * passo atual recebe o `offset` da voz.
 */
export function voiceState(manifest: StateEntry[], voice: Record<string, SafeTensor>, capacity?: number): StateMap {
  const state = initialState(manifest.filter((e) => e.key !== 'cache'));
  for (const e of manifest) {
    if (e.key === 'cache') {
      const src = voice[`${e.module}/cache`];
      if (!src) throw new Error(`Voz sem o cache de ${e.module}`);
      const [, batch, frames, heads, dim] = src.shape as [number, number, number, number, number];
      const cap = capacity ?? e.shape[2]!;
      if (frames > cap || heads !== e.shape[3] || dim !== e.shape[4] || batch !== 1) {
        throw new Error(`Voz incompatível com o modelo (${src.shape.join('×')})`);
      }
      state[e.input_name] = resizeCache(src.data as Float32Array, src.shape, cap);
    } else if (e.key === 'step') {
      const offset = voice[`${e.module}/offset`];
      if (!offset) throw new Error(`Voz sem o offset de ${e.module}`);
      state[e.input_name] = { dtype: 'int64', data: BigInt64Array.from([BigInt(offset.data[0]!)]), dims: [1] };
    }
  }
  return state;
}
