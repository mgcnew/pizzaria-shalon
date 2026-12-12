import type { Metadata } from "next";
import Link from "next/link";
import { obterSessaoInterna, podeNaUI } from "@/application/auth/sessao";
import { formasDePagamento } from "@/application/checkout/consultas";
import { NovoPedido } from "../_ui/NovoPedido";

export const metadata: Metadata = { title: "Novo pedido" };

/**
 * Lançamento manual de pedido (RN-MAN-001).
 *
 * A checagem de permissão aqui é de INTERFACE: ela evita abrir uma tela que
 * não levaria a nada. A proteção real está em `criar_pedido`, que exige
 * `orders.create_manual` e recusa a chamada direta de quem não a tem —
 * esconder o botão nunca foi segurança (CLAUDE.md §12).
 */
export default async function Page() {
  const [sessao, entrega, retirada] = await Promise.all([
    obterSessaoInterna(),
    formasDePagamento("delivery"),
    formasDePagamento("pickup"),
  ]);
  const autorizado = podeNaUI(sessao, "orders.create_manual");

  // Tela inteira, por cima do painel (D-2026-12-12-198). Sem a permissão,
  // fica a página comum com o aviso.
  if (autorizado) {
    return <NovoPedido telaCheia formasPorModalidade={{ delivery: entrega, pickup: retirada }} />;
  }

  return (
    <div className="flex flex-col gap-4">
      <Link
        href="/admin/pedidos"
        className="inline-flex min-h-touch items-center text-[14px] text-ink-2 no-underline"
      >
        ← Voltar para a fila
      </Link>
      <div className="rounded-16 border border-tdb bg-td p-4">
        <p className="m-0 text-[15px] font-bold text-tdf">Seu acesso não inclui lançar pedidos</p>
        <p className="m-0 mt-1 text-[14px] text-ink-2">Fale com a Owner se precisar dessa permissão.</p>
      </div>
    </div>
  );
}
