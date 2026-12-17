// Ajuste em memória dos grafos ONNX do Pocket TTS: torna simbólico o eixo de tamanho dos caches de atenção,
// declarado fixo em 1000 posições no export público. Com o eixo fixo, o ONNX Runtime Web copia ~49 MB para dentro
// e para fora do WASM a cada quadro de 80 ms, embora uma frase use só ~200–300 posições.
//
// Os grafos só gravam na posição `step` (ScatterND) e leem o prefixo preenchido, então um cache do tamanho do que
// está preenchido dá o mesmo resultado (diferença medida ≤ 3e-7, ruído de ponto flutuante). Pesos e nós ficam
// intactos; só mudam as dimensões declaradas das entradas/saídas escolhidas, e as anotações intermediárias de
// forma (value_info) são descartadas para o runtime as recalcular. A ideia e a verificação original são do projeto
// pocket-tts-fast (MIT); esta implementação foi escrita para este app e conferida com o modelo português.

type Field = { field: number; wire: number; data: Uint8Array };

function readVarint(bytes: Uint8Array, pos: number): { value: number; next: number } {
  let value = 0;
  let mul = 1;
  let p = pos;
  for (;;) {
    if (p >= bytes.length) throw new Error('Grafo ONNX truncado');
    const b = bytes[p++]!;
    value += (b & 0x7f) * mul;
    if (!(b & 0x80)) return { value, next: p };
    mul *= 128;
    if (p - pos > 10) throw new Error('varint inválido no grafo ONNX');
  }
}

function writeVarint(value: number, out: number[]) {
  let v = value;
  while (v >= 0x80) {
    out.push((v % 128) | 0x80);
    v = Math.floor(v / 128);
  }
  out.push(v);
}

/** Campos de primeiro nível de uma mensagem protobuf (payloads são vistas, sem cópia). */
export function parseFields(bytes: Uint8Array): Field[] {
  const fields: Field[] = [];
  let pos = 0;
  while (pos < bytes.length) {
    const tag = readVarint(bytes, pos);
    pos = tag.next;
    const field = Math.floor(tag.value / 8);
    const wire = tag.value % 8;
    let end: number;
    let start = pos;
    if (wire === 0) end = readVarint(bytes, pos).next;
    else if (wire === 1) end = pos + 8;
    else if (wire === 5) end = pos + 4;
    else if (wire === 2) {
      const len = readVarint(bytes, pos);
      start = len.next;
      end = start + len.value;
    } else throw new Error(`Tipo de campo protobuf não suportado no grafo ONNX: ${wire}`);
    if (end > bytes.length) throw new Error('Grafo ONNX truncado');
    fields.push({ field, wire, data: bytes.subarray(start, end) });
    pos = end;
  }
  return fields;
}

export function serializeFields(fields: Field[]): Uint8Array {
  const headers: number[][] = [];
  let total = 0;
  for (const f of fields) {
    const h: number[] = [];
    writeVarint(f.field * 8 + f.wire, h);
    if (f.wire === 2) writeVarint(f.data.length, h);
    headers.push(h);
    total += h.length + f.data.length;
  }
  const out = new Uint8Array(total);
  let pos = 0;
  fields.forEach((f, i) => {
    out.set(headers[i]!, pos);
    pos += headers[i]!.length;
    out.set(f.data, pos);
    pos += f.data.length;
  });
  return out;
}

const text = new TextDecoder();
const encodeText = (s: string) => new TextEncoder().encode(s);

/** Substitui o campo `field` (mensagem) de `bytes` pelo resultado de `fn`. */
function mapSubmessage(bytes: Uint8Array, field: number, fn: (sub: Uint8Array) => Uint8Array): Uint8Array {
  const fields = parseFields(bytes);
  const target = fields.find((f) => f.field === field && f.wire === 2);
  if (!target) throw new Error(`Campo ${field} ausente no grafo ONNX`);
  target.data = fn(target.data);
  return serializeFields(fields);
}

export type SymbolicAxis = { axis: number; param: string };

/** ValueInfoProto → mesma mensagem com o eixo `axis` (dim_value == expected) trocado por `dim_param`. */
function patchValueInfo(valueInfo: Uint8Array, { axis, param }: SymbolicAxis, expected: number, name: string): Uint8Array {
  // ValueInfoProto.type(2) → TypeProto.tensor_type(1) → Tensor.shape(2) → TensorShapeProto.dim(1)[axis]
  return mapSubmessage(valueInfo, 2, (type) =>
    mapSubmessage(type, 1, (tensor) =>
      mapSubmessage(tensor, 2, (shape) => {
        const fields = parseFields(shape);
        const dims = fields.filter((f) => f.field === 1 && f.wire === 2);
        const dim = dims[axis];
        if (!dim) throw new Error(`${name}: eixo ${axis} inexistente`);
        const value = parseFields(dim.data).find((f) => f.field === 1 && f.wire === 0);
        const declared = value ? readVarint(value.data, 0).value : undefined;
        if (declared !== expected) throw new Error(`${name}: eixo ${axis} declarado ${declared ?? 'simbólico'}, esperado ${expected}`);
        dim.data = serializeFields([{ field: 2, wire: 2, data: encodeText(param) }]);
        return serializeFields(fields);
      }),
    ),
  );
}

/**
 * Torna simbólicos os eixos indicados das entradas/saídas nomeadas (ModelProto.graph = campo 7; GraphProto:
 * input = 11, output = 12, value_info = 13). Falha se algum nome não for encontrado ou o eixo não valer `expected`.
 */
export function makeAxesSymbolic(model: Uint8Array, targets: Map<string, SymbolicAxis>, expected = 1000): Uint8Array {
  const found = new Set<string>();
  const patched = mapSubmessage(model, 7, (graph) => {
    const fields = parseFields(graph).filter((f) => f.field !== 13);
    for (const f of fields) {
      if ((f.field !== 11 && f.field !== 12) || f.wire !== 2) continue;
      const nameField = parseFields(f.data).find((x) => x.field === 1 && x.wire === 2);
      const name = nameField ? text.decode(nameField.data) : '';
      const target = targets.get(name);
      if (!target) continue;
      f.data = patchValueInfo(f.data, target, expected, name);
      found.add(name);
    }
    return serializeFields(fields);
  });
  const missing = [...targets.keys()].filter((n) => !found.has(n));
  if (missing.length) throw new Error(`Entradas/saídas não encontradas no grafo ONNX: ${missing.join(', ')}`);
  return patched;
}
