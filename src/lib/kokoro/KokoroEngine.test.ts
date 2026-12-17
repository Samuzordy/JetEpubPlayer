import { describe, expect, it, vi } from 'vitest';
import { clampSpeed, generationLoad, KokoroEngine, type AudioOutput, type PlayRequest, type WorkerLike } from './KokoroEngine';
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
  audio(id: number, seconds = 1, inferenceMs = 490) {
    this.samples(id, new Float32Array(24000 * seconds), inferenceMs);
  }
  samples(id: number, audio: Float32Array, inferenceMs = 490) {
    this.emit({ type: 'audio', id, audio, sampleRate: 24000, phonemes: 'abc', dropped: [], truncated: false, phonemizeMs: 10, inferenceMs });
  }
}

class FakeAudio implements AudioOutput {
  unlocks = 0;
  stops = 0;
  pauses = 0;
  resumes = 0;
  time = 0;
  rate = 1;
  volume = 1;
  playing: PlayRequest | null = null;
  unlock() { this.unlocks += 1; }
  play(req: PlayRequest) { this.playing = req; this.rate = req.rate; this.volume = req.volume; this.time = req.startAt; }
  pause() { this.pauses += 1; }
  resume() { this.resumes += 1; }
  stop() { this.stops += 1; this.playing = null; }
  setRate(rate: number) { this.rate = rate; }
  setVolume(volume: number) { this.volume = volume; }
  currentTime() { return this.time; }
  seek(seconds: number) { this.time = seconds; }
  volumeControllable() { return true; }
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
    engine.prefetch(['b'], OPTS);
    void engine.load();
    expect(worker.sent.filter((m) => m.type === 'load')).toHaveLength(1);
  });

  it('usa o trecho pré-gerado sem nova geração', async () => {
    const { worker, audio, engine } = setup();
    void engine.load();
    worker.loadOk();
    engine.prefetch(['Próximo.'], OPTS);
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

describe('KokoroEngine: player e buffer (etapa 2)', () => {
  async function ready() {
    const ctx = setup();
    void ctx.engine.load();
    ctx.worker.loadOk();
    await flush();
    return ctx;
  }
  const gens = (w: FakeWorker) => w.generates();
  const text = (n: number, i = 0) => `${i}`.padEnd(n, 'x');

  it('gera na velocidade escolhida e muda a velocidade do áudio atual sem gerar de novo', async () => {
    const { worker, audio, engine } = await ready();
    engine.speak('Trecho.', { ...OPTS, rate: 1.5 }, {});
    await flush();
    expect(gens(worker)[0]).toMatchObject({ speed: 1.5 });
    worker.audio(gens(worker)[0]!.id, 4);
    await flush();
    expect(audio.rate).toBe(1); // gerado a 1,5x e tocado a 1,5x → playbackRate 1
    engine.setRate(2);
    expect(audio.rate).toBeCloseTo(2 / 1.5);
    engine.setRate(0.75);
    expect(audio.rate).toBeCloseTo(0.5);
    expect(gens(worker)).toHaveLength(1);
  });

  it('trecho pré-gerado em outra velocidade é reaproveitado com playbackRate ajustado', async () => {
    const { worker, audio, engine } = await ready();
    engine.prefetch(['Próximo.'], OPTS); // rate 1
    await flush();
    worker.audio(gens(worker)[0]!.id, 2);
    await flush();
    engine.speak('Próximo.', { ...OPTS, rate: 2 }, {});
    await flush();
    expect(gens(worker)).toHaveLength(1);
    expect(audio.rate).toBe(2);
  });

  it('volume, pausa, retomada, posição e busca atuam no áudio em reprodução', async () => {
    const { worker, audio, engine } = await ready();
    expect(engine.pause()).toBe(false); // nada tocando
    const onStart = vi.fn();
    engine.speak('Trecho.', { ...OPTS, rate: 2 }, { onStart }, 6);
    await flush();
    worker.audio(gens(worker)[0]!.id, 5); // 5 s gerados a 2x = 10 s a 1x
    await flush();
    expect(onStart).toHaveBeenCalledWith({ duration: 10 });
    expect(audio.playing?.startAt).toBe(3); // 6 s a 1x = 3 s do arquivo
    expect(engine.getPosition()).toBe(6);
    engine.setVolume(0.2);
    expect(audio.volume).toBe(0.2);
    expect(engine.pause()).toBe(true);
    expect(audio.pauses).toBe(1);
    engine.resume();
    expect(audio.resumes).toBe(1);
    expect(engine.seekTo(2)).toBe(true);
    expect(audio.time).toBe(1);
    expect(engine.seekTo(99)).toBe(true);
    expect(audio.time).toBeCloseTo(4.95); // limitado ao fim do arquivo
  });

  it('buffer: gera só os trechos necessários para o alvo, mais trechos em velocidade maior', async () => {
    const upcoming = Array.from({ length: 16 }, (_, i) => text(100, i)); // ~7 s estimados cada
    const slow = await ready();
    slow.engine.prefetch(upcoming, OPTS);
    await flush();
    const at1x = gens(slow.worker).length;
    const fast = await ready();
    fast.engine.prefetch(upcoming, { ...OPTS, rate: 2 });
    await flush();
    const at2x = gens(fast.worker).length;
    expect(at1x).toBeGreaterThanOrEqual(2);
    expect(at1x).toBeLessThan(upcoming.length); // nunca o livro inteiro
    expect(at2x).toBeGreaterThan(at1x);
    expect(at2x).toBeLessThanOrEqual(8);
    expect(fast.engine.getState().buffer).toMatchObject({ readyAhead: 0, pending: at2x });
  });

  it('buffer adaptativo: dispositivo lento mantém mais segundos à frente', async () => {
    const { worker, engine } = await ready();
    engine.speak('a', OPTS, {});
    await flush();
    // 1 s de áudio gerado em 500 ms → carga 0,5 a 1x
    worker.audio(gens(worker)[0]!.id, 1);
    await flush();
    expect(engine.getState().load).toBeCloseTo(0.5);
    engine.prefetch([text(50)], OPTS);
    const relaxed = engine.getState().buffer!.targetSeconds;
    engine.setRate(2); // a 2x a mesma geração ocupa o dobro do tempo de reprodução
    expect(engine.getState().load).toBeCloseTo(1);
    engine.prefetch([text(50)], { ...OPTS, rate: 2 });
    expect(engine.getState().buffer!.targetSeconds).toBeGreaterThan(relaxed);
    expect(generationLoad([], 1)).toBeUndefined();
  });

  it('mudança de posição cancela as gerações fora da nova janela e mantém o que já foi gerado', async () => {
    const { worker, engine } = await ready();
    engine.speak('A0', OPTS, {});
    engine.prefetch(['A1', 'A2', 'A3'], OPTS);
    await flush();
    const [g0, g1] = gens(worker);
    worker.audio(g0!.id);
    worker.audio(g1!.id);
    await flush();
    engine.cancel(); // busca: Narrator cancela e fala o novo trecho
    engine.speak('B0', OPTS, {});
    engine.prefetch(['B1'], OPTS);
    await flush();
    const cancelled = worker.sent.filter((m) => m.type === 'cancel').map((m) => m.id);
    expect(cancelled).toEqual(expect.arrayContaining([gens(worker)[2]!.id, gens(worker)[3]!.id]));
    // Voltar à posição anterior reaproveita os trechos já gerados (A0, A1).
    const before = gens(worker).length;
    engine.speak('A0', OPTS, {});
    engine.prefetch(['A1'], OPTS);
    await flush();
    expect(gens(worker)).toHaveLength(before);
  });

  it('nova janela de pré-geração cancela pedidos pendentes que saíram dela', async () => {
    const { worker, engine } = await ready();
    engine.prefetch(['A1', 'A2'], OPTS);
    await flush();
    const [a1, a2] = gens(worker);
    worker.audio(a1!.id); // A1 pronto; A2 ainda pendente
    await flush();
    engine.prefetch(['C1'], OPTS);
    await flush();
    const cancelled = worker.sent.filter((m) => m.type === 'cancel').map((m) => m.id);
    expect(cancelled).toEqual([a2!.id]);
    worker.audio(a2!.id); // resultado tardio é descartado
    expect(engine.getState().buffer).toMatchObject({ pending: 1 });
  });

  it('troca de voz gera de novo (o cache é por voz) e o áudio da voz antiga nunca toca', async () => {
    const { worker, audio, engine } = await ready();
    const oldStart = vi.fn();
    engine.speak('Mesmo texto.', OPTS, { onStart: oldStart });
    await flush();
    const [g0] = gens(worker);
    engine.cancel();
    const newStart = vi.fn();
    engine.speak('Mesmo texto.', { ...OPTS, voiceId: 'pf_dora' }, { onStart: newStart });
    await flush();
    worker.audio(g0!.id);
    const [, g1] = gens(worker);
    expect(g1).toMatchObject({ voice: 'pf_dora' });
    worker.audio(g1!.id);
    await flush();
    expect(oldStart).not.toHaveBeenCalled();
    expect(newStart).toHaveBeenCalledOnce();
    expect(audio.playing).not.toBeNull();
  });

  it('limita a memória do cache e libera tudo ao trocar de livro', async () => {
    const { worker, engine } = await ready();
    for (let i = 0; i < 45; i++) {
      engine.prefetch([`t${i}`], OPTS);
      await flush();
      worker.audio(gens(worker).at(-1)!.id, 10);
      await flush();
    }
    engine.prefetch(['fim'], OPTS);
    expect(engine.getState().buffer!.cachedSeconds).toBeLessThanOrEqual(180);
    engine.releaseBuffer();
    const before = gens(worker).length;
    engine.prefetch(['t44'], OPTS);
    await flush();
    expect(gens(worker)).toHaveLength(before + 1); // não estava mais em memória
    expect(worker.sent.filter((m) => m.type === 'load')).toHaveLength(1); // modelo não recarregado
  });

  it('erro do player é repassado; interrupção do sistema é avisada', async () => {
    const { worker, audio, engine } = await ready();
    const onError = vi.fn();
    const onInterrupt = vi.fn();
    engine.speak('x', OPTS, { onError, onInterrupt });
    await flush();
    worker.audio(gens(worker)[0]!.id);
    await flush();
    audio.playing!.onInterrupt();
    audio.playing!.onError('not-allowed');
    expect(onInterrupt).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledWith('not-allowed');
  });
});

describe('KokoroEngine: fluidez (etapa 2.1)', () => {
  async function ready() {
    const ctx = setup();
    void ctx.engine.load();
    ctx.worker.loadOk();
    await flush();
    return ctx;
  }
  /** voz: 200 ms de silêncio + `toneMs` de som + 450 ms de silêncio (como o Kokoro). */
  function speech(toneMs: number) {
    const n = (ms: number) => Math.round(24 * ms);
    const a = new Float32Array(n(200) + n(toneMs) + n(450));
    for (let i = 0; i < n(toneMs); i++) a[n(200) + i] = 0.3 * Math.sin(i / 5);
    return a;
  }

  it('remove o silêncio excedente do modelo e informa a duração já cortada', async () => {
    const { worker, audio, engine } = await ready();
    const onStart = vi.fn();
    engine.speak('Uma frase.', OPTS, { onStart });
    await flush();
    worker.samples(worker.generates()[0]!.id, speech(2000));
    await flush();
    const duration = onStart.mock.calls[0]![0].duration as number;
    expect(duration).toBeCloseTo(2 + 0.04 + 0.28, 1);
    expect(audio.playing!.wav.size).toBeLessThan(44 + 2 * 24000 * 2.65);
    expect(engine.getState().metrics.at(-1)!.trimmedMs).toBeGreaterThan(300);
  });

  it('início a frio: bloco curto seguido de bloco longo espera o próximo antes de tocar', async () => {
    const { worker, audio, engine } = await ready();
    engine.speak('Ou então...', OPTS, {});
    engine.prefetch(['P'.repeat(240)], OPTS);
    await flush();
    const [cur, next] = worker.generates();
    worker.audio(cur!.id, 1, 900); // 1 s de áudio gerado em ~0,9 s → o próximo (~17 s) levaria ~15 s
    await flush();
    expect(audio.playing).toBeNull(); // ainda sem tocar: só 1 s de folga
    worker.audio(next!.id, 17);
    await flush();
    await flush();
    expect(audio.playing).not.toBeNull();
  });

  it('início a frio com folga suficiente toca imediatamente; trecho pré-gerado nunca espera', async () => {
    const { worker, audio, engine } = await ready();
    engine.speak('A'.repeat(200), OPTS, {});
    engine.prefetch(['Curta.'], OPTS);
    await flush();
    const [cur] = worker.generates();
    worker.audio(cur!.id, 14, 3000);
    await flush();
    await flush();
    expect(audio.playing).not.toBeNull();
    // o próximo ainda está em geração; mas o atual (pré-gerado) não espera nada
    const second = vi.fn();
    engine.prefetch(['B'.repeat(240)], OPTS);
    engine.speak('A'.repeat(200), OPTS, { onStart: second });
    await flush();
    await flush();
    expect(second).toHaveBeenCalledOnce();
  });

  it('início a frio estima o próximo bloco pela fala medida no clipe, não pelo padrão de 0,07 s/caractere', async () => {
    // caso medido no Chrome (CPU, 1x): 128 caracteres → 7,4 s de áudio em 5,6 s; próximo com 113 caracteres
    const { worker, audio, engine } = await ready();
    engine.speak('C'.repeat(128), OPTS, {});
    engine.prefetch(['D'.repeat(113)], OPTS);
    await flush();
    const [cur] = worker.generates();
    worker.audio(cur!.id, 7.4, 5600);
    await flush();
    await flush();
    expect(audio.playing).not.toBeNull(); // toca já: o próximo (~5 s de geração) fica pronto bem antes do fim
  });

  it('cancelar durante a espera do buffer inicial não toca nada', async () => {
    const { worker, audio, engine } = await ready();
    engine.speak('Ou então...', OPTS, {});
    engine.prefetch(['P'.repeat(240)], OPTS);
    await flush();
    const [cur, next] = worker.generates();
    worker.audio(cur!.id, 1, 900);
    await flush();
    engine.cancel();
    worker.audio(next!.id, 17);
    await flush();
    await flush();
    expect(audio.playing).toBeNull();
  });
});
