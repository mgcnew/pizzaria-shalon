"use server";

import { getSupabaseServerClient } from "@/infrastructure/supabase/server";
import { logger } from "@/lib/logger";
import type { DadosDoConfigurador } from "@/ui/configurador/tipos";
import { casaPeloNome } from "@/domain/catalogo/buscaDeSabor";
import {
  buscar,
  listarCardapio,
  listarCategoriasPublicas,
  listarMaisPedidos,
  listarSaboresDaFogazza,
  listarTamanhosDeVarios,
  montarDadosDaFogazza,
  montarDadosDoConfigurador,
  obterCardDeFogazza,
  obterProdutoPublico,
  type CardDeFogazza,
  type DadosDaFogazza,
} from "./consultas";
import type {
  ConfiguracaoItem,
  ItemMontado,
  ProdutoPublico,
  ResultadoBusca,
  Revalidacao,
  TamanhoPublico,
} from "./tipos";

/**
 * Operações comerciais da experiência pública.
 *
 * São Server Actions porque o PREÇO É DO SERVIDOR (CLAUDE.md §16). O
 * configurador de pizza chama `montarItem` a cada escolha e exibe o que
 * voltar; ele não soma nada sozinho. A mesma função decide se a configuração
 * é válida, então a prévia e o item que entra no carrinho nunca divergem.
 *
 * Nada aqui cria pedido, cliente ou pagamento — isso é Fase 5.
 */

/**
 * Valida e precifica uma configuração.
 *
 * Recebe IDs e escolhas. Não existe parâmetro de preço, de propósito: não há
 * como o navegador sugerir quanto custa.
 */
export async function montarItem(config: ConfiguracaoItem): Promise<ItemMontado> {
  const supabase = await getSupabaseServerClient();

  const { data, error } = await supabase.rpc("montar_item", {
    p_item: {
      produto_id: config.produto_id,
      variacao_id: config.variacao_id ?? null,
      sabores: config.sabores ?? [],
      borda_id: config.borda_id ?? null,
      adicionais: config.adicionais ?? [],
      observacao: config.observacao ?? "",
      quantidade: config.quantidade ?? 1,
    },
  });

  if (error) {
    logger.error("publico:montarItem", { code: (error as { code?: string }).code });
    return { ok: false, erro: "Não foi possível montar este item agora. Tente de novo." };
  }
  return data as ItemMontado;
}

/**
 * Revalida o carrinho inteiro contra o estado atual do catálogo.
 *
 * 79.9: "Mudanças de preço enquanto o carrinho está aberto nunca são
 * silenciosas." Quando há diferença comercial, a resposta vem com
 * `exige_reconfirmacao` e a tela mostra anterior → atual.
 *
 * Esta é a fronteira que a Fase 5 vai usar: pedido só nasce de carrinho
 * revalidado imediatamente antes.
 */
export async function revalidarCarrinho(itens: unknown[]): Promise<Revalidacao> {
  const supabase = await getSupabaseServerClient();

  const { data, error } = await supabase.rpc("revalidar_carrinho", { p_itens: itens });

  if (error) {
    logger.error("publico:revalidarCarrinho", { code: (error as { code?: string }).code });
    return { ok: false, erro: "Não foi possível revalidar o carrinho agora." };
  }
  return data as Revalidacao;
}

/**
 * Carrega tudo que o configurador precisa, sob demanda.
 *
 * A página pública monta isso durante a renderização; o balcão precisa
 * buscar quando o atendente escolhe o produto. A FUNÇÃO é a mesma
 * (`montarDadosDoConfigurador`), então as duas telas enxergam exatamente os
 * mesmos tamanhos, sabores, bordas e adicionais.
 *
 * Usa apenas projeções públicas, concedidas a `anon` e a `authenticated`:
 * não há caminho privilegiado de catálogo para o administrativo.
 */
export async function carregarConfigurador(
  slug: unknown,
): Promise<DadosDoConfigurador | null> {
  if (typeof slug !== "string" || slug.length === 0 || slug.length > 160) return null;
  try {
    return await montarDadosDoConfigurador(slug);
  } catch (erro) {
    logger.error("publico:carregarConfigurador", {
      code: (erro as { code?: string })?.code,
    });
    return null;
  }
}

/**
 * O card de fogazza aberto no balcão: a lista de sabores (RN-FOG-003).
 * `null` quando o produto não é card — aí o balcão abre o configurador.
 */
