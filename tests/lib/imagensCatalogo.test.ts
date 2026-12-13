import { describe, expect, it } from "vitest";
import { arquivosDaImagem, fontesDaImagem, temMiniaturas } from "@/lib/imagensCatalogo";

const caminho = "produtos/responsivo-v1/1234-abcd-w1200.webp";
const url = `https://example.test/storage/v1/object/public/catalogo/${caminho}`;

describe("imagens responsivas do catálogo", () => {
  it("não inventa variantes para arquivos antigos ou banners", () => {
    for (const antigo of ["produtos/1234.webp", "banners/1234.webp", "https://example.test/foto.jpg"]) {
      expect(temMiniaturas(antigo)).toBe(false);
      expect(fontesDaImagem(antigo, "card")).toBeUndefined();
      expect(arquivosDaImagem(antigo)).toEqual([antigo]);
    }
  });
  it("seleciona candidatos menores para cards e miniaturas, com detalhe como reserva", () => {
    expect(fontesDaImagem(url, "card")).toBe(`${url.replace(".webp", "-320.webp")} 320w, ${url.replace(".webp", "-640.webp")} 640w, ${url} 1200w`);
    expect(fontesDaImagem(url, "miniatura")).toContain("-160.webp 160w");
  });
  it("não anuncia dimensões maiores do que uma foto pequena", () => {
    const pequena = url.replace("w1200", "w200");
    expect(fontesDaImagem(pequena, "card")).toBe(`${pequena} 200w`);
    expect(fontesDaImagem(pequena, "miniatura")).toBe(`${pequena.replace(".webp", "-160.webp")} 160w, ${pequena} 200w`);
  });
  it("inclui os quatro objetos na limpeza de um asset novo", () => {
    expect(arquivosDaImagem(caminho)).toEqual([caminho, ...[160, 320, 640].map((l) => caminho.replace(".webp", `-${l}.webp`))]);
  });
});
