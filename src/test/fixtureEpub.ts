// Gera um EPUB 3 sintético, criado para este projeto (sem direitos de terceiros).
// Usado pelos testes (em memória) e por `npm run fixture` (gera fixtures/livro-sintetico.epub).
// Mantenha somente sintaxe TypeScript "apagável": o script de geração roda direto no Node.
import JSZip from 'jszip';

const xhtml = (title: string, body: string) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="pt-BR" lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <title>${title}</title>
  <style>p { color: red; } .nao-ler::after { content: "CSS"; }</style>
  <script>window.__executado = true; document.title = "SCRIPT_NAO_DEVE_SER_LIDO";</script>
</head>
<body>
${body}
</body>
</html>`;

const LONG_RUN = Array.from({ length: 80 }, (_, i) => `palavra${i + 1}`).join(' ');

export const FIXTURE_FILES: Record<string, string> = {
  'META-INF/container.xml': `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`,

  'OEBPS/content.opf': `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="pt-BR">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="uid">urn:uuid:4f1e6c1a-0000-4000-8000-epubplayer01</dc:identifier>
    <dc:title>Livro Sintético de Teste</dc:title>
    <dc:creator>Autora Fictícia</dc:creator>
    <dc:language>pt-BR</dc:language>
    <meta property="dcterms:modified">2026-01-01T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="capa" href="capa.png" media-type="image/png" properties="cover-image"/>
    <item id="cap1" href="cap1.xhtml" media-type="application/xhtml+xml" properties="scripted"/>
    <item id="vazio" href="vazio.xhtml" media-type="application/xhtml+xml"/>
    <item id="cap2" href="cap2.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine>
    <itemref idref="nav"/>
    <itemref idref="cap1"/>
    <itemref idref="vazio"/>
    <itemref idref="cap2"/>
  </spine>
</package>`,

  'OEBPS/nav.xhtml': xhtml(
    'Sumário',
    `<nav epub:type="toc" id="toc">
  <h1>Sumário</h1>
  <ol>
    <li><a href="cap1.xhtml">Capítulo 1: A chegada</a></li>
    <li><a href="cap2.xhtml">Capítulo 2: A partida</a></li>
  </ol>
</nav>`,
  ),

  'OEBPS/cap1.xhtml': xhtml(
    'Capítulo 1',
    `<section epub:type="chapter">
  <h1>A chegada</h1>
  <p>Era uma manhã fria em São Paulo. A coruja piou três vezes, e ninguém respondeu!</p>
  <p>Você já ouviu falar de ações, informações e corações? Pois é: acentos importam.</p>
  <script>alert("nunca");</script>
  <p class="nao-ler">Terceiro parágrafo do <em>primeiro</em> capítulo<br/>com quebra de linha.</p>
  <p>${LONG_RUN}</p>
</section>`,
  ),

  'OEBPS/vazio.xhtml': xhtml('Página em branco', `<div>   </div>\n<p>\n</p>`),

  'OEBPS/cap2.xhtml': xhtml(
    'Capítulo 2',
    `<h2>A partida</h2>
<p>O trem saiu às 18h30. Ela acenou da janela.</p>
<ul><li>Primeiro item da lista.</li><li>Segundo item da lista.</li></ul>
<p>Fim do livro sintético.</p>`,
  ),
};

/** Capa sintética: PNG 1×1 (azul), criada para o projeto. */
export const FIXTURE_COVER_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

export async function buildFixtureEpub(): Promise<Uint8Array> {
  const zip = new JSZip();
  // O arquivo "mimetype" precisa ser o primeiro e sem compressão.
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  for (const [path, content] of Object.entries(FIXTURE_FILES)) {
    zip.file(path, content);
  }
  zip.file('OEBPS/capa.png', FIXTURE_COVER_PNG_BASE64, { base64: true });
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: 'application/epub+zip' });
}
