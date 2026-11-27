"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSupabaseServerClient } from "@/infrastructure/supabase/server";
import { logger } from "@/lib/logger";
import { gerarSlug } from "@/domain/catalogo/slug";
import { lerValorBR, lerValorOpcionalBR } from "@/domain/catalogo/dinheiro";
import type { EstadoFormulario } from "./tipos";

/**
 * Escrita do catálogo.
 *
 * TRÊS COISAS QUE ESTE ARQUIVO **NÃO** FAZ:
 *  1. não decide autorização — quem decide é o RLS, via `catalog.manage`.
 *     Sem a permissão, o INSERT é recusado e o UPDATE afeta zero linha,
 *     mesmo que alguém chame a action direto;
 *  2. não calcula preço de venda — o cadastro grava o preço digitado; o
 *     preço cobrado é calculado pelo banco (CLAUDE.md §16);
 *  3. não valida invariante que o banco já garante — a constraint é a
 *     autoridade. A validação aqui existe para dar mensagem boa, não para
 *     ser a única barreira.
 */

const ROTA = "/admin/produtos";

function ok(mensagem: string): EstadoFormulario {
  revalidatePath(ROTA);
  revalidatePath("/admin/configuracoes");
  return { ok: mensagem };
}

/**
 * Traduz o erro do Postgres para algo útil, sem vazar estrutura interna
 * (CLAUDE.md §37).
 */
function falha(contexto: string, erro: unknown): EstadoFormulario {
  const e = erro as { code?: string; message?: string; constraint?: string };
  logger.error(`catalogo:${contexto}`, { code: e?.code, constraint: e?.constraint });

  const porConstraint: Record<string, string> = {
    promotions_sem_sobreposicao_variacao:
      "Já existe uma promoção ativa nesse período para o mesmo item (RN-PROMO-004).",
    promotions_sem_sobreposicao_produto:
      "Já existe uma promoção ativa nesse período para o mesmo item (RN-PROMO-004).",
    delivery_fee_bands_sem_sobreposicao:
      "Essa faixa se sobrepõe a outra faixa ativa. Ajuste os limites.",
    products_slug_key: "Já existe um produto com esse endereço (slug).",
    categories_slug_key: "Já existe uma categoria com esse endereço (slug).",
    pizza_sizes_name_key: "Já existe um tamanho com esse nome.",
    crusts_name_key: "Já existe uma borda com esse nome.",
    addons_name_key: "Já existe um adicional com esse nome.",
    product_variants_unica: "Esse produto já tem preço cadastrado nesse tamanho.",
    pizza_sizes_fogazza_um_sabor: "Tamanho de fogazza aceita 1 sabor só.",
    products_escolha_de_sabor:
      "Escolha a categoria dos sabores e o tamanho de fogazza juntos, num produto do tipo Fogazza.",
  };

  const conhecido = e?.constraint ? porConstraint[e.constraint] : undefined;
  if (conhecido) return { erro: conhecido };

  switch (e?.code) {
    case "42501":
      return { erro: "Você não tem permissão para alterar o catálogo." };
    case "23503":
      return {
        erro:
          "Este registro está em uso e não pode ser removido. Inative-o para preservar o histórico.",
      };
    case "23505":
      return { erro: "Já existe um registro com esses dados." };
    case "23514":
      // Mensagens de trigger (RN-COMBO-003, RN-PROMO-003) são escritas para
      // serem lidas por pessoas; passam adiante.
      return { erro: e.message ?? "Dados inválidos para esta operação." };
    default:
      return { erro: "Não foi possível salvar. Verifique os dados e tente novamente." };
  }
}

/** UPDATE sem permissão não dá erro: afeta zero linha. Isso precisa virar erro. */
function conferirLinhas(n: number | null): EstadoFormulario | null {
  if (n === 0) {
    return {
      erro: "Nada foi alterado. Verifique se você tem permissão para gerenciar o catálogo.",
    };
  }
  return null;
}

const texto = z.string().trim().min(1, "Campo obrigatório");

// ---------------------------------------------------------------- categorias
export async function salvarCategoria(
  _estado: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
  const id = String(form.get("id") ?? "");
  const nome = texto.safeParse(form.get("nome"));
  if (!nome.success) return { erro: "Informe o nome da categoria." };

  const descricao = String(form.get("descricao") ?? "").trim() || null;
  const ordem = Number(form.get("ordem") ?? 0);

  const supabase = await getSupabaseServerClient();
  try {
    if (id) {
      const { error, count } = await supabase
        .from("categories")
        .update({ name: nome.data, description: descricao, sort_order: ordem }, { count: "exact" })
        .eq("id", id);
      if (error) throw error;
      const semLinha = conferirLinhas(count);
      if (semLinha) return semLinha;
      return ok("Categoria atualizada.");
    }

    const { error } = await supabase.from("categories").insert({
      name: nome.data,
      slug: gerarSlug(nome.data),
      description: descricao,
      sort_order: ordem,
    });
    if (error) throw error;
    return ok("Categoria criada.");
  } catch (erro) {
    return falha("salvarCategoria", erro);
  }
}

/**
 * RN-DISP-004: pausar a categoria é operação, não cadastro. Os produtos dela
 * ficam indisponíveis sem que nenhum deles seja alterado — ao despausar,
 * cada um volta ao próprio estado.
 */
export async function alternarPausaCategoria(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  const pausar = String(form.get("pausar")) === "true";
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase
    .from("categories")
    .update({
      is_temporarily_available: !pausar,
      temporary_unavailable_note: pausar ? String(form.get("motivo") ?? "") || null : null,
    })
    .eq("id", id);
  if (error) logger.error("catalogo:alternarPausaCategoria", { code: (error as { code?: string }).code });
  revalidatePath(ROTA);
}

