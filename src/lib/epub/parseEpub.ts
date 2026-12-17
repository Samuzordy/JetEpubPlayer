// Abre um EPUB (já validado) com EPUB.js e extrai metadados + capítulos de texto na ordem do spine.
// Não usamos Rendition: nada do EPUB é renderizado, nenhum script roda, nenhum recurso externo é buscado.
import ePub from 'epubjs';
import { extractParagraphs, firstHeading, normalizeWhitespace } from './extractText';
import { EpubError, LIMITS, validateEpubArchive, validateFileMeta } from './validate';

export type Chapter = {
  /** Posição do item no spine original (informativo). */
  spineIndex: number;
  href: string;
  title: string;
  paragraphs: string[];
};

export type ParsedBook = {
  title: string;
  author?: string;
  language?: string;
  /** Imagem de capa declarada no pacote (somente JPEG/PNG/GIF/WebP, até 5 MB). */
  cover?: Blob;
  chapters: Chapter[];
};

// Tipos mínimos do que usamos do EPUB.js (os .d.ts oficiais são imprecisos, ex.: load() é assíncrono).
type EpubSection = {
  index: number;
  href: string;
  /** Caminho resolvido dentro do arquivo. */
  url: string;
  linear: boolean | string;
  load(request: (path: string) => Promise<unknown>): Promise<Element>;
  unload(): void;
  document?: Document;
};
type NavItem = { href: string; label: string; subitems?: NavItem[] };
type EpubBook = {
  opened: Promise<unknown>;
  loaded: {
    metadata: Promise<{ title?: string; creator?: string; language?: string }>;
    navigation: Promise<{ toc: NavItem[] }>;
    cover: Promise<string | undefined>;
  };
  archive?: { getBlob(url: string): Promise<Blob> | undefined; getText(url: string): Promise<string> | undefined };
  replacements(): Promise<unknown>;
  spine: { spineItems: EpubSection[] };
  load(path: string): Promise<unknown>;
  destroy(): void;
};

/** Tipos aceitos para a capa. SVG fica de fora (pode conter scripts/referências externas). */
const COVER_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
const COVER_MAX_BYTES = 5 * 1024 * 1024;

/** Assinaturas binárias dos formatos aceitos: o tipo vem da extensão do arquivo dentro do EPUB e não é confiável. */
export function sniffImageType(bytes: Uint8Array): string | undefined {
  const at = (i: number, ...sig: number[]) => sig.every((b, k) => bytes[i + k] === b);
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return 'image/gif';
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
  return undefined;
}

/** Capa opcional: qualquer problema resulta em "sem capa", nunca em falha ao abrir o livro. */
async function readCover(book: EpubBook): Promise<Blob | undefined> {
  try {
    const path = await book.loaded.cover;
    if (!path || !book.archive) return undefined;
    const blob = await book.archive.getBlob(path);
    if (!blob || !COVER_TYPES.has(blob.type) || blob.size === 0 || blob.size > COVER_MAX_BYTES) return undefined;
    // Confere o conteúdo: um "capa.png" com outro conteúdo (HTML, SVG etc.) é descartado.
    const type = sniffImageType(new Uint8Array(await blob.slice(0, 16).arrayBuffer()));
    if (!type) return undefined;
    return type === blob.type ? blob : new Blob([blob], { type });
  } catch {
    return undefined;
  }
}

/** Rede de segurança: se o EPUB.js nunca resolver a abertura (pacote defeituoso), falha com mensagem clara. */
const OPEN_TIMEOUT_MS = 30_000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new EpubError('Não foi possível ler este EPUB (tempo esgotado ao abrir o pacote).')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** XHTML inválido (comum: `&nbsp;` sem DTD, tags sem fechar) gera um documento de erro, cujo texto não pode ser narrado. */
function hasParseError(doc: Document): boolean {
  return doc.getElementsByTagName('parsererror').length > 0;
}

