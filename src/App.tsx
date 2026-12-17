import { useEffect, useState, useSyncExternalStore, type ChangeEvent } from 'react';
import { KokoroPanel } from './components/KokoroPanel';
import { PlayerControls, SKIP_SECONDS } from './components/PlayerControls';
import { ProgressPanel } from './components/ProgressPanel';
import type { ParsedBook } from './lib/epub/parseEpub';
import { EpubError } from './lib/epub/errors';
import { KOKORO_PT_VOICES } from './lib/kokoro/config';
import { createKokoroEngine } from './lib/kokoro/createKokoroEngine';
import {
  bindMediaSession,
  updateMediaMetadata,
  updatePlaybackState,
  updatePositionState,
} from './lib/player/mediaSession';
import { Narrator, type NarratorSnapshot } from './lib/speech/Narrator';
import { pickVoice, type Voice } from './lib/speech/SpeechEngine';
import { WebSpeechEngine } from './lib/speech/WebSpeechEngine';
import { groupIntoBlocks, mapUnitIndex, sentenceUnits, type Unit } from './lib/text/blocks';
import { segmentParagraphs } from './lib/text/segment';

const unitTexts = (units: Unit[][]) => units.map((c) => c.map((u) => u.text));

type LoadedBook = Omit<ParsedBook, 'cover'> & {
  /** Unidades de narração por motor: frases (Web Speech) e blocos de frases (Kokoro). */
  units: Record<EngineKind, Unit[][]>;
  coverUrl?: string;
  coverType?: string;
};
type EngineKind = 'kokoro' | 'webspeech';

const RATES = [0.75, 1, 1.25, 1.5, 1.75, 2] as const; // D05: máximo 2x
const NO_AUDIO_TIMEOUT_MS: Record<EngineKind, number> = { webspeech: 6000, kokoro: 60000 };
/** Carga de geração (tempo gerando ÷ tempo tocando) a partir da qual avisamos que pode haver pausas. */
const LOAD_WARNING = 0.9;

const STATUS_LABEL: Record<NarratorSnapshot['status'], string> = {
  idle: 'Nenhum livro carregado',
  ready: 'Pronto',
  playing: 'Narrando',
  paused: 'Pausado',
  ended: 'Fim do livro',
  error: 'Erro',
};

const rateLabel = (r: number) => `${r.toLocaleString('pt-BR')}x`;

