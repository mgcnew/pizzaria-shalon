import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { IndicadorDeNavegacao } from "@/ui/components/IndicadorDeNavegacao";
import { listarRelatorios, obterRelatorio } from "@/application/relatorios/consultas";
import { listarSessoes } from "@/application/caixa/consultas";
import type { Relatorio } from "@/application/relatorios/tipos";
import { agruparRelatorios, grupoDoTipo } from "@/application/relatorios/grupos";
import type { ChaveDePeriodo } from "@/application/analitico/tipos";
import { Cartao, EmptyState } from "@/ui/patterns";
import { SeletorDePeriodo } from "../_ui/SeletorDePeriodo";
import { CartaoCarregando, TabelaCarregando } from "../_ui/Esqueletos";
import { FaixaRolavel } from "../_ui/FaixaRolavel";
import { ListaDoRelatorio } from "./_ui/ListaDoRelatorio";

export const metadata: Metadata = { title: "Relatórios" };

const CHAVES: ChaveDePeriodo[] = ["hoje", "ontem", "7d", "30d", "mes_atual"];

const FORMATOS: { valor: string; rotulo: string }[] = [
  { valor: "csv", rotulo: "CSV" },
  { valor: "xlsx", rotulo: "Excel" },
  { valor: "pdf", rotulo: "PDF" },
];

