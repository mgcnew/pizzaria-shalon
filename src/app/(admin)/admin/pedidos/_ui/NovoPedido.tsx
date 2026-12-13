"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { BandeirasAceitas } from "@/ui/components/BandeirasAceitas";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Input } from "@/ui/components/Input";
import { SelectMenu } from "@/ui/components/SelectMenu";
import { Textarea } from "@/ui/components/Textarea";
import { formatBRL } from "@/lib/format";
import { buscarClienteParaBalcao, contextoDoBalcao, criarPedidoManual } from "@/application/pedidos/acoes";
import { ErroDoCampo } from "@/ui/components/ErroDoCampo";
import { focarCampoDepoisDeDesenhar } from "@/ui/focarCampo";
import { buscarEnderecoPorCep } from "@/application/checkout/cep";
import { cotarEntrega } from "@/application/checkout/acoes";
import type { CotacaoEntrega } from "@/application/checkout/tipos";
import {
  type ClienteNoBalcao,
  type EnderecoSalvo,
  type ItemDoRascunho,
  type Modalidade,
  type OrigemManual,
} from "@/application/pedidos/tipos";
import type { FormaDePagamento } from "@/application/checkout/tipos";
import { EscolherProduto } from "./EscolherProduto";
import { ResumoDoPedido } from "./ResumoDoPedido";
import { AtalhosDoCliente, EnderecosSalvos, ResumoDoCliente, descreverEndereco } from "./ClienteNoBalcao";

export type EtapaNovoPedido = "cliente" | "itens" | "pagamento";

/**
 * Motivos para TROCAR uma taxa calculada (D-2026-10-16-143). Ficam
 * registrados no pedido e na auditoria. "Outro" pede o texto.
 */
const MOTIVOS_DE_TROCA_DA_TAXA = [
  "Mapa calculou rota mais longa que a real",
  "CEP ou número levaram a ponto errado no mapa",
  "Cliente frequente / acordo com a casa",
  "Taxa combinada salva para este endereço",
  "Frete promocional",
  "Cortesia da casa",
  "Outro",
] as const;

/** Onde fica cada campo obrigatório, para a tela levar a pessoa até ele. */
const CAMPOS = {
  whatsapp: "novo-pedido-whatsapp",
  nome: "novo-pedido-nome",
  rua: "novo-pedido-rua",
  numero: "novo-pedido-numero",
  bairro: "novo-pedido-bairro",
  cidade: "novo-pedido-cidade",
  uf: "novo-pedido-uf",
  novaTaxa: "novo-pedido-nova-taxa",
  motivoDaTroca: "novo-pedido-motivo-da-troca",
  motivoOutro: "novo-pedido-motivo-outro",
  busca: "busca-produto",
  forma: "novo-pedido-forma",
  troco: "novo-pedido-troco",
} as const;

/** Uma coisa que falta para lançar: o passo, o campo e o que dizer. */
type Falta = { etapa: EtapaNovoPedido; campo: string; curto: string; texto: string };

function falta(etapa: EtapaNovoPedido, campo: string, curto: string, texto: string): Falta {
  return { etapa, campo, curto, texto };
}

const ETAPAS: readonly { valor: EtapaNovoPedido; nome: string; numero: number }[] = [
  { valor: "cliente", nome: "Cliente", numero: 1 },
  { valor: "itens", nome: "Itens", numero: 2 },
  { valor: "pagamento", nome: "Pagamento", numero: 3 },
];

/**
 * Novo pedido — lançamento manual pela equipe (RN-MAN-001 a 003).
 *
 * O QUE ESTA TELA NÃO FAZ: decidir dinheiro, disponibilidade ou estado.
 *
 * Cada item é montado pelo mesmo configurador do cardápio e precificado pelo
 * servidor; o pedido inteiro é recalculado de novo na criação. O subtotal
 * abaixo é a soma dos valores que o servidor já devolveu, mostrada para
 * conferência — e a taxa de entrega só aparece depois que o servidor a
 * calcular, porque distância não se estima (CLAUDE.md §20).
 *
 * `source` guarda o canal real, com os valores normativos. iFood aqui
 * significa apenas que o atendente está transcrevendo um pedido recebido
 * lá — não há integração, e nenhum status é sincronizado.
 */
