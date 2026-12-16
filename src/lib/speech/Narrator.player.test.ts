// Etapa 2: pausa/retomada, busca, ±15 s, capítulos, velocidade/volume/voz, troca de livro, fim e concorrência.
import { describe, expect, it } from 'vitest';
import { Narrator } from './Narrator';
import type { EngineCapabilities, SpeakHandlers, SpeakOptions, SpeechEngine, StartInfo, Voice } from './SpeechEngine';

type Spoken = { text: string; options: SpeakOptions; handlers: SpeakHandlers; startAt: number };

/** Motor simulado. `media=true` imita o Kokoro (pausa exata, posição, velocidade/volume ao vivo). */
class Engine implements SpeechEngine {
  capabilities?: EngineCapabilities;
  spoken: Spoken[] = [];
  cancels = 0;
  released = 0;
  prefetches: string[][] = [];
  rates: number[] = [];
  volumes: number[] = [];
  seeks: number[] = [];
  resumes = 0;
  paused = false;
  active = false;
  position = 0;

  constructor(media: boolean) {
    if (media) this.capabilities = { exactPause: true, liveRate: true, liveVolume: true, seekWithinSegment: true };
  }
  isAvailable() { return true; }
  getVoices(): Voice[] { return []; }
  onVoicesChanged() { return () => {}; }
  speak(text: string, options: SpeakOptions, handlers: SpeakHandlers, startAt = 0) {
    this.spoken.push({ text, options: { ...options }, handlers, startAt });
    this.active = false;
    this.position = startAt;
  }
  prefetch(upcoming: string[]) { this.prefetches.push(upcoming); }
  cancel() { this.cancels += 1; this.active = false; }
  releaseBuffer() { this.released += 1; }
  get last() { return this.spoken[this.spoken.length - 1]!; }
  get texts() { return this.spoken.map((s) => s.text); }
  start(info?: StartInfo) { this.last.handlers.onStart?.(info); this.active = true; }
  end() { this.active = false; this.last.handlers.onEnd?.(); }
  // Recursos "media" (só usados quando capabilities os declara).
  pause() { if (!this.active) return false; this.paused = true; return true; }
  resume() { this.paused = false; this.resumes += 1; }
  setRate(r: number) { this.rates.push(r); }
  setVolume(v: number) { this.volumes.push(v); }
  getPosition() { return this.active ? this.position : undefined; }
  seekTo(s: number) { if (!this.active) return false; this.position = s; this.seeks.push(s); return true; }
}

const T = (n: number) => 'z'.repeat(n);
// Capítulo 0: 3 trechos; capítulo 1: 2 trechos. Cada trecho tem 10 s quando o motor informa a duração.
const BOOK = [[`a1${T(98)}`, `a2${T(98)}`, `a3${T(98)}`], [`b1${T(98)}`, `b2${T(98)}`]];

function setup(media = true, book = BOOK) {
  let clock = 0;
  const engine = new Engine(media);
  const n = new Narrator(engine, () => clock);
  n.load(book);
  const tick = (ms: number) => { clock += ms; };
  return { engine, n, tick };
}

const id = (s: string) => s.slice(0, 2);

