// Salvamento automático da posição sem atrapalhar a narração:
// - agrupa atualizações (no máximo uma gravação a cada `minIntervalMs`); só a mais recente é gravada;
// - nunca há duas gravações simultâneas; o que chegar durante uma gravação sai logo depois dela;
// - `flush()` grava já (pausa, parar, troca de livro, aba oculta);
// - erros não interrompem nada: são repassados a `onError` e a próxima atualização tenta de novo.
// A gravação é um registro pequeno (~300 bytes) numa transação assíncrona do IndexedDB, fora do caminho do áudio.

export type SaverTimers = {
  now: () => number;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
};

const defaultTimers: SaverTimers = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};

export class PositionSaver<T> {
  private pending: T | null = null;
  private timer: unknown = null;
  private lastWrite = -Infinity;
  private inFlight: Promise<void> | null = null;
  private disposed = false;
  private readonly write: (value: T) => Promise<unknown>;
  private readonly minIntervalMs: number;
  private readonly onError: (err: unknown) => void;
  private readonly timers: SaverTimers;
  /** Gravações efetivamente feitas (diagnóstico/testes). */
  writes = 0;

  constructor(
    write: (value: T) => Promise<unknown>,
    options: { minIntervalMs?: number; onError?: (err: unknown) => void; timers?: SaverTimers } = {},
  ) {
    this.write = write;
    this.minIntervalMs = options.minIntervalMs ?? 3000;
    this.onError = options.onError ?? (() => {});
    this.timers = options.timers ?? defaultTimers;
  }

  /** Registra a posição mais recente; grava assim que o intervalo mínimo permitir. */
  update(value: T) {
    if (this.disposed) return;
    this.pending = value;
    if (this.timer !== null || this.inFlight) return;
    const wait = Math.max(0, this.lastWrite + this.minIntervalMs - this.timers.now());
    this.timer = this.timers.setTimeout(() => {
      this.timer = null;
      void this.run();
    }, wait);
  }

  /** Grava agora o que estiver pendente (e espera a gravação em curso). */
  async flush(): Promise<void> {
    if (this.timer !== null) {
      this.timers.clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.inFlight) await this.inFlight;
    if (this.pending !== null) await this.run();
  }

  /** Descarta o pendente e para de gravar (ex.: livro removido). */
  dispose() {
    this.disposed = true;
    this.pending = null;
    if (this.timer !== null) this.timers.clearTimeout(this.timer);
    this.timer = null;
  }

  private async run(): Promise<void> {
    if (this.inFlight) return this.inFlight;
    const value = this.pending;
    if (value === null) return;
    this.pending = null;
    this.lastWrite = this.timers.now();
    this.inFlight = (async () => {
      try {
        this.writes += 1;
        await this.write(value);
      } catch (err) {
        this.onError(err);
      }
    })();
    await this.inFlight;
    this.inFlight = null;
    // Chegou algo novo durante a gravação: agenda respeitando o intervalo.
    if (this.pending !== null && !this.disposed) {
      const next = this.pending;
      this.pending = null;
      this.update(next);
    }
  }
}