export async function alternarAtivoCategoria(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  const ativar = String(form.get("ativar")) === "true";
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.from("categories").update({ is_active: ativar }).eq("id", id);
  if (error) logger.error("catalogo:alternarAtivoCategoria", { code: (error as { code?: string }).code });
  revalidatePath(ROTA);
}

// ------------------------------------------------------------------ tamanhos
export async function salvarTamanho(
  _estado: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
  const id = String(form.get("id") ?? "");
  const nome = texto.safeParse(form.get("nome"));
  if (!nome.success) return { erro: "Informe o nome do tamanho." };

  const fatias = Number(form.get("fatias"));
  const maxSabores = Number(form.get("max_sabores"));
  if (!Number.isInteger(fatias) || fatias <= 0) {
    return { erro: "Informe quantas fatias o tamanho tem." };
  }
  // RN-PIZZA-004: é o tamanho que decide se existe meio a meio.
  if (!Number.isInteger(maxSabores) || maxSabores < 1) {
    return { erro: "O máximo de sabores precisa ser 1 ou mais." };
  }

  // RN-FOG-002: o tamanho de fogazza vende um sabor só. A regra é do banco;
  // aqui ela só evita a Owner digitar um número que seria recusado.
  const vendidoComo = form.get("vendido_como") === "fogazza" ? "fogazza" : "pizza";

  // D-2026-11-06-184: mínimo de sabores e "Meio a meio" como opção própria.
  // O banco confere de novo (constraints de `pizza_sizes`).
  const maximo = vendidoComo === "fogazza" ? 1 : maxSabores;
  const minSabores = Number(form.get("min_sabores") ?? 1) || 1;
  if (!Number.isInteger(minSabores) || minSabores < 1 || minSabores > maximo) {
    return { erro: "O mínimo de sabores precisa ficar entre 1 e o máximo." };
  }
  const meioSeparado = form.get("meio_separado") === "on";
  if (meioSeparado && (maximo !== 2 || minSabores !== 1)) {
    return { erro: "A opção \"Meio a meio\" separada só vale para tamanho de até 2 sabores e mínimo 1." };
  }

  const ordem = Number(form.get("ordem") ?? 0);
  const supabase = await getSupabaseServerClient();
  try {
    const dados = {
      name: nome.data,
      slice_count: fatias,
      max_flavors: maximo,
      min_flavors: minSabores,
      half_as_own_option: meioSeparado,
      sort_order: ordem,
      sold_as: vendidoComo,
    };
    if (id) {
      const { error, count } = await supabase
        .from("pizza_sizes")
        .update(dados, { count: "exact" })
        .eq("id", id);
      if (error) throw error;
      const semLinha = conferirLinhas(count);
      if (semLinha) return semLinha;
      revalidatePath(ROTA);
      return ok("Tamanho atualizado.");
    }
    const { error } = await supabase.from("pizza_sizes").insert(dados);
    if (error) throw error;
    return ok("Tamanho criado.");
  } catch (erro) {
    return falha("salvarTamanho", erro);
  }
}

export async function alternarAtivoTamanho(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  const ativar = String(form.get("ativar")) === "true";
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.from("pizza_sizes").update({ is_active: ativar }).eq("id", id);
  if (error) logger.error("catalogo:alternarAtivoTamanho", { code: (error as { code?: string }).code });
  revalidatePath(ROTA);
}

/**
 * RN-FOG-005: copia os preços de adicionais de um tamanho para outro, de uma
 * vez — "os adicionais da fogazza custam o mesmo da Tradicional". Quem decide
 * a permissão e grava a auditoria é a função do banco.
 */
export async function copiarPrecosDeAdicionais(
  _estado: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
  const de = String(form.get("de") ?? "");
  const para = String(form.get("para") ?? "");
  if (!de || !para) return { erro: "Escolha de qual tamanho copiar e para qual." };
  if (de === para) return { erro: "Escolha dois tamanhos diferentes." };

  const supabase = await getSupabaseServerClient();
  try {
    const { data, error } = await supabase.rpc("copiar_precos_adicionais", {
      p_de: de,
      p_para: para,
    });
    if (error) throw error;
    const copiados = Number((data as { copiados?: number } | null)?.copiados ?? 0);
    return ok(
      copiados === 0
        ? "O tamanho de origem não tem preço de adicional para copiar."
        : `${copiados} ${copiados === 1 ? "preço copiado" : "preços copiados"}.`,
    );
  } catch (erro) {
    return falha("copiarPrecosDeAdicionais", erro);
  }
}

// ------------------------------------------------------------------ produtos
const TIPOS = ["pizza", "fogazza", "drink", "combo", "other"] as const;

/**
 * Monta o card de fogazza (RN-FOG-003, D-2026-09-30-102): a categoria de
 * onde vêm os sabores e, na mesma operação, quais sabores entram e por
 * quanto. O banco garante o tamanho de fogazza (cria "Fogazza" se não houver)
 * e grava o preço no próprio sabor — `montar_fogazza`, atômica e auditada.
 *
 * A lista de sabores do formulário é a da categoria que estava salva quando
 * a tela abriu (`categoria_da_lista`). Se a pessoa trocou a categoria, a
 * lista é de outra categoria e não vale: salva-se só a troca, e a tela volta
 * com os sabores da categoria nova.
 */
