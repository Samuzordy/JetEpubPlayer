// Motor Kokoro-82M: a base genérica (NeuralEngine) com o perfil do Kokoro — vozes pt-BR, presets CPU/GPU,
// geração já na velocidade escolhida e corte do silêncio excedente que o modelo põe nas pontas de cada áudio.
import { pauseTargetsFor, trimSilence } from '../audio/silence';
import { NeuralEngine, type AudioOutput, type EngineProfile, type WorkerLike } from '../neural/NeuralEngine';
import { DEFAULT_PRESET_ID, KOKORO_PT_VOICES, presetById } from './config';

export {
  clampSpeed,
  generationLoad,
  NEURAL_CAPABILITIES as KOKORO_CAPABILITIES,
  type AudioOutput,
  type BufferInfo,
  type EngineState as KokoroState,
  type PlayRequest,
  type SegmentMetrics,
  type WorkerLike,
} from '../neural/NeuralEngine';

export const KOKORO_PROFILE: EngineProfile = {
  name: 'Kokoro',
  voices: KOKORO_PT_VOICES,
  defaultPresetId: DEFAULT_PRESET_ID,
  normalizePreset: (id) => presetById(id).id,
  generatesAtRate: true,
  postprocess(samples, sampleRate, text) {
    const trimmed = trimSilence(samples, sampleRate, pauseTargetsFor(text));
    return { samples: trimmed.samples, trimmedMs: trimmed.removedLeadMs + trimmed.removedTrailMs };
  },
};

export class KokoroEngine extends NeuralEngine {
  constructor(createWorker: () => WorkerLike, audio: AudioOutput, now?: () => number) {
    super(createWorker, audio, KOKORO_PROFILE, now);
  }
}
