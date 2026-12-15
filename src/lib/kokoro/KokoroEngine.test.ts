import { describe, expect, it, vi } from 'vitest';
import { clampSpeed, KokoroEngine, type AudioOutput, type WorkerLike } from './KokoroEngine';
import type { FromWorker, ToWorker } from './protocol';

class FakeWorker implements WorkerLike {
  sent: ToWorker[] = [];
  onmessage: ((event: MessageEvent<FromWorker>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  terminated = false;
  postMessage(message: ToWorker) { this.sent.push(message); }
  terminate() { this.terminated = true; }
  emit(msg: FromWorker) { this.onmessage?.({ data: msg } as MessageEvent<FromWorker>); }
  generates() { return this.sent.filter((m): m is Extract<ToWorker, { type: 'generate' }> => m.type === 'generate'); }
  loadMsg() { return this.sent.find((m) => m.type === 'load')!; }
  loadOk() {
    this.emit({ type: 'loaded', id: this.loadMsg().id, info: { device: 'wasm', presetId: 'wasm-q8', threads: 1, crossOriginIsolated: false, modelBytes: 1, modelFromCache: false, totalMs: 5, stageMs: {} } });
  }
  audio(id: number, seconds = 1) {
    this.emit({ type: 'audio', id, audio: new Float32Array(24000 * seconds), sampleRate: 24000, phonemes: 'abc', dropped: [], truncated: false, phonemizeMs: 10, inferenceMs: 490 });
  }
}

class FakeAudio implements AudioOutput {
  unlocks = 0;
  stops = 0;
  playing: { samples: Float32Array; volume: number; onEnded: () => void } | null = null;
  unlock() { this.unlocks += 1; }
  play(samples: Float32Array, _r: number, volume: number, onEnded: () => void) { this.playing = { samples, volume, onEnded }; }
  stop() { this.stops += 1; this.playing = null; }
}

const flush = () => new Promise((r) => setTimeout(r, 0));
const OPTS = { rate: 1, volume: 0.5, voiceId: 'pm_alex' };

function setup() {
  const worker = new FakeWorker();
  const audio = new FakeAudio();
  const created = vi.fn(() => worker);
  const engine = new KokoroEngine(created, audio, () => 0);
  return { worker, audio, engine, created };
}

describe('KokoroEngine', () => {
  it('lista apenas as três vozes pt-BR', () => {
    expect(setup().engine.getVoices().map((v) => v.id)).toEqual(['pf_dora', 'pm_alex', 'pm_santa']);
  });

  it('carrega o modelo sob demanda no primeiro speak e só então gera', async () => {
    const { worker, audio, engine } = setup();
    const onStart = vi.fn();
    const onEnd = vi.fn();
    engine.speak('Olá.', OPTS, { onStart, onEnd });
    expect(audio.unlocks).toBe(1); // desbloqueio síncrono no gesto
    expect(engine.getState().status).toBe('loading');
    expect(worker.generates()).toHaveLength(0);
    worker.emit({ type: 'progress', id: worker.loadMsg().id, stage: 'model', loaded: 50, total: 100 });
    expect(engine.getState().progress).toEqual({ stage: 'model', loaded: 50, total: 100 });
    worker.loadOk();
    await flush();
    expect(engine.getState().status).toBe('ready');
    const [gen] = worker.generates();
    expect(gen).toMatchObject({ text: 'Olá.', voice: 'pm_alex', speed: 1 });
    worker.audio(gen!.id, 2);
    await flush();
    expect(onStart).toHaveBeenCalledOnce();
    expect(audio.playing?.volume).toBe(0.5);
    audio.playing!.onEnded();
    expect(onEnd).toHaveBeenCalledOnce();
    const [m] = engine.getState().metrics;
    expect(m).toMatchObject({ audioSec: 2, rtf: 0.25, prefetched: false });
  });

  it('carrega o modelo uma única vez', async () => {
    const { worker, engine } = setup();
    engine.speak('a', OPTS, {});
    engine.prefetch('b', OPTS);
    void engine.load();
    expect(worker.sent.filter((m) => m.type === 'load')).toHaveLength(1);
  });

  it('usa o trecho pré-gerado sem nova geração', async () => {
    const { worker, audio, engine } = setup();
    void engine.load();
    worker.loadOk();
    engine.prefetch('Próximo.', OPTS);
    await flush();
    const [gen] = worker.generates();
    worker.audio(gen!.id);
    await flush();
    const onStart = vi.fn();
    engine.speak('Próximo.', OPTS, { onStart });
    await flush();
    expect(worker.generates()).toHaveLength(1);
    expect(onStart).toHaveBeenCalledOnce();
    expect(audio.playing).not.toBeNull();
    expect(engine.getState().metrics.at(-1)?.prefetched).toBe(true);
  });

  it('cancel ignora áudio que chega depois e cancela a fila no worker', async () => {
    const { worker, audio, engine } = setup();
    void engine.load();
    worker.loadOk();
    const onStart = vi.fn();
    const onError = vi.fn();
    engine.speak('Trecho.', OPTS, { onStart, onError });
    await flush();
    const [gen] = worker.generates();
    engine.cancel();
    expect(worker.sent.at(-1)).toEqual({ type: 'cancel', id: gen!.id });
    worker.audio(gen!.id);
    await flush();
    expect(onStart).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    expect(audio.playing).toBeNull();
  });

  it('speak novo invalida o anterior (sem duas reproduções)', async () => {
    const { worker, audio, engine } = setup();
    void engine.load();
    worker.loadOk();
    const first = vi.fn();
    const second = vi.fn();
    engine.speak('Um.', OPTS, { onStart: first });
    engine.speak('Dois.', OPTS, { onStart: second });
    await flush();
    const [g1, g2] = worker.generates();
    worker.audio(g1!.id);
    worker.audio(g2!.id);
    await flush();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledOnce();
    expect(audio.playing).not.toBeNull();
  });

  it('erro de carregamento vira estado de erro e permite nova tentativa', async () => {
    const { worker, engine, created } = setup();
    const onError = vi.fn();
    engine.speak('x', OPTS, { onError });
    worker.emit({ type: 'error', id: worker.loadMsg().id, message: 'WebGPU indisponível' });
    await flush();
    expect(engine.getState()).toMatchObject({ status: 'error', error: 'WebGPU indisponível' });
    expect(onError).toHaveBeenCalledWith('WebGPU indisponível');
    expect(worker.terminated).toBe(true);
    void engine.load();
    expect(created).toHaveBeenCalledTimes(2);
  });

  it('erro de geração é repassado ao chamador', async () => {
    const { worker, engine } = setup();
    void engine.load();
    worker.loadOk();
    const onError = vi.fn();
    engine.speak('x', OPTS, { onError });
    await flush();
    worker.emit({ type: 'error', id: worker.generates()[0]!.id, message: 'falhou' });
    await flush();
    expect(onError).toHaveBeenCalledWith('falhou');
  });

  it('trocar de preset reinicia o worker', () => {
    const { worker, engine } = setup();
    void engine.load();
    engine.setPreset('webgpu-fp32');
    expect(worker.terminated).toBe(true);
    expect(engine.getState()).toMatchObject({ presetId: 'webgpu-fp32', status: 'idle' });
  });

  it('voz inválida cai para pf_dora; velocidade limitada a 0,5–2x', async () => {
    const { worker, engine } = setup();
    void engine.load();
    worker.loadOk();
    engine.speak('x', { rate: 3, volume: 1, voiceId: 'en_voice' }, {});
    await flush();
    expect(worker.generates()[0]).toMatchObject({ voice: 'pf_dora', speed: 2 });
    expect(clampSpeed(0.1)).toBe(0.5);
    expect(clampSpeed(1.25)).toBe(1.25);
  });
});
