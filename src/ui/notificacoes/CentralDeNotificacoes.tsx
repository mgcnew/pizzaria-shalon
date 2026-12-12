"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import { carregarClienteRealtime } from "@/infrastructure/supabase/realtimeSobDemanda";
import {
  listarNotificacoes,
  marcarNotificacaoLida,
  type NotificacaoAdministrativa,
  type ResumoNotificacoes,
} from "@/application/notificacoes/acoes";
import { ativarSom, desativarSom, somAtivo, tocarAlerta } from "./som";
import {
  AREAS_ALERTA,
  definirAlerta,
  lerAreasSalvas,
  type AreaAlerta,
} from "@/domain/notificacoes/alertas";

/**
 * Notificações do painel sem o sino na topbar (D-2026-12-12-196).
 *
 * O que é novo aparece num AVISO no rodapé da tela, com "Ver" e "Limpar", e
 * some quando não há nada pendente. O histórico e a escolha do som ficam num
 * painel aberto pelo botão "Notificações" da barra lateral (no celular, na
 * folha "Mais").
 *
 * A lógica de antes continua: lista lida do banco sob RLS, Realtime só avisa,
 * consulta de reserva a cada 60 s, som por área e uma aba só tocando. O alerta
 * sonoro de pedido novo segue valendo (CLAUDE.md §40).
 */

const CHAVE_ULTIMO_SOM = "shalon-admin-ultimo-alerta-sonoro";
const VISIVEIS_DE_INICIO = 5;

type Central = {
  resumo: ResumoNotificacoes;
  pendentes: NotificacaoAdministrativa[];
  painelAberto: boolean;
  abrirPainel: () => void;
  fecharPainel: () => void;
};

const Contexto = createContext<Central | null>(null);

function lerPreferencia(chave: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem(chave) === "1";
  } catch {
    return false;
  }
}

function lerAreas(chave: string): AreaAlerta[] {
  if (typeof window === "undefined") return ["atendimento"];
  try {
    return lerAreasSalvas(localStorage.getItem(chave));
  } catch {
    return ["atendimento"];
  }
}

const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Sao_Paulo",
  });

