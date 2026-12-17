// Livros sintéticos para smoke tests e benchmarks: texto em português gerado por combinação de frases-modelo,
// criado para este projeto (sem direitos de terceiros). Determinístico pela semente.
import JSZip from 'jszip';

const SUJEITOS = [
  'A viajante', 'O velho professor', 'Marina', 'O menino da padaria', 'A cidade inteira', 'O capitão', 'Helena',
  'O vento da tarde', 'A professora de música', 'Joaquim', 'A irmã mais nova', 'O cachorro do vizinho',
];
const VERBOS = [
  'observava', 'atravessou', 'lembrou-se de', 'esperava por', 'escreveu sobre', 'desenhou', 'procurava',
  'encontrou', 'ouviu falar de', 'guardou', 'deixou para trás', 'contou a todos sobre',
];
const OBJETOS = [
  'a estação vazia', 'um mapa antigo', 'as luzes do porto', 'o caderno azul', 'a ponte de pedra',
  'uma carta sem remetente', 'o relógio da praça', 'o caminho até o rio', 'a janela do terceiro andar',
  'um barco de madeira', 'as primeiras chuvas de março', 'a casa amarela',
];
const COMPLEMENTOS = [
  'antes de o sol nascer', 'com um sorriso discreto', 'sem dizer uma palavra', 'enquanto a chuva caía',
  'durante a longa viagem', 'como quem guarda um segredo', 'no fim daquele inverno', 'às sete e meia da manhã',
  'depois de muitos anos', 'entre uma conversa e outra',
];
const FALAS = ['— Você vem amanhã?', '— Talvez.', '— Ninguém sabia o caminho.', '— Ainda é cedo, respondeu ela.', '— Por quê?'];

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 2 ** 32;
  };
}

export function syntheticParagraphs(count, seed = 1) {
  const r = rng(seed);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const out = [];
  for (let p = 0; p < count; p++) {
    if (r() < 0.15) {
      out.push(pick(FALAS));
      continue;
    }
    const n = 2 + Math.floor(r() * 4);
    const frases = [];
    for (let i = 0; i < n; i++) {
      const extra = r() < 0.5 ? `, ${pick(COMPLEMENTOS)}` : '';
      const fim = r() < 0.1 ? '!' : r() < 0.1 ? '?' : '.';
      frases.push(`${pick(SUJEITOS)} ${pick(VERBOS)} ${pick(OBJETOS)}${extra}${fim}`);
    }
    out.push(frases.join(' '));
  }
  return out;
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Gera um EPUB 3 sintético. `extraBody` injeta marcação no primeiro capítulo (ex.: conteúdo hostil para testes).
 * @returns {Promise<Uint8Array>}
 */
export async function buildSyntheticEpub({
  title = 'Livro Sintético Grande',
  author = 'Autoria Sintética',
  chapters = 10,
  paragraphsPerChapter = 50,
  seed = 1,
  extraBody = '',
  coverPng = true,
  /** Arquivos extras gravados sem compressão (ex.: { 'OEBPS/audio.bin': bytes }), fora do manifesto. */
  extraFiles = {},
} = {}) {
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
  );
  const items = [];
  const refs = [];
  const nav = [];
  for (let c = 1; c <= chapters; c++) {
    const paras = syntheticParagraphs(paragraphsPerChapter, seed * 1000 + c)
      .map((p) => `<p>${esc(p)}</p>`)
      .join('\n');
    zip.file(
      `OEBPS/cap${c}.xhtml`,
      `<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" lang="pt-BR"><head><title>Capítulo ${c}</title></head><body><h1>Capítulo ${c}</h1>\n${c === 1 ? extraBody : ''}${paras}</body></html>`,
    );
    items.push(`<item id="c${c}" href="cap${c}.xhtml" media-type="application/xhtml+xml"/>`);
    refs.push(`<itemref idref="c${c}"/>`);
    nav.push(`<li><a href="cap${c}.xhtml">Capítulo ${c}</a></li>`);
  }
  zip.file(
    'OEBPS/nav.xhtml',
    `<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Sumário</title></head><body><nav epub:type="toc"><ol>${nav.join('')}</ol></nav></body></html>`,
  );
  if (coverPng) {
    // PNG 1×1, criado para o projeto.
    zip.file('OEBPS/capa.png', 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', { base64: true });
    items.push('<item id="capa" href="capa.png" media-type="image/png" properties="cover-image"/>');
  }
  for (const [name, data] of Object.entries(extraFiles)) zip.file(name, data, { compression: 'STORE' });
  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">sintetico-${seed}-${chapters}-${paragraphsPerChapter}</dc:identifier><dc:title>${esc(title)}</dc:title><dc:creator>${esc(author)}</dc:creator><dc:language>pt-BR</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${items.join('')}</manifest><spine>${refs.join('')}</spine></package>`,
  );
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: 'application/epub+zip' });
}

/** Conteúdo hostil para o smoke test (nada disso pode executar, carregar ou ser narrado). */
export const HOSTILE_BODY = `<script>window.__xss = 1;</script>
<img src="https://exemplo.invalid/rastreio.png" onerror="window.__xss = 2" alt="IMAGEM"/>
<iframe src="javascript:window.__xss=3">IFRAME</iframe>
<p onclick="window.__xss=4">Parágrafo com handler.</p>`;
