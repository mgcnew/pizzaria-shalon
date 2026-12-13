import { TelaCarregando, CabecalhoCarregando } from "../../_ui/Esqueletos";
import { ResumoCarregando, RankingCarregando, MovimentoCarregando } from "../../_ui/EsqueletosDoDashboard";

export default function Loading() {
  return <TelaCarregando nome="os indicadores"><CabecalhoCarregando titulo="Indicadores" /><ResumoCarregando /><RankingCarregando /><MovimentoCarregando /></TelaCarregando>;
}