describe('pausa e retomada', () => {
  it('motor com pausa exata: pausa no ponto e retoma sem nova síntese', () => {
    const { engine, n } = setup();
    n.play();
    engine.start({ duration: 10 });
    engine.position = 4.2;
    n.pause();
    expect(n.getSnapshot().status).toBe('paused');
    expect(engine.paused).toBe(true);
    expect(n.getPosition().segmentOffset).toBe(4.2);
    n.play(); // play em pausa = retomar
    expect(engine.resumes).toBe(1);
    expect(engine.spoken).toHaveLength(1);
    expect(n.getSnapshot().status).toBe('playing');
  });

  it('pausa antes de o áudio começar (gerando) descarta e recomeça o trecho no resume', () => {
    const { engine, n } = setup();
    n.play();
    const pending = engine.last;
    n.pause();
    pending.handlers.onStart?.({ duration: 10 }); // áudio que chega atrasado é ignorado
    expect(n.getSnapshot()).toMatchObject({ status: 'paused', audioConfirmed: false });
    n.resume();
    expect(engine.texts.map(id)).toEqual(['a1', 'a1']);
  });

  it('Web Speech (sem pausa exata): pausar cancela e retomar recomeça o trecho atual', () => {
    const { engine, n } = setup(false);
    n.play();
    engine.start();
    engine.end(); // a1 → a2
    engine.start();
    const cancels = engine.cancels;
    n.pause();
    expect(engine.cancels).toBe(cancels + 1);
    expect(n.getSnapshot().status).toBe('paused');
    n.toggle();
    expect(engine.last).toMatchObject({ startAt: 0 });
    expect(engine.texts.map(id)).toEqual(['a1', 'a2', 'a2']);
  });

  it('interrupção do sistema vira pausa; retomar continua do ponto', () => {
    const { engine, n } = setup();
    n.play();
    engine.start({ duration: 10 });
    engine.last.handlers.onInterrupt?.();
    expect(n.getSnapshot().status).toBe('paused');
    n.play();
    expect(engine.resumes).toBe(1);
    expect(engine.spoken).toHaveLength(1);
  });

  it('stop em pausa volta a "Pronto" no mesmo trecho', () => {
    const { engine, n } = setup();
    n.play();
    engine.start({ duration: 10 });
    n.pause();
    n.stop();
    expect(n.getSnapshot()).toMatchObject({ status: 'ready', segmentIndex: 0 });
  });
});

describe('avanço e retrocesso de 15 s', () => {
  it('dentro do trecho usa busca no próprio áudio (sem nova síntese)', () => {
    const { engine, n } = setup();
    n.play();
    engine.start({ duration: 30 });
    engine.position = 2;
    n.skip(15);
    expect(engine.seeks).toEqual([17]);
    expect(engine.spoken).toHaveLength(1);
    n.skip(-15);
    expect(engine.seeks).toEqual([17, 2]);
  });

  it('atravessa trechos e capítulos e começa no offset certo', () => {
    const { engine, n } = setup();
    n.play();
    engine.start({ duration: 10 });
    engine.end();
    engine.start({ duration: 10 });
    engine.end();
    engine.start({ duration: 10 }); // a3
    engine.position = 8;
    // 8 + 15 = 23 s → resto de a3 (2 s) + b1 (estimado: 100 caracteres × 0,1 s aprendido = 10 s) → b2 aos 3 s.
    n.skip(15);
    expect(n.getSnapshot()).toMatchObject({ chapterIndex: 1, segmentIndex: 1 });
    expect(engine.last.startAt).toBeCloseTo(3);
    engine.start({ duration: 10 });
    engine.position = 3;
    n.skip(-15); // 3 − 15 = −12 → b1 (10 s) → a3 aos 8 s, no capítulo anterior
    expect(n.getSnapshot()).toMatchObject({ chapterIndex: 0, segmentIndex: 2 });
    expect(engine.last.startAt).toBeCloseTo(8);
  });

  it('retroceder no início do livro vai ao começo; pausado continua pausado', () => {
    const { engine, n } = setup();
    n.play();
    engine.start({ duration: 10 });
    engine.position = 5;
    n.pause();
    n.skip(-15);
    expect(engine.seeks).toEqual([0]);
    expect(n.getSnapshot().status).toBe('paused');
  });

  it('Web Speech: ±15 s vai para o início do trecho da posição estimada', () => {
    const long = [[`a1${T(298)}`, `a2${T(298)}`, `a3${T(298)}`]]; // ~21 s estimados cada
    const { engine, n } = setup(false, long);
    n.play();
    engine.start();
    n.skip(15); // sem posição no trecho: avançar sempre leva ao próximo trecho
    expect(engine.last.text.slice(0, 2)).toBe('a2');
    expect(engine.last.startAt).toBe(0);
    engine.start();
    n.skip(-15); // estimado dentro de a1 → início de a1
    expect(n.getSnapshot().segmentIndex).toBe(0);
    expect(engine.last.startAt).toBe(0);
    engine.start();
    n.skip(45); // a1 (~21 s) + a2 (~21 s) → início de a3
    expect(engine.last.text.slice(0, 2)).toBe('a3');
  });
});