export async function montarFogazza(
  _estado: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
  const produtoId = String(form.get("produto_id") ?? "");
  const categoria = String(form.get("categoria_sabores_id") ?? "");
  const categoriaDaLista = String(form.get("categoria_da_lista") ?? "");
  if (!produtoId) return { erro: "Produto não informado." };

  const sabores: {
    produto_id: string;
    preco: number | null;
    preco_fim_de_semana?: number | null;
  }[] = [];
  if (categoria && categoria === categoriaDaLista) {
    for (const id of form.getAll("sabor").map(String)) {
      const nome = String(form.get(`nome_${id}`) ?? "sabor");
      if (form.get(`entra_${id}`) !== "on") {
        sabores.push({ produto_id: id, preco: null });
        continue;
      }
      const preco = lerValorOpcionalBR(String(form.get(`preco_${id}`) ?? ""));
      if (!preco) return { erro: `Informe o preço de fogazza de ${nome}.` };
      if (!preco.ok) return { erro: `${nome}: ${preco.erro}` };
      if (preco.valor <= 0) return { erro: `O preço de ${nome} precisa ser maior que zero.` };
      // Fim de semana (D-2026-10-14-119): opcional; em branco = mesmo preço todo dia.
      const fds = lerValorOpcionalBR(String(form.get(`preco_fds_${id}`) ?? ""));
      if (fds && !fds.ok) return { erro: `${nome}, fim de semana: ${fds.erro}` };
      if (fds && fds.valor <= 0) {
        return { erro: `O preço de fim de semana de ${nome} precisa ser maior que zero, ou fique em branco.` };
      }
      sabores.push({ produto_id: id, preco: preco.valor, preco_fim_de_semana: fds ? fds.valor : null });
    }
  }

  const supabase = await getSupabaseServerClient();
  try {
    const { data, error } = await supabase.rpc("montar_fogazza", {
      p_card_id: produtoId,
      p_categoria_id: categoria || null,
      p_sabores: sabores,
    });
    if (error) throw error;
    revalidatePath(ROTA, "layout");

    const r = data as { fogazza_comum?: boolean; tamanho_criado?: boolean; entram?: number };
    if (r?.fogazza_comum) return ok("Voltou a ser fogazza comum, com preço próprio.");
    if (categoria !== categoriaDaLista) {
      return ok("Categoria salva. Agora marque os sabores que entram e o preço de cada um.");
    }
    const entram = Number(r?.entram ?? 0);
    return ok(
      `${entram} ${entram === 1 ? "sabor à venda" : "sabores à venda"} como fogazza.` +
        (r?.tamanho_criado ? " O tamanho “Fogazza” foi criado." : ""),
    );
  } catch (erro) {
    return falha("montarFogazza", erro);
  }
}

export async function salvarProduto(
  _estado: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
  const id = String(form.get("id") ?? "");
  const nome = texto.safeParse(form.get("nome"));
  if (!nome.success) return { erro: "Informe o nome do produto." };

  const tipo = String(form.get("tipo") ?? "");
  if (!(TIPOS as readonly string[]).includes(tipo)) {
    return { erro: "Escolha o tipo do produto." };
  }
  const categoriaId = String(form.get("categoria_id") ?? "");
  if (!categoriaId) return { erro: "Escolha a categoria." };

  const precoTexto = String(form.get("preco") ?? "");
  const preco = lerValorOpcionalBR(precoTexto);
  if (preco && !preco.ok) return { erro: preco.erro };

  // RN-COMBO-006: o combo tem preço próprio. Sem ele, o banco recusaria; a
  // mensagem aqui evita que a Owner descubra isso por erro genérico.
  if (tipo === "combo" && !preco) {
    return { erro: "Combo precisa de preço próprio — ele não é a soma dos componentes." };
  }

  const limite = String(form.get("limite_por_pedido") ?? "").trim();
  const limiteAdicionais = String(form.get("limite_adicionais") ?? "").trim();

  const dados = {
    category_id: categoriaId,
    product_type: tipo,
    name: nome.data,
    short_description: String(form.get("descricao") ?? "").trim() || null,
    base_price: preco && preco.ok ? preco.valor : null,
    is_featured: form.get("destaque") === "on",
    // O campo é enviado SEMPRE pelo formulário (rádio Sim/Não), e não como
    // checkbox ausente: com checkbox, "não marcado" e "campo não enviado"
    // chegariam iguais aqui, e um produto novo nasceria sem produção por
    // omissão — o contrário do default conservador do banco.
    requires_production: form.get("exige_producao") !== "nao",
    max_quantity_per_order: limite ? Number(limite) : null,
    max_addons: limiteAdicionais ? Number(limiteAdicionais) : null,
    // Só muda quando o formulário envia a escolha (edição); produto novo e
    // outros formulários mantêm o que está gravado.
    ...(form.has("adicionais_inclusos")
      ? { addons_included: form.get("adicionais_inclusos") === "sim" }
      : {}),
    sort_order: Number(form.get("ordem") ?? 0),
    // A imagem só muda quando o formulário a envia. O formulário de edição
    // não tem o campo (a foto se troca na aba Imagem), e regravar sempre
    // apagava a foto a cada mudança de preço (17/10/2026).
    ...(form.has("imagem_id")
      ? { image_asset_id: String(form.get("imagem_id") ?? "") || null }
      : {}),
  };

  const supabase = await getSupabaseServerClient();
  try {
    if (id) {
      const { error, count } = await supabase
        .from("products")
        .update(dados, { count: "exact" })
        .eq("id", id);
      if (error) throw error;
      const semLinha = conferirLinhas(count);
      if (semLinha) return semLinha;
      revalidatePath(`${ROTA}/${id}`);
      return ok("Produto atualizado.");
    }

    const { data, error } = await supabase
      .from("products")
      .insert({ ...dados, slug: gerarSlug(nome.data) })
      .select("id")
      .single();
    if (error) throw error;
    revalidatePath(`${ROTA}/${(data as { id: string }).id}`);
    return ok("Produto criado.");
  } catch (erro) {
    return falha("salvarProduto", erro);
  }
}

