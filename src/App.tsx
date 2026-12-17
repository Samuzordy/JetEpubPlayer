import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore, type ChangeEvent } from 'react';
import { LibraryView } from './components/LibraryView';
import { NeuralEnginePanel, type NeuralPanelMeta } from './components/NeuralEnginePanel';
import { LogoMark, PauseIcon, PlayIcon } from './components/icons';
import { detectPlatform, platformNotices } from './lib/platform';
import { PlayerControls, SKIP_SECONDS } from './components/PlayerControls';
import { ProgressPanel } from './components/ProgressPanel';
import { useLibrary } from './hooks/useLibrary';
import type { ParsedBook } from './lib/epub/parseEpub';
import { EpubError } from './lib/epub/errors';
import { validateFileMeta } from './lib/epub/validate';
import { MediaElementOutput } from './lib/audio/mediaElementOutput';
import { KOKORO_PRESETS, KOKORO_PT_VOICES } from './lib/kokoro/config';
import { createKokoroEngine } from './lib/kokoro/createKokoroEngine';
import { POCKET_DEFAULT_VOICE, POCKET_PRESETS, POCKET_VOICES } from './lib/pocket/config';
import { createPocketEngine } from './lib/pocket/PocketTTSEngine';
import { POCKET_ENABLED } from './lib/features';
import { APP_VERSION, SOURCE_URL } from './lib/build';
import {
  convertCursor,
  prepareBook,
  restoreCursor,
  unitTexts,
  type Anchor,
  type LiveState,
  type PreparedBook,
} from './lib/player/book';
import {
  bindMediaSession,
  updateMediaMetadata,
  updatePlaybackState,
  updatePositionState,
} from './lib/player/mediaSession';
import { ReadingSession, type SessionSnapshot } from './lib/player/readingSession';
import type { EngineKind, NeuralKind } from './lib/speech/engines';
import { Narrator, type NarratorSnapshot } from './lib/speech/Narrator';
import { pickVoice, type Voice } from './lib/speech/SpeechEngine';
import { WebSpeechEngine } from './lib/speech/WebSpeechEngine';
import { StorageError } from './lib/storage/errors';
import { sha256Hex } from './lib/storage/hash';
import { LibraryStore, type BookRecord, type ReadingPosition, type SortKey } from './lib/storage/library';
import { requestPersistence } from './lib/storage/persistence';
import { loadPreferences, savePreferences, type PreferenceRules } from './lib/storage/preferences';

type LoadedBook = PreparedBook & {
  /** Id na biblioteca (SHA-256); ausente se o livro não pôde ser salvo (progresso não é persistido). */
  id?: string;
  coverUrl?: string;
  coverType?: string;
};
type View = 'library' | 'player';

const RATES = [0.75, 1, 1.25, 1.5, 1.75, 2] as const; // D05: máximo 2x
const NO_AUDIO_TIMEOUT_MS: Record<EngineKind, number> = { webspeech: 6000, kokoro: 60000, pocket: 90000 };
const ENGINE_LABEL: Record<EngineKind, string> = { kokoro: 'Kokoro', pocket: 'Pocket TTS', webspeech: 'voz do navegador' };
/** Enquanto toca, grava a posição dentro do áudio a cada 15 s (além das trocas de trecho). */
const PERIODIC_SAVE_MS = 15000;

const PREFERENCE_RULES: PreferenceRules = {
  defaults: {
    engine: 'kokoro',
    voices: { kokoro: KOKORO_PT_VOICES[0].id, pocket: POCKET_DEFAULT_VOICE, webspeech: '' },
    rate: 1,
    volume: 100,
    sort: 'recent',
  },
  rates: RATES,
  kokoroVoices: KOKORO_PT_VOICES.map((v) => v.id),
  pocketVoices: POCKET_VOICES.map((v) => v.id),
};

