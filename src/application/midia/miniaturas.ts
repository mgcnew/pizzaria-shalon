import sharp from "sharp";
import { LARGURAS_MINIATURAS } from "@/lib/imagensCatalogo";

/** Deriva as miniaturas sem recortar nem alterar a imagem de detalhe. */
export async function gerarMiniaturas(entrada: Buffer) {
  return Promise.all(LARGURAS_MINIATURAS.map(async (largura) => ({
    largura,
    bytes: await sharp(entrada).rotate().resize({ width: largura, withoutEnlargement: true }).webp({ quality: 78 }).toBuffer(),
  })));
}
