// Abre um EPUB (já validado) com EPUB.js e extrai metadados + capítulos de texto na ordem do spine.
// Não usamos Rendition: nada do EPUB é renderizado, nenhum script roda, nenhum recurso externo é buscado.
import ePub from 'epubjs';
import { extractParagraphs, firstHeading, normalizeWhitespace } from './extractText';
import { EpubError, validateEpubArchive, validateFileMeta } from './validate';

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
  archive?: { getBlob(url: string): Promise<Blob> | undefined };
  spine: { spineItems: EpubSection[] };
  load(path: string): Promise<unknown>;
  destroy(): void;
};

/** Tipos aceitos para a capa. SVG fica de fora (pode conter scripts/referências externas). */
const COVER_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
const COVER_MAX_BYTES = 5 * 1024 * 1024;

/** Capa opcional: qualquer problema resulta em "sem capa", nunca em falha ao abrir o livro. */
async function readCover(book: EpubBook): Promise<Blob | undefined> {
  try {
    const path = await book.loaded.cover;
    if (!path || !book.archive) return undefined;
    const blob = await book.archive.getBlob(path);
    if (!blob || !COVER_TYPES.has(blob.type) || blob.size === 0 || blob.size > COVER_MAX_BYTES) return undefined;
    return blob;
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

  const book = ePub(data) as unknown as EpubBook;
  try {
    await book.opened;
    const metadata = await book.loaded.metadata;
    let toc = new Map<string, string>();
    try {
      toc = flattenToc((await book.loaded.navigation).toc ?? []);
    } catch {
      // Sumário ausente/defeituoso não impede a leitura.
    }

    const chapters: Chapter[] = [];
    for (const section of book.spine.spineItems) {
      if (section.linear === false || section.linear === 'no') continue;
      await section.load(book.load.bind(book));
      const doc = section.document;
      const paragraphs = doc ? extractParagraphs(doc) : [];
      const heading = doc ? firstHeading(doc) : undefined;
      section.unload();
      if (paragraphs.length === 0) continue; // capítulos vazios são ignorados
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
