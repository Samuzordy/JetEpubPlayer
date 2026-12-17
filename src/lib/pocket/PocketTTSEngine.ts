// Motor Pocket TTS (Kyutai): a base genérica (NeuralEngine) com o perfil do Pocket TTS — vozes de licença
// permissiva, um preset (CPU/WASM int8) e geração sempre a 1x (o modelo não tem parâmetro de velocidade; a
// velocidade escolhida é aplicada no player com o tom preservado). Não usa as pausas-alvo do Kokoro: o modelo já
// encerra cada trecho com uma pausa curta (quadros após o fim de fala; fim medido 0–490 ms) e quase não tem
// silêncio inicial (média 24 ms). Só limita valores atípicos — no teste de 10 min, 1 de 99 trechos começou com
// 1,05 s de silêncio —, mantendo até 150 ms no início e 500 ms no fim; nos demais trechos nada é cortado.
import { trimSilence } from '../audio/silence';
import { NeuralEngine, type AudioOutput, type EngineProfile, type WorkerLike } from '../neural/NeuralEngine';
import { POCKET_DEFAULT_PRESET_ID, POCKET_PRESETS, POCKET_VOICES } from './config';

/** Silêncio máximo mantido nas bordas de um trecho (só atípicos passam disso). */
export const POCKET_SILENCE_LIMITS = { leadMs: 150, trailMs: 500 };

export const POCKET_PROFILE: EngineProfile = {
  name: 'Pocket TTS',
  voices: POCKET_VOICES,
  defaultPresetId: POCKET_DEFAULT_PRESET_ID,
  normalizePreset: (id) => (POCKET_PRESETS.some((p) => p.id === id) ? id : POCKET_DEFAULT_PRESET_ID),
  generatesAtRate: false,
  postprocess: (samples, sampleRate) => {
    const r = trimSilence(samples, sampleRate, POCKET_SILENCE_LIMITS);
    return { samples: r.samples, trimmedMs: r.removedLeadMs + r.removedTrailMs };
  },
};

export class PocketTTSEngine extends NeuralEngine {
  constructor(createWorker: () => WorkerLike, audio: AudioOutput, now?: () => number) {
    super(createWorker, audio, POCKET_PROFILE, now);
  }
}

export function createPocketEngine(audio: AudioOutput): PocketTTSEngine {
  return new PocketTTSEngine(
    () => new Worker(new URL('./pocket.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike,
    audio,
  );
}
