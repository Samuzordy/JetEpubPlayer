import { useEffect, useState, useSyncExternalStore, type ChangeEvent } from 'react';
import type { ParsedBook } from './lib/epub/parseEpub';
import { EpubError } from './lib/epub/errors';
import { Narrator, type NarratorSnapshot } from './lib/speech/Narrator';
import { pickVoice, type Voice } from './lib/speech/SpeechEngine';
import { WebSpeechEngine } from './lib/speech/WebSpeechEngine';
import { segmentParagraphs } from './lib/text/segment';

type LoadedBook = ParsedBook & { segments: string[][] };

const NO_AUDIO_TIMEOUT_MS = 6000;

const STATUS_LABEL: Record<NarratorSnapshot['status'], string> = {
  idle: 'Nenhum livro carregado',
  ready: 'Pronto',
  playing: 'Narrando',
  ended: 'Fim do livro',
  error: 'Erro',
};

export default function App() {
  const [engine] = useState(() => new WebSpeechEngine());
  const [narrator] = useState(() => new Narrator(engine));
  const snap = useSyncExternalStore(narrator.subscribe, narrator.getSnapshot);

  const [book, setBook] = useState<LoadedBook | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [voices, setVoices] = useState<Voice[]>(() => engine.getVoices());
  const [voiceId, setVoiceId] = useState(''); // '' = automática
  const [timedOutSnap, setTimedOutSnap] = useState<NarratorSnapshot | null>(null);

  const speechAvailable = engine.isAvailable();
  const activeVoice = pickVoice(voices, voiceId || undefined, book?.language);

  useEffect(() => engine.onVoicesChanged(() => setVoices(engine.getVoices())), [engine]);
  useEffect(() => () => narrator.stop(), [narrator]);

  // Se o navegador não confirmar o início do áudio em alguns segundos, avisar (não simulamos reprodução).
  useEffect(() => {
    if (snap.status !== 'playing' || snap.audioConfirmed) return;
    const timer = setTimeout(() => setTimedOutSnap(snap), NO_AUDIO_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [snap]);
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

  function handlePlay() {
    // Síncrono dentro do clique: exigência do iOS para liberar a síntese.
    narrator.configure({ voiceId: activeVoice?.id, lang: activeVoice?.lang ?? book?.language });
    narrator.play();
  }

  function handleVoiceChange(e: ChangeEvent<HTMLSelectElement>) {
    setVoiceId(e.target.value);
    // Aplica no próximo play: para o trecho atual de forma previsível.
    narrator.stop();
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
          Narração sintetizada pela voz do seu navegador/sistema. O livro não é enviado a nenhum servidor deste app;
          algumas vozes podem usar serviços online do fornecedor do navegador ou do sistema.
        </p>
      </header>

      {!speechAvailable && (
        <p className="error" role="alert">
          Este navegador não oferece síntese de voz (Web Speech API). Tente Chrome, Edge ou Safari atualizados.
        </p>
      )}

      <section aria-labelledby="import-title">
        <h2 id="import-title">Importar livro</h2>
        <label className="file-button">
          Escolher arquivo EPUB
          <input type="file" accept=".epub,application/epub+zip" onChange={handleFile} disabled={loading} />
        </label>
        {loading && <p role="status">Abrindo livro…</p>}
        {loadError && <p className="error" role="alert">{loadError}</p>}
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
            <button type="button" onClick={handlePlay} disabled={playing || !speechAvailable}>
              ▶ Play
            </button>
            <button type="button" onClick={() => narrator.stop()} disabled={!playing}>
              ■ Parar
            </button>
          </div>

          <p role="status" className="status">
            Estado: {STATUS_LABEL[snap.status]}
            {playing && (snap.audioConfirmed ? ' (áudio confirmado pelo navegador)' : ' (aguardando início do áudio…)')}
          </p>
          {noAudioWarning && (
            <p className="error" role="alert">
              O navegador ainda não iniciou o áudio. Verifique o volume, o modo silencioso do aparelho e a voz
              selecionada; depois pare e tente novamente.
            </p>
          )}
          {snap.status === 'error' && snap.error && <p className="error" role="alert">{snap.error}</p>}

          <label className="voice">
            Voz ({voices.length} disponível(is))
            <select value={voiceId} onChange={handleVoiceChange}>
              <option value="">Automática{activeVoice ? ` — ${activeVoice.name} (${activeVoice.lang})` : ''}</option>
              {voices.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} ({v.lang}){v.localService ? '' : ' · online'}
                </option>
              ))}
            </select>
          </label>
          {voices.length === 0 && (
            <p className="note">Nenhuma voz listada ainda. O navegador usará a voz padrão, se houver.</p>
          )}
        </section>
      )}

      <footer className="note">
        No iPhone, a narração pode parar com a tela bloqueada ou o app em segundo plano; volume e velocidade dependem
        do sistema e da voz.
      </footer>
    </main>
  );
}
