import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { LibraryState } from '../hooks/useLibrary';
import { lastActivity, sortEntries, type LibraryEntry, type SortKey } from '../lib/storage/library';

type Props = {
  library: LibraryState;
  sort: SortKey;
  onSort: (key: SortKey) => void;
  onOpen: (id: string) => void;
  onRemove: (id: string) => void;
  /** Livro aberto no player agora. */
  currentBookId?: string;
  /** Livro sendo aberto (desabilita os botões). */
  openingId?: string;
  importControl: ReactNode;
};

const SORT_LABEL: Record<SortKey, string> = { recent: 'Última leitura', title: 'Título', author: 'Autor' };
const pct = (x: number) => `${Math.floor(x * 100)}%`;
const dateFmt = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const mb = (bytes: number) =>
  bytes < 0.1 * 1024 * 1024
    ? 'menos de 0,1'
    : (bytes / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: bytes < 10e6 ? 1 : 0 });

/** Object URLs das capas, revogadas quando a lista muda ou o componente sai da tela. */
function useCoverUrls(entries: LibraryEntry[]): Map<string, string> {
  const urls = useMemo(() => {
    const map = new Map<string, string>();
    for (const { book } of entries) {
      if (book.cover) map.set(book.id, URL.createObjectURL(new Blob([book.cover.data], { type: book.cover.type })));
    }
    return map;
  }, [entries]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  return urls;
}

function ProgressLine({ entry }: { entry: LibraryEntry }) {
  const p = entry.position;
  if (p?.finished) return <span className="badge done">✓ Concluído</span>;
  if (!p) return <span className="meta">Não iniciado</span>;
  return (
    <span className="lib-progress">
      <progress max={1} value={p.progress} aria-label={`Progresso: ${pct(p.progress)}`} />
      <span>{pct(p.progress)}</span>
    </span>
  );
}

export function LibraryView({ library, sort, onSort, onOpen, onRemove, currentBookId, openingId, importControl }: Props) {
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const sorted = useMemo(() => sortEntries(library.entries, sort), [library.entries, sort]);
  const covers = useCoverUrls(library.entries);
  const last = library.entries.find((e) => e.book.id === library.lastBookId);
  const busy = openingId !== undefined;

  return (
    <section aria-labelledby="library-title" className="library">
      <div className="section-head">
        <h2 id="library-title">Minha biblioteca</h2>
        {importControl}
      </div>

      {library.status === 'unavailable' && (
        <p className="warn" role="alert">{library.error}</p>
      )}
      {library.status !== 'unavailable' && library.error && <p className="error" role="alert">{library.error}</p>}
      {library.skipped > 0 && (
        <p className="warn" role="status">
          {library.skipped} registro(s) da biblioteca estão danificados e foram ignorados.
        </p>
      )}

      {last && (
        <div className="continue">
          <div>
            <span className="meta">Continuar ouvindo</span>
            <strong>{last.book.title}</strong>
            {last.position && !last.position.finished && <span className="meta"> · {pct(last.position.progress)}</span>}
          </div>
          <button
            type="button"
            className="primary-btn"
            onClick={() => onOpen(last.book.id)}
            disabled={busy}
            aria-label={`Continuar ouvindo ${last.book.title}`}
          >
            {last.book.id === currentBookId ? 'Voltar ao player' : 'Continuar'}
          </button>
        </div>
      )}

      {library.status === 'loading' && <p role="status">Lendo a biblioteca…</p>}
      {library.status === 'ready' && library.entries.length === 0 && (
        <p className="note">Nenhum livro ainda. Importe um EPUB sem DRM: ele fica guardado neste navegador.</p>
      )}

      {library.entries.length > 0 && (
        <>
          <label className="field sort">
            Ordenar por
            <select value={sort} onChange={(e) => onSort(e.target.value as SortKey)}>
              {(Object.keys(SORT_LABEL) as SortKey[]).map((k) => (
                <option key={k} value={k}>{SORT_LABEL[k]}</option>
              ))}
            </select>
          </label>
          <ul className="book-list">
            {sorted.map((entry) => {
              const { book } = entry;
              const cover = covers.get(book.id);
              const confirming = confirmId === book.id;
              return (
                <li key={book.id} className={book.id === currentBookId ? 'book-item current-book' : 'book-item'}>
                  {cover ? (
                    <img className="thumb" src={cover} alt="" />
                  ) : (
                    <div className="thumb placeholder" aria-hidden="true">{book.title.trim().charAt(0).toUpperCase() || "?"}</div>
                  )}
                  <div className="book-info">
                    <strong className="book-title">{book.title}</strong>
                    <span className="meta">{book.author ?? 'Autor desconhecido'}</span>
                    <ProgressLine entry={entry} />
                    <span className="meta small">
                      {entry.position ? 'Lido em ' : 'Importado em '}
                      {dateFmt.format(lastActivity(entry))}
                      {book.id === currentBookId && ' · aberto no player'}
                    </span>
                  </div>
                  <div className="book-actions">
                    {confirming ? (
                      <div role="group" aria-label={`Confirmar remoção de ${book.title}`} className="confirm">
                        <span className="small">Remover livro e progresso?</span>
                        <button
                          type="button"
                          className="danger"
                          onClick={() => {
                            setConfirmId(null);
                            onRemove(book.id);
                          }}
                        >
                          Remover
                        </button>
                        <button type="button" onClick={() => setConfirmId(null)} autoFocus>
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <>
                        <button type="button" onClick={() => onOpen(book.id)} disabled={busy} aria-label={`Abrir ${book.title}`}>
                          {openingId === book.id ? 'Abrindo…' : 'Abrir'}
                        </button>
                        <button
                          type="button"
                          className="ghost"
                          onClick={() => setConfirmId(book.id)}
                          disabled={busy}
                          aria-label={`Remover ${book.title}`}
                        >
                          Remover
                        </button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      <div className="note storage-note">
        <p>
          Os livros e o progresso ficam só neste navegador, neste aparelho. Limpar os dados do navegador (ou do site) apaga
          a biblioteca e o progresso; eles não estarão disponíveis em outro navegador ou dispositivo.
        </p>
        {library.persist === 'persisted' && <p>Armazenamento persistente concedido pelo navegador.</p>}
        {library.persist === 'not-persisted' && (
          <p>O navegador ainda não concedeu armazenamento persistente: sob falta de espaço, ele pode apagar a biblioteca.</p>
        )}
        {library.usage && (
          <p>
            Espaço usado pelo app: {mb(library.usage.usage)} MB de {mb(library.usage.quota)} MB disponíveis (inclui os
            modelos de voz em cache).
          </p>
        )}
      </div>
    </section>
  );
}
