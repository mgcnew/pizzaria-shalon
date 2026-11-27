import { formatBRL } from "@/lib/format";
import { urlDaImagem } from "@/application/publico/consultas";
import { StatusBadge, Input } from "@/ui/components";
import { EmptyState } from "@/ui/patterns";
import {
  alvosDasPromocoes,
  listarPromocoes,
  listarProdutos,
  listarTamanhos,
  listarVariacoes,
} from "@/application/catalogo/consultas";
import {
  salvarPromocao,
  editarPromocao,
  alternarAtivoPromocao,
  alternarVitrinePromocao,
  removerPromocao,
} from "@/application/catalogo/acoes";
import type { PromocaoAdmin, SituacaoPromocao } from "@/application/catalogo/tipos";
import { FormularioAcao } from "./FormularioAcao";
import { BotaoAcao } from "./BotaoAcao";
import { NovoItem } from "./NovoItem";
import { SeletorDeItensDaPromocao, type OpcaoDeItem } from "./SeletorDeItensDaPromocao";
import { QuandoValeAPromocao } from "./QuandoValeAPromocao";

/**
 * Promoções — aba do design, com o cartão de nome, status, valor e período.
 *
 * V1 = PREÇO PROMOCIONAL SIMPLES (CLAUDE.md §19). Sem cupom, sem leve-3-pague-2,
 * sem cashback, sem motor de descontos.
 *
 * A SITUAÇÃO NÃO É UM CAMPO: vem calculada do banco a partir do período e do
 * liga/desliga. Uma promoção não "vira" encerrada por rotina — ela apenas
 * deixa de valer quando a data passa (RN-PROMO-002).
 *
 * Períodos sobrepostos para o mesmo alvo são recusados pelo próprio banco
 * (RN-PROMO-004), não por validação de tela.
 */

const TOM: Record<SituacaoPromocao, "sucesso" | "info" | "neutro" | "atencao"> = {
  vigente: "sucesso",
  fora_do_dia: "atencao",
  agendada: "info",
  encerrada: "neutro",
  inativa: "neutro",
};

const ROTULO: Record<SituacaoPromocao, string> = {
  vigente: "Valendo agora",
  fora_do_dia: "Hoje não vale",
  agendada: "Agendada",
  encerrada: "Encerrada",
  inativa: "Pausada",
};

const DIA_LONGO: Record<number, string> = {
  1: "segunda", 2: "terça", 3: "quarta", 4: "quinta", 5: "sexta", 6: "sábado", 7: "domingo",
};

