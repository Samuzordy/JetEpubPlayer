import { describe, expect, it } from 'vitest';
import { makeAxesSymbolic, parseFields, serializeFields } from './onnxPatch';

const enc = new TextEncoder();
const dec = new TextDecoder();
const varint = (n: number) => {
  const out: number[] = [];
  let v = n;
  while (v >= 0x80) {
    out.push((v % 128) | 0x80);
    v = Math.floor(v / 128);
  }
  out.push(v);
  return new Uint8Array(out);
};
const msg = (...fields: Array<[number, Uint8Array | number]>) =>
  serializeFields(
    fields.map(([field, v]) => (typeof v === 'number' ? { field, wire: 0, data: varint(v) } : { field, wire: 2, data: v })),
  );
const dim = (v: number) => msg([1, v]);
const valueInfo = (name: string, dims: number[]) =>
  msg([1, enc.encode(name)], [2, msg([1, msg([1, 1], [2, msg(...dims.map((d) => [1, dim(d)] as [number, Uint8Array]))])])]);

function shapeOf(model: Uint8Array, name: string) {
  const graph = parseFields(model).find((f) => f.field === 7)!.data;
  for (const f of parseFields(graph)) {
    if (f.field !== 11 && f.field !== 12) continue;
    const fields = parseFields(f.data);
    if (dec.decode(fields.find((x) => x.field === 1)!.data) !== name) continue;
    const tensor = parseFields(parseFields(fields.find((x) => x.field === 2)!.data)[0]!.data);
    const shape = parseFields(tensor.find((x) => x.field === 2)!.data);
    return shape.map((d) => {
      const [inner] = parseFields(d.data);
      return inner!.field === 1 ? inner!.data[0] === 0xe8 ? 1000 : inner!.data[0]! : dec.decode(inner!.data);
    });
  }
  return null;
}

describe('ajuste dos grafos ONNX (cache de tamanho dinâmico)', () => {
  const node = msg([1, enc.encode('in')], [4, enc.encode('ScatterND')]);
  const graph = msg(
    [1, node],
    [11, valueInfo('state_0', [2, 1, 1000, 16])],
    [11, valueInfo('sequence', [1, 5, 32])],
    [12, valueInfo('out_state_0', [2, 1, 1000, 16])],
    [13, valueInfo('intermediario', [1000])],
  );
  const model = msg([1, 8], [7, graph], [8, enc.encode('opset')]);
  const targets = new Map([
    ['state_0', { axis: 2, param: 'cache_len' }],
    ['out_state_0', { axis: 2, param: 'cache_len' }],
  ]);

  it('troca só a dimensão declarada e descarta value_info', () => {
    const patched = makeAxesSymbolic(model, targets);
    expect(shapeOf(patched, 'state_0')).toEqual([2, 1, 'cache_len', 16]);
    expect(shapeOf(patched, 'out_state_0')).toEqual([2, 1, 'cache_len', 16]);
    expect(shapeOf(patched, 'sequence')).toEqual([1, 5, 32]);
    const top = parseFields(patched);
    expect(top.map((f) => f.field)).toEqual([1, 7, 8]);
    const g = parseFields(top[1]!.data);
    expect(g.some((f) => f.field === 13)).toBe(false);
    expect(g[0]!.data).toEqual(node); // nós e pesos intactos
    expect(top[2]!.data).toEqual(enc.encode('opset'));
  });

  it('recusa eixo com valor diferente do esperado e nomes ausentes', () => {
    expect(() => makeAxesSymbolic(model, new Map([['sequence', { axis: 1, param: 'x' }]]))).toThrow(/esperado 1000/);
    expect(() => makeAxesSymbolic(model, new Map([['nao_existe', { axis: 0, param: 'x' }]]))).toThrow(/não encontradas/);
  });

  it('serializa de volta byte a byte o que não foi alterado', () => {
    expect(serializeFields(parseFields(model))).toEqual(model);
  });
});
