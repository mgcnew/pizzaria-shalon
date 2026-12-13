"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

export function BarraLateralAdmin({ children, recolhidaInicial = false }: {
  children: ReactNode;
  recolhidaInicial?: boolean;
}) {
  const [recolhida, setRecolhida] = useState(recolhidaInicial);
  const raizRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const painel = raizRef.current?.closest<HTMLElement>("[data-painel]");
    if (!painel) return;
    const anterior = painel.style.getPropertyValue("--shalon-sidebar-w");
    painel.style.setProperty("--shalon-sidebar-w", recolhida ? "76px" : "232px");
    return () => {
      if (anterior) painel.style.setProperty("--shalon-sidebar-w", anterior);
      else painel.style.removeProperty("--shalon-sidebar-w");
    };
  }, [recolhida]);

  return (
    <aside ref={raizRef} data-sidebar-recolhida={recolhida} aria-label="Navegação principal do administrativo" style={{ width: recolhida ? 76 : 232 }} className="sticky top-0 hidden h-dvh shrink-0 flex-col overflow-hidden border-r border-admin-nav-border bg-admin-nav-bg shadow-[4px_0_18px_rgb(30_24_20/0.06)] lg:flex">
      {children}
      <button type="button" aria-label={recolhida ? "Expandir barra lateral" : "Recolher barra lateral"} title={recolhida ? "Expandir barra lateral" : "Recolher barra lateral"} aria-expanded={!recolhida} onClick={() => {
        const proxima = !recolhida;
        setRecolhida(proxima);
        document.cookie = `shalon-sidebar-recolhida=${proxima ? "1" : "0"}; path=/; max-age=31536000; SameSite=Lax`;
      }} className="mx-3 mb-3 flex min-h-touch shrink-0 cursor-pointer items-center justify-center gap-2 rounded-10 border border-admin-nav-border bg-transparent px-2 text-[13px] font-semibold text-admin-nav-text hover:bg-admin-nav-icon">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={`h-5 w-5 shrink-0 ${recolhida ? "rotate-180" : ""}`}><path d="m14 6-6 6 6 6M20 6v12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
        {recolhida ? null : <span>Recolher menu</span>}
      </button>
    </aside>
  );
}
