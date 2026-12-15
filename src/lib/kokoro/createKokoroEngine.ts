// Fábrica do motor Kokoro para o navegador (worker módulo + Web Audio).
import { KokoroEngine, type WorkerLike } from './KokoroEngine';
import { WebAudioOutput } from './webAudioOutput';

export function createKokoroEngine(): KokoroEngine {
  return new KokoroEngine(
    () => new Worker(new URL('./kokoro.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike,
    new WebAudioOutput(),
  );
}
