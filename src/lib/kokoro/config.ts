// Configuração do Kokoro-82M (pesos Apache-2.0, export ONNX da comunidade Hugging Face).
// A revisão é fixada num commit para que downloads sejam reproduzíveis e auditáveis.
export const KOKORO_REPO = 'onnx-community/Kokoro-82M-v1.0-ONNX';
export const KOKORO_REVISION = '1939ad2a8e416c0acfeecc08a694d14ef25f2231';
export const KOKORO_BASE_URL = `https://huggingface.co/${KOKORO_REPO}/resolve/${KOKORO_REVISION}`;
export const KOKORO_SAMPLE_RATE = 24_000;
/** Limite de contexto do modelo: 512 tokens incluindo os dois `$` das pontas. */
export const KOKORO_MAX_PHONEME_TOKENS = 510;
/** Velocidade permitida (D05: máximo 2x). */
export const KOKORO_MIN_SPEED = 0.5;
export const KOKORO_MAX_SPEED = 2;

export type { Device as KokoroDevice } from '../neural/protocol';
import type { Device as KokoroDevice } from '../neural/protocol';

export type KokoroPreset = {
  id: string;
  label: string;
  device: KokoroDevice;
  /** Arquivo dentro de onnx/ no repositório. */
  file: string;
  /** Tamanho aproximado do download do modelo, em MB (para a interface). */
  approxMB: number;
};

export const KOKORO_PRESETS: KokoroPreset[] = [
  { id: 'wasm-q8', label: 'CPU (WASM) · q8', device: 'wasm', file: 'model_quantized.onnx', approxMB: 92 },
  { id: 'webgpu-fp32', label: 'GPU (WebGPU) · fp32', device: 'webgpu', file: 'model.onnx', approxMB: 326 },
];

export const DEFAULT_PRESET_ID = 'wasm-q8';

/** Vozes de português brasileiro do Kokoro v1.0 (D04). */
export const KOKORO_PT_VOICES = [
  { id: 'pf_dora', name: 'Dora (feminina)' },
  { id: 'pm_alex', name: 'Alex (masculina)' },
  { id: 'pm_santa', name: 'Santa (masculina)' },
] as const;

export type KokoroVoiceId = (typeof KOKORO_PT_VOICES)[number]['id'];

/** Idioma do espeak-ng usado para fonemizar (o mesmo do pipeline oficial do Kokoro, lang_code 'p'). */
export const ESPEAK_LANGUAGE = 'pt-br';

export const modelUrl = (preset: KokoroPreset) => `${KOKORO_BASE_URL}/onnx/${preset.file}`;
export const voiceUrl = (voice: string) => `${KOKORO_BASE_URL}/voices/${voice}.bin`;
export const presetById = (id: string) => KOKORO_PRESETS.find((p) => p.id === id) ?? KOKORO_PRESETS[0]!;