export default function App() {
  const [webSpeech] = useState(() => new WebSpeechEngine());
  const [kokoro] = useState(() => createKokoroEngine());
  const [engineKind, setEngineKind] = useState<EngineKind>(() => (kokoro.isAvailable() ? 'kokoro' : 'webspeech'));
  const [narrator] = useState(() => new Narrator(engineKind === 'kokoro' ? kokoro : webSpeech));
  const snap = useSyncExternalStore(narrator.subscribe, narrator.getSnapshot);
  const kokoroState = useSyncExternalStore(kokoro.subscribe, kokoro.getState);

  const [book, setBook] = useState<LoadedBook | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [voices, setVoices] = useState<Voice[]>(() => webSpeech.getVoices());
  const [voiceId, setVoiceId] = useState(''); // Web Speech: '' = automática
  const [kokoroVoice, setKokoroVoice] = useState<string>(KOKORO_PT_VOICES[0].id);
  const [rate, setRate] = useState(1);
  const [volume, setVolume] = useState(100);
  const [timedOutSnap, setTimedOutSnap] = useState<NarratorSnapshot | null>(null);

  const isKokoro = engineKind === 'kokoro';
  const engineAvailable = isKokoro ? kokoro.isAvailable() : webSpeech.isAvailable();
  const activeVoice = pickVoice(voices, voiceId || undefined, book?.language);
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

  // Sem confirmação de áudio dentro do prazo → aviso (nada de reprodução simulada).
  useEffect(() => {
    if (snap.status !== 'playing' || snap.audioConfirmed) return;
    const timer = setTimeout(() => setTimedOutSnap(snap), NO_AUDIO_TIMEOUT_MS[engineKind]);
    return () => clearTimeout(timer);
  }, [snap, engineKind]);
  const noAudioWarning = timedOutSnap === snap;

  // Media Session: controles da central de mídia/tela bloqueada (efetivo com o Kokoro, que toca via <audio>).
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

  // Atalhos: Espaço = play/pausa; ←/→ = ∓15 s (fora de campos e botões, que já usam essas teclas).
  useEffect(() => {
    if (!book) return;
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement | null;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (el && ['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON', 'SUMMARY', 'A'].includes(el.tagName)) return;
      if (e.key === ' ') {
        e.preventDefault();
        narrator.toggle();
      } else if (e.key === 'ArrowLeft') narrator.skip(-SKIP_SECONDS);
      else if (e.key === 'ArrowRight') narrator.skip(SKIP_SECONDS);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [book, narrator]);

  async function handleFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ''; // permite reimportar o mesmo arquivo
    if (!file) return;
    narrator.stop();
    setLoading(true);
    setLoadError(null);
    try {
      // Carregado sob demanda: EPUB.js e dependências só baixam ao importar um livro.
      const { parseEpubFile } = await import('./lib/epub/parseEpub');
      const { cover, ...parsed } = await parseEpubFile(file);
      const sentences = parsed.chapters.map((c) => segmentParagraphs(c.paragraphs, { locale: parsed.language }));
      const units: Record<EngineKind, Unit[][]> = {
        webspeech: sentences.map(sentenceUnits),
        kokoro: sentences.map((c) => groupIntoBlocks(c)),
      };
      narrator.load(unitTexts(units[engineKind]));
      setBook({ ...parsed, units, coverUrl: cover && URL.createObjectURL(cover), coverType: cover?.type });
    } catch (err) {
      setBook(null);
      narrator.load([]);
      setLoadError(err instanceof EpubError ? err.message : 'Erro inesperado ao abrir o arquivo.');
    } finally {
      setLoading(false);
    }
  }

  function applyVoice(kind: EngineKind, kVoice = kokoroVoice, wVoice = voiceId) {
    if (kind === 'kokoro') {
      narrator.setVoice(kVoice, 'pt-BR');
    } else {
      const v = pickVoice(voices, wVoice || undefined, book?.language);
      narrator.setVoice(v?.id, v?.lang ?? book?.language);
    }
  }

  function selectEngine(kind: EngineKind) {
    if (kind === engineKind) return;
    setEngineKind(kind);
    narrator.setEngine(kind === 'kokoro' ? kokoro : webSpeech);
    if (book) {
      // Cada motor tem sua segmentação: converte a posição pela frase da base.
      const { chapterIndex, segmentIndex } = narrator.getSnapshot();
      const from = book.units[engineKind][chapterIndex] ?? [];
      const to = book.units[kind][chapterIndex] ?? [];
      narrator.load(unitTexts(book.units[kind]), { chapterIndex, segmentIndex: mapUnitIndex(from, segmentIndex, to) });
    }
    applyVoice(kind);
  }

  function handlePlayPause() {
    // Síncrono dentro do clique: exigência do iOS para liberar a síntese/áudio.
    if (!playing) {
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
    isKokoro &&
    (playing || snap.status === 'paused') &&
    ((kokoroState.load ?? 0) > LOAD_WARNING || snap.underruns >= 2);
  const volumeFixed = isKokoro && !kokoro.volumeControllable();

  let statusDetail = '';
  if (playing && snap.buffering) {
    if (isKokoro && kokoroState.status === 'loading') {
      const p = kokoroState.progress;
      const pct = p && p.total > 0 ? ` ${Math.round((p.loaded / p.total) * 100)}%` : '';
      statusDetail = ` · carregando o modelo…${pct}`;
    } else if (!isKokoro) statusDetail = ' · iniciando a fala…';
    else statusDetail = snap.audioConfirmed ? ' · aguardando áudio (gerando o próximo trecho)…' : ' · preparando o áudio…';
  }

  return (
    <main className="app">
      <header className="top">
        <h1>EPUB Player</h1>
        <label className="file-button">
          {book ? 'Abrir outro EPUB' : 'Importar EPUB'}
          <input type="file" accept=".epub,application/epub+zip" onChange={handleFile} disabled={loading} />
        </label>
      </header>
      {loading && <p role="status">Abrindo livro…</p>}
      {loadError && <p className="error" role="alert">{loadError}</p>}

      {!book && !loading && (
        <p className="note">
          Escolha um arquivo EPUB sem DRM. O livro é lido no seu navegador e não é enviado a nenhum servidor deste app.
        </p>
      )}

      {book && (
        <section aria-labelledby="book-title" className="player">
          <div className="book-head">
            {book.coverUrl ? (
              <img className="cover" src={book.coverUrl} alt={`Capa de ${book.title}`} />
            ) : (
              <div className="cover placeholder" aria-hidden="true">📖</div>
            )}
            <div>
              <h2 id="book-title">{book.title}</h2>
              <p className="meta">{book.author ?? 'Autor desconhecido'}</p>
            </div>
          </div>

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
            canPlay={engineAvailable && !(isKokoro && kokoroState.status === 'loading')}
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
            {isKokoro ? ' · Kokoro' : ' · voz do navegador'} · {rateLabel(rate)}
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
              {isKokoro && ' Se persistir, use a voz do navegador.'}
            </p>
          )}
          {snap.status === 'error' && snap.error && <p className="error" role="alert">{snap.error}</p>}
        </section>
      )}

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
        {!isKokoro && (
          <p className="note">
            Voz do navegador: mudar a velocidade recomeça o trecho atual; o volume vale a partir do próximo trecho (alguns
            sistemas o ignoram); pausar e retomar recomeça o trecho; ±15 s pula para o trecho da posição estimada.
          </p>
        )}

        <fieldset className="engine-choice">
          <legend>Motor de voz</legend>
          <label>
            <input type="radio" name="engine" checked={isKokoro} onChange={() => selectEngine('kokoro')} disabled={!kokoro.isAvailable()} />
            Kokoro (neural, local)
          </label>
          <label>
            <input type="radio" name="engine" checked={!isKokoro} onChange={() => selectEngine('webspeech')} />
            Voz do navegador
          </label>
        </fieldset>

        {isKokoro ? (
          <KokoroPanel
            state={kokoroState}
            voiceId={kokoroVoice}
            onVoiceChange={(id) => {
              setKokoroVoice(id);
              applyVoice('kokoro', id);
            }}
            onPresetChange={(id) => {
              narrator.stop();
              kokoro.setPreset(id);
            }}
            onLoad={() => {
              kokoro.reset();
              void kokoro.load().catch(() => {});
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
                value={voiceId}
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

      <footer className="note">
        <p>
          Narração sintetizada. Com o Kokoro, a voz é gerada no seu navegador (o modelo é baixado do Hugging Face no
          primeiro uso); com a voz do navegador, algumas vozes podem usar serviços online do fornecedor do navegador ou do
          sistema. O livro não é enviado a nenhum servidor deste app.
        </p>
        <p>No iPhone, a narração pode parar com a tela bloqueada ou o app em segundo plano. Tempos com “≈” são estimados.</p>
      </footer>
    </main>
  );
}
