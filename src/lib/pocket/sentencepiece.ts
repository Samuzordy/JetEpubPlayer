// Tokenizador SentencePiece (modelo unigram) em TypeScript puro, para o Pocket TTS.
//
// Lê o `tokenizer.model` (protobuf) e reproduz o `encode` da biblioteca oficial para os modelos do Pocket TTS:
// normalização identidade, prefixo "▁" (add_dummy_prefix), espaços escapados como "▁" sem colapsar
// (remove_extra_whitespaces = false), busca do caminho de maior pontuação (Viterbi) e byte fallback para
// caracteres fora do vocabulário. Conferido contra a biblioteca oficial em `sentencepiece.test.ts`.
// Evita embutir o SentencePiece compilado para WebAssembly (~4 MB) só para tokenizar.

const enum PieceType {
  Normal = 1,
  Unknown = 2,
  Control = 3,
  UserDefined = 4,
  Unused = 5,
  Byte = 6,
}

type Piece = { piece: string; score: number; type: PieceType };

export type SentencePieceSpec = {
  addDummyPrefix: boolean;
  removeExtraWhitespaces: boolean;
  escapeWhitespaces: boolean;
  normalizer: string;
  byteFallback: boolean;
  modelType: number;
};

const SPACE = '▁'; // ▁
/** Penalidade do SentencePiece para um caractere desconhecido (kUnkPenalty). */
const UNK_PENALTY = 10;

class ProtoReader {
  pos = 0;
  private readonly bytes: Uint8Array;
  private readonly view: DataView;
  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  get done() {
    return this.pos >= this.bytes.length;
  }
  varint(): number {
    let result = 0;
    let shift = 0;
    for (;;) {
      const b = this.bytes[this.pos++]!;
      if (shift < 28) result |= (b & 0x7f) << shift;
      else result += (b & 0x7f) * 2 ** shift;
      if (!(b & 0x80)) return result;
      shift += 7;
      if (shift > 63) throw new Error('varint inválido no tokenizer.model');
    }
  }
  bytesField(): Uint8Array {
    const len = this.varint();
    const out = this.bytes.subarray(this.pos, this.pos + len);
    this.pos += len;
    return out;
  }
  float(): number {
    const v = this.view.getFloat32(this.pos, true);
    this.pos += 4;
    return v;
  }
  skip(wire: number) {
    if (wire === 0) this.varint();
    else if (wire === 1) this.pos += 8;
    else if (wire === 2) {
      const len = this.varint(); // avalia antes: `pos += varint()` leria o pos antigo
      this.pos += len;
    }
    else if (wire === 5) this.pos += 4;
    else throw new Error(`tipo de campo protobuf não suportado: ${wire}`);
  }
}

const utf8 = new TextDecoder('utf-8');

function parsePiece(bytes: Uint8Array): Piece {
  const r = new ProtoReader(bytes);
  const p: Piece = { piece: '', score: 0, type: PieceType.Normal };
  while (!r.done) {
    const tag = r.varint();
    const field = tag >>> 3;
    const wire = tag & 7;
    if (field === 1 && wire === 2) p.piece = utf8.decode(r.bytesField());
    else if (field === 2 && wire === 5) p.score = r.float();
    else if (field === 3 && wire === 0) p.type = r.varint() as PieceType;
    else r.skip(wire);
  }
  return p;
}

function parseSubmessage(bytes: Uint8Array, onField: (field: number, wire: number, r: ProtoReader) => boolean) {
  const r = new ProtoReader(bytes);
  while (!r.done) {
    const tag = r.varint();
    if (!onField(tag >>> 3, tag & 7, r)) r.skip(tag & 7);
  }
}

export class SentencePiece {
  readonly spec: SentencePieceSpec;
  private readonly pieces: Piece[];
  private readonly vocab = new Map<string, number>();
  private readonly byteIds = new Int32Array(256).fill(-1);
  private readonly maxPieceChars: number;
  private readonly unkId: number;
  private readonly unkScore: number;