/**
 * /admin/relatorios
 *
 * A MESMA TABELA NA TELA E NO ARQUIVO. Tela e exportação consomem a mesma
 * resposta do banco — colunas, linhas, totais e ressalvas —, então a planilha
 * não pode divergir do que a pessoa acabou de ver.
 *
 * AS RESSALVAS VÃO JUNTO. "Venda registrada não é faturamento recebido" está
 * no topo da tela e também dentro do CSV, do Excel e do PDF. Um número
 * exportado sem a ressalva vira, meses depois, uma soma errada que ninguém
 * consegue explicar.
 *
 * A LISTA DE RELATÓRIOS É A DO USUÁRIO. Quem não tem `cash.view` não vê
 * "Sessões de caixa" — e se chamar a rota direto, o banco recusa do mesmo
 * jeito (03 §20, CLAUDE.md §12).
 */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ tipo?: string; periodo?: string }>;
}) {
  const { tipo, periodo } = await searchParams;
  const chave: ChaveDePeriodo = CHAVES.includes(periodo as ChaveDePeriodo)
    ? (periodo as ChaveDePeriodo)
    : "30d";

  /*
   * Com o tipo na URL, o relatório começa junto com o catálogo, em vez de
   * esperar por ele (D-2026-09-29-90). O catálogo continua decidindo: se o
   * tipo não estiver na lista deste usuário, a resposta antecipada é
   * descartada, e o banco a teria recusado de qualquer forma (03 §20). O
   * `.catch` vazio só marca a promessa como tratada até alguém esperá-la.
   */
  const antecipado = tipo ? obterRelatorio(tipo, chave) : null;
  antecipado?.catch(() => {});

  const catalogo = await listarRelatorios();
  // Sem tipo na URL, abre "Vendas por dia": a primeira visão do primeiro
  // assunto, e não o primeiro item do catálogo do banco.
  const escolhido = catalogo.relatorios.some((r) => r.tipo === tipo)
    ? (tipo as string)
    : (agruparRelatorios(catalogo.relatorios)[0]?.visoes[0]?.tipo ?? null);

  const relatorio: Promise<Relatorio | null> =
    escolhido === null
      ? Promise.resolve(null)
      : escolhido === tipo && antecipado
        ? antecipado
        : obterRelatorio(escolhido, chave);

  const grupos = agruparRelatorios(catalogo.relatorios);
  const grupoAtual = grupoDoTipo(grupos, escolhido);

  if (!catalogo.ok || catalogo.relatorios.length === 0) {
    return (
      <div className="flex flex-col gap-5">
        <header>
          <h1 className="m-0 font-display text-[24px] font-bold text-ink">Relatórios</h1>
        </header>
        <EmptyState
          titulo="Nenhum relatório disponível"
          descricao="Você não tem permissão para ver relatórios."
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-end md:justify-between">
        <div>
          <h1 className="m-0 font-display text-[24px] font-bold text-ink">Relatórios</h1>
          <p className="m-0 mt-1 text-[13.5px] text-muted">
            Análises do negócio, indicadores e conferência por período.
          </p>
        </div>
        <Link href="/admin/relatorios/indicadores" prefetch={false} className="inline-flex min-h-touch items-center rounded-11 border border-border-shalon bg-surface px-4 text-[14px] font-semibold text-ink no-underline hover:border-brand-orange">Indicadores e gráficos →</Link>
        <SeletorDePeriodo
          atual={chave}
          base="/admin/relatorios"
          extras={{ tipo: escolhido ?? undefined }}
        />
      </header>

      {/*
       * Primeiro o assunto, depois o jeito de ver (D-2026-12-19-203). Os 10
       * relatórios lado a lado assustavam quem nunca tinha aberto a tela.
       */}
      <Cartao largura="cheio">
        <FaixaRolavel rotulo="Assunto do relatório">
          {grupos.map((g) => {
            const ativo = g.id === grupoAtual?.id;
            return (
              <Link
                key={g.id}
                href={`/admin/relatorios?tipo=${g.visoes[0]!.tipo}&periodo=${chave}`}
                aria-current={ativo ? "true" : undefined}
                className={[
                  "motion-interactive relative inline-flex min-h-touch shrink-0 items-center whitespace-nowrap rounded-11 px-4 text-[14px] font-semibold transition-colors",
                  ativo
                    ? "bg-sel text-sel-fg"
                    : "border-[1.5px] border-border-shalon text-ink hover:border-brand-orange",
                ].join(" ")}
              >
                {g.titulo}
                <IndicadorDeNavegacao forma="traco" tom={ativo ? "texto" : "marca"} />
              </Link>
            );
          })}
        </FaixaRolavel>

        {grupoAtual && grupoAtual.visoes.length > 1 ? (
          <div className="mt-3 flex flex-col gap-2 border-t border-border-shalon pt-3 md:flex-row md:items-center">
            <span className="shrink-0 text-[12.5px] font-semibold text-muted">Ver</span>
            <FaixaRolavel rotulo="Jeito de ver">
              {grupoAtual.visoes.map((v) => {
                const ativo = v.tipo === escolhido;
                return (
                  <Link
                    key={v.tipo}
                    href={`/admin/relatorios?tipo=${v.tipo}&periodo=${chave}`}
                    aria-current={ativo ? "true" : undefined}
                    className={[
                      "motion-interactive relative inline-flex min-h-[38px] shrink-0 items-center whitespace-nowrap rounded-pill px-3.5 text-[13px] font-semibold transition-colors",
                      ativo ? "bg-elev text-ink ring-1 ring-border-shalon" : "text-ink-2 hover:bg-elev",
                    ].join(" ")}
                  >
                    {v.rotulo}
                    <IndicadorDeNavegacao forma="traco" tom="marca" />
                  </Link>
                );
              })}
            </FaixaRolavel>
          </div>
        ) : null}
      </Cartao>

      {/*
       * O relatório chega no próprio bloco. A chave faz a troca de relatório
       * ou de período mostrar o skeleton da tabela na hora, com o cabeçalho e
       * os botões já atualizados, em vez de manter a tabela anterior.
       */}
      <Suspense
        key={`${escolhido ?? "nenhum"}-${chave}`}
        fallback={
          <CartaoCarregando descricao>
            <TabelaCarregando linhas={6} colunas={4} moldura={false} />
          </CartaoCarregando>
        }
      >
        <BlocoDoRelatorio
          relatorio={relatorio}
          chave={chave}
          podeExportar={catalogo.pode_exportar}
        />
      </Suspense>
    </div>
  );
}

/**
 * O relatório de caixa não traz o id da sessão; ele vem de `sessoes_de_caixa`,
 * casando pela hora de abertura (única por sessão). Linha sem par fica sem o
 * botão de detalhe em vez de abrir a sessão errada.
 */
async function idsDasSessoes(relatorio: Relatorio): Promise<(string | null)[]> {
  const porAbertura = new Map<number, string>();
  for (const s of await listarSessoes(200)) porAbertura.set(new Date(s.aberta_em).getTime(), s.sessao_id);
  return relatorio.linhas.map((l) => porAbertura.get(new Date(String(l["aberta_em"])).getTime()) ?? null);
}

async function BlocoDoRelatorio({
  relatorio: consulta,
  chave,
  podeExportar,
}: {
  relatorio: Promise<Relatorio | null>;
  chave: ChaveDePeriodo;
  podeExportar: boolean;
}) {
  const relatorio = await consulta;
  const sessoes = relatorio?.tipo === "caixa" ? await idsDasSessoes(relatorio) : undefined;
    return relatorio ? (
      <Cartao
        titulo={relatorio.titulo}
        descricao={relatorio.periodo.rotulo}
        largura="cheio"
        acao={
          podeExportar ? (
            <span className="grid w-full grid-cols-3 gap-2 sm:flex sm:w-auto">
              {FORMATOS.map((f) => (
                <a
                  key={f.valor}
                  href={`/admin/relatorios/exportar?tipo=${relatorio.tipo}&periodo=${chave}&formato=${f.valor}`}
                  className="motion-interactive inline-flex min-h-touch items-center justify-center rounded-11 border-[1.5px] border-border-shalon px-[13px] text-[13px] font-semibold text-ink transition-colors hover:border-brand-orange"
                >
                  {f.rotulo}
                </a>
              ))}
            </span>
          ) : null
        }
      >
        {/* As ressalvas ficam acima da tabela, e vão junto no arquivo. */}
        {relatorio.ressalvas.length > 0 ? (
          <ul className="m-0 mb-3 flex list-none flex-col gap-1 rounded-12 border border-border-shalon bg-elev p-3">
            {relatorio.ressalvas.map((r) => (
              <li key={r} className="text-[12.5px] text-ink-2">
                {r}
              </li>
            ))}
          </ul>
        ) : null}

        {relatorio.truncado ? (
          <p className="m-0 mb-3 rounded-12 border border-tdb bg-td px-3 py-[10px] text-[12.5px] font-semibold text-tdf">
            Lista limitada às primeiras {relatorio.limite} linhas. A exportação traz mais.
          </p>
        ) : null}

        {relatorio.linhas.length === 0 ? (
          <EmptyState
            titulo="Nada no período"
            descricao="Escolha outro período ou outro relatório."
          />
        ) : (
          <ListaDoRelatorio relatorio={relatorio} sessoes={sessoes} />
        )}

        {!podeExportar ? (
          <p className="mt-3 text-[12px] text-muted">
            Você pode ver este relatório, mas não exportá-lo.
          </p>
        ) : null}
      </Cartao>
    ) : (
      <EmptyState titulo="Escolha um relatório" />
    );
}