/** RN-DISP-002: indisponível hoje ≠ inativo. São dois botões porque são dois estados. */
export async function alternarDisponibilidadeProduto(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  const disponivel = String(form.get("disponivel")) === "true";
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase
    .from("products")
    .update({
      is_temporarily_available: disponivel,
      temporary_unavailable_note: disponivel ? null : String(form.get("motivo") ?? "") || null,
    })
    .eq("id", id);
  if (error) logger.error("catalogo:alternarDisponibilidadeProduto", { code: (error as { code?: string }).code });
  revalidatePath(ROTA);
  revalidatePath(`${ROTA}/${id}`);
}

export async function alternarAtivoProduto(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  const ativar = String(form.get("ativar")) === "true";
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.from("products").update({ is_active: ativar }).eq("id", id);
  if (error) logger.error("catalogo:alternarAtivoProduto", { code: (error as { code?: string }).code });
  revalidatePath(ROTA);
  revalidatePath(`${ROTA}/${id}`);
}

/** RN-DEST-001: destaque manual, independente do ranking de vendas. */
export async function alternarDestaque(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  const destacar = String(form.get("destacar")) === "true";
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.from("products").update({ is_featured: destacar }).eq("id", id);
  if (error) logger.error("catalogo:alternarDestaque", { code: (error as { code?: string }).code });
  revalidatePath(ROTA);
  revalidatePath(`${ROTA}/${id}`);
}

// ----------------------------------------------------------------- variações
/** RN-PIZZA-003: cada pizza escolhe quais tamanhos oferece e o preço de cada um. */
export async function salvarVariacao(
  _estado: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
  const produtoId = String(form.get("produto_id") ?? "");
  const tamanhoId = String(form.get("tamanho_id") ?? "");
  if (!produtoId || !tamanhoId) return { erro: "Escolha o tamanho." };

  const preco = lerValorBR(String(form.get("preco") ?? ""));
  if (!preco.ok) return { erro: preco.erro };

  const supabase = await getSupabaseServerClient();
  try {
    const { error } = await supabase
      .from("product_variants")
      .upsert(
        { product_id: produtoId, size_id: tamanhoId, price: preco.valor },
        { onConflict: "product_id,size_id" },
      );
    if (error) throw error;
    revalidatePath(`${ROTA}/${produtoId}`);
    return ok("Tamanho salvo.");
  } catch (erro) {
    return falha("salvarVariacao", erro);
  }
}

/**
 * Usa como foto do produto uma imagem que já está na biblioteca (17/10/2026).
 * Serve para recolocar a foto que a edição apagava sem reenviar o arquivo.
 */
export async function escolherImagemDoProduto(
  _estado: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
  const produtoId = String(form.get("produto_id") ?? "");
  const imagemId = String(form.get("imagem_id") ?? "");
  if (!produtoId || !imagemId) return { erro: "Escolha a imagem." };
  const supabase = await getSupabaseServerClient();
  try {
    const { error, count } = await supabase
      .from("products")
      .update({ image_asset_id: imagemId }, { count: "exact" })
      .eq("id", produtoId);
    if (error) throw error;
    const semLinha = conferirLinhas(count);
    if (semLinha) return semLinha;
    revalidatePath(ROTA);
    revalidatePath(`${ROTA}/${produtoId}`);
    return ok("Foto do produto atualizada.");
  } catch (erro) {
    return falha("escolherImagemDoProduto", erro);
  }
}

export async function alternarDisponibilidadeVariacao(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  const produtoId = String(form.get("produto_id") ?? "");
  const disponivel = String(form.get("disponivel")) === "true";
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase
    .from("product_variants")
    .update({ is_temporarily_available: disponivel })
    .eq("id", id);
  if (error) logger.error("catalogo:alternarDisponibilidadeVariacao", { code: (error as { code?: string }).code });
  revalidatePath(`${ROTA}/${produtoId}`);
  revalidatePath(ROTA);
}

export async function removerVariacao(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  const produtoId = String(form.get("produto_id") ?? "");
  const supabase = await getSupabaseServerClient();
  // Se a variação já foi usada em pedido, a FK RESTRICT recusa — e está certo:
  // histórico não se apaga (§29). A tela orienta a inativar.
  const { error } = await supabase.from("product_variants").delete().eq("id", id);
  if (error) logger.error("catalogo:removerVariacao", { code: (error as { code?: string }).code });
  revalidatePath(`${ROTA}/${produtoId}`);
}

// -------------------------------------------------------- bordas e adicionais
export async function salvarBorda(
  _estado: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
  return salvarEntidadeSimples("crusts", "Borda", form);
}

export async function salvarAdicional(
  _estado: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
  return salvarEntidadeSimples("addons", "Adicional", form);
}

async function salvarEntidadeSimples(
  tabela: "crusts" | "addons",
  rotulo: string,
  form: FormData,
): Promise<EstadoFormulario> {
  const id = String(form.get("id") ?? "");
  const nome = texto.safeParse(form.get("nome"));
  if (!nome.success) return { erro: `Informe o nome d${rotulo === "Borda" ? "a" : "o"} ${rotulo.toLowerCase()}.` };

  const dados = { name: nome.data, sort_order: Number(form.get("ordem") ?? 0) };
  const supabase = await getSupabaseServerClient();
  try {
    if (id) {
      const { error, count } = await supabase
        .from(tabela)
        .update(dados, { count: "exact" })
        .eq("id", id);
      if (error) throw error;
      const semLinha = conferirLinhas(count);
      if (semLinha) return semLinha;
      return ok(`${rotulo} atualizad${rotulo === "Borda" ? "a" : "o"}.`);
    }
    const { error } = await supabase.from(tabela).insert(dados);
    if (error) throw error;
    return ok(`${rotulo} criad${rotulo === "Borda" ? "a" : "o"}.`);
  } catch (erro) {
    return falha(`salvar:${tabela}`, erro);
  }
}

