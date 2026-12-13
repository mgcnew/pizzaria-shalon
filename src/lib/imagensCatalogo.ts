/** O diretório identifica imagens com todas as variantes já enviadas. */
export const LARGURAS_MINIATURAS = [160, 320, 640] as const;

export function temMiniaturas(caminho: string): boolean {
  return /(?:^|\/)produtos\/responsivo-v1\/[a-f0-9-]+-w[1-9][0-9]*\.webp$/.test(caminho);
}

export function caminhoDaMiniatura(caminho: string, largura: number): string {
  return temMiniaturas(caminho) ? caminho.replace(/\.webp$/, `-${largura}.webp`) : caminho;
}

export function arquivosDaImagem(caminho: string): string[] {
  return temMiniaturas(caminho)
    ? [caminho, ...LARGURAS_MINIATURAS.map((l) => caminhoDaMiniatura(caminho, l))]
    : [caminho];
}

export function fontesDaImagem(url: string, uso: "card" | "miniatura"): string | undefined {
  if (!temMiniaturas(url)) return undefined;
  const larguraOriginal = Number(url.match(/-w([0-9]+)\.webp$/)?.[1]);
  const larguras = (uso === "miniatura" ? LARGURAS_MINIATURAS : [320, 640]).filter((l) => l < larguraOriginal);
  return [...larguras.map((l) => `${caminhoDaMiniatura(url, l)} ${l}w`), `${url} ${larguraOriginal}w`].join(", ");
}