describe('navegação entre capítulos e busca', () => {
  it('próximo/anterior/seleção de capítulo tocando: fala o início do capítulo e ignora o áudio antigo', () => {
    const { engine, n } = setup();
    n.play();
    const old = engine.last;
    n.nextChapter();
    old.handlers.onEnd?.(); // fim tardio do trecho antigo não avança nada
    expect(n.getSnapshot()).toMatchObject({ chapterIndex: 1, segmentIndex: 0, status: 'playing' });
    expect(engine.texts.map(id)).toEqual(['a1', 'b1']);
    n.nextChapter(); // já no último: nada muda
    expect(engine.spoken).toHaveLength(2);
    n.previousChapter();
    expect(engine.last.text.slice(0, 2)).toBe('a1');
    n.previousChapter(); // no primeiro: reinicia o capítulo
    expect(n.getSnapshot()).toMatchObject({ chapterIndex: 0, segmentIndex: 0 });
    n.goToChapter(1);
    expect(engine.last.text.slice(0, 2)).toBe('b1');
  });

  it('busca parada não fala; em pausa mantém pausa e o resume começa na nova posição', () => {
    const { engine, n } = setup();
    n.seek({ chapterIndex: 0, segmentIndex: 2 });
    expect(engine.spoken).toHaveLength(0);
    expect(n.getSnapshot()).toMatchObject({ status: 'ready', segmentIndex: 2 });
    n.play();
    engine.start({ duration: 10 });
    n.pause();
    n.seek({ chapterIndex: 1, segmentIndex: 1 }, 4);
    expect(n.getSnapshot()).toMatchObject({ status: 'paused', chapterIndex: 1, segmentIndex: 1 });
    n.play();
    expect(engine.last).toMatchObject({ startAt: 4 });
    expect(engine.last.text.slice(0, 2)).toBe('b2');
  });

  it('busca depois do fim do livro volta a "Pronto"', () => {
    const { engine, n } = setup(true, [['só']]);
    n.play();
    engine.start({ duration: 1 });
    engine.end();
    expect(n.getSnapshot().status).toBe('ended');
    n.seek({ chapterIndex: 0, segmentIndex: 0 });
    expect(n.getSnapshot().status).toBe('ready');
  });

  it('pede pré-geração dos próximos trechos atravessando capítulos', () => {
    const { engine, n } = setup();
    n.seek({ chapterIndex: 0, segmentIndex: 1 });
    n.play();
    expect(engine.prefetches.at(-1)!.map(id)).toEqual(['a3', 'b1', 'b2']);
  });
});

describe('velocidade, volume e voz', () => {
  it('motor com velocidade ao vivo: aplica no áudio atual sem nova síntese e redimensiona o buffer', () => {
    const { engine, n } = setup();
    n.play();
    engine.start({ duration: 10 });
    const prefetches = engine.prefetches.length;
    n.setRate(1.5);
    expect(engine.rates).toEqual([1.5]);
    expect(engine.spoken).toHaveLength(1);
    expect(engine.prefetches.length).toBe(prefetches + 1);
    engine.end();
    expect(engine.last.options.rate).toBe(1.5);
  });

  it('Web Speech: mudar a velocidade recomeça o trecho atual com a nova velocidade', () => {
    const { engine, n } = setup(false);
    n.play();
    engine.start();
    n.setRate(2);
    expect(engine.spoken).toHaveLength(2);
    expect(engine.last).toMatchObject({ startAt: 0, options: { rate: 2 } });
    expect(engine.last.text.slice(0, 2)).toBe('a1');
  });

  it('volume: ao vivo no Kokoro; na Web Speech vale no próximo trecho', () => {
    const media = setup();
    media.n.play();
    media.n.setVolume(0.3);
    expect(media.engine.volumes).toEqual([0.3]);
    const web = setup(false);
    web.n.play();
    web.engine.start();
    web.n.setVolume(0.3);
    expect(web.engine.spoken).toHaveLength(1);
    web.engine.end();
    expect(web.engine.last.options.volume).toBe(0.3);
  });

  it('troca de voz tocando reinicia o trecho atual com a nova voz e ignora o áudio antigo', () => {
    const { engine, n } = setup();
    n.play();
    engine.start({ duration: 10 });
    engine.end(); // a2
    const old = engine.last;
    n.setVoice('pm_alex', 'pt-BR');
    old.handlers.onStart?.({ duration: 10 });
    old.handlers.onEnd?.();
    expect(engine.last).toMatchObject({ options: { voiceId: 'pm_alex' }, startAt: 0 });
    expect(engine.texts.map(id)).toEqual(['a1', 'a2', 'a2']);
    expect(n.getSnapshot()).toMatchObject({ segmentIndex: 1, audioConfirmed: false });
    n.setVoice('pm_alex', 'pt-BR'); // mesma voz: nada muda
    expect(engine.spoken).toHaveLength(3);
  });

  it('troca de voz em pausa: o resume usa a nova voz', () => {
    const { engine, n } = setup();
    n.play();
    engine.start({ duration: 10 });
    n.pause();
    n.setVoice('pm_santa');
    n.play();
    expect(engine.resumes).toBe(0);
    expect(engine.last.options.voiceId).toBe('pm_santa');
  });
});