const PANEL_META: Record<NeuralKind, NeuralPanelMeta> = {
  kokoro: {
    name: 'Kokoro',
    voices: KOKORO_PT_VOICES.map((v) => ({ id: v.id, name: `${v.name} — ${v.id}` })),
    presets: KOKORO_PRESETS,
    firstUse: (mb) =>
      `Primeiro uso: baixa o modelo (~${mb} MB, do Hugging Face) e o fonemizador (~12 MB). Ficam no cache do navegador. ` +
      'O texto do livro não é enviado a lugar nenhum.',
    inputLabel: 'fonemas',
    languageNote: (lang) => `As vozes Kokoro desta versão são de português brasileiro; o livro está em “${lang}”.`,
  },
  pocket: {
    name: 'Pocket TTS',
    voices: POCKET_VOICES,
    presets: POCKET_PRESETS,
    firstUse: (mb) =>
      `Experimental. Primeiro uso: baixa o modelo português (~${mb} MB) e a voz escolhida (~6 MB), do Hugging Face. ` +
      'Ficam no cache do navegador. O texto do livro não é enviado a lugar nenhum.',
    inputLabel: 'tokens',
    languageNote: (lang) => `O modelo Pocket TTS carregado é o de português; o livro está em “${lang}”.`,
  },
};
/** Carga de geração (tempo gerando ÷ tempo tocando) a partir da qual avisamos que pode haver pausas. */
const LOAD_WARNING = 0.9;
const PLATFORM = detectPlatform();

const STATUS_LABEL: Record<NarratorSnapshot['status'], string> = {
  idle: 'Nenhum livro carregado',
  ready: 'Pronto',
  playing: 'Narrando',
  paused: 'Pausado',
  ended: 'Fim do livro',
  error: 'Erro',
};

const NO_SESSION: SessionSnapshot = { finished: false, resumed: false };
const noSubscribe = () => () => {};
const noSessionSnapshot = () => NO_SESSION;

const rateLabel = (r: number) => `${r.toLocaleString('pt-BR')}x`;
const errorMessage = (err: unknown, fallback: string) =>
  err instanceof EpubError || err instanceof StorageError ? err.message : fallback;

