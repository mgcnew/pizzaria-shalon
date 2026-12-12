import { describe, expect, it } from "vitest";
import { agruparRelatorios, grupoDoTipo } from "@/application/relatorios/grupos";

const todos = [
  "vendas_por_dia",
  "vendas_por_produto",
  "vendas_por_categoria",
  "pedidos",
  "formas_de_pagamento",
  "clientes",
  "movimentos_internos",
  "caixa",
  "entregas",
  "remarketing",
].map((tipo) => ({ tipo, titulo: tipo }));

describe("agruparRelatorios", () => {
  it("junta os 10 relatórios em 4 assuntos, sem perder nenhum", () => {
    const grupos = agruparRelatorios(todos);
    expect(grupos.map((g) => g.titulo)).toEqual(["Vendas", "Dinheiro", "Clientes", "Operação"]);
    expect(grupos.flatMap((g) => g.visoes).length).toBe(10);
  });

  it("esconde o que o catálogo da pessoa não traz, e o grupo que fica vazio", () => {
    const grupos = agruparRelatorios(todos.filter((r) => !["formas_de_pagamento", "caixa"].includes(r.tipo)));
    expect(grupos.map((g) => g.id)).toEqual(["vendas", "clientes", "operacao"]);
  });

  it("um tipo novo, ainda sem grupo, aparece sozinho no fim", () => {
    const grupos = agruparRelatorios([...todos, { tipo: "novo", titulo: "Novo relatório" }]);
    expect(grupos.at(-1)).toEqual({
      id: "novo",
      titulo: "Novo relatório",
      visoes: [{ tipo: "novo", rotulo: "Novo relatório" }],
    });
  });

  it("acha o grupo do relatório aberto", () => {
    const grupos = agruparRelatorios(todos);
    expect(grupoDoTipo(grupos, "vendas_por_categoria")?.id).toBe("vendas");
    expect(grupoDoTipo(grupos, "caixa")?.id).toBe("dinheiro");
    expect(grupoDoTipo(grupos, "inexistente")).toBeNull();
  });
});
