-- 0186 — Pausar e ocultar promoção sem esbarrar em regra de cadastro
-- D-2026-11-26-194 · RN-PROMO-003, RN-PROMO-004
--
-- Os dois gatilhos de `promotions` rodavam em QUALQUER update. Um item antigo
-- incoerente (promoção por produto num produto que depois ganhou tamanhos)
-- fazia o banco recusar até "Pausar" e "Ocultar do cardápio", que não mexem no
-- alvo. Agora:
--   · alvo coerente: confere ao criar e quando o ALVO muda;
--   · sobreposição: confere ao criar e quando muda o que define sobreposição
--     (ativa, alvo, período, dias). Ocultar da vitrine não muda nada disso.
-- As regras continuam valendo para o que elas protegem.

drop trigger promotions_alvo_coerente on public.promotions;
create trigger promotions_alvo_coerente
  before insert or update of target_type, product_id, variant_id on public.promotions
  for each row execute function public.tg_promocao_alvo_coerente();

drop trigger promotions_sem_sobreposicao on public.promotions;
create trigger promotions_sem_sobreposicao
  before insert or update of is_active, product_id, variant_id, starts_at, ends_at, weekdays
  on public.promotions
  for each row execute function public.promotions_sem_sobreposicao();
