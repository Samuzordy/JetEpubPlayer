import { describe, expect, it } from 'vitest';
import { Narrator } from './Narrator';
import { pickVoice, type SpeakHandlers, type SpeechEngine, type Voice } from './SpeechEngine';

/** Motor simulado: registra as falas e permite disparar eventos manualmente (inclusive atrasados). */
class FakeEngine implements SpeechEngine {
  available = true;
  spoken: { text: string; handlers: SpeakHandlers }[] = [];
  cancels = 0;
  isAvailable() { return this.available; }
  getVoices(): Voice[] { return []; }
  onVoicesChanged() { return () => {}; }
  speak(text: string, _o: unknown, handlers: SpeakHandlers) { this.spoken.push({ text, handlers }); }
  cancel() { this.cancels += 1; }
  get last() { return this.spoken[this.spoken.length - 1]!; }
  /** Conclui a fala mais recente normalmente. */
  finish() { this.last.handlers.onStart?.(); this.last.handlers.onEnd?.(); }
}

const BOOK = [['a1', 'a2'], ['b1']];

function setup(book = BOOK) {
  const engine = new FakeEngine();
  const n = new Narrator(engine);
  n.load(book);
  return { engine, n };
}

describe('Narrator', () => {
  it('fala um segmento por vez e avança entre capítulos até o fim', () => {
    const { engine, n } = setup();
    n.play();
    expect(engine.spoken.map((s) => s.text)).toEqual(['a1']);
    engine.finish();
    engine.finish();
    expect(n.getSnapshot()).toMatchObject({ chapterIndex: 1, segmentIndex: 0, status: 'playing' });
    engine.finish();
    expect(engine.spoken.map((s) => s.text)).toEqual(['a1', 'a2', 'b1']);
    expect(n.getSnapshot().status).toBe('ended');
  });

  it('play repetido não duplica a fila', () => {
    const { engine, n } = setup();
    n.play();
    n.play();
    n.play();
    expect(engine.spoken).toHaveLength(1);
  });

  it('stop mantém o cursor e ignora callbacks tardios da fala cancelada', () => {
    const { engine, n } = setup();
    n.play();
    engine.finish(); // a1 -> a2
    const cancelled = engine.last;
    n.stop();
    expect(engine.cancels).toBeGreaterThan(0);
    cancelled.handlers.onError?.('interrupted');
    cancelled.handlers.onEnd?.(); // Safari pode disparar onend após cancel()
    expect(n.getSnapshot()).toMatchObject({ status: 'ready', chapterIndex: 0, segmentIndex: 1 });
    expect(engine.spoken).toHaveLength(2);
    n.play();
    expect(engine.last.text).toBe('a2'); // retoma o trecho atual
  });

  it('callbacks de um livro anterior não afetam o novo', () => {
    const { engine, n } = setup();
    n.play();
    const old = engine.last;
    n.load([['x1', 'x2']]);
    old.handlers.onStart?.();
    old.handlers.onEnd?.();
    expect(n.getSnapshot()).toMatchObject({ status: 'ready', chapterIndex: 0, segmentIndex: 0, audioConfirmed: false });
  });

  it('erro real para a reprodução sem nova tentativa automática', () => {
    const { engine, n } = setup();
    n.play();
    engine.last.handlers.onError?.('synthesis-failed');
    expect(n.getSnapshot().status).toBe('error');
    expect(engine.spoken).toHaveLength(1);
    n.play(); // usuário tenta de novo
    expect(engine.spoken).toHaveLength(2);
    expect(n.getSnapshot().status).toBe('playing');
  });

  it('detecta fim de falas sem áudio (onend sem onstart) e para após o limite', () => {
    const { engine, n } = setup([['1', '2', '3', '4', '5']]);
    n.play();
    for (let i = 0; i < 3; i++) engine.last.handlers.onEnd?.();
    expect(n.getSnapshot().status).toBe('error');
    expect(engine.spoken).toHaveLength(3);
  });

  it('confirma áudio apenas após onstart', () => {
    const { engine, n } = setup();
    n.play();
    expect(n.getSnapshot().audioConfirmed).toBe(false);
    engine.last.handlers.onStart?.();
    expect(n.getSnapshot().audioConfirmed).toBe(true);
  });

  it('reporta motor indisponível sem simular reprodução', () => {
    const { engine, n } = setup();
    engine.available = false;
    n.play();
    expect(n.getSnapshot().status).toBe('error');
    expect(engine.spoken).toHaveLength(0);
  });

  it('play após o fim recomeça do início; livro vazio fica idle', () => {
    const { engine, n } = setup([['só']]);
    n.play();
    engine.finish();
    expect(n.getSnapshot().status).toBe('ended');
    n.play();
    expect(engine.last.text).toBe('só');
    const empty = setup([[]]).n;
    empty.play();
    expect(empty.getSnapshot().status).toBe('idle');
  });

  it('limita cursor inicial fora dos limites', () => {
    const { n } = setup();
    n.load(BOOK, { chapterIndex: 9, segmentIndex: 9 });
    expect(n.getSnapshot()).toMatchObject({ chapterIndex: 1, segmentIndex: 0 });
    n.load(BOOK, { chapterIndex: -1, segmentIndex: -5 });
    expect(n.getSnapshot()).toMatchObject({ chapterIndex: 0, segmentIndex: 0 });
  });
});