export async function alternarDisponibilidadeSimples(form: FormData): Promise<void> {
  const tabela = String(form.get("tabela") ?? "");
  if (tabela !== "crusts" && tabela !== "addons") return;
  const id = String(form.get("id") ?? "");
  const disponivel = String(form.get("disponivel")) === "true";
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase
    .from(tabela)
    .update({ is_temporarily_available: disponivel })
    .eq("id", id);
  if (error) logger.error(`catalogo:disp:${tabela}`, { code: (error as { code?: string }).code });
  revalidatePath(ROTA);
}

export async function alternarAtivoSimples(form: FormData): Promise<void> {
  const tabela = String(form.get("tabela") ?? "");
  if (tabela !== "crusts" && tabela !== "addons") return;
  const id = String(form.get("id") ?? "");
  const ativar = String(form.get("ativar")) === "true";
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.from(tabela).update({ is_active: ativar }).eq("id", id);
  if (error) logger.error(`catalogo:ativo:${tabela}`, { code: (error as { code?: string }).code });
  revalidatePath(ROTA);
}

/** RN-BORDA-002 e RN-ADD-002: preço por tamanho. Vazio remove a oferta naquele tamanho. */
export async function salvarPrecoPorTamanho(
  _estado: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
  const tipo = String(form.get("tipo") ?? "");
  const entidadeId = String(form.get("entidade_id") ?? "");
  const tamanhoId = String(form.get("tamanho_id") ?? "");
  if (!entidadeId || !tamanhoId) return { erro: "Escolha o tamanho." };

  const tabela = tipo === "borda" ? "crust_size_prices" : "addon_size_prices";
  const coluna = tipo === "borda" ? "crust_id" : "addon_id";
  const bruto = String(form.get("preco") ?? "");

  const supabase = await getSupabaseServerClient();
  try {
    if (bruto.trim() === "") {
      const { error } = await supabase
        .from(tabela)
        .delete()
        .eq(coluna, entidadeId)
        .eq("size_id", tamanhoId);
      if (error) throw error;
      return ok("Oferta removida desse tamanho.");
    }

    const preco = lerValorBR(bruto);
    if (!preco.ok) return { erro: preco.erro };

    const { error } = await supabase
      .from(tabela)
      .upsert(
        { [coluna]: entidadeId, size_id: tamanhoId, price: preco.valor },
        { onConflict: `${coluna},size_id` },
      );
    if (error) throw error;
    return ok("Preço salvo.");
  } catch (erro) {
    return falha("salvarPrecoPorTamanho", erro);
  }
}

/**
 * Preços de UM item em TODOS os tamanhos, de uma vez (15/10/2026).
 *
 * Substitui o "salvar por tamanho": com 5 bordas e 4 tamanhos eram 20
 * formulários e 20 botões. Mesma regra (RN-BORDA-002/RN-ADD-002): campo vazio
 * remove a oferta naquele tamanho. Valida TUDO antes de gravar — um valor
 * inválido não deixa metade dos tamanhos salvos.
 */
export async function salvarPrecosDoItem(
  _estado: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
  const tipo = String(form.get("tipo") ?? "");
  const entidadeId = String(form.get("entidade_id") ?? "");
  if (!entidadeId || (tipo !== "borda" && tipo !== "adicional")) return { erro: "Item inválido." };

  const tabela = tipo === "borda" ? "crust_size_prices" : "addon_size_prices";
  const coluna = tipo === "borda" ? "crust_id" : "addon_id";

  const remover: string[] = [];
  const gravar: { tamanho: string; valor: number }[] = [];
  for (const [campo, bruto] of form.entries()) {
    if (!campo.startsWith("preco_")) continue;
    const tamanho = campo.slice("preco_".length);
    const texto = String(bruto);
    if (texto.trim() === "") {
      remover.push(tamanho);
      continue;
    }
    const preco = lerValorBR(texto);
    if (!preco.ok) return { erro: preco.erro };
    gravar.push({ tamanho, valor: preco.valor });
  }

  const supabase = await getSupabaseServerClient();
  try {
    if (gravar.length > 0) {
      const { error } = await supabase.from(tabela).upsert(
        gravar.map((g) => ({ [coluna]: entidadeId, size_id: g.tamanho, price: g.valor })),
        { onConflict: `${coluna},size_id` },
      );
      if (error) throw error;
    }
    if (remover.length > 0) {
      const { error } = await supabase
        .from(tabela)
        .delete()
        .eq(coluna, entidadeId)
        .in("size_id", remover);
      if (error) throw error;
    }
    return ok(
      `Preços salvos${gravar.length ? `: ${gravar.length} tamanho${gravar.length > 1 ? "s" : ""}` : ""}${
        remover.length ? `. Removido de ${remover.length}` : ""
      }.`,
    );
  } catch (erro) {
    return falha("salvarPrecosDoItem", erro);
  }
}

// -------------------------------------------------------------------- combos
/** RN-COMBO-002/003: componente exato; pizza dentro do combo exige tamanho. */
export async function adicionarComponente(
  _estado: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
  const comboId = String(form.get("combo_id") ?? "");
  const produtoId = String(form.get("produto_id") ?? "");
  const variacaoId = String(form.get("variacao_id") ?? "") || null;
  const quantidade = Number(form.get("quantidade") ?? 1);

  if (!comboId || !produtoId) return { erro: "Escolha o item do combo." };
  if (!Number.isInteger(quantidade) || quantidade < 1) {
    return { erro: "A quantidade precisa ser 1 ou mais." };
  }

  const supabase = await getSupabaseServerClient();
  try {
    const { error } = await supabase.from("combo_components").insert({
      combo_product_id: comboId,
      component_product_id: produtoId,
      component_variant_id: variacaoId,
      quantity: quantidade,
      sort_order: Number(form.get("ordem") ?? 0),
    });
    if (error) throw error;
    revalidatePath(`${ROTA}/combo/${comboId}`);
    return ok("Item adicionado ao combo.");
  } catch (erro) {
    return falha("adicionarComponente", erro);
  }
}

