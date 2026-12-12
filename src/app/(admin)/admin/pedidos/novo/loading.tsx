import { Skeleton } from "@/ui/patterns";
import {
  CabecalhoCarregando,
  CamposCarregando,
  CartaoCarregando,
  TelaCarregando,
} from "../../_ui/Esqueletos";

/**
 * Skeleton da página de novo pedido. Desde D-2026-12-12-198 ela é sempre a
 * tela inteira; não há mais modal interceptando a rota.
 */
export default function Loading() {
  return (
    <TelaCarregando nome="o novo pedido" className="flex flex-col gap-4">
      <div className="flex min-h-touch items-center">
        <Skeleton className="h-4 w-36" />
      </div>
      <CabecalhoCarregando titulo="Novo pedido" classeTitulo="text-[24px] font-extrabold" />
      <CartaoCarregando>
        <CamposCarregando quantidade={3} />
      </CartaoCarregando>
      <CartaoCarregando>
        <CamposCarregando quantidade={2} />
      </CartaoCarregando>
    </TelaCarregando>
  );
}