describe('Narrator: prefetch e troca de motor', () => {
  class PrefetchEngine extends FakeEngine {
    prefetched: string[] = [];
    prefetch(upcoming: string[]) { this.prefetched.push(upcoming[0]!); }
  }

  it('pede ao motor que prepare o próximo trecho, inclusive no próximo capítulo', () => {
    const engine = new PrefetchEngine();
    const n = new Narrator(engine);
    n.load(BOOK);
    n.play();
    expect(engine.prefetched).toEqual(['a2']);
    engine.finish();
    expect(engine.prefetched).toEqual(['a2', 'b1']);
    engine.finish();
    expect(engine.prefetched).toEqual(['a2', 'b1']); // último trecho: nada a preparar
  });

  it('setEngine para o motor antigo, preserva o cursor e usa o novo no play', () => {
    const { engine: oldEngine, n } = setup();
    n.play();
    oldEngine.finish();
    const stale = oldEngine.last;
    const newEngine = new FakeEngine();
    n.setEngine(newEngine);
    stale.handlers.onEnd?.();
    expect(n.getSnapshot()).toMatchObject({ status: 'ready', segmentIndex: 1 });
    n.play();
    expect(newEngine.last.text).toBe('a2');
    expect(oldEngine.spoken).toHaveLength(2);
  });
});

describe('pickVoice', () => {
  const v = (id: string, lang: string, isDefault = false): Voice => ({ id, name: id, lang, isDefault, localService: true });
  const voices = [v('en', 'en-US', true), v('pt-pt', 'pt-PT'), v('pt-br', 'pt-BR'), v('es', 'es_ES')];

  it('prioriza a voz preferida, depois idioma do livro, depois pt-BR', () => {
    expect(pickVoice(voices, 'es')?.id).toBe('es');
    expect(pickVoice(voices, undefined, 'es')?.id).toBe('es');
    expect(pickVoice(voices, undefined, 'pt-PT')?.id).toBe('pt-pt');
    expect(pickVoice(voices, undefined, 'fr')?.id).toBe('pt-br');
    expect(pickVoice(voices, 'inexistente')?.id).toBe('pt-br');
  });

  it('cai para a voz padrão ou nenhuma', () => {
    expect(pickVoice([v('en', 'en-US', true), v('de', 'de-DE')])?.id).toBe('en');
    expect(pickVoice([])).toBeUndefined();
  });
});
