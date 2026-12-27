import { describe, expect, it } from "vitest";
import { ehUuid, uuidv7 } from "./ids";
import { comandoGaveta, cp850, CupomEscPos, etiquetaTspl, etiquetaZpl } from "./impressao";

const texto = (b: number[]) => String.fromCharCode(...b);

describe("uuidv7", () => {
  it("tem versão 7, variante RFC e começa pelo horário", () => {
    const id = uuidv7(0x0192_7c3e_1234, () => new Uint8Array(16).fill(0xff));
    expect(id).toBe("01927c3e-1234-7fff-bfff-ffffffffffff");
    expect(ehUuid(id)).toBe(true);
  });
  it("ordena pela hora de criação", () => {
    expect(uuidv7(1000) < uuidv7(2000)).toBe(true);
  });
  it("não repete", () => {
    expect(new Set(Array.from({ length: 1000 }, () => uuidv7(5))).size).toBe(1000);
  });
});

describe("cp850", () => {
  it("acentos do português na página 850", () => {
    expect(cp850("ãçéÚº")).toEqual([0xc6, 0x87, 0x82, 0xe9, 0xa7]);
  });
  it("o que não existe vira sem acento ou ?", () => {
    expect(cp850("ŕ€")).toEqual([0x72, 0x3f]);
  });
});

describe("CupomEscPos", () => {
  it("começa inicializando a impressora na página 850", () => {
    expect(new CupomEscPos().bytes().slice(0, 5)).toEqual([0x1b, 0x40, 0x1b, 0x74, 2]);
  });
  it("linha com valor à direita ocupa as colunas exatas", () => {
    const b = new CupomEscPos(32).linha("Camiseta Básica Branca Tamanho M", "R$ 49,90").bytes().slice(5);
    expect(b.length).toBe(33); // 32 colunas + quebra
    expect(texto(b.slice(-9, -1))).toBe("R$ 49,90");
  });
  it("quebra texto longo por palavra", () => {
    const b = new CupomEscPos(10).texto("um dois três quatro").bytes();
    expect(b.filter((x) => x === 0x0a).length).toBe(3); // "um dois" · "três" · "quatro"
  });
  it("QR Code leva o tamanho certo dos dados", () => {
    const b = new CupomEscPos().qr("https://sefaz/abc").bytes();
    const i = b.findIndex((x, k) => x === 0x1d && b[k + 1] === 0x28 && b[k + 2] === 0x6b && b[k + 6] === 0x50);
    expect(b[i + 3]).toBe("https://sefaz/abc".length + 3);
  });
  it("gaveta e corte", () => {
    const b = new CupomEscPos().abrirGaveta().cortar().bytes();
    expect(b.slice(-9)).toEqual([0x1b, 0x70, 0, 0x19, 0xfa, 0x1d, 0x56, 0x42, 0x03]);
    expect(comandoGaveta()).toEqual([0x1b, 0x40, 0x1b, 0x70, 0, 0x19, 0xfa]);
  });
});

describe("etiquetaTspl", () => {
  const d = { nome: "Camiseta Básica", detalhe: "M / Azul · CAM-0001", preco: "R$ 49,90", codigo: "2000000001234" };
  it("EAN-13 válido vai sem o dígito verificador (a impressora calcula)", () => {
    const t = texto(etiquetaTspl({ ...d, codigo: "2000000000015" }, 3));
    expect(t).toContain('"EAN13"');
    expect(t).toContain('"200000000001"');
    expect(t).toContain("PRINT 1,3");
    expect(t).toContain("SIZE 40 mm,25 mm");
  });
  it("código que não é EAN vai em Code 128", () => {
    expect(texto(etiquetaTspl({ ...d, codigo: "CAM-0001-P" }, 1, "50x30"))).toContain('"128"');
  });
  it("aspas no nome não quebram o comando", () => {
    expect(texto(etiquetaTspl({ ...d, nome: 'Bota 7"' }, 1))).toContain("Bota 7'");
  });
  it("recusa quantidade inválida", () => {
    expect(() => etiquetaTspl(d, 0)).toThrow();
  });
  it("tag 40x60 de 2 colunas: página com as duas colunas e linha ímpar só com a da esquerda", () => {
    const t = texto(etiquetaTspl({ ...d, codigo: "2000000000015" }, 5, "40x60x2"));
    expect(t).toContain("SIZE 82 mm,60 mm");
    expect(t).toContain("DIRECTION 0"); // girada: o furo sai do lado de baixo no rolo
    expect(t).toContain("PRINT 2,1"); // 4 tags = 2 linhas
    expect(t).toContain("PRINT 1,1"); // a 5ª
    expect(t.split('"EAN13"').length - 1).toBe(3); // 2 colunas + a sobra
    expect(t).toMatch(/BARCODE 3\d\d,\d+,"EAN13"/); // 2ª coluna começa em 42 mm (336 pontos)
  });
  it("ponto do meio (Preta / G · Ref) sai no CP850, não como ?", () => {
    expect(cp850("G · R")).toEqual([0x47, 0x20, 0xfa, 0x20, 0x52]);
  });
  it("tag com quantidade par não tem linha de sobra", () => {
    const t = texto(etiquetaTspl(d, 2, "40x60x2"));
    expect(t.match(/PRINT /g)).toHaveLength(1);
    expect(t.match(/BARCODE /g)).toHaveLength(2);
  });
});

describe("etiquetaZpl", () => {
  const d = { nome: "Camiseta Básica", detalhe: "M / Azul · CAM-0001", preco: "R$ 49,90", codigo: "2000000000015" };
  it("tag 40x60 de 2 colunas: linha de 82 mm com as duas tags e sobra ímpar só na esquerda", () => {
    const t = new TextDecoder().decode(new Uint8Array(etiquetaZpl(d, 3, "40x60x2")));
    expect(t).toContain("^PW656^LL480^LH0,0^POI");
    expect(t).toContain("^PQ1^XZ");
    expect(t.match(/\^BEN/g)).toHaveLength(3);
    expect(t).toContain("M / Azul · CAM-0001"); // UTF-8 com ^CI28
  });
  it("tira ^ e ~ do texto (são comandos ZPL)", () => {
    const t = new TextDecoder().decode(new Uint8Array(etiquetaZpl({ ...d, nome: "Bota^XZ~JR" }, 1)));
    expect(t).not.toContain("Bota^XZ");
    expect(t.match(/\^XZ/g)).toHaveLength(1);
  });
});