function formatarData(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function quandoVale(p: PromocaoAdmin): string {
  const dias =
    p.dias && p.dias.length < 7
      ? `Toda ${[...p.dias].sort((a, b) => a - b).map((d) => DIA_LONGO[d]).join(", ")}`
      : "Todos os dias";
  const periodo = p.fim
    ? `de ${formatarData(p.inicio)} até ${formatarData(p.fim)}`
    : `a partir de ${formatarData(p.inicio)}, sem data para acabar`;
  return `${dias} · ${periodo}`;
}

/**
 * ISO → "AAAA-MM-DDTHH:mm" na hora da loja, que é o que o seletor de data
 * mostra e o que `dataDeParede` lê de volta ao salvar.
 */
function horaDaLoja(iso: string | null): string {
  if (!iso) return "";
  const t = new Date(iso).toLocaleString("sv-SE", { timeZone: "America/Sao_Paulo", hour12: false });
  return t.slice(0, 16).replace(" ", "T");
}

/** Quantos itens aparecem abertos no cartão; o resto fica recolhido. */
const ITENS_A_VISTA = 6;

function LinhaDeItem({ item }: { item: PromocaoAdmin }) {
  return (
    <li className="flex min-w-0 items-baseline justify-between gap-2 text-[13.5px]">
      <span className="min-w-0 truncate text-ink">{item.alvo_nome ?? "item removido"}</span>
      <span className="shrink-0 whitespace-nowrap tabular-nums">
        <span className="font-bold text-ink">{formatBRL(item.preco_promocional)}</span>
        {item.preco_normal !== null && item.preco_normal !== item.preco_promocional ? (
          <span className="ml-1.5 text-[12px] text-muted line-through">{formatBRL(item.preco_normal)}</span>
        ) : null}
      </span>
    </li>
  );
}

/**
 * Promoção com dezenas de itens (as fogazzas) virava uma lista que empurrava os
 * botões para longe, no celular. Abre com os primeiros e recolhe o resto.
 */
function ListaDeItens({ itens }: { itens: PromocaoAdmin[] }) {
  const resto = itens.length - ITENS_A_VISTA;
  return (
    <div className="mt-3">
      <p className="m-0 mb-1 text-[12px] font-semibold uppercase tracking-wide text-muted">
        {itens.length === 1 ? "1 item" : `${itens.length} itens`}
      </p>
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {itens.slice(0, ITENS_A_VISTA).map((i) => (
          <LinhaDeItem key={i.id} item={i} />
        ))}
      </ul>
      {resto > 0 ? (
        <details className="group">
          <summary className="inline-flex min-h-touch cursor-pointer list-none items-center text-[13px] font-semibold text-brand-red marker:hidden [&::-webkit-details-marker]:hidden">
            <span className="group-open:hidden">Ver os outros {resto} {resto === 1 ? "item" : "itens"}</span>
            <span className="hidden group-open:inline">Mostrar menos</span>
          </summary>
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {itens.slice(ITENS_A_VISTA).map((i) => (
              <LinhaDeItem key={i.id} item={i} />
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

/** A situação da promoção inteira, a partir da de cada item. */
function situacaoDaCampanha(itens: PromocaoAdmin[]): SituacaoPromocao {
  const ordem: SituacaoPromocao[] = ["vigente", "fora_do_dia", "agendada", "encerrada", "inativa"];
  return ordem.find((o) => itens.some((i) => i.situacao === o)) ?? "inativa";
}

export async function PainelPromocoes({ podeGerenciar }: { podeGerenciar: boolean }) {
  const [promocoes, produtos, tamanhos, alvos] = await Promise.all([
    listarPromocoes(),
    listarProdutos(),
    listarTamanhos(),
    podeGerenciar ? alvosDasPromocoes() : Promise.resolve(new Map<string, string[]>()),
  ]);

  // Alvos possíveis (RN-PROMO-003): uma VARIAÇÃO específica, ou um produto de
  // preço próprio — bebida, fogazza, combo. Produto com tamanho de pizza não
  // pode ser alvo direto: a autoridade de preço dele está na variação.
  const comVariacao = produtos.filter((p) => p.ativo && p.tamanhos > 0);

  const variacoesPorProduto = await Promise.all(
    comVariacao.map(async (p) => ({ produto: p, variacoes: await listarVariacoes(p.id) })),
  );

  // O preço de fogazza não conta como tamanho (D-2026-09-29-100): a pizza de
  // preço único que também é vendida como fogazza continua podendo ter
  // promoção no produto — e a fogazza dela, na variação.
  const tamanhosDeFogazza = new Set(
    tamanhos.filter((t) => t.sold_as === "fogazza").map((t) => t.id),
  );
  const soFogazza = new Set(
    variacoesPorProduto
      .filter(({ variacoes }) => variacoes.every((v) => tamanhosDeFogazza.has(v.tamanho_id)))
      .map(({ produto }) => produto.id),
  );
  const comPrecoProprio = produtos.filter(
    (p) => p.ativo && p.preco_base !== null && (p.tamanhos === 0 || soFogazza.has(p.id)),
  );

  // Foto de cada produto, para a prévia na escolha dos itens.
  const caminhos = [
    ...new Set(
      [...comVariacao, ...comPrecoProprio]
        .map((p) => p.imagem_path)
        .filter((c): c is string => c !== null),
    ),
  ];
  const urls = new Map(
    await Promise.all(caminhos.map(async (c) => [c, await urlDaImagem(c)] as const)),
  );
  const fotoDe = (caminho: string | null) => (caminho ? (urls.get(caminho) ?? null) : null);

  const opcoes: OpcaoDeItem[] = [
    ...variacoesPorProduto.flatMap(({ produto, variacoes }) =>
      variacoes.map((v) => ({
        valor: `variant:${v.id}`,
        nome: `${produto.nome} · ${v.tamanho_nome}`,
        detalhe: formatBRL(v.preco),
        grupo: produto.categoria_nome,
        imagem: fotoDe(produto.imagem_path),
      })),
    ),
    ...comPrecoProprio.map((p) => ({
      valor: `product:${p.id}`,
      nome: p.nome,
      detalhe: p.preco_base === null ? "—" : formatBRL(p.preco_base),
      grupo: p.categoria_nome,
      imagem: fotoDe(p.imagem_path),
    })),
  ];

  // Uma promoção = todas as linhas com a mesma campanha.
  const campanhas = new Map<string, PromocaoAdmin[]>();
  for (const p of promocoes) {
    const lista = campanhas.get(p.campanha_id) ?? [];
    lista.push(p);
    campanhas.set(p.campanha_id, lista);
  }
  const grupos = [...campanhas.values()];
  const vigentes = grupos.filter((g) => situacaoDaCampanha(g) === "vigente").length;

  return (
    <div className="flex flex-col gap-4">
      {podeGerenciar ? (
        <NovoItem
          titulo="Nova promoção"
          descricao="Escolha os itens, o preço e quando vale. Um preço promocional simples — sem cupom nem desconto percentual."
          aberto={grupos.length === 0}
        >
          <FormularioAcao acao={salvarPromocao} rotulo="Criar promoção" limparAoSalvar>
            <Input label="Nome da promoção" name="nome" required placeholder="Ex.: Terça da Calabresa" />
            <SeletorDeItensDaPromocao opcoes={opcoes} />
            <Input
              label="Preço promocional (cada item)"
              name="preco"
              inputMode="decimal"
              required
              placeholder="Ex.: 45,90"
              hint="Este valor substitui o preço normal de cada item marcado."
            />
            <QuandoValeAPromocao />
            <label className="flex min-h-touch cursor-pointer items-start gap-3 rounded-12 border border-border-shalon bg-surface px-3 py-2.5 text-[14px] text-ink">
              <input
                type="checkbox"
                name="na_vitrine"
                defaultChecked
                className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--brand-orange)]"
              />
              <span>
                <span className="block font-semibold">Mostrar no cardápio</span>
                <span className="block text-[12.5px] text-muted">
                  Ganha uma faixa na página inicial. Desmarque para a promoção valer, mas só
                  ser acessada pelo banner.
                </span>
              </span>
            </label>
            <Input
              label="Limite por pedido (opcional)"
              name="limite"
              type="number"
              min={1}
              hint="Quantas unidades de cada item podem sair em promoção por pedido."
            />
          </FormularioAcao>
        </NovoItem>
      ) : null}

      {grupos.length === 0 ? (
        <EmptyState
          titulo="Nenhuma promoção cadastrada"
          descricao="Uma promoção define um preço promocional para um ou mais itens, com dias da semana, período ou os dois."
        />
      ) : (
        <>
          <p className="m-0 text-[13.5px] text-ink-2">
            {grupos.length === 1 ? "1 promoção" : `${grupos.length} promoções`}
            {vigentes > 0 ? ` · ${vigentes} valendo agora` : " · nenhuma valendo agora"}
          </p>
          <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr))]">
            {grupos.map((itens) => {
              const primeiro = itens[0]!;
              const situacao = situacaoDaCampanha(itens);
              const pausada = situacao === "inativa";
              return (
                <article
                  key={primeiro.campanha_id}
                  className={[
                    "min-w-0 rounded-14 border border-border-shalon bg-surface p-3 sm:p-[14px]",
                    pausada || situacao === "encerrada" ? "opacity-80" : "",
                  ].join(" ")}
                >
                  <div className="flex items-start justify-between gap-[10px]">
                    <h3 className="m-0 text-[16px] font-bold text-ink">{primeiro.nome}</h3>
                    <StatusBadge tom={TOM[situacao]}>{ROTULO[situacao]}</StatusBadge>
                  </div>
                  {!primeiro.na_vitrine ? (
                    <p className="m-0 mt-1.5">
                      <StatusBadge tom="info">Só pelo banner</StatusBadge>
                    </p>
                  ) : null}

                  <p className="m-0 mt-1 text-[13px] text-ink-2">{quandoVale(primeiro)}</p>

                  <ListaDeItens itens={itens} />

                  {primeiro.limite_por_pedido !== null ? (
                    <p className="m-0 mt-2 text-[12.5px] text-muted">
                      Limite de {primeiro.limite_por_pedido} por pedido
                    </p>
                  ) : null}

                  {podeGerenciar ? (
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border-shalon pt-3">
                      <BotaoAcao
                        acao={alternarAtivoPromocao}
                        campos={{ campanha: primeiro.campanha_id, ativar: String(pausada) }}
                      >
                        {pausada ? "Retomar" : "Pausar"}
                      </BotaoAcao>
                      <BotaoAcao
                        acao={alternarVitrinePromocao}
                        campos={{
                          campanha: primeiro.campanha_id,
                          mostrar: String(!primeiro.na_vitrine),
                        }}
                      >
                        {primeiro.na_vitrine ? "Ocultar do cardápio" : "Mostrar no cardápio"}
                      </BotaoAcao>
                      <BotaoAcao
                        acao={removerPromocao}
                        campos={{ campanha: primeiro.campanha_id }}
                        tom="perigo"
                        confirmar="Excluir esta promoção?"
                      >
                        Excluir
                      </BotaoAcao>
                      {/* Editar sem excluir e recriar (26/11/2026). */}
                      <details className="group w-full basis-full">
                        <summary className="inline-flex min-h-touch cursor-pointer list-none items-center rounded-11 px-1 text-[13px] font-semibold text-brand-red marker:hidden [&::-webkit-details-marker]:hidden">
                          <span className="group-open:hidden">Editar promoção</span>
                          <span className="hidden group-open:inline">Fechar edição</span>
                        </summary>
                        <div className="-mx-1 mt-1 rounded-12 border border-border-shalon bg-elev p-2.5 sm:mx-0 sm:p-3">
                          <FormularioAcao acao={editarPromocao} rotulo="Salvar promoção" variante="secundario">
                            <input type="hidden" name="campanha" value={primeiro.campanha_id} />
                            <Input label="Nome da promoção" name="nome" required defaultValue={primeiro.nome} />
                            <SeletorDeItensDaPromocao
                              opcoes={opcoes}
                              iniciais={alvos.get(primeiro.campanha_id) ?? []}
                            />
                            <Input
                              label="Preço promocional (cada item)"
                              name="preco"
                              inputMode="decimal"
                              required
                              defaultValue={primeiro.preco_promocional.toFixed(2).replace(".", ",")}
                            />
                            <QuandoValeAPromocao
                              diasIniciais={primeiro.dias}
                              inicioInicial={horaDaLoja(primeiro.inicio)}
                              fimInicial={horaDaLoja(primeiro.fim)}
                            />
                            <label className="flex min-h-touch cursor-pointer items-start gap-3 rounded-12 border border-border-shalon bg-surface px-3 py-2.5 text-[14px] text-ink">
                              <input
                                type="checkbox"
                                name="na_vitrine"
                                defaultChecked={primeiro.na_vitrine}
                                className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--brand-orange)]"
                              />
                              <span className="font-semibold">Mostrar no cardápio</span>
                            </label>
                            <Input
                              label="Limite por pedido (opcional)"
                              name="limite"
                              type="number"
                              min={1}
                              defaultValue={primeiro.limite_por_pedido ?? ""}
                            />
                          </FormularioAcao>
                        </div>
                      </details>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