export async function removerComponente(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  const comboId = String(form.get("combo_id") ?? "");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.from("combo_components").delete().eq("id", id);
  if (error) logger.error("catalogo:removerComponente", { code: (error as { code?: string }).code });
  revalidatePath(`${ROTA}/combo/${comboId}`);
  revalidatePath(ROTA);
}

// ----------------------------------------------------------------- promoções
/**
 * "AAAA-MM-DDTHH:mm" do seletor é hora de parede da loja. O servidor roda em
 * UTC; sem o fuso, "18:00" virava 15h em Brasília. O Brasil não tem horário de
 * verão desde 2019, então o deslocamento fixo de São Paulo é exato.
 */
function dataDeParede(valor: string): Date {
  return new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(valor) ? valor : `${valor}-03:00`);
}

/**
 * Cria a promoção para UM OU VÁRIOS itens (D-2026-10-15-125).
 *
 * Cada item vira uma linha em `promotions` — preço, limite e vigência
 * continuam por alvo, e todas as regras de preço seguem intactas —, ligadas
 * por `campaign_id`. É UM `insert` só: se um item conflitar com outra
 * promoção, nenhum é criado.
 *
 * `dia` (repetido) são os dias da semana, ISO 1..7; nenhum marcado = todos os
 * dias. Combina com o período: vale nos dias marcados, dentro das datas.
 */
type DadosDaPromocao = {
  nome: string;
  alvos: { tipo: "variant" | "product"; id: string }[];
  preco: number;
  dias: number[];
  inicio: Date;
  fim: Date | null;
  limite: number | null;
  naVitrine: boolean;
};

/** O que o formulário de promoção manda, conferido. Serve para criar e editar. */
function lerPromocao(form: FormData): { ok: true; dados: DadosDaPromocao } | { ok: false; erro: string } {
  const nome = texto.safeParse(form.get("nome"));
  if (!nome.success) return { ok: false, erro: "Dê um nome à promoção." };

  // "variant:<id>" ou "product:<id>", um por item marcado.
  const alvos: { tipo: "variant" | "product"; id: string }[] = [];
  for (const bruto of form.getAll("alvo")) {
    const [tipo, id] = String(bruto).split(":");
    if ((tipo !== "variant" && tipo !== "product") || !id) continue;
    if (!alvos.some((a) => a.tipo === tipo && a.id === id)) alvos.push({ tipo, id });
  }
  if (alvos.length === 0) return { ok: false, erro: "Marque pelo menos um item em promoção." };
  if (alvos.length > 60) return { ok: false, erro: "Escolha no máximo 60 itens por promoção." };

  const preco = lerValorBR(String(form.get("preco") ?? ""));
  if (!preco.ok) return { ok: false, erro: preco.erro };

  const dias = [...new Set(form.getAll("dia").map((d) => Number(d)))]
    .filter((d) => Number.isInteger(d) && d >= 1 && d <= 7)
    .sort((a, b) => a - b);

  // Sem data de início, a promoção começa agora.
  const inicioBruto = String(form.get("inicio") ?? "").trim();
  const inicio = inicioBruto ? dataDeParede(inicioBruto) : new Date();
  if (Number.isNaN(inicio.getTime())) return { ok: false, erro: "Data de início inválida." };
  const fimBruto = String(form.get("fim") ?? "").trim();
  const fim = fimBruto ? dataDeParede(fimBruto) : null;
  if (fim && Number.isNaN(fim.getTime())) return { ok: false, erro: "Data de término inválida." };
  if (fim && fim <= inicio) return { ok: false, erro: "O término precisa ser depois do início." };

  const limiteBruto = String(form.get("limite") ?? "").trim();
  const limite = limiteBruto ? Number(limiteBruto) : null;
  if (limite !== null && (!Number.isInteger(limite) || limite < 1)) {
    return { ok: false, erro: "O limite por pedido precisa ser 1 ou mais." };
  }

  return {
    ok: true,
    dados: {
      nome: nome.data,
      alvos,
      preco: preco.valor,
      dias,
      inicio,
      fim,
      limite,
      naVitrine: form.get("na_vitrine") === "on",
    },
  };
}

/** As colunas de uma linha de `promotions` para um item da promoção. */
function linhaDaPromocao(d: DadosDaPromocao, alvo: { tipo: "variant" | "product"; id: string }, campanha: string) {
  return {
    name: d.nome,
    target_type: alvo.tipo,
    product_id: alvo.tipo === "product" ? alvo.id : null,
    variant_id: alvo.tipo === "variant" ? alvo.id : null,
    promotional_price: d.preco,
    starts_at: d.inicio.toISOString(),
    // RN-PROMO-002: sem fim = vale até pausar ou excluir.
    ends_at: d.fim ? d.fim.toISOString() : null,
    weekdays: d.dias.length > 0 && d.dias.length < 7 ? d.dias : null,
    campaign_id: campanha,
    // Desmarcar tira a faixa da vitrine; a promoção segue valendo e o
    // banner continua levando a ela.
    show_on_menu: d.naVitrine,
    max_quantity_per_order: d.limite,
  };
}

