// Extrai parágrafos de texto puro de um documento XHTML já parseado (DOMParser = inerte:
// nenhum script é executado e nenhum recurso externo é carregado). Nada aqui gera HTML.

/** Elementos cujo conteúdo nunca deve ser narrado. */
const SKIP = new Set([
  'head', 'script', 'style', 'noscript', 'template', 'iframe', 'object', 'embed',
  'nav', 'svg', 'math', 'audio', 'video', 'canvas', 'button', 'input', 'select', 'textarea',
]);

/** epub:type que indicam navegação/estrutura, não conteúdo narrável. */
const SKIP_EPUB_TYPES = ['toc', 'landmarks', 'page-list', 'pagebreak'];

/** Elementos que delimitam um parágrafo (bloco) de leitura. */
const BLOCK = new Set([
  'p', 'div', 'section', 'article', 'aside', 'header', 'footer', 'main', 'blockquote',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'ul', 'ol', 'dl', 'dt', 'dd', 'pre',
  'table', 'tr', 'td', 'th', 'caption', 'figure', 'figcaption', 'hr', 'body',
]);

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;
const CDATA_NODE = 4;

function localName(el: Element): string {
  return (el.localName || el.nodeName).toLowerCase();
}

function shouldSkip(el: Element): boolean {
  if (SKIP.has(localName(el))) return true;
  if (el.getAttribute('hidden') !== null) return true;
  if (el.getAttribute('aria-hidden') === 'true') return true;
  const epubType =
    el.getAttributeNS('http://www.idpf.org/2007/ops', 'type') ?? el.getAttribute('epub:type') ?? '';
  return epubType.split(/\s+/).some((t) => SKIP_EPUB_TYPES.includes(t));
}

export function normalizeWhitespace(text: string): string {
  return text.replace(/[\s\u00a0\u200b]+/g, ' ').trim();
}

/** Retorna os parágrafos de texto do documento, na ordem, sem tags e sem blocos vazios. */
export function extractParagraphs(doc: Document): string[] {
  const root = doc.getElementsByTagName('body')[0] ?? doc.documentElement;
  if (!root) return [];

  const paragraphs: string[] = [];
  let buffer = '';
  const flush = () => {
    const text = normalizeWhitespace(buffer);
    if (text) paragraphs.push(text);
    buffer = '';
  };

  const walk = (node: Node) => {
    if (node.nodeType === TEXT_NODE || node.nodeType === CDATA_NODE) {
      buffer += node.nodeValue ?? '';
      return;
    }
    if (node.nodeType !== ELEMENT_NODE) return;
    const el = node as Element;
    if (shouldSkip(el)) return;
    const name = localName(el);
    if (name === 'br') {
      buffer += ' ';
      return;
    }
    const isBlock = BLOCK.has(name);
    if (isBlock) flush();
    for (let child = el.firstChild; child; child = child.nextSibling) walk(child);
    if (isBlock) flush();
  };

  walk(root);
  flush();
  return paragraphs;
}

/** Primeiro título (h1–h3) do documento, se houver; usado como fallback de nome do capítulo. */
export function firstHeading(doc: Document): string | undefined {
  for (const tag of ['h1', 'h2', 'h3']) {
    const el = doc.getElementsByTagName(tag)[0];
    const text = el ? normalizeWhitespace(el.textContent ?? '') : '';
    if (text) return text;
  }
  return undefined;
}
