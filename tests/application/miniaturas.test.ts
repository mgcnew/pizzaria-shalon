import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { gerarMiniaturas } from "@/application/midia/miniaturas";

describe("geração real das miniaturas", () => {
  it("gera WebP proporcional sem modificar o buffer de detalhe", async () => {
    const original = await sharp({ create: { width: 1200, height: 800, channels: 4, background: { r: 220, g: 80, b: 10, alpha: 0.5 } } }).webp().toBuffer();
    const copia = Buffer.from(original);
    const variantes = await gerarMiniaturas(original);
    expect(original.equals(copia)).toBe(true);
    expect(variantes.map((v) => v.largura)).toEqual([160, 320, 640]);
    for (const v of variantes) {
      const meta = await sharp(v.bytes).metadata();
      expect(meta.format).toBe("webp");
      expect(meta.width).toBe(v.largura);
      expect(Math.abs(meta.height! - v.largura * 800 / 1200)).toBeLessThan(1);
      expect(meta.hasAlpha).toBe(true);
    }
  });
  it("não amplia arquivos pequenos", async () => {
    const original = await sharp({ create: { width: 100, height: 150, channels: 3, background: "red" } }).png().toBuffer();
    for (const v of await gerarMiniaturas(original)) {
      const meta = await sharp(v.bytes).metadata();
      expect(meta.width).toBe(100);
      expect(meta.height).toBe(150);
    }
  });
});
