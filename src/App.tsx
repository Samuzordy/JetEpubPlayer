import { useEffect, useState, useSyncExternalStore, type ChangeEvent } from 'react';
import { KokoroPanel } from './components/KokoroPanel';
import type { ParsedBook } from './lib/epub/parseEpub';
import { EpubError } from './lib/epub/errors';
import { KOKORO_PT_VOICES } from './lib/kokoro/config';
import { createKokoroEngine } from './lib/kokoro/createKokoroEngine';
import { Narrator, type NarratorSnapshot } from './lib/speech/Narrator';
import { pickVoice, type Voice } from './lib/speech/SpeechEngine';
import { WebSpeechEngine } from './lib/speech/WebSpeechEngine';
import { segmentParagraphs } from './lib/text/segment';

type LoadedBook = ParsedBook & { segments: string[][] };
type EngineKind = 'kokoro' | 'webspeech';

const NO_AUDIO_TIMEOUT_MS: Record<EngineKind, number> = { webspeech: 6000, kokoro: 60000 };

const STATUS_LABEL: Record<NarratorSnapshot['status'], string> = {
  idle: 'Nenhum livro carregado',
  ready: 'Pronto',
  playing: 'Narrando',
  ended: 'Fim do livro',
  error: 'Erro',
};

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
  const [timedOutSnap, setTimedOutSnap] = useState<NarratorSnapshot | null>(null);

  const isKokoro = engineKind === 'kokoro';
  const engineAvailable = isKokoro ? kokoro.isAvailable() : webSpeech.isAvailable();
  const activeVoice = pickVoice(voices, voiceId || undefined, book?.language);

  useEffect(() => webSpeech.onVoicesChanged(() => setVoices(webSpeech.getVoices())), [webSpeech]);
  useEffect(() => () => narrator.stop(), [narrator]);

  // Sem confirmação de áudio dentro do prazo → aviso (nada de reprodução simulada).
  useEffect(() => {
    if (snap.status !== 'playing' || snap.audioConfirmed) return;
    const timer = setTimeout(() => setTimedOutSnap(snap), NO_AUDIO_TIMEOUT_MS[engineKind]);
    return () => clearTimeout(timer);
  }, [snap, engineKind]);
  const noAudioWarning = timedOutSnap === snap;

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
      const parsed = await parseEpubFile(file);
      const segments = parsed.chapters.map((c) =>
        segmentParagraphs(c.paragraphs, { locale: parsed.language }).map((s) => s.text),
      );
      narrator.load(segments);
      setBook({ ...parsed, segments });
    } catch (err) {
      setBook(null);
      narrator.load([]);
      setLoadError(err instanceof EpubError ? err.message : 'Erro inesperado ao abrir o arquivo.');
    } finally {
      setLoading(false);
    }
  }

  function selectEngine(kind: EngineKind) {
    setEngineKind(kind);
    narrator.setEngine(kind === 'kokoro' ? kokoro : webSpeech);
  }

  function handlePlay() {
    // Síncrono dentro do clique: exigência do iOS para liberar a síntese/áudio.
    if (isKokoro) {
      narrator.configure({ voiceId: kokoroVoice, lang: 'pt-BR' });
    } else {
      narrator.configure({ voiceId: activeVoice?.id, lang: activeVoice?.lang ?? book?.language });
    }
    narrator.play();
  }

  function changeVoice(update: () => void) {
    update();
    narrator.stop(); // a nova voz vale a partir do próximo Play
  }

  const chapter = book?.chapters[snap.chapterIndex];
  const chapterSegments = book?.segments[snap.chapterIndex] ?? [];
  const currentText = narrator.currentText();
  const playing = snap.status === 'playing';

  return (
    <main className="app">
      <header>
        <h1>EPUB Player</h1>
        <p className="note">
          Narração sintetizada. Com o Kokoro, a voz é gerada no seu navegador; com a voz do navegador, algumas vozes podem
          usar serviços online do fornecedor do navegador ou do sistema. O livro não é enviado a nenhum servidor deste app.
        </p>
      </header>

      <section aria-labelledby="import-title">
        <h2 id="import-title">Importar livro</h2>
        <label className="file-button">
          Escolher arquivo EPUB
          <input type="file" accept=".epub,application/epub+zip" onChange={handleFile} disabled={loading} />
        </label>
        {loading && <p role="status">Abrindo livro…</p>}
        {loadError && <p className="error" role="alert">{loadError}</p>}
      </section>

      <section aria-labelledby="engine-title">
        <h2 id="engine-title">Motor de voz</h2>
        <fieldset className="engine-choice">
          <legend className="sr-only">Motor de voz</legend>
          <label>
            <input type="radio" name="engine" checked={isKokoro} onChange={() => selectEngine('kokoro')} disabled={!kokoro.isAvailable()} />
            Kokoro (neural, local)
          </label>
          <label>
            <input type="radio" name="engine" checked={!isKokoro} onChange={() => selectEngine('webspeech')} />
            Voz do navegador (Web Speech)
          </label>
        </fieldset>

        {isKokoro ? (
          <KokoroPanel
            state={kokoroState}
            voiceId={kokoroVoice}
            onVoiceChange={(id) => changeVoice(() => setKokoroVoice(id))}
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
            disabled={playing}
          />
        ) : (
          <div className="engine-panel">
            {!webSpeech.isAvailable() && (
              <p className="error" role="alert">Este navegador não oferece síntese de voz (Web Speech API).</p>
            )}
            <label className="field">
              Voz do navegador ({voices.length} disponível(is))
              <select value={voiceId} onChange={(e) => changeVoice(() => setVoiceId(e.target.value))}>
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

      {book && (
        <section aria-labelledby="book-title" className="player">
          <h2 id="book-title">{book.title}</h2>
          <p className="meta">
            {book.author ?? 'Autor desconhecido'} · {book.chapters.length} capítulo(s)
            {book.language ? ` · idioma ${book.language}` : ''}
          </p>

          <p className="chapter">{chapter?.title}</p>
          <p className="position" aria-live="polite">
            Trecho {snap.segmentIndex + 1} de {chapterSegments.length} · capítulo {snap.chapterIndex + 1} de{' '}
            {book.chapters.length}
          </p>
          <blockquote className="current" aria-live="polite">{currentText}</blockquote>

          <div className="controls">
            <button type="button" onClick={handlePlay} disabled={playing || !engineAvailable || kokoroBusy(isKokoro, kokoroState.status)}>
              ▶ Play
            </button>
            <button type="button" onClick={() => narrator.stop()} disabled={!playing}>
              ■ Parar
            </button>
          </div>

          <p role="status" className="status">
            Estado: {STATUS_LABEL[snap.status]}
            {playing &&
              (snap.audioConfirmed
                ? ' (áudio em reprodução)'
                : isKokoro
                  ? kokoroState.status === 'loading'
                    ? ' (carregando o modelo…)'
                    : ' (gerando áudio…)'
                  : ' (aguardando início do áudio…)')}
          </p>
          {noAudioWarning && (
            <p className="error" role="alert">
              O áudio ainda não começou. Verifique o volume e o modo silencioso do aparelho; depois pare e tente novamente.
              {isKokoro && ' Se persistir, use a voz do navegador.'}
            </p>
          )}
          {snap.status === 'error' && snap.error && <p className="error" role="alert">{snap.error}</p>}
        </section>
      )}

      <footer className="note">
        No iPhone, a narração pode parar com a tela bloqueada ou o app em segundo plano; volume e velocidade dependem
        do sistema e da voz.
      </footer>
    </main>
  );
}

/** Enquanto o modelo carrega por um clique em "Carregar", o Play aguarda (o Play também carrega sob demanda). */
function kokoroBusy(isKokoro: boolean, status: string) {
  return isKokoro && status === 'loading';
}
