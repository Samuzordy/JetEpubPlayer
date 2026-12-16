// Fábrica do motor Kokoro para o navegador (worker módulo + elemento <audio>).
import { KokoroEngine, type WorkerLike } from './KokoroEngine';
import { MediaElementOutput } from './mediaElementOutput';

export function createKokoroEngine(): KokoroEngine {
  return new KokoroEngine(
    () => new Worker(new URL('./kokoro.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike,
    new MediaElementOutput(),
  );
}
