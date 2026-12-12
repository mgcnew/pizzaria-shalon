import {
  CabecalhoCarregando,
  CartaoCarregando,
  PilulasCarregando,
  TabelaCarregando,
  TelaCarregando,
} from "../_ui/Esqueletos";

/** Skeleton de Relatórios: período, assuntos, jeitos de ver e a tabela. */
export default function Loading() {
  return (
    <TelaCarregando nome="os relatórios">
      <CabecalhoCarregando
        titulo="Relatórios"
        acoes={<PilulasCarregando quantidade={5} forma="chip" className="flex flex-wrap gap-2" />}
      />
      <CartaoCarregando titulo={false}>
        <PilulasCarregando quantidade={4} forma="chip" className="flex flex-wrap gap-2" />
        <div className="mt-3 border-t border-border-shalon pt-3">
          <PilulasCarregando quantidade={4} forma="chip" className="flex flex-wrap gap-2" />
        </div>
      </CartaoCarregando>
      <CartaoCarregando descricao>
        <TabelaCarregando linhas={6} colunas={4} moldura={false} />
      </CartaoCarregando>
    </TelaCarregando>
  );
}
