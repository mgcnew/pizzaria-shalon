"use client";

import { useEffect, useState } from "react";

/** Confirma o lançamento sobre a fila, sem interromper a operação. */
export function AvisoPedidoLancado({ numero, situacao }: { numero: string; situacao: string | undefined }) {
  const [visivel, setVisivel] = useState(true);
  const pendente = situacao === "waiting_pix_confirmation" || situacao === "waiting_delivery_approval";
  const mensagem = situacao === "waiting_pix_confirmation"
    ? "Aguardando confirmação do Pix antes de seguir para a produção."
    : situacao === "waiting_delivery_approval"
      ? "Aguardando aprovação da entrega antes de seguir."
      : "O pedido já está na fila.";

  useEffect(() => {
    // Consome a confirmação: atualizar a fila não deve repetir o aviso.
    const url = new URL(window.location.href);
    url.searchParams.delete("lancado");
    url.searchParams.delete("situacao");
    window.history.replaceState(null, "", url);
    if (pendente) return;
    const temporizador = window.setTimeout(() => setVisivel(false), 6000);
    return () => window.clearTimeout(temporizador);
  }, [pendente]);

  if (!visivel) return null;

  return (
    <div role="status" aria-live="polite" className={`motion-modal-in fixed right-4 top-4 z-[100] flex w-[calc(100%-2rem)] max-w-[420px] items-start gap-3 rounded-16 border p-4 shadow-xl ${pendente ? "border-border-shalon bg-surface text-ink" : "border-tgb bg-tg text-tgf"}`}>
      <div className="min-w-0 flex-1">
        <p className="m-0 text-[16px] font-bold">Pedido #{numero} lançado</p>
        <p className="m-0 mt-1 text-[13px]">{mensagem}</p>
      </div>
      <button type="button" onClick={() => setVisivel(false)} aria-label="Fechar confirmação" className="min-h-touch min-w-touch cursor-pointer rounded-11 border-0 bg-transparent text-[22px] text-inherit">×</button>
    </div>
  );
}
