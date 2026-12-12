"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { decidirAtalho, type ContextoDoPdv } from "@/app/(admin)/admin/pdv/_ui/atalhos";

/** O mesmo critério do caixa para ceder a vez a modal, menu ou gaveta aberta. */
const SELETOR_POR_CIMA = '[aria-modal="true"], [role="dialog"], [role="menu"]';

/**
 * Novo pedido na tela de Pedidos: o botão e o F2. Reforço e sangria (F4 e F9)
 * ficam só no Caixa desde D-2026-12-19-200. A autorização real continua em
 * `criar_pedido`.
 */
export function AtalhosDePedidos({ podeLancar }: { podeLancar: boolean }) {
  const router = useRouter();

  useEffect(() => {
    if (!podeLancar) return;
    function aoTeclar(e: KeyboardEvent) {
      if (e.repeat) return;
      const ativo = document.activeElement;
      const ctx: ContextoDoPdv = {
        focoEmCampo: ativo instanceof HTMLElement && ativo.matches("input, textarea, select, [contenteditable]"),
        focoNaLeitura: false,
        leituraPreenchida: false,
        cedendoAVez: document.querySelector(SELETOR_POR_CIMA) !== null,
        temItens: false,
        podeSalvar: false,
        temResultados: false,
        quantidadeItens: 0,
        totalVenda: 0,
        podeMovimentarCaixa: false,
      };
      const acao = decidirAtalho(
        { key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, shiftKey: e.shiftKey },
        ctx,
      );
      if (acao === "venda:nova") {
        e.preventDefault();
        router.push("/admin/pedidos/novo");
      }
    }
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  }, [podeLancar, router]);

  if (!podeLancar) return null;

  return (
    <button
      type="button"
      aria-keyshortcuts="F2"
      onClick={() => router.push("/admin/pedidos/novo")}
      className="inline-flex min-h-touch cursor-pointer items-center gap-2 rounded-11 border-0 bg-cta px-4 text-[14px] font-semibold text-cta-fg hover:opacity-90"
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="h-[18px] w-[18px]">
        <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
      Novo pedido
      <kbd className="hidden rounded-8 bg-cta-fg/20 px-1.5 py-[1px] font-mono text-[11px] font-semibold lg:inline">F2</kbd>
    </button>
  );
}
