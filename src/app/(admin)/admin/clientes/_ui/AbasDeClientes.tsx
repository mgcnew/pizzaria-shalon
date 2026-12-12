import Link from "next/link";
import { IndicadorDeNavegacao } from "@/ui/components/IndicadorDeNavegacao";

/**
 * Clientes e "Chamar de volta" numa tela só (D-2026-12-19-203).
 *
 * O Remarketing era um item próprio no menu e repetia a pergunta que Clientes
 * já responde — quem sumiu. Agora é a segunda aba de Clientes. As duas
 * continuam em rotas e permissões separadas (`customers.view` e
 * `remarketing.view`): a aba só aparece para quem pode abri-la, e o banco
 * recusa do mesmo jeito se alguém chamar a rota direto.
 */
export function AbasDeClientes({
  atual,
  verClientes,
  verRemarketing,
}: {
  atual: "clientes" | "remarketing";
  verClientes: boolean;
  verRemarketing: boolean;
}) {
  const abas = [
    ...(verClientes ? [{ id: "clientes", nome: "Todos os clientes", href: "/admin/clientes" }] : []),
    ...(verRemarketing ? [{ id: "remarketing", nome: "Chamar de volta", href: "/admin/remarketing" }] : []),
  ];
  if (abas.length < 2) return null;

  return (
    <nav aria-label="Seções de clientes" className="-mb-1 flex gap-1 border-b border-border-shalon">
      {abas.map((aba) => {
        const ativa = aba.id === atual;
        return (
          <Link
            key={aba.id}
            href={aba.href}
            aria-current={ativa ? "page" : undefined}
            className={[
              "motion-interactive relative -mb-px inline-flex min-h-touch items-center border-b-2 px-3 text-[14px] font-semibold no-underline transition-colors",
              ativa ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink",
            ].join(" ")}
          >
            {aba.nome}
            <IndicadorDeNavegacao forma="traco" tom="marca" />
          </Link>
        );
      })}
    </nav>
  );
}
