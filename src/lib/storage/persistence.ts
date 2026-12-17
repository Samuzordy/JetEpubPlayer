// Armazenamento persistente (StorageManager): pede ao navegador para não apagar a biblioteca sob pressão de espaço.
// O navegador decide (Chrome concede por heurística; Firefox pode perguntar; Safari tem regras próprias).
// Mesmo persistente, limpar os dados do site apaga tudo.

export type PersistState = 'persisted' | 'not-persisted' | 'unsupported';

type StorageManagerLike = Pick<StorageManager, 'persist' | 'persisted' | 'estimate'>;

function manager(): StorageManagerLike | null {
  if (typeof navigator === 'undefined') return null;
  const s = navigator.storage as StorageManagerLike | undefined;
  return s && typeof s.persisted === 'function' ? s : null;
}

export async function persistState(sm: StorageManagerLike | null = manager()): Promise<PersistState> {
  if (!sm) return 'unsupported';
  try {
    return (await sm.persisted()) ? 'persisted' : 'not-persisted';
  } catch {
    return 'unsupported';
  }
}

/** Pede armazenamento persistente (chamar após um gesto do usuário, ex.: importar um livro). */
export async function requestPersistence(sm: StorageManagerLike | null = manager()): Promise<PersistState> {
  if (!sm || typeof sm.persist !== 'function') return 'unsupported';
  try {
    if (await sm.persisted()) return 'persisted';
    return (await sm.persist()) ? 'persisted' : 'not-persisted';
  } catch {
    return 'unsupported';
  }
}

export type StorageUsage = { usage: number; quota: number };

export async function storageUsage(sm: StorageManagerLike | null = manager()): Promise<StorageUsage | null> {
  if (!sm || typeof sm.estimate !== 'function') return null;
  try {
    const { usage, quota } = await sm.estimate();
    return typeof usage === 'number' && typeof quota === 'number' && quota > 0 ? { usage, quota } : null;
  } catch {
    return null;
  }
}