export function NovoPedido({
  formasPorModalidade,
  emModal = false,
  telaCheia = false,
  etapaAtual,
  aoMudarEtapa,
}: {
  formasPorModalidade: Record<Modalidade, FormaDePagamento[]>;
  emModal?: boolean;
  /**
   * Tela inteira (D-2026-12-12-198): cardápio à esquerda e o pedido à
   * direita, sem passos. O detalhe do item abre no lugar do pedido.
   */
  telaCheia?: boolean;
  etapaAtual?: EtapaNovoPedido;
  aoMudarEtapa?: (etapa: EtapaNovoPedido) => void;
}) {
  const router = useRouter();
  // Tela inteira: onde o detalhe do item abre, se está aberto, e (no
  // celular) se o pedido está à vista no lugar do cardápio.
  const [destinoDoDetalhe, setDestinoDoDetalhe] = useState<HTMLDivElement | null>(null);
  const [detalheAberto, setDetalheAberto] = useState(false);
  const [pedidoNoCelular, setPedidoNoCelular] = useState(false);
  const [etapaInterna, setEtapaInterna] = useState<EtapaNovoPedido>("cliente");
  const etapa = etapaAtual ?? etapaInterna;
  const mudarEtapa = aoMudarEtapa ?? setEtapaInterna;

  const [modalidade, setModalidade] = useState<Modalidade>("delivery");
  // Sem campo de canal (D-2026-12-19-204): para a operação, telefone, iFood ou
  // balcão dão no mesmo. O canal gravado sai da modalidade — retirada é
  // Balcão, entrega é Telefone —, e os dois deixam o WhatsApp opcional.
  const origem: OrigemManual = modalidade === "pickup" ? "counter" : "phone";
  const [nome, setNome] = useState("");
  const [whatsapp, setWhatsapp] = useState("");

  const [logradouro, setLogradouro] = useState("");
  const [numero, setNumero] = useState("");
  const [complemento, setComplemento] = useState("");
  const [bairro, setBairro] = useState("");
  const [cidade, setCidade] = useState("");
  const [uf, setUf] = useState("");
  const [cep, setCep] = useState("");
  const [referencia, setReferencia] = useState("");

  /**
   * Cliente reconhecido pelo WhatsApp exato (RN-MAN-007). Só sugere: nada
   * aqui decide preço, disponibilidade ou bloqueio — o servidor decide de
   * novo ao lançar.
   */
  const [reconhecido, setReconhecido] = useState<ClienteNoBalcao | null>(null);
  const [consultando, setConsultando] = useState(false);
  // Telefone completo e nenhum cliente com ele: o campo do nome avisa
  // (D-2026-12-19-212).
  const [semCadastro, setSemCadastro] = useState(false);
  // Popup "pedidos anteriores" ao lado do nome: abre ao reconhecer o cliente.
  const [anterioresAbertos, setAnterioresAbertos] = useState(false);
  const [enderecoSalvoId, setEnderecoSalvoId] = useState<string | null>(null);
  const whatsappDigitos = whatsapp.replace(/\D/g, "");

  const [itens, setItens] = useState<ItemDoRascunho[]>([]);
  const [observacao, setObservacao] = useState("");
  // Tela inteira (D-2026-12-19-208): o formulário do endereço e a observação
  // ficam recolhidos até alguém precisar deles.
  const [enderecoAberto, setEnderecoAberto] = useState(false);
  // Endereço salvo que estava escolhido ao abrir "Novo endereço": volta se a
  // pessoa cancelar (D-2026-12-19-211).
  const salvoAntesDoNovo = useRef<string | null>(null);
  const [taxaAberta, setTaxaAberta] = useState(false);
  const [observacaoAberta, setObservacaoAberta] = useState(false);

  const [formaId, setFormaId] = useState("");
  const [precisaTroco, setPrecisaTroco] = useState(false);
  const [trocoPara, setTrocoPara] = useState("");

  const [erro, setErro] = useState<string | null>(null);
  // Ligado na primeira tentativa de avançar ou lançar com algo faltando.
  const [mostrarFaltas, setMostrarFaltas] = useState(false);
  // O aviso "Para lançar, falta" fecha no X; os erros nos campos continuam
  // (D-2026-12-19-205). Cada novo clique em Lançar com algo vazio reabre.
  const [avisoDeFaltas, setAvisoDeFaltas] = useState(false);

  /**
   * CEP é opcional no balcão (D-2026-10-16-138). Quando digitado, completa
   * rua, bairro e cidade — e SEMPRE diz o que aconteceu: encontrado, não
   * encontrado ou consulta fora do ar. Antes o campo não fazia nada.
   */
  const [buscandoCep, setBuscandoCep] = useState(false);
  /**
   * O que foi preenchido AUTOMATICAMENTE (pelo CEP, pelo endereço salvo ou
   * pela cidade da loja). Um CEP novo troca esses valores sem pedir para
   * fechar a tela; o que a atendente digitou à mão nunca é apagado.
   */
  const automatico = useRef<Partial<Record<"logradouro" | "numero" | "complemento" | "bairro" | "cidade" | "uf" | "referencia", string>>>({});
  const [avisoCep, setAvisoCep] = useState<string | null>(null);

  /**
   * Taxa à mão: só aparece depois que a rota FALHOU (endereço não localizado
   * ou serviço de rotas fora do ar), e só para quem tem a permissão.
   */
  const [contexto, setContexto] = useState<{
    podeInformarTaxa: boolean;
    cidade: string;
    uf: string;
  } | null>(null);
  const [rotaFalhou, setRotaFalhou] = useState(false);
  const [taxaManual, setTaxaManual] = useState("");
  // Troca da taxa CALCULADA: com motivo obrigatório.
  const [trocandoTaxa, setTrocandoTaxa] = useState(false);
  const [taxaTrocada, setTaxaTrocada] = useState("");
  const [motivoDaTroca, setMotivoDaTroca] = useState("");
  const [motivoOutro, setMotivoOutro] = useState("");
  // Taxa combinada do endereço salvo escolhido (D-2026-10-16-145).
  const [taxaCombinada, setTaxaCombinada] = useState<{ valor: number; motivo: string | null } | null>(null);

  useEffect(() => {
    let vivo = true;
    void contextoDoBalcao().then((c) => {
      if (!vivo) return;
      setContexto(c);
      // A maioria das entregas é na cidade da loja: já vem preenchida.
      setCidade((atual) => atual || c.cidade);
      setUf((atual) => atual || c.uf);
      automatico.current = { ...automatico.current, cidade: c.cidade, uf: c.uf };
    });
    return () => {
      vivo = false;
    };
  }, []);

  /**
   * Prévia da taxa (D-2026-10-16-139): assim que o endereço está completo, a
   * taxa aparece logo abaixo dele — a atendente já fala o valor ao cliente.
   * É só prévia: o lançamento mede de novo no servidor e é ele que vale.
   * Se a rota falhar aqui, a opção da taxa à mão já aparece.
   */
  const enderecoParaCotar =
    modalidade === "delivery" &&
    logradouro.trim().length > 1 &&
    numero.trim().length > 0 &&
    bairro.trim().length > 1 &&
    cidade.trim().length > 1 &&
    /^[A-Za-z]{2}$/.test(uf)
      ? {
          logradouro: logradouro.trim(),
          numero: numero.trim(),
          bairro: bairro.trim(),
          cidade: cidade.trim(),
          uf: uf.trim().toUpperCase(),
          cep: cep.trim() || null,
        }
      : null;
  const chaveDaCotacao = enderecoParaCotar ? JSON.stringify(enderecoParaCotar) : null;
  // O resultado guarda para qual endereço foi: mudou o endereço, ele não vale.
  const [resultadoDaCotacao, setResultadoDaCotacao] = useState<{
    chave: string;
    r: CotacaoEntrega;
  } | null>(null);
  const cotacao =
    chaveDaCotacao !== null && resultadoDaCotacao?.chave === chaveDaCotacao
      ? resultadoDaCotacao.r
      : null;
  const cotando = chaveDaCotacao !== null && cotacao === null;

  // Resposta atrasada de um endereço antigo não sobrescreve a do atual.
  const chaveMaisRecente = useRef<string | null>(null);
  useEffect(() => {
    chaveMaisRecente.current = chaveDaCotacao;
  });

  useEffect(() => {
    if (chaveDaCotacao === null) return;
    const chave = chaveDaCotacao;
    const espera = setTimeout(async () => {
      const r = await cotarEntrega(JSON.parse(chave));
      if (chave !== chaveMaisRecente.current) return;
      setResultadoDaCotacao({ chave, r });
      if (!r.ok && r.motivo !== "fora_de_area") setRotaFalhou(true);
      if (r.ok) setRotaFalhou(false);
    }, 700);
    return () => clearTimeout(espera);
  }, [chaveDaCotacao]);

  async function preencherPeloCep(valor: string) {
    const digitos = valor.replace(/\D/g, "");
    setAvisoCep(null);
    if (digitos.length !== 8) return;
    setBuscandoCep(true);
    const r = await buscarEnderecoPorCep(digitos);
    setBuscandoCep(false);
    if (!r.ok) {
      setAvisoCep(
        r.motivo === "nao_encontrado"
          ? "CEP não encontrado. Sem problema: preencha a rua, o número e o bairro à mão."
          : r.motivo === "indisponivel"
            ? "A consulta de CEP está fora do ar agora. Preencha o endereço à mão."
            : "CEP com formato inválido. Confira os 8 números ou deixe em branco.",
      );
      return;
    }
    // Troca o que está vazio OU o que veio automático (CEP anterior, endereço
    // salvo, cidade da loja): o cliente disse outro endereço e a tela acompanha
    // sem precisar fechar. O que foi digitado à mão fica como está.
    const auto = automatico.current;
    const trocavel = (atual: string, chave: keyof typeof auto) =>
      atual.trim() === "" || atual === (auto[chave] ?? "\u0000");
    const outroEndereco = Boolean(auto.logradouro) && auto.logradouro !== r.logradouro;

    if (trocavel(logradouro, "logradouro")) setLogradouro(r.logradouro);
    if (trocavel(bairro, "bairro")) setBairro(r.bairro);
    if (trocavel(cidade, "cidade")) setCidade(r.cidade);
    if (trocavel(uf, "uf")) setUf(r.uf);
    // Número, complemento e referência eram do endereço anterior: se vieram
    // automáticos e o endereço mudou, saem para não ficar pela metade.
    if (outroEndereco) {
      if (numero !== "" && numero === auto.numero) setNumero("");
      if (complemento !== "" && complemento === auto.complemento) setComplemento("");
      if (referencia !== "" && referencia === auto.referencia) setReferencia("");
      setEnderecoSalvoId(null);
      if (taxaCombinada) {
        setTaxaCombinada(null);
        setTrocandoTaxa(false);
        setTaxaTrocada("");
        setMotivoDaTroca("");
        setTaxaManual("");
      }
    }
    automatico.current = { logradouro: r.logradouro, bairro: r.bairro, cidade: r.cidade, uf: r.uf };
    setAvisoCep(
      r.logradouro
        ? `Encontrado: ${[r.logradouro, r.bairro, `${r.cidade}/${r.uf}`].filter(Boolean).join(", ")}.`
        : `CEP de ${r.cidade}/${r.uf}. Complete a rua e o bairro.`,
    );
  }
  // Ao entrar no passo dos itens, com mouse e teclado, o cursor já vai para a
  // busca: o formulário nasce com os três passos montados (e dois escondidos),
  // então o foco do próprio campo, que roda ao montar, cai num campo invisível.
  useEffect(() => {
    if (!emModal || etapa !== "itens") return;
    if (!window.matchMedia("(pointer: fine)").matches) return;
    document.getElementById("busca-produto")?.focus();
  }, [emModal, etapa]);

  const [criado, setCriado] = useState<
    { numero: number; token: string | null; status: string } | null
  >(null);
  const [enviando, iniciar] = useTransition();

  /**
   * Chave da tentativa: nasce no primeiro envio e sobrevive a cliques
   * repetidos e a retry de rede. O servidor reconhece a mesma tentativa e
   * devolve o pedido que já criou, em vez de criar outro (CLAUDE.md §34).
   */
  const chaveDaTentativa = useRef<string | null>(null);

  const formas = formasPorModalidade[modalidade];

  // Estado atual lido pela consulta sem reexecutá-la a cada tecla nos
  // campos que ela pode preencher.
  const atual = useRef({ nome, modalidade, logradouro, formaId, formas });
  useEffect(() => {
    atual.current = { nome, modalidade, logradouro, formaId, formas };
  });

  function aplicarEndereco(e: EnderecoSalvo | null) {
    automatico.current = e
      ? {
          logradouro: e.logradouro ?? "",
          numero: e.numero ?? "",
          complemento: e.complemento ?? "",
          bairro: e.bairro ?? "",
          cidade: e.cidade ?? "",
          uf: e.uf ?? "",
          referencia: e.referencia ?? "",
        }
      : {};
    setEnderecoSalvoId(e?.id ?? null);
    const combinada =
      e?.taxa_combinada !== null && e?.taxa_combinada !== undefined ? Number(e.taxa_combinada) : null;
    if (combinada !== null && Number.isFinite(combinada)) {
      const texto = combinada.toFixed(2).replace(".", ",");
      setTaxaCombinada({ valor: combinada, motivo: e?.motivo_taxa_combinada ?? null });
      // Vale para os dois casos: se o mapa não localizar, é a taxa à mão; se
      // localizar com outro valor, entra como troca, já com o motivo.
      setTaxaManual(texto);
      setTaxaTrocada(texto);
      setMotivoDaTroca("Taxa combinada salva para este endereço");
      setTrocandoTaxa(true);
    } else {
      setTaxaCombinada(null);
    }
    setLogradouro(e?.logradouro ?? "");
    setNumero(e?.numero ?? "");
    setComplemento(e?.complemento ?? "");
    setBairro(e?.bairro ?? "");
    setCidade(e?.cidade ?? "");
    setUf(e?.uf ?? "");
    setCep(e?.cep ?? "");
    setReferencia(e?.referencia ?? "");
  }

  const esperaDaConsulta = useRef<ReturnType<typeof setTimeout> | null>(null);
  const consultaAtual = useRef(0);
  useEffect(() => () => {
    if (esperaDaConsulta.current) clearTimeout(esperaDaConsulta.current);
  }, []);

  function mudarWhatsapp(valor: string) {
    setWhatsapp(valor);
    const digitos = valor.replace(/\D/g, "");
    if (esperaDaConsulta.current) clearTimeout(esperaDaConsulta.current);
    const minha = ++consultaAtual.current;

    setSemCadastro(false);
    if (digitos.length < 10) {
      setReconhecido(null);
      setConsultando(false);
      setAnterioresAbertos(false);
      return;
    }
    setConsultando(true);
    esperaDaConsulta.current = setTimeout(async () => {
      const r = await buscarClienteParaBalcao(digitos);
      // Só a última digitação vale: resposta atrasada não troca o cliente.
      if (minha !== consultaAtual.current) return;
      setConsultando(false);
      if (!r.ok || !r.encontrado) {
        setReconhecido(null);
        setAnterioresAbertos(false);
        if (r.ok) setSemCadastro(true);
        return;
      }
      const { ok: _ok, encontrado: _encontrado, ...dados } = r;
      setReconhecido(dados);
      setAnterioresAbertos(
        !dados.cliente.bloqueado && (dados.ultimo_pedido !== null || dados.mais_pedidos.length > 0),
      );
      if (dados.cliente.bloqueado) return;

      // Preenche só o que ainda está vazio: nunca sobrescreve o que o
      // atendente já digitou.
      const agora = atual.current;
      if (agora.nome.trim() === "") setNome(dados.cliente.nome);
      const preferido = dados.enderecos[0];
      if (agora.modalidade === "delivery" && agora.logradouro.trim() === "" && preferido) {
        aplicarEndereco(preferido);
      }
      const habitual = dados.pagamento_habitual;
      if (agora.formaId === "" && habitual && agora.formas.some((f) => f.id === habitual.forma_id)) {
        setFormaId(habitual.forma_id);
      }
    }, 350);
  }

  const bloqueado = reconhecido?.cliente.bloqueado === true;
  const forma = formas.find((f) => f.id === formaId) ?? null;

  // Soma dos valores que o servidor calculou item a item. Conferência, não
  // autoridade: a criação recalcula tudo.
  const subtotal = itens.reduce((s, i) => s + i.total, 0);

  const enderecoCompleto =
    logradouro.trim().length > 1 &&
    numero.trim().length > 0 &&
    bairro.trim().length > 1 &&
    cidade.trim().length > 1 &&
    /^[A-Za-z]{2}$/.test(uf);

  // O WhatsApp é opcional em todo pedido do painel, em retirada e em entrega
  // (D-2026-10-22-156, D-2026-10-23-157 e D-2026-12-19-204). Digitado pela
  // metade continua barrando — número errado não vira pedido sem cliente.
  const whatsappOk = whatsappDigitos.length === 0 || whatsappDigitos.length >= 10;

  const clienteCompleto =
    nome.trim().length >= 2 &&
    whatsappOk &&
    !bloqueado &&
    (modalidade === "pickup" || enderecoCompleto);

  const taxaManualValor = (() => {
    const n = Number(taxaManual.replace(/\s/g, "").replace(",", "."));
    return taxaManual.trim() !== "" && Number.isFinite(n) && n >= 0 && n <= 500
      ? Math.round(n * 100) / 100
      : null;
  })();
  const usarTaxaManual =
    modalidade === "delivery" && rotaFalhou && contexto?.podeInformarTaxa === true && taxaManualValor !== null;

  const taxaTrocadaValor = (() => {
    const n = Number(taxaTrocada.replace(/\s/g, "").replace(",", "."));
    return taxaTrocada.trim() !== "" && Number.isFinite(n) && n >= 0 && n <= 500
      ? Math.round(n * 100) / 100
      : null;
  })();
  const motivoDaTrocaTexto =
    motivoDaTroca === "Outro" ? motivoOutro.trim() : motivoDaTroca;
  // Só vale com a taxa calculada na tela, valor e motivo preenchidos.
  const usarTrocaDaTaxa =
    modalidade === "delivery" &&
    !usarTaxaManual &&
    trocandoTaxa &&
    contexto?.podeInformarTaxa === true &&
    cotacao?.ok === true &&
    taxaTrocadaValor !== null &&
    taxaTrocadaValor !== cotacao.taxa &&
    motivoDaTrocaTexto.length >= 3;
  const taxaInformada = usarTaxaManual ? taxaManualValor : usarTrocaDaTaxa ? taxaTrocadaValor : null;

  // O que falta para lançar, dito com todas as letras: o botão desabilitado
  // sozinho não explica nada (era o caso do CEP sem cidade). Cada falta sabe
  // em que passo e em que campo está, para a tela levar a pessoa até lá
  // (D-2026-11-19-191). `curto` é o nome usado no resumo ao lado.
  const entrega = modalidade === "delivery";
  const trocaAberta = trocandoTaxa && cotacao?.ok === true;
  const pendencias = [
    bloqueado
      ? falta("cliente", CAMPOS.whatsapp, "cliente bloqueado", "Cliente bloqueado: não dá para lançar pedido para este WhatsApp.")
      : null,
    !whatsappOk
      ? falta(
          "cliente",
          CAMPOS.whatsapp,
          "WhatsApp",
          whatsappDigitos.length === 0
            ? "Informe o WhatsApp do cliente."
            : "WhatsApp incompleto: use DDD e número.",
        )
      : null,
    nome.trim().length < 2 ? falta("cliente", CAMPOS.nome, "nome do cliente", "Informe o nome do cliente.") : null,
    entrega && logradouro.trim().length <= 1 ? falta("cliente", CAMPOS.rua, "rua", "Informe a rua.") : null,
    entrega && numero.trim().length === 0 ? falta("cliente", CAMPOS.numero, "número", "Informe o número.") : null,
    entrega && bairro.trim().length <= 1 ? falta("cliente", CAMPOS.bairro, "bairro", "Informe o bairro.") : null,
    entrega && cidade.trim().length <= 1 ? falta("cliente", CAMPOS.cidade, "cidade", "Informe a cidade.") : null,
    entrega && !/^[A-Za-z]{2}$/.test(uf) ? falta("cliente", CAMPOS.uf, "UF", "UF com 2 letras.") : null,
    trocaAberta && taxaTrocadaValor === null
      ? falta("cliente", CAMPOS.novaTaxa, "nova taxa", "Informe a nova taxa.")
      : null,
    trocaAberta && cotacao?.ok && taxaTrocadaValor !== cotacao.taxa && motivoDaTrocaTexto.length < 3
      ? motivoDaTroca === "Outro"
        ? falta("cliente", CAMPOS.motivoOutro, "motivo da troca da taxa", "Descreva o motivo da troca da taxa.")
        : falta("cliente", CAMPOS.motivoDaTroca, "motivo da troca da taxa", "Escolha o motivo da troca da taxa.")
      : null,
    itens.length === 0 ? falta("itens", CAMPOS.busca, "itens", "Adicione ao menos um item.") : null,
    forma === null ? falta("pagamento", CAMPOS.forma, "forma de pagamento", "Escolha a forma de pagamento.") : null,
    precisaTroco && trocoPara.trim() === ""
      ? falta("pagamento", CAMPOS.troco, "troco para quanto", "Informe para quanto é o troco.")
      : null,
  ].filter((x): x is Falta => x !== null);
  // A mensagem de cada campo, só depois da primeira tentativa: campo vazio no
  // começo não é erro, é o que ainda vai ser preenchido.
  const erroDo = (campo: string) =>
    mostrarFaltas ? (pendencias.find((p) => p.campo === campo)?.texto ?? null) : null;

  // Fechar a janela da taxa sem nova taxa é desistir da troca: senão o pedido
  // ficaria preso esperando um valor que ninguém vai digitar.
  function fecharTaxa() {
    if (trocandoTaxa && taxaTrocada.trim() === "") {
      setTrocandoTaxa(false);
      setMotivoDaTroca("");
      setMotivoOutro("");
    }
    setTaxaAberta(false);
  }

  const trocaIncompleta =
    trocandoTaxa && cotacao?.ok === true && !usarTrocaDaTaxa && taxaTrocadaValor !== cotacao.taxa;
  const podeLancar =
    criado === null &&
    !trocaIncompleta &&
    !enviando &&
    itens.length > 0 &&
    clienteCompleto &&
    forma !== null &&
    (!precisaTroco || trocoPara.trim() !== "");

  /**
   * Faltou algo obrigatório: diz o quê e leva ao primeiro campo, trocando de
   * passo se preciso (D-2026-11-19-191). O aviso do rodapé pode ser fechado
   * para a pessoa preencher com a tela livre (D-2026-12-19-205).
   */
  function irParaOQueFalta(faltas: Falta[]) {
    const primeira = faltas[0];
    if (!primeira) return;
    setMostrarFaltas(true);
    setAvisoDeFaltas(true);
    if ([CAMPOS.rua, CAMPOS.numero, CAMPOS.bairro, CAMPOS.cidade, CAMPOS.uf].includes(primeira.campo as never)) {
      salvoAntesDoNovo.current = null;
      setEnderecoAberto(true);
    }
    if ([CAMPOS.novaTaxa, CAMPOS.motivoDaTroca, CAMPOS.motivoOutro].includes(primeira.campo as never)) {
      setTaxaAberta(true);
    }
    if (emModal && primeira.etapa !== etapa) mudarEtapa(primeira.etapa);
    focarCampoDepoisDeDesenhar(primeira.campo);
  }

  function avancar() {
    const proxima = ETAPAS[indiceDaEtapa + 1]?.valor;
    if (proxima === undefined) return;
    const faltas = pendencias.filter((p) => p.etapa === etapa);
    if (faltas.length > 0) {
      irParaOQueFalta(faltas);
      return;
    }
    mudarEtapa(proxima);
  }

  function tentarLancar() {
    if (enviando || criado !== null) return;
    if (pendencias.length > 0) {
      irParaOQueFalta(pendencias);
      return;
    }
    lancar();
  }

  function lancar() {
    if (!podeLancar || forma === null || criado !== null) return;
    setErro(null);
    chaveDaTentativa.current ??= crypto.randomUUID();

    iniciar(async () => {
      const r = await criarPedidoManual({
        idempotency_key: chaveDaTentativa.current,
        origem,
        modalidade,
        cliente: { nome: nome.trim(), whatsapp: whatsappDigitos.length === 0 ? "" : whatsapp.trim() },
        endereco:
          modalidade === "delivery"
            ? {
                // O servidor só aproveita o endereço salvo se ele for deste
                // cliente e estiver igual ao digitado.
                id: enderecoSalvoId,
                logradouro: logradouro.trim(),
                numero: numero.trim(),
                complemento: complemento.trim() || null,
                bairro: bairro.trim(),
                cidade: cidade.trim(),
                uf: uf.trim().toUpperCase(),
                cep: cep.trim() || null,
                referencia: referencia.trim() || null,
              }
            : null,
        itens: itens.map((i) => ({
          linha: i.linha,
          produto_id: i.produtoId,
          variacao_id: i.variacaoId,
          sabores: i.sabores,
          borda_id: i.bordaId,
          adicionais: i.adicionais,
          observacao: i.observacao,
          quantidade: i.quantidade,
        })),
        pagamento: {
          forma_id: forma.id,
          bandeira_id: null,
          precisa_troco: precisaTroco,
          troco_para: precisaTroco ? Number(trocoPara.replace(",", ".")) : null,
        },
        observacao_geral: observacao.trim() || null,
        taxa_manual: taxaInformada,
        motivo_taxa_manual: usarTrocaDaTaxa ? motivoDaTrocaTexto : null,
      });

      if (!r.ok) {
        setErro(r.erro);
        // Falha de ROTA (não de área): abre a opção da taxa à mão.
        if (modalidade === "delivery" && (r.rota_indisponivel || r.endereco_ambiguo)) {
          setRotaFalhou(true);
        }
        return;
      }
      setCriado({ numero: r.numero, token: r.token, status: r.status });
      router.replace(`/admin/pedidos?lancado=${r.numero}&situacao=${encodeURIComponent(r.status)}`);
    });
  }

  // A taxa que vale na tela, em texto e em número: a informada à mão, a trocada
  // com motivo, a cotada, ou nada ainda. Usada no bloco do pagamento e no
  // resumo, para os dois dizerem sempre a mesma coisa.
  const taxaDaTela: number | null =
    modalidade === "pickup"
      ? 0
      : usarTaxaManual && taxaManualValor !== null
        ? taxaManualValor
        : usarTrocaDaTaxa && taxaTrocadaValor !== null
          ? taxaTrocadaValor
          : cotacao?.ok
            ? cotacao.taxa
            : null;
  const textoDaTaxa =
    modalidade === "pickup"
      ? "retirada"
      : usarTaxaManual && taxaManualValor !== null
        ? `${formatBRL(taxaManualValor)} (informada)`
        : usarTrocaDaTaxa && taxaTrocadaValor !== null
          ? `${formatBRL(taxaTrocadaValor)} (trocada)`
          : cotacao?.ok
            ? formatBRL(cotacao.taxa)
            : cotando
              ? "calculando…"
              : "calculada ao lançar";
  const enderecoDoResumo =
    logradouro.trim() !== ""
      ? [
          `${logradouro.trim()}${numero.trim() !== "" ? `, ${numero.trim()}` : ""}`,
          bairro.trim(),
        ]
          .filter(Boolean)
          .join(" — ")
      : null;

  const indiceDaEtapa = ETAPAS.findIndex((item) => item.valor === etapa);

  /**
   * TECLADO — para quem atende de mãos no teclado, com o cliente na linha:
   *  - Enter num campo: vai para o próximo campo do passo; no último, com o
   *    passo completo, avança para o seguinte;
   *  - Ctrl+Enter: avança de passo e, no último, lança o pedido;
   *  - "/" no passo dos itens: pula para a busca de produto.
   * Lançar nunca é um Enter solto: só Ctrl+Enter, para um Enter dado no campo
   * errado não mandar o pedido. As mesmas travas do botão valem aqui (`podeLancar`,
   * `clienteCompleto`), e o servidor confere de novo ao lançar.
   */
  function aoTeclar(evento: React.KeyboardEvent<HTMLDivElement>) {
    if (!emModal || evento.nativeEvent.isComposing) return;
    const alvo = evento.target as HTMLElement;
    const proxima = ETAPAS[indiceDaEtapa + 1]?.valor;
    const etapaCompleta =
      etapa === "cliente" ? clienteCompleto : etapa === "itens" ? itens.length > 0 : podeLancar;

    if (evento.key === "Enter" && (evento.ctrlKey || evento.metaKey)) {
      evento.preventDefault();
      // As mesmas regras dos botões: com algo faltando, leva até lá.
      if (proxima !== undefined) avancar();
      else tentarLancar();
      return;
    }

    const emCampoDeTexto =
      alvo instanceof HTMLInputElement || alvo instanceof HTMLTextAreaElement || alvo instanceof HTMLSelectElement;
    if (evento.key === "/" && etapa === "itens" && !emCampoDeTexto) {
      evento.preventDefault();
      document.getElementById("busca-produto")?.focus();
      return;
    }

    // Os itens têm o Enter deles (abrir o primeiro resultado da busca).
    if (evento.key !== "Enter" || etapa === "itens" || !(alvo instanceof HTMLInputElement)) return;
    if (evento.shiftKey || evento.altKey) return;
    const campos = Array.from(
      evento.currentTarget.querySelectorAll<HTMLInputElement>("input:not([type=hidden]):not([disabled])"),
    ).filter((c) => c.offsetParent !== null);
    const seguinte = campos[campos.indexOf(alvo) + 1];
    if (seguinte !== undefined) {
      evento.preventDefault();
      seguinte.focus();
    } else if (etapa === "cliente" && etapaCompleta && proxima !== undefined) {
      evento.preventDefault();
      mudarEtapa(proxima);
    }
  }
  const classeDaEtapa = (alvo: EtapaNovoPedido) =>
    emModal && etapa !== alvo ? "hidden" : emModal ? "motion-tab-in" : "";

  // Blocos do formulário: os mesmos campos servem ao modal, à página e à
  // tela inteira (D-2026-12-12-198), só arrumados de outro jeito.
  const botoesModalidade = (
  <div className="flex gap-2">
    {(["delivery", "pickup"] as const).map((m) => (
      <button
        key={m}
        type="button"
        onClick={() => {
          setModalidade(m);
          setFormaId("");
        }}
        aria-pressed={modalidade === m}
        className={[
          "motion-interactive min-h-touch-cta flex-1 cursor-pointer rounded-12 border-[1.5px] px-3 text-[15px] font-semibold transition-colors",
          modalidade === m
            ? "border-brand-red bg-cta text-cta-fg"
            : "border-border-shalon bg-surface text-ink",
        ].join(" ")}
      >
        {m === "delivery" ? "Entrega" : "Retirada"}
      </button>
    ))}
  </div>
  );
  const blocoCliente = (
  <fieldset className={`m-0 flex flex-col gap-3 rounded-16 border border-border-shalon bg-surface p-4 ${classeDaEtapa("cliente")}`}>
    <legend className="px-1 text-[15px] font-bold text-ink">Cliente</legend>
    {/* WhatsApp primeiro: o cliente já cadastrado é reconhecido por ele e
        traz nome, endereço e pagamento habitual — o nome só é digitado
        quando o cliente é novo. */}
    <Input
      id={CAMPOS.whatsapp}
      erro={erroDo(CAMPOS.whatsapp)}
      label="WhatsApp (opcional)"
      value={whatsapp}
      onChange={(e) => mudarWhatsapp(e.target.value)}
      inputMode="tel"
      maxLength={24}
      placeholder="(00) 00000-0000"
      // Sem texto fixo embaixo (D-2026-12-19-207): a explicação fica no "i"
      // ao lado do rótulo, para quem quiser ver.
      info="Opcional. Sem o WhatsApp, o pedido não entra no histórico do cliente, não pode ir para o fiado e o endereço não fica salvo. Cliente já cadastrado é reconhecido por ele."
    />
    {consultando ? (
      <p className="m-0 text-[12.5px] text-muted" role="status">
        Procurando cliente…
      </p>
    ) : reconhecido !== null ? (
      <ResumoDoCliente dados={reconhecido} />
    ) : null}
    <Input
      id={CAMPOS.nome}
      erro={erroDo(CAMPOS.nome)}
      label="Nome"
      value={nome}
      onChange={(e) => setNome(e.target.value)}
      maxLength={120}
    />
  </fieldset>
  );
  // O endereço em três peças (D-2026-12-19-208): a tela inteira as arruma na
  // faixa do cliente; o modal e a página continuam com o bloco de sempre.
  // Na tela larga (modal do desktop ou tela inteira) o endereço cabe em menos linhas.
  const compacto = emModal || telaCheia;
  const enderecosSalvos = (
    <>
      {reconhecido !== null && !bloqueado && reconhecido.enderecos.length > 0 ? (
        <EnderecosSalvos
          enderecos={reconhecido.enderecos}
          selecionado={enderecoSalvoId}
          aoEscolher={aplicarEndereco}
        />
      ) : null}
    </>
  );
  const camposDoCep = (
    <>
      <div className={compacto ? "lg:max-w-[260px]" : undefined}>
      <Input
        label="CEP (opcional)"
        value={cep}
        onChange={(e) => {
          setCep(e.target.value);
          void preencherPeloCep(e.target.value);
        }}
        inputMode="numeric"
        maxLength={12}
        {...(buscandoCep
          ? { hint: "Buscando o endereço…" }
          : avisoCep
            ? { hint: avisoCep }
            : {})}
        info="Se souber, comece por aqui: a gente completa rua, bairro e cidade."
      />
      </div>
    </>
  );
  const camposDaRua = (
    <>
      {/* Em grade de 12 colunas: no celular as linhas de sempre (rua e
          número, bairro, cidade e UF…); no modal do desktop, três linhas
          em vez de cinco. */}
      <div className="grid grid-cols-12 gap-x-3 gap-y-3">
        <div className="col-span-9">
          <Input id={CAMPOS.rua} erro={erroDo(CAMPOS.rua)} label="Rua" value={logradouro} onChange={(e) => setLogradouro(e.target.value)} maxLength={160} />
        </div>
        <div className="col-span-3">
          <Input id={CAMPOS.numero} erro={erroDo(CAMPOS.numero)} label="Número" value={numero} onChange={(e) => setNumero(e.target.value)} maxLength={20} />
        </div>
        <div className={`col-span-12 ${compacto ? "lg:col-span-5" : ""}`}>
          <Input id={CAMPOS.bairro} erro={erroDo(CAMPOS.bairro)} label="Bairro" value={bairro} onChange={(e) => setBairro(e.target.value)} maxLength={80} />
        </div>
        <div className={`col-span-9 ${compacto ? "lg:col-span-5" : ""}`}>
          <Input id={CAMPOS.cidade} erro={erroDo(CAMPOS.cidade)} label="Cidade" value={cidade} onChange={(e) => setCidade(e.target.value)} maxLength={80} />
        </div>
        <div className={`col-span-3 ${compacto ? "lg:col-span-2" : ""}`}>
          <Input
            id={CAMPOS.uf}
            erro={erroDo(CAMPOS.uf)}
            label="UF"
            value={uf}
            onChange={(e) => setUf(e.target.value.toUpperCase().slice(0, 2))}
            maxLength={2}
          />
        </div>
        <div className={`col-span-12 ${compacto ? "lg:col-span-6" : ""}`}>
          <Input
            label="Complemento"
            value={complemento}
            onChange={(e) => setComplemento(e.target.value)}
            maxLength={80}
            info="Não entra no cálculo da distância."
          />
        </div>
        <div className={`col-span-12 ${compacto ? "lg:col-span-6" : ""}`}>
          <Input
            label="Ponto de referência"
            value={referencia}
            onChange={(e) => setReferencia(e.target.value)}
            maxLength={160}
            info="Não entra no cálculo da distância."
          />
        </div>
      </div>
    </>
  );
  const avisosDaTaxaNoEndereco = (
    <>
      {taxaCombinada ? (
        <p className="m-0 rounded-12 border border-tib bg-ti px-3 py-2 text-[13px] text-tif">
          <span className="font-semibold">
            Taxa combinada para este endereço: {formatBRL(taxaCombinada.valor)}
          </span>
          {taxaCombinada.motivo ? ` · ${taxaCombinada.motivo}` : ""}. Já vem aplicada; dá para
          trocar abaixo.
        </p>
      ) : null}
      {/* Rota não localizada: a taxa à mão fica aqui, entre o CEP e o
          endereço — onde a atendente está olhando (D-2026-10-16-141). */}
      {rotaFalhou && contexto?.podeInformarTaxa ? (
        <div className="rounded-12 border border-twb bg-tw p-3">
          <p className="m-0 text-[13.5px] font-semibold text-twf">
            Não localizamos esse endereço no mapa.
          </p>
          <p className="m-0 mt-1 text-[12.5px] text-twf">
            Confira os dados abaixo ou informe a taxa combinada com o cliente. Ela fica
            registrada como taxa informada à mão.
          </p>
          <div className="mt-2 max-w-[220px]">
            <Input
              label="Taxa de entrega (R$)"
              value={taxaManual}
              onChange={(e) => setTaxaManual(e.target.value)}
              inputMode="decimal"
              placeholder="Ex.: 8,00"
              maxLength={8}
            />
          </div>
        </div>
      ) : null}
    </>
  );
  const formularioDeEndereco = (
    <>
      {camposDoCep}
      {avisosDaTaxaNoEndereco}
      {camposDaRua}
    </>
  );
  const statusDaTaxa =
    modalidade !== "delivery" ? null : (
    <>
      {/* Prévia da taxa, logo abaixo do endereço. */}
      {cotando ? (
        <p role="status" className="m-0 rounded-12 bg-elev px-3 py-2.5 text-[13.5px] text-ink-2">
          Calculando a taxa de entrega…
        </p>
      ) : cotacao?.ok ? (
        <div role="status" className="rounded-12 border border-tgb bg-tg px-3 py-2.5">
          <p className="m-0 flex items-baseline justify-between gap-3 text-[14.5px] font-bold text-tgf">
            <span>Taxa de entrega</span>
            <span className="tabular-nums">{formatBRL(cotacao.taxa)}</span>
          </p>
          <p className="m-0 mt-0.5 text-[12.5px] text-tgf">
            {cotacao.distancia_km.toFixed(1).replace(".", ",")} km de rota
            {cotacao.exige_aprovacao ? " · acima do raio automático: vai pedir aprovação da entrega" : ""}
          </p>
          {contexto?.podeInformarTaxa ? (
            trocandoTaxa ? (
              <div className="mt-2.5 flex flex-col gap-2 border-t border-tgb pt-2.5">
                <div className="grid gap-2 sm:grid-cols-[160px_1fr]">
                  <Input
                    id={CAMPOS.novaTaxa}
                    erro={erroDo(CAMPOS.novaTaxa)}
                    label="Nova taxa (R$)"
                    value={taxaTrocada}
                    onChange={(e) => setTaxaTrocada(e.target.value)}
                    inputMode="decimal"
                    placeholder="Ex.: 4,00"
                    maxLength={8}
                  />
                  <div id={CAMPOS.motivoDaTroca}>
                    <SelectMenu
                      label="Motivo da troca"
                      valor={motivoDaTroca}
                      aoMudar={setMotivoDaTroca}
                      placeholder="Escolha o motivo"
                      opcoes={MOTIVOS_DE_TROCA_DA_TAXA.map((m) => ({ valor: m, texto: m }))}
                    />
                    <ErroDoCampo texto={erroDo(CAMPOS.motivoDaTroca)} />
                  </div>
                </div>
                {motivoDaTroca === "Outro" ? (
                  <Input
                    id={CAMPOS.motivoOutro}
                    erro={erroDo(CAMPOS.motivoOutro)}
                    label="Descreva o motivo"
                    value={motivoOutro}
                    onChange={(e) => setMotivoOutro(e.target.value)}
                    maxLength={160}
                  />
                ) : null}
                <p className="m-0 text-[12px] text-tgf">
                  Fica registrado no pedido, com a taxa calculada ({formatBRL(cotacao.taxa)}) e o motivo.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setTrocandoTaxa(false);
                    setTaxaTrocada("");
                    setMotivoDaTroca("");
                    setMotivoOutro("");
                  }}
                  className="min-h-touch cursor-pointer self-start border-0 bg-transparent p-0 text-[13px] font-semibold text-tgf underline underline-offset-2"
                >
                  Manter a taxa calculada
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setTrocandoTaxa(true)}
                className="mt-1.5 min-h-touch cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-tgf underline underline-offset-2"
              >
                Trocar a taxa
              </button>
            )
          ) : null}
        </div>
      ) : cotacao && !cotacao.ok ? (
        <p role="alert" className="m-0 rounded-12 bg-td px-3 py-2.5 text-[13px] font-semibold text-tdf">
          {cotacao.erro}
          {cotacao.motivo === "fora_de_area" && typeof cotacao.distancia_km === "number"
            ? ` Distância calculada: ${cotacao.distancia_km.toFixed(1).replace(".", ",")} km${
                typeof cotacao.distancia_maxima_km === "number"
                  ? ` (atendemos até ${cotacao.distancia_maxima_km.toString().replace(".", ",")} km)`
                  : ""
              }.`
            : ""}
          {cotacao.motivo !== "fora_de_area" && contexto?.podeInformarTaxa
            ? taxaCombinada
              ? " Usando a taxa combinada deste endereço."
              : " Informe a taxa no campo logo abaixo do CEP."
            : ""}
        </p>
      ) : null}
    </>
  );
  const blocoEndereco = modalidade === "delivery" ? (
    <fieldset className={`m-0 flex flex-col gap-3 rounded-16 border border-border-shalon bg-surface p-4 ${classeDaEtapa("cliente")}`}>
      <legend className="px-1 text-[15px] font-bold text-ink">Endereço de entrega</legend>
      {enderecosSalvos}
      {formularioDeEndereco}
      {statusDaTaxa}
      {!cotando && !cotacao ? (
        <p className="m-0 text-[12.5px] text-muted">
          Com rua, número, bairro e cidade preenchidos, a taxa aparece aqui.
        </p>
      ) : null}
    </fieldset>
  ) : null;
  const blocoPagamento = (
  <fieldset className={`m-0 flex flex-col gap-3 rounded-16 border border-border-shalon bg-surface p-4 ${classeDaEtapa("pagamento")}`}>
    <legend className="px-1 text-[15px] font-bold text-ink">Pagamento esperado</legend>
    {formas.length === 0 ? (
      <p className="m-0 text-[14px] text-ink-2">
        Nenhuma forma de pagamento disponível para esta modalidade.
      </p>
    ) : (
      <>
        <div id={CAMPOS.forma}>
          <SelectMenu
            label="Forma"
            valor={formaId}
            aoMudar={(valor) => {
              setFormaId(valor);
              setPrecisaTroco(false);
            }}
            opcoes={[
              { valor: "", texto: "Escolha…" },
              ...formas.map((f) => ({ valor: f.id, texto: f.nome })),
            ]}
          />
          <ErroDoCampo texto={erroDo(CAMPOS.forma)} />
        </div>

        {forma?.exige_bandeira ? <BandeirasAceitas bandeiras={forma.bandeiras} /> : null}

        {reconhecido?.pagamento_habitual && !bloqueado ? (
          <p className="m-0 text-[12.5px] text-ink-2">
            Costuma pagar com {reconhecido.pagamento_habitual.forma}
            {reconhecido.pagamento_habitual.pede_troco ? ", e costuma pedir troco" : ""}.
            Confirme com o cliente.
          </p>
        ) : null}

        {forma?.permite_troco ? (
          <div>
            <label className="flex min-h-touch cursor-pointer items-center gap-2 text-[14.5px] text-ink">
              <input
                type="checkbox"
                checked={precisaTroco}
                onChange={(e) => setPrecisaTroco(e.target.checked)}
                className="size-[18px]"
              />
              Precisa de troco
            </label>
            {precisaTroco ? (
              <Input
                id={CAMPOS.troco}
                erro={erroDo(CAMPOS.troco)}
                label="Troco para quanto?"
                value={trocoPara}
                onChange={(e) => setTrocoPara(e.target.value)}
                inputMode="decimal"
              />
            ) : null}
          </div>
        ) : null}

        <p className="m-0 text-[12px] text-muted">
          Isto é o pagamento ESPERADO. O recebido de fato é registrado no caixa.
        </p>
      </>
    )}
  </fieldset>
  );
  const blocoObservacao = (
  <fieldset className={`m-0 rounded-16 border border-border-shalon bg-surface p-4 ${classeDaEtapa("pagamento")}`}>
    <legend className="px-1 text-[15px] font-bold text-ink">Observação</legend>
    <Textarea
      label="Observação do pedido"
      value={observacao}
      onChange={(e) => setObservacao(e.target.value)}
      maxLength={500}
      rows={2}
    />
  </fieldset>
  );
  const listaDeItens = itens.length === 0 ? (
    <>
      <p className="m-0 mb-3 text-[13.5px] text-ink-2">
        Nenhum item ainda. Procure o produto abaixo e configure como o cliente pediu.
      </p>
      <ErroDoCampo texto={erroDo(CAMPOS.busca)} />
    </>
  ) : (
    <ul className="m-0 mb-3 list-none p-0">
      {itens.map((i) => (
        <li
          key={i.linha}
          className="border-b border-border-shalon py-2 last:border-0"
        >
          <div className="flex justify-between gap-3">
            <span className="text-[14.5px] font-semibold text-ink">
              {i.quantidade}× {i.nome}
            </span>
            <span className="whitespace-nowrap tabular-nums text-[14.5px] text-ink">
              {formatBRL(i.total)}
            </span>
          </div>
          {i.rotulos.map((r) => (
            <p key={r} className="m-0 text-[12.5px] text-ink-2">
              {r}
            </p>
          ))}
          {i.observacao ? (
            <p className="m-0 text-[12.5px] italic text-twf">“{i.observacao}”</p>
          ) : null}
          <button
            type="button"
            onClick={() => setItens((lista) => lista.filter((x) => x.linha !== i.linha))}
            className="mt-1 min-h-touch cursor-pointer border-0 bg-transparent p-0 text-[12.5px] font-semibold text-danger"
          >
            Remover
          </button>
        </li>
      ))}
    </ul>
  );
  const temAnteriores =
    reconhecido !== null &&
    !reconhecido.cliente.bloqueado &&
    (reconhecido.ultimo_pedido !== null || reconhecido.mais_pedidos.length > 0);
  const atalhosNoPopup = reconhecido !== null ? (
    <AtalhosDoCliente
      key={reconhecido.cliente.id}
      dados={reconhecido}
      embutido
      aoAdicionar={(novos) => setItens((lista) => [...lista, ...novos])}
    />
  ) : null;
  const atalhosDoCliente = reconhecido !== null ? (
    <AtalhosDoCliente
      key={reconhecido.cliente.id}
      dados={reconhecido}
      aoAdicionar={(novos) => setItens((lista) => [...lista, ...novos])}
    />
  ) : null;
  /*
   * FAIXA DO CLIENTE da tela inteira (D-2026-12-19-208), no alto do cardápio:
   * telefone com "+ Novo cliente" ao lado, nome e taxa; embaixo o endereço
   * (entrega). Achado o cliente pelo telefone, nome, endereço e taxa se
   * preenchem como antes. Ocupa a largura toda da tela (D-2026-12-19-210).
   */
  const rotuloDaFaixa = "mb-[6px] block text-[14px] font-semibold text-ink";
  const faixaDoCliente = (
    <section aria-label="Cliente" className="flex flex-col rounded-16 border border-border-shalon bg-surface">
      <div className="flex flex-col gap-3 p-4">
        <div
          className={[
            "grid items-start gap-3",
            modalidade === "delivery"
              ? "md:grid-cols-[minmax(180px,240px)_auto_minmax(0,1fr)_150px]"
              : "md:grid-cols-[minmax(180px,240px)_auto_minmax(0,1fr)]",
          ].join(" ")}
        >
          <Input
            id={CAMPOS.whatsapp}
            erro={erroDo(CAMPOS.whatsapp)}
            label="Telefone do cliente"
            value={whatsapp}
            onChange={(e) => mudarWhatsapp(e.target.value)}
            inputMode="tel"
            maxLength={24}
            placeholder="(00) 00000-0000"
            info="Opcional. Cliente já cadastrado é reconhecido pelo WhatsApp e traz nome, endereço e taxa. Sem ele, o pedido não entra no histórico do cliente nem pode ir para o fiado."
          />
          {reconhecido === null ? (
            <button
              type="button"
              onClick={() => {
                if (modalidade === "delivery") setEnderecoAberto(true);
                focarCampoDepoisDeDesenhar(CAMPOS.nome);
              }}
              className="motion-interactive inline-flex min-h-[50px] cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-12 md:mt-[27px] border border-border-shalon bg-surface px-4 text-[14px] font-semibold text-ink transition-colors hover:bg-elev"
            >
              <span aria-hidden="true" className="text-[17px] leading-none">+</span>
              Novo cliente
            </button>
          ) : (
            <span aria-hidden="true" className="hidden md:block" />
          )}
          {/* O nome diz se o cliente é novo, dentro do próprio campo; e, com
              cliente que já pediu, o popup de pedidos anteriores abre aqui
              (D-2026-12-19-212). */}
          <div className="relative">
            <Input
              id={CAMPOS.nome}
              erro={erroDo(CAMPOS.nome)}
              label="Nome do cliente"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              maxLength={120}
              placeholder={semCadastro ? "Cliente novo: digite o nome" : undefined}
              className={semCadastro || temAnteriores ? "pr-[136px]" : ""}
            />
            {semCadastro ? (
              <span className="pointer-events-none absolute right-3 top-[41px] rounded-pill bg-elev px-2.5 py-1 text-[12px] font-semibold text-ink-2">
                Não cadastrado
              </span>
            ) : temAnteriores ? (
              <button
                type="button"
                aria-expanded={anterioresAbertos}
                onClick={() => setAnterioresAbertos((v) => !v)}
                className="absolute right-[5px] top-[32px] inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-10 border-0 bg-elev px-2.5 text-[12.5px] font-semibold text-ink hover:bg-tn"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="h-4 w-4">
                  <path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M12 8v4l2.5 2.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
                Anteriores
              </button>
            ) : null}
            {anterioresAbertos && temAnteriores ? (
              <div
                role="dialog"
                aria-label="Pedidos anteriores do cliente"
                className="absolute right-0 top-full z-30 mt-2 w-[min(440px,calc(100vw-32px))] rounded-14 border border-border-shalon bg-surface p-4 shadow-[0_16px_40px_rgb(30_24_20/0.16)]"
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    setAnterioresAbertos(false);
                  }
                }}
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="m-0 text-[14px] font-bold text-ink">Pedidos anteriores</p>
                  <button
                    type="button"
                    onClick={() => setAnterioresAbertos(false)}
                    aria-label="Fechar"
                    className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-10 border-0 bg-transparent text-ink-2 hover:bg-elev"
                  >
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="h-[18px] w-[18px]">
                      <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                    </svg>
                  </button>
                </div>
                {atalhosNoPopup}
              </div>
            ) : null}
          </div>
          {modalidade === "delivery" ? (
            <div>
              <span className={rotuloDaFaixa}>Taxa de entrega</span>
              <p
                role="status"
                className="m-0 flex min-h-[50px] items-center rounded-12 border border-border-shalon bg-elev px-[14px] text-[16px] tabular-nums text-ink"
              >
                {cotando ? (
                  <span className="text-[14px] text-muted">calculando…</span>
                ) : taxaDaTela !== null ? (
                  formatBRL(taxaDaTela)
                ) : (
                  <span className="text-muted">R$ —</span>
                )}
              </p>
              {/* Trocar ou informar a taxa fica junto dela (D-2026-12-19-211). */}
              {contexto?.podeInformarTaxa && (cotacao?.ok || rotaFalhou) && !cotando ? (
                <button
                  type="button"
                  onClick={() => {
                    if (cotacao?.ok) setTrocandoTaxa(true);
                    setTaxaAberta(true);
                  }}
                  className="mt-1 min-h-[32px] cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-ink-2 underline underline-offset-2 hover:text-ink"
                >
                  {rotaFalhou ? "Informar taxa" : usarTrocaDaTaxa ? "Taxa trocada · ver" : "Trocar taxa"}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
        {consultando ? (
          <p className="m-0 text-[12.5px] text-muted" role="status">
            Procurando cliente…
          </p>
        ) : reconhecido !== null ? (
          <ResumoDoCliente dados={reconhecido} discreto />
        ) : null}
      </div>

      {modalidade === "delivery" ? (
        <div className="flex flex-col gap-2 border-t border-border-shalon p-4">
          <span className="text-[14px] font-semibold text-ink">Endereço de entrega</span>
          {/* Só o endereço da vez e, ao lado, "Novo endereço" (D-2026-12-19-211).
              Com mais de um salvo, o próprio endereço vira a lista para trocar. */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
            <div className="min-w-0 flex-1">
              {reconhecido !== null && !bloqueado && reconhecido.enderecos.length > 1 ? (
                <SelectMenu
                  label="Endereço de entrega"
                  labelOculto
                  valor={enderecoSalvoId ?? (enderecoDoResumo !== null ? "__digitado" : "")}
                  aoMudar={(valor) => {
                    const e = reconhecido.enderecos.find((x) => x.id === valor);
                    if (e) aplicarEndereco(e);
                  }}
                  placeholder="Escolha o endereço"
                  opcoes={[
                    ...reconhecido.enderecos.map((e) => ({
                      valor: e.id,
                      texto: `${descreverEndereco(e)}${e.preferido ? " · preferido" : ""}`,
                    })),
                    ...(enderecoSalvoId === null && enderecoDoResumo !== null
                      ? [{ valor: "__digitado", texto: `${enderecoDoResumo} · novo` }]
                      : []),
                  ]}
                />
              ) : enderecoDoResumo !== null ? (
                <p className="m-0 flex min-h-[50px] items-center rounded-12 border border-border-shalon bg-surface px-[14px] text-[15px] text-ink">
                  <span className="min-w-0 truncate">
                    {enderecoDoResumo}
                    {cidade.trim() !== "" ? <span className="text-ink-2"> · {cidade.trim()}{uf.trim() !== "" ? `/${uf.trim()}` : ""}</span> : null}
                  </span>
                </p>
              ) : (
                <p className="m-0 flex min-h-[50px] items-center rounded-12 border border-dashed border-border-shalon px-[14px] text-[14px] text-muted">
                  Nenhum endereço ainda
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                salvoAntesDoNovo.current = enderecoSalvoId;
                if (enderecoSalvoId !== null) aplicarEndereco(null);
                setEnderecoAberto(true);
              }}
              className="motion-interactive inline-flex min-h-[50px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-12 border border-border-shalon bg-surface px-4 text-[14px] font-semibold text-ink transition-colors hover:bg-elev"
            >
              <span aria-hidden="true" className="text-[17px] leading-none">+</span>
              {enderecoDoResumo !== null || (reconhecido?.enderecos.length ?? 0) > 0 ? "Novo endereço" : "Inserir endereço"}
            </button>
            {enderecoDoResumo !== null && enderecoSalvoId === null ? (
              <button
                type="button"
                onClick={() => {
                  salvoAntesDoNovo.current = null;
                  setEnderecoAberto(true);
                }}
                className="min-h-[50px] shrink-0 cursor-pointer rounded-12 border-0 bg-transparent px-3 text-[13.5px] font-semibold text-ink-2 underline underline-offset-2 hover:text-ink"
              >
                Editar
              </button>
            ) : null}
          </div>
          <ErroDoCampo texto={enderecoAberto ? null : (erroDo(CAMPOS.rua) ?? erroDo(CAMPOS.numero) ?? erroDo(CAMPOS.bairro) ?? erroDo(CAMPOS.cidade) ?? erroDo(CAMPOS.uf))} />
          {/* Só o que muda o pedido: distância acima do raio, fora de área,
              mapa sem rota. A taxa em si está no campo ao lado do nome. */}
          {cotacao?.ok && cotacao.exige_aprovacao ? (
            <p className="m-0 text-[12.5px] font-semibold text-twf">
              {cotacao.distancia_km.toFixed(1).replace(".", ",")} km · acima do raio automático: a entrega vai pedir aprovação.
            </p>
          ) : cotacao && !cotacao.ok ? (
            <p role="alert" className="m-0 rounded-10 bg-td px-3 py-2 text-[13px] font-semibold text-tdf">
              {cotacao.erro}
              {cotacao.motivo !== "fora_de_area" && contexto?.podeInformarTaxa && !usarTaxaManual
                ? " Use “Informar taxa”, ao lado do nome."
                : ""}
            </p>
          ) : null}
        </div>
      ) : null}

    </section>
  );
  /*
   * Pagamento na coluna do pedido (D-2026-12-19-210): uma lista de escolha,
   * logo acima do total — é ali que se fecha o pedido com o cliente.
   */
  const pagamentoDoPedido =
    formas.length === 0 ? (
      <p className="m-0 text-[13.5px] text-ink-2">Nenhuma forma de pagamento disponível para esta modalidade.</p>
    ) : (
      <div className="flex flex-col gap-2">
        <div id={CAMPOS.forma}>
          <SelectMenu
            label="Como o cliente vai pagar"
            valor={formaId}
            aoMudar={(valor) => {
              setFormaId(valor);
              setPrecisaTroco(false);
            }}
            placeholder={
              reconhecido?.pagamento_habitual && !bloqueado
                ? `Costuma pagar com ${reconhecido.pagamento_habitual.forma}`
                : "Escolha a forma"
            }
            opcoes={formas.map((f) => ({ valor: f.id, texto: f.nome }))}
          />
          <ErroDoCampo texto={erroDo(CAMPOS.forma)} />
        </div>
        {forma?.exige_bandeira ? <BandeirasAceitas bandeiras={forma.bandeiras} /> : null}
        {forma?.permite_troco ? (
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex min-h-touch cursor-pointer items-center gap-2 text-[14px] text-ink">
              <input
                type="checkbox"
                checked={precisaTroco}
                onChange={(e) => setPrecisaTroco(e.target.checked)}
                className="size-[18px]"
              />
              Precisa de troco
            </label>
            {precisaTroco ? (
              <div className="min-w-[150px] flex-1">
                <Input
                  id={CAMPOS.troco}
                  erro={erroDo(CAMPOS.troco)}
                  label="Troco para quanto?"
                  labelOculto
                  placeholder="Troco para R$…"
                  value={trocoPara}
                  onChange={(e) => setTrocoPara(e.target.value)}
                  inputMode="decimal"
                />
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  const observacaoNoPedido =
    observacaoAberta || observacao !== "" ? (
      <Textarea
        label="Observação do pedido"
        value={observacao}
        onChange={(e) => setObservacao(e.target.value)}
        maxLength={500}
        rows={2}
        autoFocus={observacao === ""}
      />
    ) : (
      <button
        type="button"
        onClick={() => setObservacaoAberta(true)}
        className="min-h-touch cursor-pointer self-start border-0 bg-transparent p-0 text-[13.5px] font-semibold text-ink-2 hover:text-ink"
      >
        + Observação do pedido
      </button>
    );
  const conteudoDoLancamento = (
  <>
  {/* Valores só com item no pedido (D-2026-12-19-206): sem item, "R$ 0,00"
      e "retirada" repetiam o que a tela já mostra. Na retirada, só o total;
      na entrega, itens + taxa + total. É prévia: o servidor recalcula. */}
  {itens.length > 0 ? (
    <div className="flex flex-col gap-1">
      {modalidade === "delivery" ? (
        <>
          <div className="flex justify-between text-[13.5px] text-ink-2">
            <span>Itens</span>
            <span className="tabular-nums">{formatBRL(subtotal)}</span>
          </div>
          <div className="flex justify-between text-[13.5px] text-ink-2">
            <span>Entrega</span>
            <span className="tabular-nums">{textoDaTaxa}</span>
          </div>
        </>
      ) : null}
      <div className="flex items-baseline justify-between text-ink">
        <span className="text-[15px] font-semibold">Total</span>
        <span className="font-display text-[20px] font-bold tabular-nums">
          {taxaDaTela !== null ? formatBRL(subtotal + taxaDaTela) : `${formatBRL(subtotal)} + entrega`}
        </span>
      </div>
    </div>
  ) : null}

  {erro !== null ? (
    <p
      role="alert"
      className="m-0 mt-3 rounded-10 bg-td px-3 py-2 text-[13px] font-semibold text-tdf"
    >
      {erro}
    </p>
  ) : null}

  {modalidade === "delivery" && rotaFalhou && !contexto?.podeInformarTaxa ? (
    <p className="m-0 mt-3 rounded-10 bg-tw px-3 py-2 text-[12.5px] font-semibold text-twf">
      Não deu para calcular a entrega até esse endereço. Confira o endereço, ou peça a
      quem tem permissão de alterar a taxa para lançar este pedido.
    </p>
  ) : null}

  {/* O QUE FALTA só aparece depois de clicar em Lançar com algo vazio
      (D-2026-12-19-204); antes, nada fixo no rodapé. O botão continua
      clicável: o clique é o que leva até o campo (D-2026-11-19-191). */}
  {!enviando && pendencias.length > 0 && avisoDeFaltas ? (
    <div role="alert" className="mt-3 flex items-start gap-2 rounded-12 border border-tdb bg-td py-2.5 pl-3 pr-1.5 text-[13px] text-tdf">
      <div className="min-w-0 flex-1">
        <p className="m-0 font-semibold">Para lançar, falta:</p>
        <ul className="m-0 mt-1 list-disc pl-5">
          {pendencias.map((p) => (
            <li key={p.campo}>{p.texto}</li>
          ))}
        </ul>
      </div>
      <button
        type="button"
        onClick={() => setAvisoDeFaltas(false)}
        aria-label="Fechar aviso"
        className="motion-interactive -mt-1 flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-10 border-0 bg-transparent text-tdf transition-colors hover:bg-tdb/40"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="h-[18px] w-[18px]">
          <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </button>
    </div>
  ) : null}

  <button
    type="button"
    disabled={enviando}
    onClick={tentarLancar}
    aria-keyshortcuts="Control+Enter"
    className="motion-interactive mt-3 flex min-h-[52px] w-full cursor-pointer items-center justify-center rounded-13 border-0 bg-cta text-[16px] font-semibold text-cta-fg transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:bg-tn disabled:text-muted disabled:opacity-100"
  >
    {enviando
      ? "Lançando…"
      : taxaInformada !== null
        ? `Lançar com taxa de ${formatBRL(taxaInformada)}`
        : "Lançar pedido"}
  </button>

  </>
  );

  /** Teclado da tela inteira: Ctrl+Enter lança e "/" vai para a busca. */
  function aoTeclarNaTela(evento: React.KeyboardEvent<HTMLDivElement>) {
    if (evento.nativeEvent.isComposing) return;
    const alvo = evento.target as HTMLElement;
    if (evento.key === "Enter" && (evento.ctrlKey || evento.metaKey)) {
      evento.preventDefault();
      tentarLancar();
      return;
    }
    const emCampoDeTexto =
      alvo instanceof HTMLInputElement || alvo instanceof HTMLTextAreaElement || alvo instanceof HTMLSelectElement;
    if (evento.key === "/" && !emCampoDeTexto) {
      evento.preventDefault();
      document.getElementById("busca-produto")?.focus();
    }
  }

  if (telaCheia) {
    const colunaAberta = detalheAberto || pedidoNoCelular;
    return (
      <div className="fixed inset-0 z-[75] flex flex-col bg-bg" onKeyDown={aoTeclarNaTela}>
        <header className="flex min-h-[64px] shrink-0 items-center gap-2 border-b border-border-shalon bg-surface px-2 sm:gap-3 sm:px-5">
          <Link
            href="/admin/pedidos"
            aria-label="Voltar para a fila de pedidos"
            className="flex min-h-touch min-w-touch items-center justify-center rounded-11 text-ink no-underline hover:bg-elev"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="h-5 w-5">
              <path d="m15 6-6 6 6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </Link>
          <h1 className="m-0 min-w-0 flex-1 truncate font-display text-[19px] font-extrabold text-ink sm:text-[22px]">
            Novo pedido
          </h1>
          <div role="group" aria-label="Como o cliente recebe" className="flex shrink-0 rounded-12 border border-border-shalon bg-elev p-1">
            {(["pickup", "delivery"] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={modalidade === m}
                title={m === "pickup" ? "O cliente retira no balcão" : "Entrega no endereço do cliente"}
                onClick={() => {
                  setModalidade(m);
                  setFormaId("");
                }}
                className={[
                  "min-h-[40px] cursor-pointer rounded-10 border-0 px-3 text-[14px] font-semibold transition-colors sm:px-4",
                  modalidade === m ? "bg-surface text-ink shadow-sm" : "bg-transparent text-ink-2 hover:text-ink",
                ].join(" ")}
              >
                {m === "pickup" ? "Balcão" : "Delivery"}
              </button>
            ))}
          </div>
        </header>

        {/* No computador: a faixa do cliente na largura toda e, abaixo, cardápio
            e pedido lado a lado, cada um com a sua rolagem. No celular rola
            tudo junto, e o pedido abre por cima (D-2026-12-19-210). */}
        <div className="scrollbar-subtle min-h-0 flex-1 overflow-y-auto lg:flex lg:flex-col lg:overflow-hidden">
        <div className="px-3 pt-4 sm:px-5 lg:max-h-[48vh] lg:shrink-0 lg:overflow-y-auto lg:pb-4">
          {faixaDoCliente}
        </div>
        <div className="lg:grid lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_420px] lg:border-t lg:border-border-shalon">
          <section aria-label="Cardápio" className="scrollbar-subtle flex flex-col gap-4 px-3 pb-[92px] pt-4 sm:px-5 lg:min-h-0 lg:overflow-y-auto lg:pb-6">
            <EscolherProduto
              aoAdicionar={(item) => setItens((lista) => [...lista, item])}
              destinoDoDetalhe={destinoDoDetalhe}
              aoMudarDetalhe={setDetalheAberto}
            />
          </section>

          {/* O PEDIDO, ou o detalhe do item que está sendo montado. No celular
              abre por cima do cardápio. */}
          <aside
            aria-label={detalheAberto ? "Montar item" : "Pedido"}
            className={[
              "min-h-0 flex-col border-l border-border-shalon bg-bg lg:static lg:flex",
              colunaAberta ? "fixed inset-x-0 bottom-0 top-[64px] z-10 flex" : "hidden",
            ].join(" ")}
          >
            <div
              ref={setDestinoDoDetalhe}
              className={detalheAberto ? "scrollbar-subtle min-h-0 flex-1 overflow-y-auto p-3 sm:p-4" : "hidden"}
            />
            {!detalheAberto ? (
              <>
                <div className="scrollbar-subtle flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 sm:p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="m-0 text-[17px] font-bold text-ink">
                      {modalidade === "delivery" ? "Delivery" : "Balcão"}{" "}
                      <span className="font-semibold text-muted">· {itens.length} {itens.length === 1 ? "item" : "itens"}</span>
                    </h2>
                    <button
                      type="button"
                      onClick={() => setPedidoNoCelular(false)}
                      className="min-h-touch cursor-pointer rounded-11 border-[1.5px] border-border-shalon bg-surface px-3 text-[13px] font-semibold text-ink lg:hidden"
                    >
                      ← Cardápio
                    </button>
                  </div>
                  {itens.length > 0 ? (
                    <div className="rounded-16 border border-border-shalon bg-surface px-4 pt-2">{listaDeItens}</div>
                  ) : (
                    <ErroDoCampo texto={erroDo(CAMPOS.busca)} />
                  )}
                  {observacaoNoPedido}
                </div>
                <div className="flex shrink-0 flex-col gap-3 border-t border-border-shalon bg-surface px-3 pb-[calc(12px+env(safe-area-inset-bottom))] pt-3 sm:px-4">
                  {pagamentoDoPedido}
                  <div>{conteudoDoLancamento}</div>
                </div>
              </>
            ) : null}
          </aside>
        </div>
        </div>

        {enderecoAberto ? (
          <JanelaDoPedido
            titulo="Endereço de entrega"
            aoFechar={() => {
              const anterior = reconhecido?.enderecos.find((e) => e.id === salvoAntesDoNovo.current);
              if (anterior) aplicarEndereco(anterior);
              salvoAntesDoNovo.current = null;
              setEnderecoAberto(false);
            }}
            rodape={
              <button
                type="button"
                onClick={() => {
                  salvoAntesDoNovo.current = null;
                  setEnderecoAberto(false);
                }}
                disabled={!enderecoCompleto}
                className="min-h-touch-cta w-full cursor-pointer rounded-13 border-0 bg-cta px-5 text-[15px] font-semibold text-cta-fg disabled:cursor-not-allowed disabled:bg-tn disabled:text-muted"
              >
                Usar este endereço
              </button>
            }
          >
            {camposDoCep}
            {avisosDaTaxaNoEndereco}
            {camposDaRua}
          </JanelaDoPedido>
        ) : null}

        {taxaAberta ? (
          <JanelaDoPedido
            titulo="Taxa de entrega"
            aoFechar={fecharTaxa}
            rodape={
              <button
                type="button"
                onClick={fecharTaxa}
                className="min-h-touch-cta w-full cursor-pointer rounded-13 border-0 bg-cta px-5 text-[15px] font-semibold text-cta-fg"
              >
                Pronto
              </button>
            }
          >
            {rotaFalhou ? (
              <>
                <p className="m-0 text-[13.5px] text-ink-2">
                  Não localizamos esse endereço no mapa. Informe a taxa combinada com o cliente; ela
                  fica registrada como taxa informada à mão.
                </p>
                <div className="max-w-[220px]">
                  <Input
                    label="Taxa de entrega (R$)"
                    value={taxaManual}
                    onChange={(e) => setTaxaManual(e.target.value)}
                    inputMode="decimal"
                    placeholder="Ex.: 8,00"
                    maxLength={8}
                    autoFocus
                  />
                </div>
              </>
            ) : cotacao?.ok ? (
              <>
                <p className="m-0 text-[13.5px] text-ink-2">
                  Calculada: <span className="font-semibold text-ink">{formatBRL(cotacao.taxa)}</span> ·{" "}
                  {cotacao.distancia_km.toFixed(1).replace(".", ",")} km de rota
                </p>
                <div className="grid gap-3 sm:grid-cols-[160px_1fr]">
                  <Input
                    id={CAMPOS.novaTaxa}
                    erro={erroDo(CAMPOS.novaTaxa)}
                    label="Nova taxa (R$)"
                    value={taxaTrocada}
                    onChange={(e) => setTaxaTrocada(e.target.value)}
                    inputMode="decimal"
                    placeholder="Ex.: 4,00"
                    maxLength={8}
                  />
                  <div id={CAMPOS.motivoDaTroca}>
                    <SelectMenu
                      label="Motivo da troca"
                      valor={motivoDaTroca}
                      aoMudar={setMotivoDaTroca}
                      placeholder="Escolha o motivo"
                      opcoes={MOTIVOS_DE_TROCA_DA_TAXA.map((m) => ({ valor: m, texto: m }))}
                    />
                    <ErroDoCampo texto={erroDo(CAMPOS.motivoDaTroca)} />
                  </div>
                </div>
                {motivoDaTroca === "Outro" ? (
                  <Input
                    id={CAMPOS.motivoOutro}
                    erro={erroDo(CAMPOS.motivoOutro)}
                    label="Descreva o motivo"
                    value={motivoOutro}
                    onChange={(e) => setMotivoOutro(e.target.value)}
                    maxLength={160}
                  />
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    setTrocandoTaxa(false);
                    setTaxaTrocada("");
                    setMotivoDaTroca("");
                    setMotivoOutro("");
                    setTaxaAberta(false);
                  }}
                  className="min-h-touch cursor-pointer self-start border-0 bg-transparent p-0 text-[13.5px] font-semibold text-ink-2 underline underline-offset-2"
                >
                  Manter a taxa calculada
                </button>
              </>
            ) : (
              <p className="m-0 text-[13.5px] text-ink-2">A taxa aparece quando o endereço estiver completo.</p>
            )}
          </JanelaDoPedido>
        ) : null}

        {/* Celular: o pedido fica a um toque, com o total já calculado. */}
        {!colunaAberta ? (
          <div className="fixed inset-x-0 bottom-0 z-[5] border-t border-border-shalon bg-surface px-3 pb-[calc(10px+env(safe-area-inset-bottom))] pt-2.5 lg:hidden">
            <button
              type="button"
              onClick={() => setPedidoNoCelular(true)}
              className="flex min-h-[52px] w-full cursor-pointer items-center justify-between gap-3 rounded-13 border-0 bg-cta px-4 text-[15px] font-semibold text-cta-fg"
            >
              <span>Ver pedido · {itens.length} {itens.length === 1 ? "item" : "itens"}</span>
              <span className="tabular-nums">{formatBRL(subtotal + (taxaDaTela ?? 0))}</span>
            </button>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    // No modal do desktop o formulário ganha, à direita, o resumo do pedido
    // sempre à vista; fora do modal (página e celular) nada muda.
    <div
      className={emModal ? "lg:grid lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start lg:gap-x-5" : undefined}
      onKeyDown={aoTeclar}
    >
    <div
      className={
        emModal
          ? "flex min-w-0 flex-col gap-4"
          : "grid items-start gap-4 [grid-template-columns:repeat(auto-fit,minmax(340px,1fr))]"
      }
    >
      {emModal ? (
        <div
          className="flex items-start px-2 py-1"
          aria-label="Etapas do novo pedido"
        >
          {ETAPAS.map((item, indice) => {
            const ativa = etapa === item.valor;
            const concluida =
              item.valor === "cliente"
                ? clienteCompleto
                : item.valor === "itens"
                  ? itens.length > 0
                  : podeLancar;
            const liberada =
              item.valor === "cliente" ||
              (item.valor === "itens" && clienteCompleto) ||
              (item.valor === "pagamento" && clienteCompleto && itens.length > 0);
            const etapaAnteriorConcluida =
              indice === 1 ? clienteCompleto : indice === 2 ? itens.length > 0 : false;

            return (
              <div key={item.valor} className="contents">
                {indice > 0 ? (
                  <span
                    aria-hidden="true"
                    className={[
                      "mt-[17px] h-px min-w-3 flex-1",
                      etapaAnteriorConcluida ? "bg-brand-orange/55" : "bg-border-shalon",
                    ].join(" ")}
                  />
                ) : null}
                <button
                  type="button"
                  onClick={() => mudarEtapa(item.valor)}
                  disabled={!liberada}
                  aria-current={ativa ? "step" : undefined}
                  className={[
                    "motion-interactive group flex min-w-[76px] cursor-pointer flex-col items-center border-0 bg-transparent px-1 text-center transition-colors disabled:cursor-not-allowed",
                    ativa ? "text-ink" : concluida ? "text-tgf" : "text-muted",
                  ].join(" ")}
                >
                  <span
                    className={[
                      "motion-interactive flex h-[34px] w-[34px] items-center justify-center rounded-pill border-2 text-[11px] font-extrabold transition-colors",
                      ativa
                        ? "border-cta bg-cta text-cta-fg shadow-[0_4px_12px_rgb(30_24_20/0.12)]"
                        : concluida
                          ? "border-tgb bg-tg text-tgf"
                          : "border-border-shalon bg-surface text-muted group-enabled:group-hover:border-brand-orange",
                    ].join(" ")}
                  >
                    {concluida && !ativa ? "✓" : item.numero}
                  </span>
                  <span className="mt-1.5 text-[11.5px] font-bold leading-tight">{item.nome}</span>
                </button>
              </div>
            );
          })}
        </div>
      ) : null}

      <div className="flex flex-col gap-4">
        {/* Canal e cliente lado a lado no desktop do modal: o passo 1 deixa de
            ser uma coluna só. Fora do modal o invólucro some (`contents`) e o
            layout é o de sempre. */}
        <div
          className={[
            emModal ? "lg:grid lg:grid-cols-2 lg:items-start lg:gap-4" : "contents",
            emModal && etapa !== "cliente" ? "hidden" : "",
          ].join(" ")}
        >
        <fieldset className={`m-0 flex flex-col gap-3 rounded-16 border border-border-shalon bg-surface p-4 ${classeDaEtapa("cliente")}`}>
          <legend className="px-1 text-[15px] font-bold text-ink">Entrega ou retirada</legend>

{botoesModalidade}        </fieldset>

{blocoCliente}        </div>

{blocoEndereco}
{blocoPagamento}
{blocoObservacao}      </div>

      <div className="flex flex-col gap-4">
        <section className={`rounded-16 border border-border-shalon bg-surface p-4 ${classeDaEtapa("itens")}`}>
          <h2 className="m-0 mb-3 text-[15px] font-bold text-ink">Itens</h2>

{listaDeItens}
{atalhosDoCliente}
          <EscolherProduto aoAdicionar={(item) => setItens((lista) => [...lista, item])} />
        </section>

        <section className={`rounded-16 border border-border-shalon bg-surface p-4 ${classeDaEtapa("pagamento")}`}>
{conteudoDoLancamento}        </section>
      </div>

      {emModal && mostrarFaltas && indiceDaEtapa < ETAPAS.length - 1 && pendencias.some((p) => p.etapa === etapa) ? (
        <p role="alert" className="m-0 rounded-10 bg-td px-3 py-2 text-[13px] font-semibold text-tdf">
          Para continuar: {pendencias.filter((p) => p.etapa === etapa).map((p) => p.texto).join(" ")}
        </p>
      ) : null}

      {emModal ? (
        <div className="flex items-center justify-between gap-3 border-t border-border-shalon pt-4">
          {indiceDaEtapa > 0 ? (
            <button
              type="button"
              onClick={() => mudarEtapa(ETAPAS[indiceDaEtapa - 1]!.valor)}
              className="motion-interactive inline-flex min-h-touch cursor-pointer items-center rounded-11 border border-border-shalon bg-surface px-4 text-[13.5px] font-semibold text-ink transition-colors hover:border-brand-orange"
            >
              ← Voltar
            </button>
          ) : (
            <span />
          )}
          <span className="hidden text-center text-[12px] text-muted lg:inline">
            Enter: próximo campo · Ctrl+Enter: {indiceDaEtapa < ETAPAS.length - 1 ? "continuar" : "lançar"}
            {etapa === "itens" ? " · /: buscar produto" : ""}
          </span>
          {indiceDaEtapa < ETAPAS.length - 1 ? (
            <button
              type="button"
              onClick={avancar}
              className="motion-interactive inline-flex min-h-touch cursor-pointer items-center rounded-11 border-0 bg-cta px-4 text-[13.5px] font-bold text-cta-fg transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:bg-tn disabled:text-muted disabled:opacity-100"
            >
              Continuar →
            </button>
          ) : null}
        </div>
      ) : null}
    </div>

    {emModal ? (
      <ResumoDoPedido
        canal="Painel"
        modalidade={modalidade}
        nome={nome}
        whatsapp={whatsapp}
        clienteCadastrado={reconhecido !== null}
        endereco={enderecoDoResumo}
        itens={itens}
        subtotal={subtotal}
        taxa={{ texto: textoDaTaxa, valor: taxaDaTela }}
        forma={forma?.nome ?? null}
        trocoPara={precisaTroco && trocoPara.trim() !== "" ? `R$ ${trocoPara.trim()}` : null}
        pendencias={mostrarFaltas ? pendencias.map((p) => p.curto) : []}
      />
    ) : null}
    </div>
  );
}

/**
 * Janela por cima da tela inteira do novo pedido (D-2026-12-19-211): endereço
 * novo e troca da taxa. Fecha no X, no Esc e clicando fora; o que foi digitado
 * fica no pedido, e "Cancelar" do endereço devolve o salvo de antes.
 */
function JanelaDoPedido({
  titulo,
  aoFechar,
  rodape,
  children,
}: {
  titulo: string;
  aoFechar: () => void;
  rodape: React.ReactNode;
  children: React.ReactNode;
}) {
  const idDoTitulo = `janela-${titulo.toLowerCase().replace(/\s+/g, "-")}`;
  return (
    <div
      className="fixed inset-0 z-[90] flex items-end justify-center sm:items-center sm:p-4"
      onKeyDown={(evento) => {
        if (evento.key !== "Escape") return;
        evento.stopPropagation();
        aoFechar();
      }}
    >
      <button
        type="button"
        aria-label="Fechar"
        tabIndex={-1}
        onClick={aoFechar}
        className="motion-backdrop-in absolute inset-0 cursor-default border-0 bg-[var(--shalon-scrim-sheet)]"
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={idDoTitulo}
        className="motion-modal-in relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-20 border border-border-shalon bg-surface shadow-2xl sm:max-w-[640px] sm:rounded-20"
      >
        <header className="flex items-center justify-between gap-3 border-b border-border-shalon px-4 py-3 sm:px-5">
          <h2 id={idDoTitulo} className="m-0 font-display text-[19px] font-bold text-ink">
            {titulo}
          </h2>
          <button
            type="button"
            onClick={aoFechar}
            aria-label="Cancelar"
            className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-11 border-0 bg-transparent text-ink-2 hover:bg-elev"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="h-5 w-5">
              <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </header>
        <div className="scrollbar-subtle flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4 sm:px-5">{children}</div>
        <footer className="border-t border-border-shalon px-4 pb-[calc(12px+env(safe-area-inset-bottom))] pt-3 sm:px-5">{rodape}</footer>
      </section>
    </div>
  );
}
