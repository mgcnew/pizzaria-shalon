-- À sua escolha e X-tudo: max_addons volta a ser teto, sem excedente pago.
-- A massa já é separada de v_adicionais antes desta validação.
-- Nenhum pedido existente ou preço cadastrado é alterado.
do $$
declare
  v_def text := pg_get_functiondef('public.montar_item(jsonb)'::regprocedure);
  v_novo text;
  v_antigo text := 'if v_max_adicionais is not null and not v_produto.addons_included and cardinality(v_adicionais) > v_max_adicionais then';
  v_limite text := 'if cardinality(v_adicionais) > (case when v_produto.addons_included then coalesce(v_max_adicionais, 0) else v_max_adicionais end) then';
begin
  if strpos(v_def, v_limite) > 0 then
    return;
  end if;
  if strpos(v_def, v_antigo) = 0 or strpos(v_def, 'v_massas :=') = 0 then
    raise exception 'montar_item mudou: validação de ingredientes não encontrada; nenhuma alteração aplicada';
  end if;
  v_novo := replace(v_def, v_antigo, v_limite);
  execute v_novo;
end;
$$;
