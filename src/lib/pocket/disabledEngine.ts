// Substitui PocketTTSEngine.ts no build público (plugin `pocketRelease` em vite.config.ts) enquanto o Pocket TTS
// estiver desligado (src/lib/features.ts): o worker, o modelo e as vozes nem entram no bundle, e o motor se declara
// indisponível. A implementação real fica intacta e é a usada no desenvolvimento local e nos testes.
import { NeuralEngine, type AudioOutput, type EngineProfile, type WorkerLike } from '../neural/NeuralEngine';

const DISABLED_PROFILE: EngineProfile = {
  name: 'Pocket TTS',
  voices: [],
  defaultPresetId: 'wasm-int8',
  normalizePreset: () => 'wasm-int8',
  generatesAtRate: false,
};

class DisabledPocketEngine extends NeuralEngine {
  override isAvailable(): boolean {
    return false;
  }
}

const noWorker = (): WorkerLike => {
  throw new Error('Pocket TTS está desativado nesta versão.');
};

export function createPocketEngine(audio: AudioOutput): NeuralEngine {
  return new DisabledPocketEngine(noWorker, audio, DISABLED_PROFILE);
}
