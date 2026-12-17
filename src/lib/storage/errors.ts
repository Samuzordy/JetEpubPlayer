// Falhas de armazenamento com mensagens compreensíveis. Nenhuma delas impede ouvir um livro já aberto.

export type StorageErrorKind = 'unavailable' | 'quota' | 'corrupt' | 'unknown';

export class StorageError extends Error {
  readonly kind: StorageErrorKind;
  constructor(kind: StorageErrorKind, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'StorageError';
    this.kind = kind;
  }
}

const QUOTA_NAMES = new Set(['QuotaExceededError', 'NS_ERROR_DOM_QUOTA_REACHED']);

export function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: unknown; code?: unknown; inner?: unknown; cause?: unknown };
  if (typeof e.name === 'string' && QUOTA_NAMES.has(e.name)) return true;
  if (e.code === 22 || e.code === 1014) return true; // DOMException legado (Safari / Firefox)
  return isQuotaError(e.cause);
}

/** Converte qualquer erro do IndexedDB num `StorageError`. */
export function toStorageError(err: unknown, action: string): StorageError {
  if (err instanceof StorageError) return err;
  if (isQuotaError(err)) {
    return new StorageError(
      'quota',
      `Sem espaço no armazenamento do navegador para ${action}. Remova livros da biblioteca ou libere espaço no aparelho.`,
      { cause: err },
    );
  }
  return new StorageError('unknown', `Falha ao ${action} no armazenamento do navegador.`, { cause: err });
}

export const UNAVAILABLE_MESSAGE =
  'O armazenamento local (IndexedDB) não está disponível neste navegador ou modo (por exemplo, navegação privada). ' +
  'Você pode ouvir o livro, mas ele e o progresso não serão salvos.';
