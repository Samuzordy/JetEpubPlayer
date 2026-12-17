// Estado React da biblioteca local: lista, último livro, disponibilidade e uso do armazenamento.
import { useCallback, useEffect, useState } from 'react';
import { StorageError } from '../lib/storage/errors';
import type { LibraryEntry, LibraryStore } from '../lib/storage/library';
import { persistState, storageUsage, type PersistState, type StorageUsage } from '../lib/storage/persistence';

export type LibraryStatus = 'loading' | 'ready' | 'unavailable';

export type LibraryState = {
  status: LibraryStatus;
  entries: LibraryEntry[];
  lastBookId?: string;
  /** Registros ignorados por estarem inválidos/corrompidos. */
  skipped: number;
  error?: string;
  persist: PersistState;
  usage: StorageUsage | null;
};

export function useLibrary(store: LibraryStore) {
  const [state, setState] = useState<LibraryState>({
    status: 'loading',
    entries: [],
    skipped: 0,
    persist: 'unsupported',
    usage: null,
  });

  const refresh = useCallback(async () => {
    const [persist, usage] = await Promise.all([persistState(), storageUsage()]);
    try {
      const [{ entries, skipped }, lastBookId] = await Promise.all([store.listBooks(), store.getLastBookId()]);
      setState({
        status: 'ready',
        entries,
        skipped,
        lastBookId: entries.some((e) => e.book.id === lastBookId) ? lastBookId : undefined,
        persist,
        usage,
      });
    } catch (err) {
      const unavailable = err instanceof StorageError && err.kind === 'unavailable';
      setState((s) => ({
        ...s,
        status: unavailable ? 'unavailable' : s.status === 'loading' ? 'ready' : s.status,
        error: err instanceof Error ? err.message : 'Falha ao ler a biblioteca.',
        persist,
        usage,
      }));
    }
  }, [store]);

  useEffect(() => {
    // Leitura inicial do IndexedDB (assíncrona; o estado só muda quando os dados chegam).
    void refresh();
  }, [refresh]);

  const setError = useCallback((error: string | undefined) => setState((s) => ({ ...s, error })), []);

  return { ...state, refresh, setError };
}
