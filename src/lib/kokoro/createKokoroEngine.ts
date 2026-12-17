// Fábrica do motor Kokoro para o navegador (worker módulo + elemento <audio>, que pode ser compartilhado com outro
// motor neural para manter um único elemento de mídia: desbloqueio no iOS e Media Session).
import type { AudioOutput } from '../neural/NeuralEngine';
import { MediaElementOutput } from '../audio/mediaElementOutput';
import { KokoroEngine, type WorkerLike } from './KokoroEngine';

export function createKokoroEngine(audio: AudioOutput = new MediaElementOutput()): KokoroEngine {
  return new KokoroEngine(
    () => new Worker(new URL('./kokoro.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike,
    audio,
  );
}
