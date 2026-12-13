import Image, { type ImageProps } from "next/image";
import { fontesDaImagem } from "@/lib/imagensCatalogo";

/** picture mantém srcset responsivo mesmo com o otimizador Next desativado. */
export function ImagemCatalogo({ uso = "card", alt, ...props }: Omit<ImageProps, "src"> & {
  src: string;
  uso?: "card" | "miniatura";
}) {
  const fontes = fontesDaImagem(props.src, uso);
  if (!fontes) return <Image {...props} alt={alt} />;
  return (
    <picture>
      <source type="image/webp" srcSet={fontes} sizes={props.sizes ?? (uso === "miniatura" ? "96px" : "(max-width: 767px) 34vw, 224px")} />
      <Image {...props} alt={alt} />
    </picture>
  );
}