export async function salvarPromocao(
  _estado: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
  const lido = lerPromocao(form);
  if (!lido.ok) return { erro: lido.erro };
  const d = lido.dados;
  const alvos = d.alvos;

  const supabase = await getSupabaseServerClient();
  const campanha = crypto.randomUUID();
  try {
    const { error } = await supabase
      .from("promotions")
      .insert(alvos.map((a) => linhaDaPromocao(d, a, campanha)));
    if (error) {
      if ((error as { code?: string }).code === "23P01") {
        return {
          erro:
            "Algum dos itens já tem uma promoção ativa nesse período e nesses dias. Pause ou ajuste a outra primeiro (RN-PROMO-004).",
        };
      }
      throw error;
    }
    return ok(
      alvos.length === 1 ? "Promoção criada." : `Promoção criada para ${alvos.length} itens.`,
    );
  } catch (erro) {
    return falha("salvarPromocao", erro);
  }
}

/**
 * Edita uma promoção já criada (26/11/2026): nome, itens, preço, dias,
 * período, vitrine e limite.
 *
 * Os itens que continuam e os novos vão num `upsert` só: se um conflitar com
 * outra promoção, nada muda. Quem continua mantém o id — banners e pedidos
 * antigos seguem apontando para ele. Os desmarcados saem depois; se algum não
 * puder sair (um banner leva a ele), o resto fica salvo e a tela diz qual.
 * A promoção continua pausada ou ativa como estava.
 */
export async function editarPromocao(
  _estado: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
  const campanha = String(form.get("campanha") ?? "");
  if (!campanha) return { erro: "Promoção inválida." };
  const lido = lerPromocao(form);
  if (!lido.ok) return { erro: lido.erro };
  const d = lido.dados;

  const supabase = await getSupabaseServerClient();
  try {
    const { data: atuais, error: erroLeitura } = await supabase
      .from("promotions")
      .select("id, target_type, product_id, variant_id, is_active")
      .eq("campaign_id", campanha);
    if (erroLeitura) throw erroLeitura;
    const linhas = (atuais ?? []) as {
      id: string;
      target_type: "product" | "variant";
      product_id: string | null;
      variant_id: string | null;
      is_active: boolean;
    }[];
    if (linhas.length === 0) return { erro: "Esta promoção não existe mais. Recarregue a página." };

    const chave = (tipo: string, id: string | null) => `${tipo}:${id ?? ""}`;
    const porAlvo = new Map(
      linhas.map((l) => [chave(l.target_type, l.target_type === "variant" ? l.variant_id : l.product_id), l]),
    );
    const ativa = linhas.some((l) => l.is_active);

    const gravar = d.alvos.map((a) => ({
      id: porAlvo.get(chave(a.tipo, a.id))?.id ?? crypto.randomUUID(),
      is_active: ativa,
      ...linhaDaPromocao(d, a, campanha),
    }));
    const manter = new Set(gravar.map((g) => g.id));
    const sair = linhas.filter((l) => !manter.has(l.id)).map((l) => l.id);

    const { error } = await supabase.from("promotions").upsert(gravar, { onConflict: "id" });
    if (error) return { erro: motivoDaPromocao(error, "salvar") };

    revalidatePath(ROTA);
    revalidatePath("/");

    if (sair.length > 0) {
      const { error: erroSaida } = await supabase.from("promotions").delete().in("id", sair);
      if (erroSaida) {
        logger.error("catalogo:editarPromocao", { code: (erroSaida as { code?: string }).code });
        return {
          erro:
            (erroSaida as { code?: string }).code === "23503"
              ? "Promoção salva, mas um item desmarcado não saiu porque um banner leva a ele. Troque o destino do banner e edite de novo."
              : "Promoção salva, mas os itens desmarcados não saíram. Tente editar de novo.",
        };
      }
    }
    return ok("Promoção atualizada.");
  } catch (erro) {
    return falha("editarPromocao", erro);
  }
}

/**
 * O que o banco respondeu, dito para a dona. Antes estas ações só gravavam o
 * erro no log e a tela não mudava: parecia que o botão não fazia nada.
 */
function motivoDaPromocao(error: { code?: string; message?: string }, acao: string): string {
  if (error.code === "23503") {
    return "Um banner leva a esta promoção. Troque o destino do banner antes de excluir.";
  }
  if (error.code === "23514") {
    return "Um item desta promoção é um produto com tamanhos, e promoção nele vale por tamanho. Edite a promoção e escolha os tamanhos.";
  }
  if (error.code === "23P01") {
    return "Outra promoção ativa já vale para um destes itens nos mesmos dias.";
  }
  return `Não foi possível ${acao} a promoção agora. Tente de novo.`;
}

/**
 * Mostra ou oculta a faixa da promoção na vitrine do cardápio. Não mexe em
 * preço, dias nem vigência: oculta, ela continua valendo e acessível pelo
 * banner.
 */
export async function alternarVitrinePromocao(form: FormData): Promise<void | { erro: string }> {
  const campanha = String(form.get("campanha") ?? "");
  const mostrar = String(form.get("mostrar")) === "true";
  if (!campanha) return { erro: "Promoção inválida." };
  const supabase = await getSupabaseServerClient();
  const { error, count } = await supabase
    .from("promotions")
    .update({ show_on_menu: mostrar }, { count: "exact" })
    .eq("campaign_id", campanha);
  if (error) {
    logger.error("catalogo:alternarVitrinePromocao", { code: (error as { code?: string }).code });
    return { erro: motivoDaPromocao(error, mostrar ? "mostrar" : "ocultar") };
  }
  if (!count) return { erro: "Você não tem permissão para alterar promoções." };
  revalidatePath(ROTA);
  revalidatePath("/");
}

/** Pausa ou retoma a promoção INTEIRA (todos os itens), mantendo dias e datas. */
export async function alternarAtivoPromocao(form: FormData): Promise<void | { erro: string }> {
  const campanha = String(form.get("campanha") ?? "");
  const ativar = String(form.get("ativar")) === "true";
  if (!campanha) return { erro: "Promoção inválida." };
  const supabase = await getSupabaseServerClient();
  const { error, count } = await supabase
    .from("promotions")
    .update({ is_active: ativar }, { count: "exact" })
    .eq("campaign_id", campanha);
  if (error) {
    logger.error("catalogo:alternarAtivoPromocao", { code: (error as { code?: string }).code });
    return { erro: motivoDaPromocao(error, ativar ? "retomar" : "pausar") };
  }
  if (!count) return { erro: "Você não tem permissão para alterar promoções." };
  revalidatePath(ROTA);
  revalidatePath("/");
}