describe('troca de livro, fim e concorrência', () => {
  it('trocar de livro libera o buffer e ignora callbacks do livro anterior', () => {
    const { engine, n } = setup();
    n.play();
    engine.start({ duration: 10 });
    const old = engine.last;
    n.load([['novo']]);
    expect(engine.released).toBe(2); // load inicial + troca
    old.handlers.onEnd?.();
    old.handlers.onError?.('falhou');
    expect(n.getSnapshot()).toMatchObject({ status: 'ready', chapterIndex: 0, segmentIndex: 0, underruns: 0 });
    expect(n.getPosition().chapterElapsed).toBe(0);
  });

  it('finaliza no último trecho do livro sem pedir mais áudio', () => {
    const { engine, n } = setup(true, [['x1'], ['y1']]);
    n.play();
    engine.start({ duration: 1 });
    engine.end();
    engine.start({ duration: 1 });
    const count = engine.spoken.length;
    engine.end();
    expect(n.getSnapshot()).toMatchObject({ status: 'ended', buffering: false });
    expect(engine.spoken).toHaveLength(count);
  });

  it('cliques rápidos: só a última fala tem efeito e não há fila duplicada', () => {
    const { engine, n } = setup();
    n.play();
    n.pause();
    n.play();
    n.skip(15);
    n.nextChapter();
    n.play();
    n.toggle();
    n.toggle();
    const stale = engine.spoken.slice(0, -1);
    for (const s of stale) {
      s.handlers.onStart?.({ duration: 10 });
      s.handlers.onEnd?.();
    }
    expect(n.getSnapshot()).toMatchObject({ status: 'playing', chapterIndex: 1, segmentIndex: 0, audioConfirmed: false });
    engine.start({ duration: 10 });
    expect(n.getSnapshot().audioConfirmed).toBe(true);
  });

  it('erro de bloqueio de reprodução vira mensagem acionável, sem nova tentativa automática', () => {
    const { engine, n } = setup();
    n.play();
    engine.last.handlers.onError?.('not-allowed');
    expect(n.getSnapshot().status).toBe('error');
    expect(n.getSnapshot().error).toMatch(/Toque em Play/);
    expect(engine.spoken).toHaveLength(1);
  });

  it('conta falhas de buffer quando o próximo trecho demora a começar', () => {
    const { engine, n, tick } = setup();
    n.play();
    engine.start({ duration: 10 });
    engine.end();
    tick(50);
    engine.start({ duration: 10 }); // pré-gerado: sem falha
    expect(n.getSnapshot().underruns).toBe(0);
    engine.end();
    tick(2000);
    engine.start({ duration: 10 });
    expect(n.getSnapshot().underruns).toBe(1);
  });

  it('posição e tempos usam a posição do motor e as durações reais', () => {
    const { engine, n } = setup();
    n.play();
    engine.start({ duration: 10 });
    engine.end();
    engine.start({ duration: 12 });
    engine.position = 3;
    const pos = n.getPosition();
    expect(pos.chapterElapsed).toBe(13);
    expect(pos.bookElapsed).toBe(13);
    expect(pos.chapterProgress).toBeCloseTo(1 / 3);
  });

  it('Web Speech mede a duração falada (× velocidade) para as estimativas', () => {
    const { engine, n, tick } = setup(false);
    n.configure({ rate: 2 });
    n.play();
    engine.start();
    tick(4000);
    engine.end();
    expect(n.getPosition().chapterElapsed).toBe(8);
  });
});