export async function carregarSaboresDaFogazza(slug: unknown): Promise<CardDeFogazza | null> {
  if (typeof slug !== "string" || slug.length === 0 || slug.length > 160) return null;
  try {
    return await obterCardDeFogazza(slug);
  } catch (erro) {
    logger.error("publico:carregarSaboresDaFogazza", {
      code: (erro as { code?: string })?.code,
    });
    return null;
  }
}

/**
 * O configurador da fogazza de um sabor, sob demanda. A MESMA função da
 * página pública (`montarDadosDaFogazza`): o balcão vê o mesmo preço, os
 * mesmos adicionais e a mesma disponibilidade que o cliente.
 */
export async function carregarConfiguradorDaFogazza(
  cardSlug: unknown,
  saborSlug: unknown,
): Promise<DadosDaFogazza | null> {
  const valido = (v: unknown): v is string =>
    typeof v === "string" && v.length > 0 && v.length <= 160;
  if (!valido(cardSlug) || !valido(saborSlug)) return null;
  try {
    return await montarDadosDaFogazza(cardSlug, saborSlug);
  } catch (erro) {
    logger.error("publico:carregarConfiguradorDaFogazza", {
      code: (erro as { code?: string })?.code,
    });
    return null;
  }
}

/**
 * Busca do catálogo, usada pelo balcão para achar o produto (RN-BUSCA).
 *
 * Diferente do cardápio público, aqui o termo casa com o NOME (e a
 * categoria), não com os ingredientes da descrição: "calabresa" traz a pizza
 * Calabresa, não toda pizza que leva calabresa. O card de fogazza fica quando
 * algum SABOR dele tem o nome buscado — é por ele que se chega à fogazza de
 * calabresa.
 */
export async function buscarProdutos(termo: unknown): Promise<ResultadoBusca[]> {
  if (typeof termo !== "string" || termo.trim().length < 2) return [];
  try {
    const busca = termo.trim();
    const encontrados = await buscar(busca);

    const resultado: ResultadoBusca[] = [];
    for (const p of encontrados) {
      if (casaPeloNome(busca, [p.nome, p.categoria_nome])) {
        resultado.push(p);
      } else if (p.tipo === "fogazza") {
        const sabores = await listarSaboresDaFogazza(p.id);
        if (sabores.some((s) => casaPeloNome(busca, [s.nome]))) resultado.push(p);
      }
    }
    return resultado;
  } catch (erro) {
    logger.error("publico:buscarProdutos", { code: (erro as { code?: string })?.code });
    return [];
  }
}

/** O produto do cardápio no formato da busca, que é o que o balcão abre. */
function comoResultadoDeBusca(p: ProdutoPublico): ResultadoBusca {
  return {
    id: p.id,
    nome: p.nome,
    slug: p.slug,
    tipo: p.tipo,
    descricao: p.descricao,
    categoria_nome: p.categoria_nome,
    categoria_slug: p.categoria_slug,
    preco_de: p.preco_de,
    preco: p.preco,
    em_promocao: p.em_promocao,
    disponivel: p.disponivel,
    imagem_path: p.imagem_path,
  };
}

export type AtalhosDoCatalogo = {
  /** Os mais pedidos dos últimos 30 dias (os mesmos do cardápio público). */
  maisPedidos: ResultadoBusca[];
  /** As categorias abertas, na ordem do cardápio. */
  categorias: { slug: string; nome: string; produtos: number }[];
};

/**
 * Atalhos do balcão para escolher um item sem digitar: os mais pedidos e as
 * categorias.
 *
 * É a MESMA leitura do cardápio público (`listarMaisPedidos`,
 * `listarCategoriasPublicas`): quem monta o pedido vê o mesmo que o cliente
 * vê, com o mesmo preço e a mesma disponibilidade. Nada aqui decide preço; o
 * item continua sendo montado e precificado pelo configurador.
 */
