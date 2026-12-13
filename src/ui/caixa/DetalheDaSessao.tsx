"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useImprimirDocumento } from "@/ui/impressao/useImprimirDocumento";
import { montarFechamentoDeCaixa } from "@/domain/impressao/cupons";
import { Button } from "@/ui/components";
import { Aviso } from "@/ui/patterns";
import { obterResumoDaSessao } from "@/application/caixa/acoes";
import type { ResumoDeFechamento } from "@/application/caixa/tipos";
import { relatorioDe, ResumoVisualDoFechamento } from "./ResumoVisualDoFechamento";

/**
 * O fechamento completo de uma sessão dentro do relatório de caixa: dinheiro
 * da gaveta, recebido por TODAS as formas de pagamento, o que foi vendido e o
 * movimento da gaveta. É o mesmo resumo da tela de fechar (`ResumoVisualDoFechamento`).
 *
 * Só carrega quando a pessoa abre — um relatório de 30 dias tem dezenas de
 * sessões, e buscar o resumo de todas no carregamento seria trabalho jogado fora.
 */

function Carregado({ resumo, destinoDasAcoes }: {
  resumo: ResumoDeFechamento;
  destinoDasAcoes: HTMLElement | null;
}) {
  const fechada = resumo.status === "closed";
  const { imprimir, enviando, erro } = useImprimirDocumento();
  const conferencia = {
    fechado: fechada,
    esperado: resumo.esperado_em_dinheiro,
    contado: resumo.contado ?? 0,
    diferenca: resumo.diferenca ?? 0,
    resumo,
  };
  const acoes = (
    <div className="flex flex-col gap-2">
      <Button type="button" fullWidth disabled={enviando || !fechada} onClick={() => {
        const relatorio = relatorioDe(conferencia);
        if (!fechada || !relatorio) return;
        void imprimir((largura) => montarFechamentoDeCaixa({
          ...relatorio,
          data: new Date(`${resumo.data_operacional}T12:00:00`).toLocaleDateString("pt-BR"),
        }, largura));
      }}>
        {enviando ? "Enviando para a impressora…" : "Reimprimir fechamento"}
      </Button>
      {!fechada ? <p className="m-0 text-[13px] text-muted">A reimpressão do fechamento fica disponível após fechar esta sessão.</p> : null}
      {erro ? <Aviso erro={erro} /> : null}
    </div>
  );
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="m-0 text-[15px] font-bold text-ink">
            {new Date(`${resumo.data_operacional}T12:00:00`).toLocaleDateString("pt-BR")}
          </p>
          <p className="m-0 mt-1 text-[13px] text-muted">{fechada ? "Sessão fechada" : "Sessão em aberto"}</p>
        </div>
      </div>
      {destinoDasAcoes ? createPortal(acoes, destinoDasAcoes) : acoes}
      <ResumoVisualDoFechamento
        conferencia={conferencia}
        aberto
        semConferencia={!fechada}
        idDoDocumento={null}
      />
    </div>
  );
}

export function DetalheDaSessao({ sessaoId, destinoDasAcoes = null }: {
  sessaoId: string;
  destinoDasAcoes?: HTMLElement | null;
}) {
  const [estado, setEstado] = useState<
    { tipo: "carregando" } | { tipo: "erro"; mensagem: string } | { tipo: "pronto"; resumo: ResumoDeFechamento }
  >({ tipo: "carregando" });

  const carregar = useCallback(async () => {
    setEstado({ tipo: "carregando" });
    try {
      const r = await obterResumoDaSessao(sessaoId);
      setEstado(r.ok ? { tipo: "pronto", resumo: r.resumo } : { tipo: "erro", mensagem: r.erro });
    } catch {
      setEstado({ tipo: "erro", mensagem: "Sem conexão. Tente de novo." });
    }
  }, [sessaoId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial ao abrir o detalhe
    void carregar();
  }, [carregar]);

  if (estado.tipo === "carregando") {
    return (
      <p role="status" className="m-0 py-3 text-[13px] text-muted">
        Carregando o fechamento…
      </p>
    );
  }
  if (estado.tipo === "erro") {
    return (
      <div className="flex flex-col items-start gap-2 py-2">
        <Aviso erro={estado.mensagem} />
        <Button type="button" variante="secundario" onClick={() => void carregar()}>
          Tentar de novo
        </Button>
      </div>
    );
  }
  return <Carregado resumo={estado.resumo} destinoDasAcoes={destinoDasAcoes} />;
}

