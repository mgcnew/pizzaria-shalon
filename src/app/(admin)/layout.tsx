import Image from "next/image";
import Link from "next/link";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { BarraInferiorAdmin } from "@/ui/components/BarraInferiorAdmin";
import { BarreiraDePermissao } from "@/ui/components/BarreiraDePermissao";
import { MenuLateralAdmin } from "@/ui/components/MenuLateralAdmin";
import { MenuUsuarioAdmin } from "@/ui/components/MenuUsuarioAdmin";
import { SeletorDeTema } from "@/ui/components/SeletorDeTema";
import { NotasRapidas } from "@/ui/notas/NotasRapidas";
import { RegistrarPwaAdmin } from "@/ui/components/RegistrarPwaAdmin";
import { BotaoNotificacoes, ProvedorDeNotificacoes } from "@/ui/notificacoes/CentralDeNotificacoes";
import { EstacaoDeImpressao } from "@/ui/impressao/EstacaoDeImpressao";
import { COOKIE_TEMA, temaDoCookie } from "@/ui/tema";
import { obterSessaoInterna } from "@/application/auth/sessao";
import { sair } from "@/app/(auth)/admin/login/actions";
import { podeNaUI } from "@/application/auth/permissoes";

export const metadata: Metadata = {
  manifest: "/admin.webmanifest",
  appleWebApp: { capable: true, title: "Shalon Admin", statusBarStyle: "default" },
  icons: { apple: [{ url: "/pwa-icon/180", sizes: "180x180", type: "image/png" }] },
};

/**
 * Shell administrativo — sidebar + cabeçalho do design aprovado.
 *
 * Preserva do protótipo: sidebar de 232px fixa no desktop e o tema de acento
 * vermelho (`data-acento="vermelho"`), padrão do administrativo.
 *
 * REVISÃO DE 12/12/2026 (D-2026-12-12-196): no computador não há mais topbar.
 * A logo fica no topo da barra lateral; anotações, notificações, tema e o
 * usuário ficam no rodapé dela. As notificações deixaram de ser um sino sempre
 * visível: o que é novo aparece num aviso no rodapé da tela. No celular segue
 * o cabeçalho compacto e a barra inferior.
 *
 * DIFERENÇA DELIBERADA: o design decidia sidebar × drawer medindo
 * `window.innerWidth` em JavaScript. Aqui a decisão é CSS puro
 * (`hidden lg:flex`), conforme PI-004.
 *
 * FASE 2: a sessão real substitui o placeholder de usuário. Continuam ausentes
 * badge de contagem e toggle de loja, que dependem de regras de operação.
 */
export default async function LayoutAdmin({
  children,
}: {
  children: React.ReactNode;
}) {
  const sessao = await obterSessaoInterna();

  // O middleware já barra quem não está autenticado. Esta verificação cobre
  // o caso de estar autenticado SEM ser usuário interno ativo — por exemplo,
  // acesso revogado enquanto a sessão seguia aberta (§5.4).
  if (!sessao) redirect("/admin/login");

  const temaAtual = temaDoCookie((await cookies()).get(COOKIE_TEMA)?.value);

  const veNotificacoes = podeNaUI(sessao, "orders.view");

  return (
    <ProvedorDeNotificacoes appUserId={sessao.appUserId} ativo={veNotificacoes}>
    <div data-acento="vermelho" className="flex min-h-screen bg-bg">
      <RegistrarPwaAdmin />
      {/* Só age no aparelho marcado como impressora do balcão (D-2026-10-08-116). */}
      {veNotificacoes ? <EstacaoDeImpressao /> : null}
      <aside
        aria-label="Navegação principal do administrativo"
        className="sticky top-0 hidden h-screen w-sidebar shrink-0 flex-col overflow-hidden border-r border-admin-nav-border bg-admin-nav-bg shadow-[4px_0_18px_rgb(41_37_36/0.06)] lg:flex"
      >
        <Link
          href="/admin"
          aria-label="Pizzaria Shalon — início do painel"
          className="flex h-[64px] shrink-0 items-center border-b border-admin-nav-border px-4"
        >
          <Image
            src="/marca/logo-shalon.webp"
            alt="Pizzaria Shalon"
            width={512}
            height={256}
            priority
            className="h-[42px] w-auto"
          />
        </Link>

        <MenuLateralAdmin permissoes={sessao.permissoes} />

        <div className="flex shrink-0 flex-col gap-1 border-t border-admin-nav-border px-3 pb-3 pt-2">
          <NotasRapidas lateral />
          {veNotificacoes ? <BotaoNotificacoes /> : null}
          <div className="flex min-h-touch items-center justify-between gap-2 px-2.5">
            <span className="text-[12.5px] font-semibold text-admin-nav-muted">Tema</span>
            <SeletorDeTema atual={temaAtual} />
          </div>
          <MenuUsuarioAdmin nome={sessao.nome} papeis={sessao.papeis} acaoSair={sair} lateral />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Celular e tablet: cabeçalho compacto. No computador tudo isto está na barra lateral. */}
        <header className="sticky top-0 z-30 flex min-h-[53px] flex-nowrap items-center gap-2 border-b border-admin-nav-border bg-admin-nav-bg px-3 py-1 sm:gap-3 sm:px-4 lg:hidden">
          <Link
            href="/admin"
            aria-label="Ir para o painel administrativo"
            className="flex min-w-0 flex-1 items-center self-stretch"
          >
            <Image
              src="/marca/logo-shalon.webp"
              alt="Pizzaria Shalon"
              width={512}
              height={256}
              priority
              className="h-[30px] w-auto sm:h-[38px]"
            />
          </Link>
          <NotasRapidas />
          <MenuUsuarioAdmin nome={sessao.nome} papeis={sessao.papeis} acaoSair={sair} />
        </header>

        <main className="flex-1 px-4 pb-10 pt-[18px] lg:pt-6">
          <BarreiraDePermissao permissoes={sessao.permissoes}>{children}</BarreiraDePermissao>
        </main>
        <BarraInferiorAdmin
          permissoes={sessao.permissoes}
          seletorDeTema={<SeletorDeTema atual={temaAtual} />}
          notificacoes={veNotificacoes ? <BotaoNotificacoes /> : null}
        />
      </div>
    </div>
    </ProvedorDeNotificacoes>
  );
}