/**
 * Relê o capítulo com o parser HTML (tolerante). `DOMParser` cria um documento sem contexto de navegação:
 * nenhum script roda e nenhum recurso é carregado, como no caminho XHTML.
 */
async function reparseAsHtml(book: EpubBook, section: EpubSection): Promise<Document | undefined> {
  try {
    const raw = await book.archive?.getText(section.url);
    if (typeof raw !== 'string') return undefined;
    const doc = new DOMParser().parseFromString(raw, 'text/html');
    return hasParseError(doc) ? undefined : doc;
  } catch {
    return undefined;
  }
}

const stripFragment = (href: string) => href.split('#')[0] ?? href;
const basename = (href: string) => stripFragment(href).split('/').pop() ?? href;

function flattenToc(items: NavItem[], out = new Map<string, string>()): Map<string, string> {
  for (const item of items) {
    const key = basename(item.href);
    const label = normalizeWhitespace(item.label ?? '');
    if (key && label && !out.has(key)) out.set(key, label);
    if (item.subitems?.length) flattenToc(item.subitems, out);
  }
  return out;
}

export async function parseEpubData(data: ArrayBuffer, fallbackTitle = 'Título desconhecido'): Promise<ParsedBook> {
  await validateEpubArchive(data);

  // replacements 'none': em modo arquivo, o EPUB.js descompactaria todos os recursos (imagens, fontes, CSS) para
  // criar blob URLs que não usamos e que o destroy() dele não revoga (vazamento a cada livro aberto).
  const book = ePub(data, { replacements: 'none' } as never) as unknown as EpubBook;
  // Mesmo com 'none', Book.replacements() reescreve o CSS em blob URLs. Não renderizamos nada: desligado.
  book.replacements = () => Promise.resolve();
  try {
    await withTimeout(book.opened, OPEN_TIMEOUT_MS);
    const metadata = await book.loaded.metadata;
    let toc = new Map<string, string>();
    try {
      toc = flattenToc((await book.loaded.navigation).toc ?? []);
    } catch {
      // Sumário ausente/defeituoso não impede a leitura.
    }

    const chapters: Chapter[] = [];
    let textChars = 0;
    for (const section of book.spine.spineItems) {
      if (section.linear === false || section.linear === 'no') continue;
      await section.load(book.load.bind(book));
      let doc = section.document;
      if (doc && hasParseError(doc)) doc = await reparseAsHtml(book, section);
      const paragraphs = doc ? extractParagraphs(doc) : [];
      const heading = doc ? firstHeading(doc) : undefined;
      section.unload();
      if (paragraphs.length === 0) continue; // capítulos vazios são ignorados
      for (const p of paragraphs) textChars += p.length;
      if (textChars > LIMITS.maxTextChars) {
        throw new EpubError('Este livro tem texto demais para o aplicativo (limite de cerca de 30 milhões de caracteres).');
      }
      chapters.push({
        spineIndex: section.index,
        href: section.href,
        title: toc.get(basename(section.href)) ?? heading ?? `Capítulo ${chapters.length + 1}`,
        paragraphs,
      });
    }

    if (chapters.length === 0) {
      throw new EpubError('Nenhum texto legível foi encontrado neste EPUB.');
    }
    const cover = await readCover(book);

    return {
      title: normalizeWhitespace(metadata.title ?? '') || fallbackTitle,
      author: normalizeWhitespace(metadata.creator ?? '') || undefined,
      language: normalizeWhitespace(metadata.language ?? '') || undefined,
      cover,
      chapters,
    };
  } catch (err) {
    if (err instanceof EpubError) throw err;
    throw new EpubError('Não foi possível ler este EPUB. O arquivo pode estar corrompido ou em formato não suportado.');
  } finally {
    book.destroy();
  }
}

export async function parseEpubFile(file: File): Promise<ParsedBook> {
  validateFileMeta(file.name, file.size);
  return parseEpubData(await file.arrayBuffer(), file.name.replace(/\.epub$/i, '') || undefined);
}