  constructor(model: Uint8Array) {
    const pieces: Piece[] = [];
    const spec: SentencePieceSpec = {
      addDummyPrefix: true,
      removeExtraWhitespaces: true,
      escapeWhitespaces: true,
      normalizer: '',
      byteFallback: false,
      modelType: 1,
    };
    parseSubmessage(model, (field, wire, r) => {
      if (wire !== 2) return false;
      if (field === 1) pieces.push(parsePiece(r.bytesField()));
      else if (field === 2) {
        parseSubmessage(r.bytesField(), (f, w, sub) => {
          if (f === 3 && w === 0) spec.modelType = sub.varint();
          else if (f === 35 && w === 0) spec.byteFallback = sub.varint() !== 0;
          else return false;
          return true;
        });
      } else if (field === 3) {
        parseSubmessage(r.bytesField(), (f, w, sub) => {
          if (f === 1 && w === 2) spec.normalizer = utf8.decode(sub.bytesField());
          else if (f === 3 && w === 0) spec.addDummyPrefix = sub.varint() !== 0;
          else if (f === 4 && w === 0) spec.removeExtraWhitespaces = sub.varint() !== 0;
          else if (f === 5 && w === 0) spec.escapeWhitespaces = sub.varint() !== 0;
          else return false;
          return true;
        });
      } else return false;
      return true;
    });
    if (!pieces.length) throw new Error('tokenizer.model sem vocabulário');
    if (spec.modelType !== 1) throw new Error('Somente tokenizadores unigram são suportados');
    if (spec.normalizer && spec.normalizer !== 'identity') {
      throw new Error(`Normalização "${spec.normalizer}" não suportada pelo tokenizador`);
    }
    this.spec = spec;
    this.pieces = pieces;

    let minScore = Infinity;
    let maxChars = 1;
    let unkId = 0;
    pieces.forEach((p, id) => {
      if (p.type === PieceType.Normal || p.type === PieceType.UserDefined) {
        this.vocab.set(p.piece, id);
        maxChars = Math.max(maxChars, [...p.piece].length);
        if (p.type === PieceType.Normal) minScore = Math.min(minScore, p.score);
      } else if (p.type === PieceType.Byte) {
        const m = /^<0x([0-9A-Fa-f]{2})>$/.exec(p.piece);
        if (m) this.byteIds[parseInt(m[1]!, 16)] = id;
      } else if (p.type === PieceType.Unknown) {
        unkId = id;
      }
    });
    this.maxPieceChars = maxChars;
    this.unkId = unkId;
    this.unkScore = Math.fround(minScore - UNK_PENALTY);
  }

  get vocabSize() {
    return this.pieces.length;
  }

  private normalize(text: string): string {
    if (!text) return '';
    let t = text;
    if (this.spec.removeExtraWhitespaces) t = t.trim().replace(/ +/g, ' ');
    if (!t) return '';
    if (this.spec.addDummyPrefix) t = ' ' + t;
    return this.spec.escapeWhitespaces ? t.replaceAll(' ', SPACE) : t;
  }

  encode(text: string): number[] {
    const chars = [...this.normalize(text)];
    const n = chars.length;
    if (!n) return [];
    // Viterbi com pontuações em float32, como a implementação oficial (desempate: a primeira melhor).
    const bestScore = new Float64Array(n + 1).fill(-Infinity);
    const bestStart = new Int32Array(n + 1).fill(-1);
    const bestId = new Int32Array(n + 1).fill(-1);
    bestScore[0] = 0;
    for (let start = 0; start < n; start++) {
      const base = bestScore[start]!;
      if (base === -Infinity) continue;
      let hasSingle = false;
      let piece = '';
      for (let len = 1; len <= this.maxPieceChars && start + len <= n; len++) {
        piece += chars[start + len - 1]!;
        const id = this.vocab.get(piece);
        if (id === undefined) continue;
        if (len === 1) hasSingle = true;
        const score = Math.fround(base + this.pieces[id]!.score);
        const end = start + len;
        if (bestStart[end] === -1 || score > bestScore[end]!) {
          bestScore[end] = score;
          bestStart[end] = start;
          bestId[end] = id;
        }
      }
      if (!hasSingle) {
        const score = Math.fround(base + this.unkScore);
        const end = start + 1;
        if (bestStart[end] === -1 || score > bestScore[end]!) {
          bestScore[end] = score;
          bestStart[end] = start;
          bestId[end] = this.unkId;
        }
      }
    }
    const path: Array<{ id: number; start: number; end: number }> = [];
    for (let end = n; end > 0; end = bestStart[end]!) {
      path.push({ id: bestId[end]!, start: bestStart[end]!, end });
    }
    path.reverse();
    const ids: number[] = [];
    const encoder = new TextEncoder();
    for (const p of path) {
      if (p.id === this.unkId && this.spec.byteFallback) {
        const surface = chars.slice(p.start, p.end).join('');
        for (const b of encoder.encode(surface)) ids.push(this.byteIds[b]! >= 0 ? this.byteIds[b]! : this.unkId);
      } else {
        ids.push(p.id);
      }
    }
    return ids;
  }

  decode(ids: number[]): string {
    let out = '';
    let bytes: number[] = [];
    const flush = () => {
      if (bytes.length) out += utf8.decode(new Uint8Array(bytes));
      bytes = [];
    };
    for (const id of ids) {
      const p = this.pieces[id];
      if (!p) continue;
      if (p.type === PieceType.Byte) {
        bytes.push(parseInt(p.piece.slice(3, 5), 16));
        continue;
      }
      flush();
      if (p.type === PieceType.Control) continue;
      out += p.type === PieceType.Unknown ? ' ⁇ ' : p.piece;
    }
    flush();
    out = out.replaceAll(SPACE, ' ');
    return this.spec.addDummyPrefix && out.startsWith(' ') ? out.slice(1) : out;
  }
}
