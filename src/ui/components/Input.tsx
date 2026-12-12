import type { InputHTMLAttributes } from "react";

/**
 * Input — vitrine "Input · Select · QuantitySelector" do design aprovado.
 *
 * Medidas do protótipo: altura mínima 50px, padding 12px/14px, borda de
 * 1.5px, raio 12px, fonte 16px (evita zoom automático no iOS) e foco na cor
 * laranja da marca.
 */

type Props = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  hint?: string;
  /** Oculta visualmente o rótulo, preservando-o para leitores de tela. */
  labelOculto?: boolean;
  /**
   * O que falta neste campo, dito em texto (não só na cor, CLAUDE.md §38).
   * Aparece no lugar da dica e marca o campo como inválido.
   */
  erro?: string | null;
  /**
   * Explicação que não precisa ficar à vista: vira um "i" ao lado do rótulo e
   * aparece ao passar o mouse, ao tocar ou ao chegar pelo teclado. Leitor de
   * tela a recebe como descrição do campo.
   */
  info?: string;
};

export function Input({ label, hint, info, labelOculto = false, erro = null, id, className = "", ...props }: Props) {
  const inputId = id ?? `campo-${label.toLowerCase().replace(/\s+/g, "-")}`;
  const hintId = hint && !erro ? `${inputId}-hint` : undefined;
  const erroId = erro ? `${inputId}-erro` : undefined;
  const infoId = info ? `${inputId}-info` : undefined;
  const descricao = [erroId ?? hintId, infoId].filter(Boolean).join(" ") || undefined;

  return (
    <div className="w-full">
      <div className={labelOculto ? "sr-only" : "mb-[6px] flex items-center gap-1.5"}>
        <label htmlFor={inputId} className="block text-[14px] font-semibold text-ink">
          {label}
        </label>
        {info ? (
          <span className="group relative inline-flex">
            <button
              type="button"
              aria-label={`Sobre ${label}`}
              className="flex h-6 w-6 cursor-help items-center justify-center rounded-pill border-0 bg-transparent p-0 text-muted transition-colors hover:text-ink focus-visible:text-ink"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="h-4 w-4">
                <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.7" />
                <path d="M12 11v5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
                <circle cx="12" cy="7.75" r="1.1" fill="currentColor" />
              </svg>
            </button>
            <span
              id={infoId}
              role="tooltip"
              className="pointer-events-none invisible absolute left-1/2 top-full z-30 mt-1.5 w-[240px] -translate-x-1/2 rounded-10 bg-sel px-3 py-2 text-[12.5px] font-medium leading-[1.4] text-sel-fg opacity-0 shadow-lg transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100"
            >
              {info}
            </span>
          </span>
        ) : null}
      </div>
      <input
        id={inputId}
        aria-describedby={descricao}
        aria-invalid={erro ? true : undefined}
        className={[
          "w-full min-h-[50px] rounded-12 border-[1.5px]",
          erro ? "border-tdb" : "border-border-shalon",
          "bg-surface px-[14px] py-[12px] text-[16px] text-ink",
          "placeholder:text-muted",
          "motion-interactive transition-colors focus:border-brand-orange focus:outline-none",
          className,
        ].join(" ")}
        {...props}
      />
      {erro ? (
        <p id={erroId} className="mt-[6px] text-[12.5px] font-semibold text-tdf">
          {erro}
        </p>
      ) : hint ? (
        <p id={hintId} className="mt-[6px] text-[12px] text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
