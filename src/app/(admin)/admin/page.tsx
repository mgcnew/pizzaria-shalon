import type { Metadata } from "next";
import Link from "next/link";
import { obterCentralOperacional } from "@/application/analitico/consultas";
import { obterSessaoInterna, podeNaUI } from "@/application/auth/sessao";
import { EmptyState } from "@/ui/patterns";
import { CentralDeAtencao } from "./_ui/CentralDeAtencao";
import { Indicador } from "./_ui/Indicador";

export const metadata: Metadata = { title: "Início" };

/** A entrada do sistema mostra a operação atual. Análises só em Relatórios. */
export default async function Page() {
  const [central, sessao] = await Promise.all([obterCentralOperacional(), obterSessaoInterna()]);
  const atalhos = [
    { nome: "Pedidos", href: "/admin/pedidos", permissao: "orders.view" },
    { nome: "Caixa", href: "/admin/pdv", permissao: "cash.view" },
    { nome: "Entregas", href: "/admin/entregas", permissao: "deliveries.view" },
    { nome: "Relatórios", href: "/admin/relatorios", permissao: "reports.view" },
  ].filter((a) => podeNaUI(sessao, a.permissao));

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="m-0 font-display text-[24px] font-bold text-ink">Início</h1>
          <p className="m-0 mt-1 text-[13.5px] text-muted">O que precisa de atenção na operação agora.</p>
        </div>
        <nav aria-label="Atalhos da operação" className="flex flex-wrap gap-2">
          {atalhos.map((a) => (
            <Link key={a.href} href={a.href} prefetch={false} className="inline-flex min-h-touch items-center rounded-11 border border-border-shalon bg-surface px-4 text-[13.5px] font-semibold text-ink no-underline hover:border-brand-orange">{a.nome}</Link>
          ))}
        </nav>
      </header>

      {central ? (
        <>
          <section aria-label="Resumo da operação" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {central.pedidos ? (
              <>
                <Link href="/admin/pedidos?status=waiting_store_confirmation" prefetch={false} className="text-inherit no-underline"><Indicador rotulo="Aguardando confirmação" valor={String(central.pedidos.aguardando_confirmacao.quantidade)} explicacao="Pedidos aguardando o aceite da loja." /></Link>
                <Link href="/admin/pedidos?status=ready_for_pickup,ready_for_delivery" prefetch={false} className="text-inherit no-underline"><Indicador rotulo="Pedidos prontos" valor={String(central.pedidos.prontos_parados.quantidade)} explicacao="Aguardando retirada ou saída para entrega." /></Link>
              </>
            ) : null}
            {central.entregas ? <Link href="/admin/entregas" prefetch={false} className="text-inherit no-underline"><Indicador rotulo="Entregas na rua" valor={String(central.entregas.na_rua.corridas)} explicacao="Saídas de motoboys em andamento." /></Link> : null}
            {central.caixa ? <Link href="/admin/pdv" prefetch={false} className="text-inherit no-underline"><Indicador rotulo="Caixa" valor={central.caixa.aberto ? "Aberto" : "Fechado"} explicacao={central.caixa.aberto_de_ontem ? "Aberto de um dia anterior. Confira o fechamento." : "Situação atual do caixa."} /></Link> : null}
          </section>
          <CentralDeAtencao dados={central} />
        </>
      ) : <EmptyState titulo="Resumo operacional indisponível" descricao="Não foi possível consultar a operação agora. Acesse Pedidos, Caixa ou Entregas pelo menu." />}

      {podeNaUI(sessao, "reports.view") ? (
        <Link href="/admin/relatorios/indicadores" prefetch={false} className="flex items-center justify-between gap-3 rounded-16 border border-border-shalon bg-surface px-4 py-3 text-ink no-underline hover:border-brand-orange">
          <span><span className="block text-[14px] font-semibold">Indicadores e análises</span><span className="block text-[12.5px] text-muted">Vendas, recebimentos, produtos mais vendidos e comparações por período.</span></span>
          <span aria-hidden="true">→</span>
        </Link>
      ) : null}
    </div>
  );
}
