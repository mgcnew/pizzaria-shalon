import { BlocosCarregando, CabecalhoCarregando, CartaoCarregando, TelaCarregando } from "./_ui/Esqueletos";

export default function Loading() {
  return (
    <TelaCarregando nome="o resumo da operação">
      <CabecalhoCarregando titulo="Início" />
      <BlocosCarregando quantidade={4} />
      <CartaoCarregando descricao><BlocosCarregando quantidade={2} /></CartaoCarregando>
    </TelaCarregando>
  );
}
