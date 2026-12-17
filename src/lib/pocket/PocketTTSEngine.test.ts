import { describe, expect, it, vi } from 'vitest';
import type { AudioOutput, PlayRequest, WorkerLike } from '../neural/NeuralEngine';
import type { FromWorker, ToWorker } from '../neural/protocol';
import { POCKET_VOICES } from './config';
import { PocketTTSEngine } from './PocketTTSEngine';

class FakeWorker implements WorkerLike {
  sent: ToWorker[] = [];
  onmessage: ((event: MessageEvent<FromWorker>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  terminated = false;
  postMessage(message: ToWorker) {
    this.sent.push(message);
  }
  terminate() {
    this.terminated = true;
  }
  emit(msg: FromWorker) {
    this.onmessage?.({ data: msg } as MessageEvent<FromWorker>);
  }
  generates() {
    return this.sent.filter((m): m is Extract<ToWorker, { type: 'generate' }> => m.type === 'generate');
  }
  loadOk() {
    const load = this.sent.find((m) => m.type === 'load')!;
    this.emit({
      type: 'loaded',
      id: load.id,
      info: { device: 'wasm', presetId: 'wasm-int8', threads: 4, crossOriginIsolated: true, modelBytes: 1, modelFromCache: true, totalMs: 5, stageMs: {} },
    });
  }
  audio(id: number, samples: Float32Array, inferenceMs = 400) {
    this.emit({
      type: 'audio',
      id,
      audio: samples,
      sampleRate: 24000,
      phonemes: '',
      inputUnits: 42,
      dropped: [],
      truncated: false,
      phonemizeMs: 2,
      inferenceMs,
      timings: { mainMs: 300, flowMs: 20, decodeMs: 80, frames: 12 },
    });
  }
}

class FakeAudio implements AudioOutput {
  playing: PlayRequest | null = null;
  rate = 1;
  unlock() {}
  play(req: PlayRequest) {
    this.playing = req;
    this.rate = req.rate;
  }
  pause() {}
  resume() {}
  stop() {
    this.playing = null;
  }
  setRate(rate: number) {
    this.rate = rate;
  }
  setVolume() {}
  currentTime() {
    return 0;
  }
  seek() {}
  volumeControllable() {
    return true;
  }
}

const flush = () => new Promise((r) => setTimeout(r, 0));

async function ready() {
  const worker = new FakeWorker();
  const audio = new FakeAudio();
  const engine = new PocketTTSEngine(() => worker, audio, () => 0);
  void engine.load();
  worker.loadOk();
  await flush();
  return { worker, audio, engine };
}

describe('PocketTTSEngine', () => {
  it('oferece só as vozes de licença permissiva, com alba como padrão', () => {
    const engine = new PocketTTSEngine(() => new FakeWorker(), new FakeAudio());
    const voices = engine.getVoices();
    expect(voices.map((v) => v.id)).toEqual(POCKET_VOICES.map((v) => v.id));
    expect(voices[0]).toMatchObject({ id: 'alba', isDefault: true, lang: 'pt-BR' });
    expect(voices.map((v) => v.id)).not.toContain('rafael');
    expect(voices.map((v) => v.id)).not.toContain('cosette');
    expect(voices.map((v) => v.id)).not.toContain('jean');
    expect(POCKET_VOICES.every((v) => v.license === 'CC BY 4.0' || v.license === 'CC0')).toBe(true);
  });

  it('gera sempre a 1x (o modelo não tem parâmetro de velocidade) e aplica a velocidade no player', async () => {
    const { worker, audio, engine } = await ready();
    engine.speak('Uma frase.', { rate: 2, volume: 1, voiceId: 'javert' }, {});
    engine.prefetch(['Outra frase.'], { rate: 2, volume: 1, voiceId: 'javert' });
    await flush();
    const gens = worker.generates();
    expect(gens.map((g) => g.speed)).toEqual([1, 1]);
    expect(gens.map((g) => g.voice)).toEqual(['javert', 'javert']);
    worker.audio(gens[0]!.id, new Float32Array(24000));
    await flush();
    await flush();
    expect(audio.playing).not.toBeNull();
    expect(audio.rate).toBe(2);
    engine.setRate(1.5);
    expect(audio.rate).toBe(1.5); // ao vivo, sem gerar de novo
    expect(worker.generates()).toHaveLength(2);
  });

  it('não aplica as pausas-alvo do Kokoro: silêncio normal do modelo fica intacto', async () => {
    const { worker, engine } = await ready();
    const onStart = vi.fn();
    engine.speak('Uma frase.', { rate: 1, volume: 1, voiceId: 'alba' }, { onStart });
    await flush();
    const audio = new Float32Array(24000 * 2); // 100 ms antes e 450 ms depois da fala
    audio.fill(0.3, 2400, 48000 - 10800);
    worker.audio(worker.generates()[0]!.id, audio);
    await flush();
    await flush();
    expect(onStart.mock.calls[0]![0].duration).toBeCloseTo(2, 5);
    const m = engine.getState().metrics.at(-1)!;
    expect(m.trimmedMs).toBe(0);
    expect(m.phonemes).toBe(42); // tokens de texto
  });

  it('limita só o silêncio atípico (1 s no início vira 150 ms)', async () => {
    const { worker, engine } = await ready();
    const onStart = vi.fn();
    engine.speak('Uma frase.', { rate: 1, volume: 1, voiceId: 'alba' }, { onStart });
    await flush();
    const audio = new Float32Array(24000 * 3); // 1 s de silêncio, 1,8 s de fala, 200 ms de silêncio
    audio.fill(0.3, 24000, 24000 + 43200);
    worker.audio(worker.generates()[0]!.id, audio);
    await flush();
    await flush();
    expect(onStart.mock.calls[0]![0].duration).toBeCloseTo(3 - 0.85, 1);
    expect(engine.getState().metrics.at(-1)!.trimmedMs).toBeGreaterThan(800);
  });

  it('voz desconhecida cai na padrão; troca de voz pede novo áudio', async () => {
    const { worker, engine } = await ready();
    engine.speak('Uma frase.', { rate: 1, volume: 1, voiceId: 'pf_dora' }, {});
    await flush();
    expect(worker.generates()[0]!.voice).toBe('alba');
    engine.speak('Uma frase.', { rate: 1, volume: 1, voiceId: 'george' }, {});
    await flush();
    expect(worker.generates().map((g) => g.voice)).toEqual(['alba', 'george']);
  });

  it('reset encerra o worker (libera o modelo da memória)', async () => {
    const { worker, engine } = await ready();
    engine.reset();
    expect(worker.terminated).toBe(true);
    expect(engine.getState()).toMatchObject({ status: 'idle', loadInfo: undefined });
  });
});