export async function removerPromocao(form: FormData): Promise<void | { erro: string }> {
  const campanha = String(form.get("campanha") ?? "");
  if (!campanha) return { erro: "Promoção inválida." };
  const supabase = await getSupabaseServerClient();
  const { error, count } = await supabase
    .from("promotions")
    .delete({ count: "exact" })
    .eq("campaign_id", campanha);
  if (error) {
    logger.error("catalogo:removerPromocao", { code: (error as { code?: string }).code });
    return { erro: motivoDaPromocao(error, "excluir") };
  }
  if (!count) return { erro: "Você não tem permissão para excluir promoções." };
  revalidatePath(ROTA);
  revalidatePath("/");
}

// ------------------------------------------------------------------- banners
export async function salvarBanner(
  _estado: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
  const imagemId = String(form.get("imagem_id") ?? "");
  if (!imagemId) return { erro: "Escolha a imagem do banner." };

  const destino = String(form.get("destino") ?? "none");
  // "product:<id>", "category:<id>", "promotion:<id>", "products", "external", "none"
  const [tipo, alvoId] = destino.split(":");
  if (!["none", "products", "external", "product", "category", "promotion"].includes(tipo ?? "")) {
    return { erro: "Destino inválido." };
  }

  const urlExterna = String(form.get("url_externa") ?? "").trim();
  if (tipo === "external" && !/^https?:\/\/\S+$/.test(urlExterna)) {
    return { erro: "Informe uma URL externa começando com http:// ou https://." };
  }
  // RN-BANNER-002: destino interno referencia entidade, nunca URL digitada.
  if ((tipo === "product" || tipo === "category" || tipo === "promotion") && !alvoId) {
    return { erro: "Escolha o destino do banner." };
  }

  // Destaque: vários produtos, em uma tabela própria (D-2026-10-15-126).
  const produtos = [...new Set(form.getAll("produto").map((v) => String(v)))].filter((v) =>
    /^[0-9a-f-]{36}$/i.test(v),
  );
  if (tipo === "products") {
    if (produtos.length === 0) return { erro: "Marque pelo menos um produto do destaque." };
    if (produtos.length > 40) return { erro: "Escolha no máximo 40 produtos por banner." };
  }

  const dias = [...new Set(form.getAll("dia").map((d) => Number(d)))]
    .filter((d) => Number.isInteger(d) && d >= 1 && d <= 7)
    .sort((a, b) => a - b);

  // Imagem do popup (retrato 1:2): opcional. Sem ela, o banner não gera popup.
  const popupId = String(form.get("popup_imagem_id") ?? "").trim() || null;

  const inicio = String(form.get("inicio") ?? "").trim();
  const fim = String(form.get("fim") ?? "").trim();
  const inicioData = inicio ? dataDeParede(inicio) : null;
  const fimData = fim ? dataDeParede(fim) : null;
  if (inicioData && Number.isNaN(inicioData.getTime())) return { erro: "Data de início inválida." };
  if (fimData && Number.isNaN(fimData.getTime())) return { erro: "Data de término inválida." };
  if (inicioData && fimData && fimData <= inicioData) {
    return { erro: "O banner precisa sair do ar depois de aparecer." };
  }

  const supabase = await getSupabaseServerClient();
  try {
    const { data, error } = await supabase
      .from("banners")
      .insert({
        title: String(form.get("titulo") ?? "").trim() || null,
        body: String(form.get("corpo") ?? "").trim() || null,
        image_asset_id: imagemId,
        popup_image_asset_id: popupId,
        destination_type: tipo,
        destination_product_id: tipo === "product" ? alvoId : null,
        destination_category_id: tipo === "category" ? alvoId : null,
        destination_promotion_id: tipo === "promotion" ? alvoId : null,
        external_url: tipo === "external" ? urlExterna : null,
        starts_at: inicioData ? inicioData.toISOString() : null,
        ends_at: fimData ? fimData.toISOString() : null,
        weekdays: dias.length > 0 && dias.length < 7 ? dias : null,
        sort_order: Number(form.get("ordem") ?? 0),
      })
      .select("id")
      .single();
    if (error) throw error;

    if (tipo === "products") {
      const { error: erroItens } = await supabase.from("banner_products").insert(
        produtos.map((produto, i) => ({
          banner_id: data.id as string,
          product_id: produto,
          sort_order: i,
        })),
      );
      if (erroItens) {
        // Sem os produtos o banner não faria sentido: desfaz, não deixa metade.
        await supabase.from("banners").delete().eq("id", data.id as string);
        throw erroItens;
      }
    }
    return ok(
      tipo === "products"
        ? `Banner criado com ${produtos.length} ${produtos.length === 1 ? "produto" : "produtos"}.`
        : "Banner criado.",
    );
  } catch (erro) {
    return falha("salvarBanner", erro);
  }
}

export async function alternarAtivoBanner(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  const ativar = String(form.get("ativar")) === "true";
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.from("banners").update({ is_active: ativar }).eq("id", id);
  if (error) logger.error("catalogo:alternarAtivoBanner", { code: (error as { code?: string }).code });
  revalidatePath(ROTA);
}

export async function removerBanner(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.from("banners").delete().eq("id", id);
  if (error) logger.error("catalogo:removerBanner", { code: (error as { code?: string }).code });
  revalidatePath(ROTA);
}