/** Detalhes fora da tabela: o histórico mantém sua posição ao abrir a sessão. */
function ModalDaSessao({ sessaoId, aoFechar }: { sessaoId: string; aoFechar: () => void }) {
  const [destinoDasAcoes, setDestinoDasAcoes] = useState<HTMLDivElement | null>(null);
  const tituloId = useId();
  const painelRef = useRef<HTMLElement>(null);
  const fecharRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const focoAnterior = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflowAnterior = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    fecharRef.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = overflowAnterior;
      focoAnterior?.focus({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <div className="fixed inset-0 z-[90] flex justify-end" onKeyDown={(evento) => {
      evento.stopPropagation();
      if (evento.key === "Escape") { evento.preventDefault(); aoFechar(); }
      if (evento.key !== "Tab") return;
      const focaveis = Array.from(painelRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"], summary',
      ) ?? []).filter((el) => el.getClientRects().length > 0);
      const primeiro = focaveis[0];
      const ultimo = focaveis.at(-1);
      if (evento.shiftKey && document.activeElement === primeiro) {
        evento.preventDefault(); ultimo?.focus();
      } else if (!evento.shiftKey && document.activeElement === ultimo) {
        evento.preventDefault(); primeiro?.focus();
      }
    }}>
      <button type="button" tabIndex={-1} aria-label="Fechar detalhes da sessão" onClick={aoFechar} className="motion-backdrop-in absolute inset-0 cursor-default border-0 bg-[var(--shalon-scrim-sheet)]" />
      <section ref={painelRef} role="dialog" aria-modal="true" aria-labelledby={tituloId} className="motion-modal-in relative flex h-dvh w-full max-w-[760px] flex-col border-l border-border-shalon bg-bg shadow-2xl">
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border-shalon bg-surface px-5 py-4">
          <h2 id={tituloId} className="m-0 font-display text-[20px] font-bold text-ink">Detalhes da sessão do caixa</h2>
          <button ref={fecharRef} type="button" aria-label="Fechar detalhes da sessão" onClick={aoFechar} className="min-h-touch min-w-touch cursor-pointer rounded-11 border border-border-shalon bg-surface text-[24px] text-ink">×</button>
        </header>
        <div className="scrollbar-subtle min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-[calc(16px+env(safe-area-inset-bottom))] sm:p-6">
          <DetalheDaSessao sessaoId={sessaoId} destinoDasAcoes={destinoDasAcoes} />
        </div>
        <footer className="shrink-0 border-t border-border-shalon bg-surface px-4 pb-[calc(16px+env(safe-area-inset-bottom))] pt-4 sm:px-6">
          <div ref={setDestinoDasAcoes} />
        </footer>
      </section>
    </div>,
    document.querySelector<HTMLElement>("[data-painel]") ?? document.body,
  );
}

export function DetalheNoCartao({ sessaoId }: { sessaoId: string }) {
  const [aberta, setAberta] = useState(false);
  return (
    <div className="mt-3">
      <button type="button" aria-haspopup="dialog" aria-expanded={aberta} onClick={() => setAberta(true)} className="flex min-h-touch w-full cursor-pointer items-center justify-between gap-3 rounded-12 border-[1.5px] border-border-shalon px-3 text-[14px] font-semibold text-ink">
        Ver detalhes <span aria-hidden="true">→</span>
      </button>
      {aberta ? <ModalDaSessao sessaoId={sessaoId} aoFechar={() => setAberta(false)} /> : null}
    </div>
  );
}

/** Mantém as células do servidor e abre os detalhes sem expandir a linha. */
export function LinhaExpansivel({ sessaoId, children }: {
  sessaoId: string;
  colunas: number;
  children: ReactNode;
}) {
  const [aberta, setAberta] = useState(false);
  return (
    <tr>
      {children}
      <td className="border-b border-border-shalon py-2 pl-2 align-top">
        <button type="button" aria-haspopup="dialog" aria-expanded={aberta} onClick={() => setAberta(true)} className="motion-interactive inline-flex min-h-touch cursor-pointer items-center gap-2 whitespace-nowrap rounded-11 border-[1.5px] border-border-shalon px-[11px] text-[13px] font-semibold text-ink transition-colors hover:border-brand-orange">
          Ver detalhes <span aria-hidden="true">→</span>
        </button>
        {aberta ? <ModalDaSessao sessaoId={sessaoId} aoFechar={() => setAberta(false)} /> : null}
      </td>
    </tr>
  );
}
