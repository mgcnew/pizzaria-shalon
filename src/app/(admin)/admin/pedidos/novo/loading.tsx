import { Skeleton } from "@/ui/patterns";
import { TelaCarregando } from "../../_ui/Esqueletos";

/**
 * Skeleton do novo pedido em tela inteira (D-2026-12-12-198), no mesmo formato
 * da tela: topo com Balcão | Delivery, faixa do cliente e cardápio à esquerda,
 * pedido à direita (D-2026-12-19-208).
 * O de antes tinha o formato da página comum dentro do painel, e a troca para
 * a tela inteira dava um salto.
 */
export default function Loading() {
  return (
    <TelaCarregando nome="o novo pedido" className="fixed inset-0 z-[75] flex flex-col bg-bg">
      <div className="flex min-h-[64px] shrink-0 items-center gap-3 border-b border-border-shalon bg-surface px-3 sm:px-5">
        <Skeleton className="h-9 w-9 rounded-11" />
        <p className="m-0 flex-1 font-display text-[19px] font-extrabold text-ink sm:text-[22px]">Novo pedido</p>
        <Skeleton className="h-11 w-[180px] rounded-12" />
      </div>
      <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,1fr)_420px]">
        <div className="flex flex-col gap-3 px-3 pt-4 sm:px-5">
          <div className="flex flex-col gap-3 rounded-16 border border-border-shalon bg-surface p-4">
            <Skeleton className="h-[50px] w-full rounded-12" />
            <Skeleton className="h-11 w-40 rounded-12" />
            <div className="flex gap-2">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-11 w-24 rounded-pill" />
              ))}
            </div>
          </div>
          <Skeleton className="h-12 w-full rounded-11" />
          <div className="flex gap-2">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-10 w-28 rounded-pill" />
            ))}
          </div>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-12 w-full rounded-11" />
          ))}
        </div>
        <div className="hidden flex-col gap-3 border-l border-border-shalon p-4 lg:flex">
          <Skeleton className="h-6 w-32" />
          <Skeleton className="h-20 w-full rounded-16" />
          <Skeleton className="h-4 w-40" />
        </div>
      </div>
    </TelaCarregando>
  );
}
