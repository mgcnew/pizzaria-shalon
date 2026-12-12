import type { RelatorioDisponivel } from "./tipos";

/**
 * Os 10 relatórios em 4 assuntos (D-2026-12-19-203).
 *
 * Lado a lado, os 10 botões assustavam quem abria a tela pela primeira vez, e
 * "Vendas por dia", "por produto" e "por categoria" pareciam três coisas
 * diferentes quando são a mesma venda vista de três jeitos. Agora a pessoa
 * escolhe o assunto e, dentro dele, o jeito de ver.
 *
 * Só agrupa: cada visão continua sendo o mesmo relatório do banco, com o
 * mesmo `tipo` na URL, na exportação e na permissão. O catálogo de quem está
 * logado continua decidindo o que existe — grupo sem nenhuma visão liberada
 * some, e um tipo novo que ainda não esteja aqui aparece sozinho no fim, em
 * vez de sumir da tela.
 */

export type VisaoDoRelatorio = { tipo: string; rotulo: string };
export type GrupoDeRelatorios = { id: string; titulo: string; visoes: VisaoDoRelatorio[] };

const GRUPOS: readonly { id: string; titulo: string; visoes: readonly VisaoDoRelatorio[] }[] = [
  {
    id: "vendas",
    titulo: "Vendas",
    visoes: [
      { tipo: "vendas_por_dia", rotulo: "Por dia" },
      { tipo: "vendas_por_produto", rotulo: "Por produto" },
      { tipo: "vendas_por_categoria", rotulo: "Por categoria" },
      { tipo: "pedidos", rotulo: "Pedido a pedido" },
    ],
  },
  {
    id: "dinheiro",
    titulo: "Dinheiro",
    visoes: [
      { tipo: "formas_de_pagamento", rotulo: "Por forma de pagamento" },
      { tipo: "caixa", rotulo: "Sessões de caixa" },
    ],
  },
  {
    id: "clientes",
    titulo: "Clientes",
    visoes: [
      { tipo: "clientes", rotulo: "Clientes" },
      { tipo: "remarketing", rotulo: "Contatos para chamar de volta" },
    ],
  },
  {
    id: "operacao",
    titulo: "Operação",
    visoes: [
      { tipo: "entregas", rotulo: "Entregas por motoboy" },
      { tipo: "movimentos_internos", rotulo: "Cortesias, consumo e perdas" },
    ],
  },
];

export function agruparRelatorios(
  disponiveis: readonly RelatorioDisponivel[],
): GrupoDeRelatorios[] {
  const liberados = new Set(disponiveis.map((r) => r.tipo));
  const conhecidos = new Set(GRUPOS.flatMap((g) => g.visoes.map((v) => v.tipo)));

  const grupos: GrupoDeRelatorios[] = GRUPOS.map((g) => ({
    id: g.id,
    titulo: g.titulo,
    visoes: g.visoes.filter((v) => liberados.has(v.tipo)),
  })).filter((g) => g.visoes.length > 0);

  for (const r of disponiveis) {
    if (!conhecidos.has(r.tipo)) {
      grupos.push({ id: r.tipo, titulo: r.titulo, visoes: [{ tipo: r.tipo, rotulo: r.titulo }] });
    }
  }
  return grupos;
}

/** O grupo do relatório aberto; nulo quando o tipo não está em nenhum. */
export function grupoDoTipo(
  grupos: readonly GrupoDeRelatorios[],
  tipo: string | null,
): GrupoDeRelatorios | null {
  return grupos.find((g) => g.visoes.some((v) => v.tipo === tipo)) ?? null;
}