export function ProvedorDeNotificacoes({
  appUserId,
  ativo,
  children,
}: {
  appUserId: string;
  /** Só quem vê pedidos recebe as notificações deles. */
  ativo: boolean;
  children: ReactNode;
}) {
  const router = useRouter();
  const chaveSom = `shalon-admin-som:${appUserId}`;
  const chaveAreas = `shalon-admin-areas-sonoras:${appUserId}`;
  const [resumo, setResumo] = useState<ResumoNotificacoes>({ items: [], unread_count: 0 });
  const [painelAberto, setPainelAberto] = useState(false);
  const [mostrandoTodas, setMostrandoTodas] = useState(false);
  const [somPreferido, setSomPreferido] = useState(() => lerPreferencia(chaveSom));
  const [somLigado, setSomLigado] = useState(false);
  const [areasSonoras, setAreasSonoras] = useState<AreaAlerta[]>(() => lerAreas(chaveAreas));
  const [conectado, setConectado] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const somPreferidoAtual = useRef(somPreferido);
  const areasSonorasAtuais = useRef(areasSonoras);

  const pendentes = resumo.items.filter((n) => !n.read && !n.resolved);

  // ------------------------------------------------------------------ som
  useEffect(() => {
    if (!somPreferido && somAtivo()) void desativarSom();
  }, [somPreferido]);

  useEffect(() => {
    if (!somPreferido || somLigado) return;
    let tentando = false;
    let vivo = true;
    // O navegador só libera áudio depois de um gesto: a escolha fica salva e
    // o som é retomado no primeiro toque dentro do painel.
    const retomar = () => {
      if (tentando || !somPreferidoAtual.current) return;
      tentando = true;
      void ativarSom().then((liberado) => {
        tentando = false;
        if (!vivo) return;
        if (!somPreferidoAtual.current) {
          if (liberado) void desativarSom();
          return;
        }
        if (liberado) setSomLigado(true);
      });
    };
    document.addEventListener("pointerdown", retomar, { capture: true });
    document.addEventListener("keydown", retomar, { capture: true });
    return () => {
      vivo = false;
      document.removeEventListener("pointerdown", retomar, { capture: true });
      document.removeEventListener("keydown", retomar, { capture: true });
    };
  }, [somPreferido, somLigado]);

  async function alternarSom() {
    const proximo = !somPreferidoAtual.current;
    somPreferidoAtual.current = proximo;
    setSomPreferido(proximo);
    try {
      localStorage.setItem(chaveSom, proximo ? "1" : "0");
    } catch {
      // Vale até fechar esta aba.
    }
    if (!proximo) {
      await desativarSom();
      setSomLigado(false);
      return;
    }
    const liberado = await ativarSom();
    if (!somPreferidoAtual.current) {
      if (liberado) await desativarSom();
      return;
    }
    setSomLigado(liberado);
    if (liberado) tocarAlerta();
  }

  function alternarArea(area: AreaAlerta) {
    const proximas = areasSonorasAtuais.current.includes(area)
      ? areasSonorasAtuais.current.filter((a) => a !== area)
      : [...areasSonorasAtuais.current, area];
    areasSonorasAtuais.current = proximas;
    setAreasSonoras(proximas);
    try {
      localStorage.setItem(chaveAreas, JSON.stringify(proximas));
    } catch {
      // Vale até fechar esta aba.
    }
  }

  // ------------------------------------------------------------ tempo real
  useEffect(() => {
    if (!ativo) return;
    let vivo = true;
    let cliente: SupabaseClient | null = null;
    let canal: RealtimeChannel | null = null;

    async function atualizar() {
      try {
        const novas = await listarNotificacoes();
        if (vivo) setResumo(novas);
        return novas;
      } catch {
        return null;
      }
    }

    // A primeira lista vem daqui, e não do servidor no layout: o painel não
    // espera por ela para aparecer.
    void atualizar();

    void carregarClienteRealtime()
      .then((supabase) => {
        if (!vivo) return;
        cliente = supabase;
        canal = supabase
          .channel("admin-notificacoes")
          .on(
            "postgres_changes",
            { event: "INSERT", schema: "public", table: "admin_notifications" },
            (evento) => {
              const id = (evento.new as { id?: unknown }).id;
              void atualizar().then((novas) => {
                const nova = novas?.items.find((item) => item.id === id);
                if (
                  !vivo ||
                  !nova ||
                  nova.resolved ||
                  !somAtivo() ||
                  !areasSonorasAtuais.current.includes(definirAlerta(nova.kind).area) ||
                  document.visibilityState !== "visible"
                ) {
                  return;
                }
                // Em duas abas da mesma estação, só a primeira toca.
                try {
                  if (localStorage.getItem(CHAVE_ULTIMO_SOM) !== nova.id) {
                    localStorage.setItem(CHAVE_ULTIMO_SOM, nova.id);
                    tocarAlerta();
                  }
                } catch {
                  tocarAlerta();
                }
              });
            },
          )
          .subscribe((situacao) => {
            if (!vivo) return;
            setConectado(situacao === "SUBSCRIBED");
            if (situacao === "SUBSCRIBED") void atualizar();
          });
      })
      .catch(() => {
        if (vivo) setConectado(false);
      });

    const aoVoltar = () => {
      if (document.visibilityState === "visible") void atualizar();
    };
    document.addEventListener("visibilitychange", aoVoltar);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void atualizar();
    }, 60_000);

    return () => {
      vivo = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", aoVoltar);
      if (canal) void cliente?.removeChannel(canal);
    };
  }, [ativo]);

  useEffect(() => {
    if (!painelAberto) return;
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPainelAberto(false);
    };
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  }, [painelAberto]);

  // --------------------------------------------------------------- ações
  const marcarLidas = useCallback(async (ids: string[]) => {
    const marcadas = new Set<string>();
    await Promise.all(
      ids.map(async (id) => {
        try {
          if (await marcarNotificacaoLida(id)) marcadas.add(id);
        } catch {
          // Quem falhou continua pendente e volta no próximo aviso.
        }
      }),
    );
    if (marcadas.size === 0) return;
    setResumo((atual) => {
      const items = atual.items.map((n) => (marcadas.has(n.id) ? { ...n, read: true } : n));
      return { items, unread_count: items.filter((n) => !n.read && !n.resolved).length };
    });
  }, []);

  async function abrir(notificacao: NotificacaoAdministrativa) {
    setOcupado(true);
    try {
      if (!notificacao.read) await marcarLidas([notificacao.id]);
    } finally {
      setOcupado(false);
      setPainelAberto(false);
      router.push(`/admin/pedidos?modal=detalhes&pedido=${notificacao.order_id}`);
    }
  }

  async function limpar() {
    setOcupado(true);
    try {
      await marcarLidas(pendentes.map((n) => n.id));
    } finally {
      setOcupado(false);
    }
  }

  const valor: Central = {
    resumo,
    pendentes,
    painelAberto,
    abrirPainel: () => {
      setMostrandoTodas(false);
      setPainelAberto(true);
    },
    fecharPainel: () => setPainelAberto(false),
  };

  const maisRecente = pendentes[0];

  return (
    <Contexto.Provider value={valor}>
      {children}

      {/* AVISO: só existe quando há algo novo. Acima da barra inferior do celular. */}
      {ativo && maisRecente && !painelAberto ? (
        <div
          role="status"
          aria-live="polite"
          className="motion-popover-in fixed bottom-[calc(80px+env(safe-area-inset-bottom))] right-3 z-50 w-[min(380px,calc(100vw-24px))] rounded-16 border border-border-shalon bg-surface p-3 shadow-[0_18px_50px_rgb(30_24_20/0.22)] lg:bottom-5 lg:right-5"
        >
          <div className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-pill bg-td text-tdf"
            >
              <svg viewBox="0 0 24 24" fill="none" className="h-[18px] w-[18px]">
                <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] font-bold text-ink">
                {definirAlerta(maisRecente.kind).titulo} #{maisRecente.order_number}
              </span>
              <span className="block text-[12px] text-muted">
                {quando(maisRecente.created_at)}
                {pendentes.length > 1
                  ? ` · e mais ${pendentes.length - 1} ${pendentes.length === 2 ? "aviso" : "avisos"}`
                  : ""}
              </span>
            </span>
          </div>
          <div className="mt-2.5 flex gap-2">
            <button
              type="button"
              disabled={ocupado}
              onClick={() => {
                if (pendentes.length > 1) valor.abrirPainel();
                else void abrir(maisRecente);
              }}
              className="min-h-touch flex-1 cursor-pointer rounded-11 border-0 bg-cta px-3 text-[13.5px] font-semibold text-cta-fg disabled:opacity-60"
            >
              {pendentes.length > 1 ? `Ver os ${pendentes.length}` : "Ver pedido"}
            </button>
            <button
              type="button"
              disabled={ocupado}
              onClick={() => void limpar()}
              className="min-h-touch cursor-pointer rounded-11 border-[1.5px] border-border-shalon bg-surface px-4 text-[13.5px] font-semibold text-ink hover:border-brand-orange disabled:opacity-60"
            >
              Limpar
            </button>
          </div>
        </div>
      ) : null}

      {/* PAINEL: histórico e som. Sai do canto, junto da barra lateral. */}
      {ativo && painelAberto ? (
        <>
          <button
            type="button"
            aria-label="Fechar notificações"
            tabIndex={-1}
            onClick={() => setPainelAberto(false)}
            className="fixed inset-0 z-60 cursor-default border-0 bg-[var(--shalon-scrim-drawer)] lg:bg-transparent"
          />
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Notificações do painel"
            className="motion-popover-in fixed inset-x-2 bottom-[calc(80px+env(safe-area-inset-bottom))] z-70 flex max-h-[75dvh] flex-col overflow-hidden rounded-16 border border-border-shalon bg-surface shadow-[0_18px_50px_rgb(30_24_20/0.22)] lg:inset-x-auto lg:bottom-5 lg:left-[calc(var(--shalon-sidebar-w)+12px)] lg:w-[380px]"
          >
            <div className="flex items-center justify-between gap-3 border-b border-border-shalon p-4">
              <div>
                <h2 className="m-0 text-[15px] font-bold text-ink">Notificações</h2>
                <p className="m-0 text-[11px] text-muted">
                  {conectado ? "Atualizando em tempo real" : "Reconectando; a lista será sincronizada"}
                </p>
              </div>
              <div className="flex items-center gap-1">
                {pendentes.length > 0 ? (
                  <button
                    type="button"
                    disabled={ocupado}
                    onClick={() => void limpar()}
                    className="min-h-[36px] cursor-pointer rounded-10 border-0 bg-transparent px-2.5 text-[12px] font-semibold text-brand-red hover:bg-elev disabled:opacity-60"
                  >
                    Limpar
                  </button>
                ) : null}
                <button
                  type="button"
                  autoFocus
                  aria-label="Fechar"
                  onClick={() => setPainelAberto(false)}
                  className="min-h-touch min-w-touch cursor-pointer rounded-pill border-0 bg-transparent text-[22px] leading-none text-ink-2 hover:bg-elev"
                >
                  ×
                </button>
              </div>
            </div>

            <div className="scrollbar-subtle min-h-0 flex-1 overflow-y-auto p-2">
              {resumo.items.length === 0 ? (
                <p className="m-0 px-3 py-6 text-center text-[13px] text-muted">
                  Nenhuma notificação por enquanto.
                </p>
              ) : (
                (mostrandoTodas ? resumo.items : resumo.items.slice(0, VISIVEIS_DE_INICIO)).map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    disabled={ocupado}
                    onClick={() => void abrir(n)}
                    className="flex min-h-touch w-full cursor-pointer items-start gap-3 rounded-11 border-0 bg-transparent px-3 py-2.5 text-left hover:bg-elev disabled:opacity-60"
                  >
                    <span
                      aria-hidden="true"
                      className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${!n.read && !n.resolved ? "bg-brand-red" : "bg-border-shalon"}`}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-semibold text-ink">
                        {definirAlerta(n.kind).titulo} #{n.order_number}
                      </span>
                      <span className="block text-[11px] text-muted">
                        {n.resolved ? "Resolvido · " : ""}
                        {quando(n.created_at)}
                      </span>
                    </span>
                  </button>
                ))
              )}
              {resumo.items.length > VISIVEIS_DE_INICIO ? (
                <button
                  type="button"
                  onClick={() => setMostrandoTodas((v) => !v)}
                  aria-expanded={mostrandoTodas}
                  className="mt-1 flex min-h-touch w-full cursor-pointer items-center justify-center rounded-11 border-0 bg-transparent px-3 text-[12.5px] font-semibold text-ink-2 hover:bg-elev"
                >
                  {mostrandoTodas ? "Mostrar menos" : `Mostrar mais (${resumo.items.length - VISIVEIS_DE_INICIO})`}
                </button>
              ) : null}
            </div>

            <div className="border-t border-border-shalon px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[12.5px] font-semibold text-ink">Som de alerta</span>
                <button
                  type="button"
                  onClick={() => void alternarSom()}
                  aria-pressed={somPreferido}
                  className="min-h-[36px] cursor-pointer rounded-10 border border-border-shalon bg-transparent px-2.5 text-[12px] font-semibold text-ink hover:bg-elev"
                >
                  {somPreferido ? "Desligar som" : "Ativar som"}
                </button>
              </div>
              {somPreferido && !somLigado ? (
                <p className="m-0 mt-1 text-[11px] text-muted">
                  Preferência salva. Toque na tela para liberar o som neste acesso.
                </p>
              ) : null}
              <fieldset className="m-0 mt-2 border-0 p-0">
                <legend className="mb-1 p-0 text-[11px] font-semibold text-muted">Som para</legend>
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {AREAS_ALERTA.map((area) => (
                    <label key={area.id} className="flex min-h-[32px] cursor-pointer items-center gap-1.5 text-[12px] text-ink">
                      <input
                        type="checkbox"
                        checked={areasSonoras.includes(area.id)}
                        onChange={() => alternarArea(area.id)}
                        className="accent-brand-red"
                      />
                      {area.nome}
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>
          </section>
        </>
      ) : null}
    </Contexto.Provider>
  );
}

/**
 * Entrada para o histórico e o som: uma linha na barra lateral ou na folha
 * "Mais" do celular. Mostra quantos avisos estão pendentes.
 */
export function BotaoNotificacoes() {
  const central = useContext(Contexto);
  if (!central) return null;
  const n = central.pendentes.length;
  return (
    <button
      type="button"
      onClick={central.abrirPainel}
      aria-haspopup="dialog"
      aria-expanded={central.painelAberto}
      aria-label={`Notificações${n > 0 ? `, ${n} pendentes` : ""}`}
      className="motion-interactive group flex min-h-touch w-full cursor-pointer items-center gap-2.5 rounded-10 border-0 bg-transparent px-2.5 py-1.5 text-left text-[13.5px] font-medium text-admin-nav-text transition-colors hover:bg-admin-nav-icon"
    >
      <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-10 bg-admin-nav-icon text-admin-nav-muted group-hover:text-admin-nav-active-fg">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="h-[18px] w-[18px]">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <span className="min-w-0 flex-1">Notificações</span>
      {n > 0 ? (
        <span className="flex min-h-[20px] min-w-[20px] items-center justify-center rounded-pill bg-brand-red px-1.5 text-[11px] font-bold tabular-nums text-white">
          {n > 99 ? "99+" : n}
        </span>
      ) : null}
    </button>
  );
}
