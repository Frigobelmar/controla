-- Atualização: o servidor passa a receber também a chave do OUTRO provedor (plano B quando a IA está sobrecarregada).
-- Rode UMA vez no Supabase (SQL Editor). Só substitui a função agente_config_servidor.
-- Quem ainda não rodou o admin_extras.sql não precisa deste arquivo (a função já está lá).

create or replace function public.agente_config_servidor(p_user_id uuid)
returns json
language plpgsql stable security definer
set search_path = public, auth
as $$
declare
  c public.config_ia;
  v_outro        text;
  v_chave_outro  text;
  v_modelo_outro text;
begin
  select * into c from public.config_ia where id = 1;
  if not found then
    return json_build_object('provider', null);
  end if;

  -- "plano B": o outro provedor, se também tiver chave cadastrada
  v_outro        := case c.provider when 'gemini' then 'anthropic' else 'gemini' end;
  v_chave_outro  := case v_outro when 'gemini' then c.chave_gemini  else c.chave_anthropic  end;
  v_modelo_outro := case v_outro when 'gemini' then c.modelo_gemini else c.modelo_anthropic end;

  return json_build_object(
    'provider',  c.provider,
    'modelo',    case c.provider when 'gemini' then c.modelo_gemini else c.modelo_anthropic end,
    'chave',     case c.provider when 'gemini' then c.chave_gemini  else c.chave_anthropic  end,
    'pode_usar', c.liberado_todos or exists (select 1 from public.administradores a where a.user_id = p_user_id),
    'alternativa', case when coalesce(v_chave_outro, '') <> ''
                        then json_build_object('provider', v_outro, 'modelo', v_modelo_outro, 'chave', v_chave_outro)
                        else null end
  );
end;
$$;

revoke all on function public.agente_config_servidor(uuid) from public, anon, authenticated;
grant execute on function public.agente_config_servidor(uuid) to service_role;