export default function App() {
  const [webSpeech] = useState(() => new WebSpeechEngine());
  // Um único elemento <audio> para os motores neurais (desbloqueio no iOS e Media Session).
  const [audioOut] = useState(() => new MediaElementOutput());
  const [kokoro] = useState(() => createKokoroEngine(audioOut));
  const [pocket] = useState(() => createPocketEngine(audioOut));
  const [store] = useState(() => new LibraryStore());
  const library = useLibrary(store);
  const [initialPrefs] = useState(() => loadPreferences(PREFERENCE_RULES));
  const neuralOf = (kind: EngineKind) => (kind === 'kokoro' ? kokoro : kind === 'pocket' ? pocket : null);
  const engineOf = (kind: EngineKind) => neuralOf(kind) ?? webSpeech;
  const [engineKind, setEngineKind] = useState<EngineKind>(() => {
    const preferred = initialPrefs.engine;
    if (engineOf(preferred).isAvailable()) return preferred;
    return kokoro.isAvailable() ? 'kokoro' : 'webspeech';
  });
  const [narrator] = useState(() => new Narrator(engineOf(engineKind)));
  const snap = useSyncExternalStore(narrator.subscribe, narrator.getSnapshot);
  const kokoroState = useSyncExternalStore(kokoro.subscribe, kokoro.getState);
  const pocketState = useSyncExternalStore(pocket.subscribe, pocket.getState);

  const [view, setView] = useState<View>('library');
  const [book, setBook] = useState<LoadedBook | null>(null);
  const [busy, setBusy] = useState<{ kind: 'import' } | { kind: 'open'; id: string } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [voices, setVoices] = useState<Voice[]>(() => webSpeech.getVoices());
  const [voiceId, setVoiceId] = useState(initialPrefs.voices.webspeech); // Web Speech: '' = automática
  const [kokoroVoice, setKokoroVoice] = useState(initialPrefs.voices.kokoro);
  const [pocketVoice, setPocketVoice] = useState(initialPrefs.voices.pocket);
  const [rate, setRate] = useState(initialPrefs.rate);
  const [volume, setVolume] = useState(initialPrefs.volume);
  const [sort, setSort] = useState<SortKey>(initialPrefs.sort);
  const [timedOutSnap, setTimedOutSnap] = useState<NarratorSnapshot | null>(null);
  // Salvamento automático do livro aberto (ausente se o livro não está na biblioteca).
  const [session, setSession] = useState<ReadingSession | null>(null);
  const sessionState = useSyncExternalStore(session?.subscribe ?? noSubscribe, session?.getSnapshot ?? noSessionSnapshot);
  // Frase de referência enquanto não se ouve: trocas de motor seguidas não recuam para o início dos blocos.
  const anchor = useRef<Anchor | null>(null);

  const neural = neuralOf(engineKind);
  const isNeural = neural !== null;
  const neuralState = engineKind === 'pocket' ? pocketState : kokoroState;
  const engineAvailable = engineOf(engineKind).isAvailable();
  // A voz salva pode não existir neste aparelho: nesse caso vale a automática (a preferência é mantida).
  const webVoiceValue = voices.some((v) => v.id === voiceId) ? voiceId : '';
  const activeVoice = pickVoice(voices, webVoiceValue || undefined, book?.language);
  const playing = snap.status === 'playing';
  const chapter = book?.chapters[snap.chapterIndex];
  const chapterCount = book?.chapters.length ?? 0;
  const segmentCount = book?.units[engineKind][snap.chapterIndex]?.length ?? 0;

  useEffect(() => webSpeech.onVoicesChanged(() => setVoices(webSpeech.getVoices())), [webSpeech]);
  useEffect(() => () => narrator.stop(), [narrator]);
  // Revoga a URL da capa ao trocar de livro.
  useEffect(
    () => () => {
      if (book?.coverUrl) URL.revokeObjectURL(book.coverUrl);
    },
    [book],
  );

  // Preferências: motor, voz de cada motor, velocidade, volume e ordenação.
  useEffect(() => {
    savePreferences({
      engine: engineKind,
      voices: { kokoro: kokoroVoice, pocket: pocketVoice, webspeech: voiceId },
      rate,
      volume,
      sort,
    });
  }, [engineKind, kokoroVoice, pocketVoice, voiceId, rate, volume, sort]);

  // ---- persistência da posição ----

  function liveState(): LiveState {
    const s = narrator.getSnapshot();
    const pos = narrator.getPosition();
    return {
      engine: engineKind,
      status: s.status,
      chapterIndex: s.chapterIndex,
      unitIndex: s.segmentIndex,
      segmentOffset: pos.segmentOffset,
      segmentDuration: pos.segmentDuration,
      seekable: narrator.capabilities.seekWithinSegment,
    };
  }

  /** Registra a posição atual no salvamento automático; `immediate` grava já (pausa, aba oculta, troca). */
  const persistPosition = useEffectEvent((immediate: boolean) => {
    if (book?.id && session?.bookId === book.id) session.update(liveState(), immediate);
  });

  // Trocas de trecho/estado: salva (agrupado, no máximo a cada 3 s); fora de "narrando", grava já.
  useEffect(() => {
    persistPosition(snap.status !== 'playing');
  }, [snap.chapterIndex, snap.segmentIndex, snap.status, engineKind]);

  // Posição dentro do áudio enquanto toca.
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => persistPosition(false), PERIODIC_SAVE_MS);
    return () => clearInterval(id);
  }, [playing]);

  // Aba oculta, app em segundo plano ou página fechando: grava já.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') persistPosition(true);
    };
    const onPageHide = () => persistPosition(true);
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, []);

  /** Grava a posição pendente do livro atual e encerra o salvamento dele. */
  async function closeCurrentBook() {
    const current = session;
    setSession(null);
    if (current) await current.close(liveState());
  }

  // Sem confirmação de áudio dentro do prazo → aviso (nada de reprodução simulada).
  useEffect(() => {
    if (snap.status !== 'playing' || snap.audioConfirmed) return;
    const timer = setTimeout(() => setTimedOutSnap(snap), NO_AUDIO_TIMEOUT_MS[engineKind]);
    return () => clearTimeout(timer);
  }, [snap, engineKind]);
  const noAudioWarning = timedOutSnap === snap;

  // Media Session: controles da central de mídia/tela bloqueada (efetivo com os motores neurais, que tocam via <audio>).
  useEffect(
    () =>
      bindMediaSession({
        play: () => narrator.play(),
        pause: () => narrator.pause(),
        stop: () => narrator.stop(),
        seekBackward: () => narrator.skip(-SKIP_SECONDS),
        seekForward: () => narrator.skip(SKIP_SECONDS),
        previousTrack: () => narrator.previousChapter(),
        nextTrack: () => narrator.nextChapter(),
      }),
    [narrator],
  );
  useEffect(() => {
    updateMediaMetadata(
      book
        ? {
            title: chapter?.title ?? book.title,
            artist: book.author,
            album: book.title,
            artworkUrl: book.coverUrl,
            artworkType: book.coverType,
          }
        : null,
    );
  }, [book, chapter]);
  useEffect(() => {
    updatePlaybackState(snap.status === 'playing' ? 'playing' : snap.status === 'paused' ? 'paused' : 'none');
    if (!book) return;
    const pos = narrator.getPosition();
    updatePositionState(pos.chapterDuration, pos.chapterElapsed, rate);
  }, [snap, book, narrator, rate]);

  // Atalhos no player: Espaço = play/pausa; ←/→ = ∓15 s (fora de campos e botões, que já usam essas teclas).
  useEffect(() => {
    if (!book || view !== 'player') return;
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement | null;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (el && ['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON', 'SUMMARY', 'A'].includes(el.tagName)) return;
      if (e.key === ' ') {
        e.preventDefault();
        anchor.current = null;
        narrator.toggle();
      } else if (e.key === 'ArrowLeft') narrator.skip(-SKIP_SECONDS);
      else if (e.key === 'ArrowRight') narrator.skip(SKIP_SECONDS);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [book, view, narrator]);

  // ---- abrir livros ----

  /** Coloca um livro no player na posição salva, sem iniciar a reprodução. */
  function loadIntoPlayer(parsed: ParsedBook, id: string | undefined, saved: ReadingPosition | undefined) {
    const { cover, ...rest } = parsed;
    const prepared = prepareBook(rest);
    const restored = restoreCursor(prepared, engineKind, saved);
    narrator.load(unitTexts(prepared.units[engineKind]), restored.cursor);
    if (restored.offset > 0) narrator.seek(restored.cursor, restored.offset);
    anchor.current = { chapterIndex: restored.cursor.chapterIndex, sentenceIndex: restored.sentenceIndex };
    setBook({ ...prepared, id, coverUrl: cover && URL.createObjectURL(cover), coverType: cover?.type });
    setSession(
      id
        ? new ReadingSession({
            book: prepared,
            bookId: id,
            saved,
            restored: restored.cursor,
            restoredSentence: restored.sentenceIndex,
            write: (p) => store.savePosition(p),
          })
        : null,
    );
    setView('player');
    if (id) void store.setLastBookId(id).catch(() => {});
  }

  async function openFromLibrary(id: string, { keepNotice = false } = {}) {
    if (busy) return;
    if (book?.id === id) {
      setView('player'); // já aberto: não recarrega nem perde o estado do player
      return;
    }
    await closeCurrentBook();
    narrator.stop();
    setBusy({ kind: 'open', id });
    setLoadError(null);
    if (!keepNotice) setNotice(null);
    try {
      const { book: record, data, position } = await store.getBook(id);
      const { parseEpubData } = await import('./lib/epub/parseEpub');
      const parsed = await parseEpubData(data, record.title);
      loadIntoPlayer(parsed, id, position);
    } catch (err) {
      setLoadError(errorMessage(err, 'Erro inesperado ao abrir o livro.'));
    } finally {
      setBusy(null);
      void library.refresh();
    }
  }

  async function handleFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ''; // permite reimportar o mesmo arquivo
    if (!file || busy) return;
    setLoadError(null);
    setNotice(null);
    let data: ArrayBuffer;
    let id: string;
    try {
      validateFileMeta(file.name, file.size);
      data = await file.arrayBuffer();
      id = await sha256Hex(data);
    } catch (err) {
      setLoadError(errorMessage(err, 'Não foi possível ler o arquivo.'));
      return;
    }
    // Mesmo arquivo (mesmo hash) já na biblioteca: abre a cópia guardada, com o progresso.
    const duplicate = library.entries.some((x) => x.book.id === id) || (await store.hasBook(id).catch(() => false));
    if (duplicate) {
      setNotice('Este livro já está na sua biblioteca: abrimos a cópia guardada, com o progresso salvo.');
      await openFromLibrary(id, { keepNotice: true });
      return;
    }

    await closeCurrentBook();
    narrator.stop();
    setBusy({ kind: 'import' });
    try {
      // Carregado sob demanda: EPUB.js e dependências só baixam ao abrir um livro.
      const { parseEpubData } = await import('./lib/epub/parseEpub');
      const parsed = await parseEpubData(data, file.name.replace(/\.epub$/i, '') || undefined);
      const record: BookRecord = {
        id,
        title: parsed.title,
        author: parsed.author,
        language: parsed.language,
        fileName: file.name,
        size: file.size,
        cover: parsed.cover ? { data: await parsed.cover.arrayBuffer(), type: parsed.cover.type } : undefined,
        importedAt: Date.now(),
      };
      let savedId: string | undefined;
      try {
        await store.addBook(record, data);
        savedId = id;
        // Pedido após o gesto de importar: o navegador decide se concede.
        void requestPersistence().then(() => library.refresh());
      } catch (err) {
        setNotice(
          `O livro foi aberto, mas não foi salvo na biblioteca: ${errorMessage(err, 'falha no armazenamento.')} ` +
            'O progresso não será guardado.',
        );
      }
      loadIntoPlayer(parsed, savedId, undefined);
    } catch (err) {
      setLoadError(errorMessage(err, 'Erro inesperado ao abrir o arquivo.'));
    } finally {
      setBusy(null);
      void library.refresh();
    }
  }

  async function removeBook(id: string) {
    if (book?.id === id) {
      narrator.stop();
      session?.dispose();
      setSession(null);
      narrator.load([]);
      setBook(null);
    }
    try {
      await store.removeBook(id);
      setNotice('Livro removido da biblioteca.');
    } catch (err) {
      library.setError(errorMessage(err, 'Não foi possível remover o livro.'));
    }
    void library.refresh();
  }

  async function goToLibrary() {
    setView('library');
    // Mostra o progresso atualizado na lista.
    if (session && book?.id === session.bookId) {
      session.update(liveState(), true);
      await session.flush();
    }
    void library.refresh();
  }

  // ---- motor, voz e reprodução ----

  function applyVoice(kind: EngineKind, kVoice = kokoroVoice, wVoice = webVoiceValue, pVoice = pocketVoice) {
    if (kind === 'kokoro') {
      narrator.setVoice(kVoice, 'pt-BR');
    } else if (kind === 'pocket') {
      narrator.setVoice(pVoice, 'pt-BR');
    } else {
      const v = pickVoice(voices, wVoice || undefined, book?.language);
      narrator.setVoice(v?.id, v?.lang ?? book?.language);
    }
  }

  function selectEngine(kind: EngineKind) {
    if (kind === engineKind) return;
    // Cada motor tem sua segmentação: converte a posição pela frase da base (antes de trocar o motor).
    const target = book ? convertCursor(book, liveState(), kind, anchor.current) : null;
    if (target) anchor.current = { chapterIndex: target.cursor.chapterIndex, sentenceIndex: target.sentenceIndex };
    setEngineKind(kind);
    narrator.setEngine(engineOf(kind));
    // Nunca duas redes neurais carregadas ao mesmo tempo: ao escolher um modelo, o outro é descarregado
    // (worker encerrado, memória liberada). A voz do navegador não carrega modelo; o neural atual fica pronto.
    if (kind === 'kokoro') pocket.reset();
    if (kind === 'pocket') kokoro.reset();
    if (book && target) narrator.load(unitTexts(book.units[kind]), target.cursor);
    applyVoice(kind);
  }

  function handlePlayPause() {
    // Síncrono dentro do clique: exigência do iOS para liberar a síntese/áudio.
    if (!playing) {
      anchor.current = null;
      narrator.configure({ rate, volume: volume / 100 });
      applyVoice(engineKind);
    }
    narrator.toggle();
  }

  function handleRate(value: number) {
    setRate(value);
    narrator.setRate(value);
  }

  function handleVolume(value: number) {
    setVolume(value);
    narrator.setVolume(value / 100);
  }

  const caps = narrator.capabilities;
  const struggling =
    isNeural &&
    (playing || snap.status === 'paused') &&
    ((neuralState.load ?? 0) > LOAD_WARNING || snap.underruns >= 2);
  const volumeFixed = isNeural && !neural.volumeControllable();

  let statusDetail = '';
  if (playing && snap.buffering) {
    if (isNeural && neuralState.status === 'loading') {
      const p = neuralState.progress;
      const pct = p && p.total > 0 ? ` ${Math.round((p.loaded / p.total) * 100)}%` : '';
      statusDetail = ` · carregando o modelo…${pct}`;
    } else if (!isNeural) statusDetail = ' · iniciando a fala…';
    else statusDetail = snap.audioConfirmed ? ' · aguardando áudio (gerando o próximo trecho)…' : ' · preparando o áudio…';
  }

  const importControl = (
    <label className="file-button">
      {busy?.kind === 'import' ? 'Importando…' : 'Importar EPUB'}
      <input type="file" accept=".epub,application/epub+zip" onChange={handleFile} disabled={busy !== null} />
    </label>
  );

  const resumed = book && sessionState.resumed && snap.status === 'ready';
  const saveWarning =
    sessionState.saveError !== undefined ? errorMessage(sessionState.saveError, 'Não foi possível salvar o progresso.') : null;

  return (
    <main className="app">
      <header className="top">
        <h1 className="brand"><LogoMark /> <span>JetEpubPlayer</span></h1>
        <nav className="tabs" aria-label="Áreas do app">
          <button
            type="button"
            aria-current={view === 'library' ? 'page' : undefined}
            onClick={() => void goToLibrary()}
          >
            Minha biblioteca
          </button>
          <button type="button" aria-current={view === 'player' ? 'page' : undefined} onClick={() => setView('player')}>
            Player
            {playing && (
              <>
                <span className="live-dot" aria-hidden="true" />
                <span className="sr-only"> (tocando)</span>
              </>
            )}
          </button>
        </nav>
      </header>
      {busy?.kind === 'open' && <p role="status">Abrindo livro…</p>}
      {loadError && <p className="error" role="alert">{loadError}</p>}
      {notice && (
        <p className="info" role="status">
          {notice}{' '}
          <button type="button" className="link" onClick={() => setNotice(null)} aria-label="Fechar aviso">
            ✕
          </button>
        </p>
      )}

      {view === 'library' && book && (
        <div className="now-playing">
          <span>
            <span className="meta">{playing ? 'Tocando' : STATUS_LABEL[snap.status]}:</span> <strong>{book.title}</strong>
          </span>
          <button type="button" onClick={handlePlayPause} disabled={!engineAvailable} aria-label={playing ? 'Pausar' : 'Tocar'}>
            {playing ? <PauseIcon size={22} /> : <PlayIcon size={22} />}
          </button>
        </div>
      )}

      {view === 'library' && (
        <LibraryView
          library={library}
          sort={sort}
          onSort={setSort}
          onOpen={(id) => void openFromLibrary(id)}
          onRemove={(id) => void removeBook(id)}
          currentBookId={book?.id}
          openingId={busy?.kind === 'open' ? busy.id : busy ? '' : undefined}
          importControl={importControl}
        />
      )}

      {view === 'player' && !book && (
        <section className="player empty">
          <p>Nenhum livro aberto.</p>
          <div className="row">
            <button type="button" onClick={() => void goToLibrary()}>Ir para a biblioteca</button>
            {importControl}
          </div>
        </section>
      )}

      {view === 'player' && book && (
        <section aria-labelledby="book-title" className="player">
          <div className="book-head">
            {book.coverUrl ? (
              <img className="cover" src={book.coverUrl} alt={`Capa de ${book.title}`} />
            ) : (
              <div className="cover placeholder" aria-hidden="true"><span>{book.title}</span></div>
            )}
            <div>
              <h2 id="book-title">{book.title}</h2>
              <p className="meta">{book.author ?? 'Autor desconhecido'}</p>
              {sessionState.finished && <span className="badge done">✓ Concluído</span>}
            </div>
          </div>
          {!book.id && (
            <p className="warn" role="status">Este livro não está salvo na biblioteca: o progresso não será guardado.</p>
          )}
          {resumed && <p className="info" role="status">Continuando de onde você parou. Toque em Play para ouvir.</p>}
          {saveWarning && <p className="warn" role="status">{saveWarning}</p>}

          <label className="field">
            <span className="sr-only">Capítulo</span>
            <select
              value={snap.chapterIndex}
              onChange={(e) => narrator.goToChapter(Number(e.target.value))}
              aria-label={`Capítulo ${snap.chapterIndex + 1} de ${chapterCount}`}
            >
              {book.chapters.map((c, i) => (
                <option key={c.href + i} value={i}>
                  {i + 1}. {c.title}
                </option>
              ))}
            </select>
          </label>

          <blockquote className="current" aria-live="polite">{narrator.currentText()}</blockquote>

          <ProgressPanel
            readPosition={() => narrator.getPosition()}
            ticking={playing}
            segmentIndex={snap.segmentIndex}
            segmentCount={segmentCount}
            rate={rate}
            onSeekSegment={(s) => narrator.seek({ chapterIndex: snap.chapterIndex, segmentIndex: s })}
          />

          <PlayerControls
            playing={playing}
            canPlay={engineAvailable && !(isNeural && neuralState.status === 'loading')}
            canStop={playing || snap.status === 'paused'}
            hasPrevChapter={snap.chapterIndex > 0 || snap.segmentIndex > 0}
            hasNextChapter={snap.chapterIndex + 1 < chapterCount}
            approximateSkip={!caps.seekWithinSegment}
            onPlayPause={handlePlayPause}
            onStop={() => narrator.stop()}
            onSkip={(s) => narrator.skip(s)}
            onPrevChapter={() => narrator.previousChapter()}
            onNextChapter={() => narrator.nextChapter()}
          />

          <p role="status" className={playing && snap.buffering ? 'status buffering' : 'status'}>
            {STATUS_LABEL[snap.status]}
            {statusDetail}
            {` · ${ENGINE_LABEL[engineKind]}`} · {rateLabel(rate)}
          </p>
          {struggling && (
            <p className="warn" role="status">
              Este dispositivo está no limite para gerar a voz a {rateLabel(rate)}; podem ocorrer pausas entre trechos.
              Reduza a velocidade ou, se disponível, use o processamento por GPU.
            </p>
          )}
          {noAudioWarning && (
            <p className="error" role="alert">
              O áudio ainda não começou. Verifique o volume e o modo silencioso do aparelho; depois pare e tente novamente.
              {isNeural && ' Se persistir, use a voz do navegador.'}
            </p>
          )}
          {snap.status === 'error' && snap.error && <p className="error" role="alert">{snap.error}</p>}
        </section>
      )}

      {view === 'player' && (
        <section aria-labelledby="settings-title" className="settings">
          <h2 id="settings-title">Voz e reprodução</h2>
          <div className="row">
            <label className="field">
              Velocidade
              <select value={rate} onChange={(e) => handleRate(Number(e.target.value))}>
                {RATES.map((r) => (
                  <option key={r} value={r}>{rateLabel(r)}</option>
                ))}
              </select>
            </label>
            <label className="field grow">
              Volume: {volume}%
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={volume}
                onChange={(e) => handleVolume(Number(e.target.value))}
                disabled={volumeFixed}
                aria-valuetext={`${volume}%`}
              />
            </label>
          </div>
          {volumeFixed && <p className="note">Neste aparelho o volume do app não pode ser alterado: use os botões de volume.</p>}
          {!isNeural && (
            <p className="note">
              Voz do navegador: mudar a velocidade recomeça o trecho atual; o volume vale a partir do próximo trecho (alguns
              sistemas o ignoram); pausar e retomar recomeça o trecho; ±15 s pula para o trecho da posição estimada.
            </p>
          )}

          <fieldset className="engine-choice">
            <legend>Motor de voz</legend>
            <label>
              <input
                type="radio"
                name="engine"
                checked={engineKind === 'kokoro'}
                onChange={() => selectEngine('kokoro')}
                disabled={!kokoro.isAvailable()}
              />
              Kokoro (neural, local)
            </label>
            {POCKET_ENABLED && (
              <label>
                <input
                  type="radio"
                  name="engine"
                  checked={engineKind === 'pocket'}
                  onChange={() => selectEngine('pocket')}
                  disabled={!pocket.isAvailable()}
                />
                Pocket TTS (neural, local · experimental)
              </label>
            )}
            <label>
              <input type="radio" name="engine" checked={engineKind === 'webspeech'} onChange={() => selectEngine('webspeech')} />
              Voz do navegador
            </label>
          </fieldset>

          {platformNotices(PLATFORM, engineKind, neuralState.presetId.startsWith('webgpu') ? 'webgpu' : 'wasm').map((n) => (
            <p key={n.text} className={n.level === 'warn' ? 'warn' : 'note'} role={n.level === 'warn' ? 'status' : undefined}>
              {n.text}
            </p>
          ))}

          {engineKind === 'pocket' && (
            <p className="note">
              Pocket TTS (Kyutai, CC BY 4.0), vozes VCTK, Alba MacKenna e doações CC0. Uso responsável, conforme a Kyutai: não
              use para imitar pessoas nem apresente o áudio gerado como gravação real.
            </p>
          )}

          {neural ? (
            <NeuralEnginePanel
              key={engineKind}
              meta={PANEL_META[engineKind as NeuralKind]}
              state={neuralState}
              voiceId={engineKind === 'pocket' ? pocketVoice : kokoroVoice}
              onVoiceChange={(id) => {
                if (engineKind === 'pocket') {
                  setPocketVoice(id);
                  applyVoice('pocket', kokoroVoice, webVoiceValue, id);
                } else {
                  setKokoroVoice(id);
                  applyVoice('kokoro', id);
                }
              }}
              onPresetChange={(id) => {
                narrator.stop();
                neural.setPreset(id);
              }}
              onLoad={() => {
                neural.reset();
                void neural.load().catch(() => {});
              }}
              onFallback={() => selectEngine('webspeech')}
              bookLanguage={book?.language}
              presetLocked={playing}
              underruns={snap.underruns}
            />
          ) : (
            <div className="engine-panel">
              {!webSpeech.isAvailable() && (
                <p className="error" role="alert">Este navegador não oferece síntese de voz (Web Speech API).</p>
              )}
              <label className="field">
                Voz do navegador ({voices.length} disponível(is))
                <select
                  value={webVoiceValue}
                  onChange={(e) => {
                    setVoiceId(e.target.value);
                    applyVoice('webspeech', kokoroVoice, e.target.value);
                  }}
                >
                  <option value="">Automática{activeVoice ? ` — ${activeVoice.name} (${activeVoice.lang})` : ''}</option>
                  {voices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} ({v.lang}){v.localService ? '' : ' · online'}
                    </option>
                  ))}
                </select>
              </label>
              {voices.length === 0 && <p className="note">Nenhuma voz listada ainda. O navegador usará a voz padrão, se houver.</p>}
            </div>
          )}
        </section>
      )}

      <footer className="note">
        <p>
          Narração sintetizada. Com {POCKET_ENABLED ? 'o Kokoro ou o Pocket TTS' : 'o Kokoro'}, a voz é gerada no seu navegador
          (o modelo é baixado do Hugging Face no primeiro uso); com a voz do navegador, algumas vozes podem usar serviços online
          do fornecedor do navegador ou do sistema. O livro não é enviado a nenhum servidor deste app.
        </p>
        <p>
          No iPhone, a narração pode parar com a tela bloqueada ou o app em segundo plano; esta versão beta ainda não foi
          testada em iPhone real. Tempos com “≈” são estimados.
        </p>
        <p>
          Vozes: Kokoro-82M (hexgrad, Apache-2.0)
          {POCKET_ENABLED
            ? '; Pocket TTS (Kyutai, CC BY 4.0; export ONNX de KevinAHM; vozes de VCTK, Alba MacKenna e doações CC0)'
            : ''}
          . Fonemas: eSpeak NG (GPL-3.0-or-later). JetEpubPlayer {APP_VERSION} é software livre (GPL-3.0-or-later).{' '}
          <a href={SOURCE_URL}>Código-fonte desta versão</a> · <a href="/THIRD_PARTY_LICENSES.md">Licenças e créditos</a> ·{' '}
          <a href="/LICENSE.txt">Licença</a> · <a href="/licenses/espeak-ng/README.md">Código-fonte do eSpeak NG</a>.
        </p>
      </footer>
    </main>
  );
}
