-- Pagina as corridas antes de montar entregas e acertos. Mesmas leituras sob RLS.
create or replace function public.corridas_do_dia_paginadas(p_dia date default null, p_inicio integer default 0, p_limite integer default 11)
returns jsonb language sql stable set search_path = ''
as $$
  with pagina as (
    select r.* from public.driver_runs r
       where r.departed_at is not null
         and ((r.departed_at at time zone coalesce((select st.timezone from public.store_settings st limit 1),
                                                   'America/Sao_Paulo')) - interval '5 hours')::date
             = coalesce(p_dia, public.dia_de_trabalho())
    order by r.departed_at desc, r.id desc
    offset greatest(0, coalesce(p_inicio, 0))
    limit least(50, greatest(1, coalesce(p_limite, 11)))
  )
  select coalesce(jsonb_agg(t.linha order by t.departed_at desc, t.id desc), '[]'::jsonb)
    from (
      select r.departed_at, r.id, jsonb_build_object(
               'corrida_id', r.id,
               'status', r.status,
               'motoboy', e.full_name,
               'saiu_em', r.departed_at,
               'voltou_em', r.returned_at,
               'acertada_em', r.settled_at,
               'troco', r.change_float::numeric(12,2),
               'entregas', coalesce((
                 select jsonb_agg(jsonb_build_object(
                          'numero', d.order_number,
                          'cliente', d.customer_name_snapshot,
                          'bairro', d.delivery_address_snapshot ->> 'bairro',
                          'total', d.total::numeric(12,2),
                          'situacao', o.delivery_status)
                        order by o.assigned_at)
                   from public.driver_run_orders o
                   join public.orders d on d.id = o.order_id
                  where o.driver_run_id = r.id
                    and o.delivery_status <> 'reassigned'), '[]'::jsonb),
               'esperado', s.expected_cash::numeric(12,2),
               'devolvido', s.returned_cash::numeric(12,2),
               'diferenca', s.difference::numeric(12,2),
               'motivo', s.difference_reason) as linha
        from pagina r
        join public.employees e on e.id = r.driver_employee_id
        left join public.driver_run_settlements s on s.driver_run_id = r.id

    ) t;
$$;

revoke all on function public.corridas_do_dia_paginadas(date, integer, integer) from public, anon;
grant execute on function public.corridas_do_dia_paginadas(date, integer, integer) to authenticated;
