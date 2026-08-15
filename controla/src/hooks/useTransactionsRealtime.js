import { useEffect, useRef } from 'react';
import { supabase } from '../lib/supabase';

/**
 * Escuta criação, edição e exclusão de lançamentos (transacoes_financeiras)
 * do usuário logado em tempo real, e chama onChange para recarregar os dados.
 * Vários eventos em sequência (ex.: importação em massa) são agrupados
 * num único refresh, com um pequeno atraso.
 */
export function useTransactionsRealtime(userId, onChange) {
  const callbackRef = useRef(onChange);
  callbackRef.current = onChange;

  useEffect(() => {
    if (!userId) return;

    let debounceTimer = null;
    const scheduleRefresh = () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => callbackRef.current?.(), 400);
    };

    const channel = supabase
      .channel(`transacoes-financeiras-${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'transacoes_financeiras', filter: `user_id=eq.${userId}` },
        scheduleRefresh
      )
      .subscribe();

    return () => {
      clearTimeout(debounceTimer);
      supabase.removeChannel(channel);
    };
  }, [userId]);
}