export async function carregarAtalhosDoCatalogo(): Promise<AtalhosDoCatalogo> {
  try {
    const [mais, categorias] = await Promise.all([listarMaisPedidos(8), listarCategoriasPublicas()]);
    return {
      maisPedidos: mais.map(comoResultadoDeBusca),
      categorias: categorias
        .filter((c) => !c.pausada && c.produtos > 0)
        .sort((a, b) => a.ordem - b.ordem)
        .map((c) => ({ slug: c.slug, nome: c.nome, produtos: c.produtos })),
    };
  } catch (erro) {
    logger.error("publico:carregarAtalhosDoCatalogo", { code: (erro as { code?: string })?.code });
    return { maisPedidos: [], categorias: [] };
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Os tamanhos das pizzas de uma lista, para os botões Broto · Tradicional ·
 * Meio a meio · Especial na linha do produto (D-2026-12-19-209). Só leitura
 * pública: é o que o cardápio mostra a qualquer um. O preço do item continua
 * saindo de `montar_item` quando ele é montado.
 */
export async function carregarTamanhosDosProdutos(
  ids: unknown,
): Promise<Record<string, TamanhoPublico[]>> {
  if (!Array.isArray(ids)) return {};
  const validos = [...new Set(ids.filter((id): id is string => typeof id === "string" && UUID.test(id)))].slice(0, 80);
  if (validos.length === 0) return {};
  try {
    return await listarTamanhosDeVarios(validos);
  } catch (erro) {
    logger.error("publico:carregarTamanhosDosProdutos", { code: (erro as { code?: string })?.code });
    return {};
  }
}

/** Os produtos de uma categoria, na ordem do cardápio. */
export async function listarProdutosDaCategoria(slug: unknown): Promise<ResultadoBusca[]> {
  if (typeof slug !== "string" || slug.trim() === "" || slug.length > 120) return [];
  try {
    const produtos = await listarCardapio(slug);
    return produtos.sort((a, b) => a.ordem - b.ordem).map(comoResultadoDeBusca);
  } catch (erro) {
    logger.error("publico:listarProdutosDaCategoria", { code: (erro as { code?: string })?.code });
    return [];
  }
}

/** Lista curta do balcão: filtra no banco antes de transferir os produtos. */
export async function buscarProdutosDaCategoria(slug: unknown, termo: unknown): Promise<ResultadoBusca[]> {
  if (typeof slug !== "string" || !slug.trim() || slug.length > 120 || typeof termo !== "string" || termo.length > 160) return [];
  try {
    const supabase = await getSupabaseServerClient();
    const busca = termo.trim();
    if (busca.length >= 2) {
      const { data, error } = await supabase.rpc("buscar_catalogo", { p_termo: busca })
        .eq("categoria_slug", slug).limit(12);
      if (error) throw error;
      return (data ?? []) as ResultadoBusca[];
    }
    const { data, error } = await supabase.rpc("cardapio_publico", { p_categoria_slug: slug })
      .order("ordem").limit(12);
    if (error) throw error;
    return ((data ?? []) as ProdutoPublico[]).map(comoResultadoDeBusca);
  } catch (erro) {
    logger.error("publico:buscarProdutosDaCategoria", { code: (erro as { code?: string })?.code });
    throw new Error("Não foi possível carregar os produtos. Tente novamente.");
  }
}

/**
 * Resposta do "+" de um toque do card (D-2026-09-28-85).
 *
 * `configurar` não é erro: significa que este produto tem escolhas a fazer
 * (tamanho, sabor, borda, adicional) ou é pizza/combo, e o cliente precisa da
 * página do produto.
 */
export type AdicaoRapida =
  | { tipo: "pronto"; slug: string; produtoId: string; item: Extract<ItemMontado, { ok: true }> }
  | { tipo: "configurar"; slug: string }
  | { tipo: "erro"; erro: string };

/**
 * Precifica um produto SEM ESCOLHAS para entrar direto no carrinho.
 *
 * O card só oferece o toque único quando a listagem diz que o produto não tem
 * tamanhos, mas quem decide é esta função, com o produto relido do banco agora:
 * se ele passou a ter tamanhos, ou é pizza ou combo, a resposta manda
 * configurar. O preço vem da MESMA `montar_item` do configurador — o toque
 * único é um atalho de tela, não um segundo caminho de preço (CLAUDE.md §16).
 */
export async function adicionarRapido(slug: unknown): Promise<AdicaoRapida> {
  if (typeof slug !== "string" || slug.length === 0 || slug.length > 160) {
    return { tipo: "erro", erro: "Produto inválido." };
  }

  try {
    const produto = await obterProdutoPublico(slug);
    if (produto === null || !produto.disponivel) {
      return { tipo: "erro", erro: "Este item não está disponível agora." };
    }
    if (produto.tem_tamanhos || produto.tipo === "pizza" || produto.tipo === "combo") {
      return { tipo: "configurar", slug };
    }

    const montado = await montarItem({
      produto_id: produto.id,
      variacao_id: null,
      sabores: [],
      quantidade: 1,
    });
    if (!montado.ok) return { tipo: "erro", erro: montado.erro };

    return { tipo: "pronto", slug, produtoId: produto.id, item: montado };
  } catch (erro) {
    logger.error("publico:adicionarRapido", { code: (erro as { code?: string })?.code });
    return { tipo: "erro", erro: "Não foi possível adicionar agora. Tente de novo." };
  }
}
