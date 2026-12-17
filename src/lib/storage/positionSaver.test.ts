import { describe, expect, it } from 'vitest';
import { PositionSaver, type SaverTimers } from './positionSaver';

/** Relógio manual: os timers só disparam em `advance`. */
function manualTimers() {
  let now = 0;
  let seq = 0;
  const pending = new Map<number, { at: number; fn: () => void }>();
  const timers: SaverTimers = {
    now: () => now,
    setTimeout: (fn, ms) => {
      const id = ++seq;
      pending.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimeout: (id) => pending.delete(id as number),
  };
  async function advance(ms: number) {
    now += ms;
    for (const [id, t] of [...pending].sort((a, b) => a[1].at - b[1].at)) {
      if (t.at <= now) {
        pending.delete(id);
        t.fn();
      }
    }
    for (let i = 0; i < 5; i++) await Promise.resolve();
  }
  return { timers, advance, pendingCount: () => pending.size };
}

describe('salvamento automático da posição', () => {
  it('agrupa atualizações: grava só a mais recente, no máximo uma vez por intervalo', async () => {
    const { timers, advance } = manualTimers();
    const written: number[] = [];
    const saver = new PositionSaver<number>(async (v) => { written.push(v); }, { minIntervalMs: 3000, timers });
    saver.update(1);
    await advance(0);
    expect(written).toEqual([1]); // primeira gravação imediata
    for (let i = 2; i <= 50; i++) saver.update(i); // 49 trocas de trecho em rajada
    await advance(1000);
    expect(written).toEqual([1]);
    await advance(2000);
    expect(written).toEqual([1, 50]);
    expect(saver.writes).toBe(2);
  });

  it('flush grava já, ignorando o intervalo; sem pendência não grava', async () => {
    const { timers, advance, pendingCount } = manualTimers();
    const written: number[] = [];
    const saver = new PositionSaver<number>(async (v) => { written.push(v); }, { minIntervalMs: 3000, timers });
    saver.update(1);
    await advance(0);
    saver.update(2);
    await saver.flush();
    expect(written).toEqual([1, 2]);
    expect(pendingCount()).toBe(0);
    await saver.flush();
    expect(written).toEqual([1, 2]);
  });

  it('nunca grava em paralelo; o que chega durante uma gravação sai depois', async () => {
    const { timers, advance } = manualTimers();
    let concurrent = 0;
    let maxConcurrent = 0;
    const releases: (() => void)[] = [];
    const written: number[] = [];
    const saver = new PositionSaver<number>(
      (v) =>
        new Promise<void>((resolve) => {
          concurrent += 1;
          maxConcurrent = Math.max(maxConcurrent, concurrent);
          releases.push(() => {
            concurrent -= 1;
            written.push(v);
            resolve();
          });
        }),
      { minIntervalMs: 1000, timers },
    );
    saver.update(1);
    await advance(0);
    saver.update(2);
    saver.update(3);
    const flushing = saver.flush();
    await advance(5000);
    expect(maxConcurrent).toBe(1);
    releases.shift()!();
    await advance(0);
    releases.shift()?.();
    await flushing;
    await advance(5000);
    expect(written).toEqual([1, 3]);
    expect(maxConcurrent).toBe(1);
  });

  it('falha de gravação vai para onError e a próxima atualização tenta de novo', async () => {
    const { timers, advance } = manualTimers();
    const errors: unknown[] = [];
    let fail = true;
    const written: number[] = [];
    const saver = new PositionSaver<number>(
      async (v) => {
        if (fail) throw new DOMException('cheio', 'QuotaExceededError');
        written.push(v);
      },
      { minIntervalMs: 0, timers, onError: (e) => errors.push(e) },
    );
    saver.update(1);
    await advance(0);
    expect(errors).toHaveLength(1);
    fail = false;
    saver.update(2);
    await advance(0);
    expect(written).toEqual([2]);
  });

  it('dispose descarta o pendente e ignora novas atualizações', async () => {
    const { timers, advance } = manualTimers();
    const written: number[] = [];
    const saver = new PositionSaver<number>(async (v) => { written.push(v); }, { minIntervalMs: 3000, timers });
    saver.update(1);
    await advance(0);
    saver.update(2);
    saver.dispose();
    saver.update(3);
    await advance(10000);
    await saver.flush();
    expect(written).toEqual([1]);
  });
});
