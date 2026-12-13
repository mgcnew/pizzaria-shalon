import "server-only";

import { getSupabaseServerClient } from "@/infrastructure/supabase/server";
import { logger } from "@/lib/logger";
import type { CentralDeEntregas, Corrida, CorridaHistorica, PresencaDoMes, SaidaDoDia } from "./tipos";

/**
 * Leitura da operação de entrega.
 *
 * Projeções SECURITY INVOKER: quem não tem `deliveries.view` recebe listas
 * vazias, não erro — a tela mostra o estado vazio sem revelar que existem
 * corridas (03 §33.6). Nenhum número desta camada é calculado aqui.
 */

const VAZIO: CentralDeEntregas = { aguardando: [], corridas: [], motoboys: [] };

/** Fila de entrega, corridas vivas e quem pode levar. */
export async function obterCentral(): Promise<CentralDeEntregas> {
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("central_de_entregas");

  if (error) {
    logger.error("entregas:obterCentral", { code: (error as { code?: string }).code });
    return VAZIO;
  }
  return { ...VAZIO, ...(data as Partial<CentralDeEntregas>) };
}

/**
 * Presença dos entregadores num mês (0172). `mes` é qualquer data do mês; sem
 * ele, o mês de hoje. Quem não pode ver a equipe recebe a lista vazia.
 */
export async function obterPresencaDoMes(mes?: string): Promise<PresencaDoMes | null> {
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("presenca_do_mes", { p_mes: mes ?? null });

  if (error) {
    logger.error("entregas:obterPresencaDoMes", { code: (error as { code?: string }).code });
    return null;
  }
  return (data as PresencaDoMes | null) ?? null;
}

/** Uma corrida, pedido a pedido — §18: não somar tudo e perder o rastro. */
export async function obterCorrida(corridaId: string): Promise<Corrida | null> {
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("corrida", { p_id: corridaId });

  if (error) {
    logger.error("entregas:obterCorrida", { code: (error as { code?: string }).code });
    return null;
  }
  return (data as Corrida | null) ?? null;
}

/** Corridas já acertadas, para conferência posterior. */
export async function listarCorridas(limite = 20): Promise<CorridaHistorica[]> {
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("corridas", { p_limite: limite });

  if (error) {
    logger.error("entregas:listarCorridas", { code: (error as { code?: string }).code });
    return [];
  }
  return (data as CorridaHistorica[]) ?? [];
}

/**
 * As saídas de um dia de trabalho (vira às 5h), com as entregas, o troco e o
 * acerto (D-2026-10-27-174). Sem dia, o de hoje.
 */
export async function listarSaidasDoDia(dia?: string): Promise<SaidaDoDia[]> {
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("corridas_do_dia", { p_dia: dia ?? null });

  if (error) {
    logger.error("entregas:listarSaidasDoDia", { code: (error as { code?: string }).code });
    return [];
  }
  return (data as SaidaDoDia[]) ?? [];
}

/** Histórico curto. A função paginada limita as corridas antes de montar os detalhes. */
export async function listarPaginaDeSaidas(dia: string | undefined, pagina: number): Promise<{ saidas: SaidaDoDia[]; haMais: boolean }> {
  const supabase = await getSupabaseServerClient();
  const inicio = (pagina - 1) * 10;
  const { data, error } = await supabase.rpc("corridas_do_dia_paginadas", {
    p_dia: dia ?? null, p_inicio: inicio, p_limite: 11,
  });
  if (error) {
    // Compatibilidade até a migration chegar ao ambiente: a tela já envia
    // apenas uma página ao navegador, sem interromper a consulta do histórico.
    if (error.code === "PGRST202" || error.code === "42883") {
      const todas = await listarSaidasDoDia(dia);
      return { saidas: todas.slice(inicio, inicio + 10), haMais: todas.length > inicio + 10 };
    }
    logger.error("entregas:listarPaginaDeSaidas", { code: error.code });
    throw new Error("Não foi possível carregar as saídas. Tente novamente.");
  }
  const saidas = (data ?? []) as SaidaDoDia[];
  return { saidas: saidas.slice(0, 10), haMais: saidas.length > 10 };
}
