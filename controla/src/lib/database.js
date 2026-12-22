import { supabase } from './supabase';
import { notificarLancamentosWhatsapp, notificarImportacaoWhatsapp } from './whatsapp';

/**
 * Upload de Anexos
 */
export async function uploadAnexo(userId, file) {
  const fileExt = file.name.split('.').pop();
  const fileName = `${userId}/${Date.now()}.${fileExt}`;
  const filePath = `${fileName}`;

  const { error: uploadError, data } = await supabase.storage
    .from('anexos_transacoes')
    .upload(filePath, file);

  if (uploadError) throw uploadError;

  const { data: { publicUrl } } = supabase.storage
    .from('anexos_transacoes')
    .getPublicUrl(filePath);

  return {
    url: publicUrl,
    name: file.name,
    type: file.type,
    size: file.size,
    path: filePath
  };
}

/**
 * Contas Bancárias
 */
export async function getContas(userId) {
  const { data, error } = await supabase
    .from('contas_bancarias')
    .select('*')
    .eq('user_id', userId)
    .eq('ativa', true)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return data ?? [];
}

export async function createConta(userId, conta) {
  // Se for a primeira conta ou marcada como padrão, remove o padrão das outras
  if (conta.padrao) {
    await supabase
      .from('contas_bancarias')
      .update({ padrao: false })
      .eq('user_id', userId);
  }

  const { data, error } = await supabase
    .from('contas_bancarias')
    .insert([{
      user_id:      userId,
      nome:         conta.nome,
      tipo:         conta.tipo || 'CONTA_CORRENTE',
      banco_nome:   conta.banco_nome || null,
      banco_codigo: conta.banco_codigo || null,
      banco_cor:    conta.banco_cor || null,
      agencia:      conta.agencia || null,
      conta:        conta.conta || null,
      saldo_inicial: conta.saldo_inicial ?? 0,
      padrao:       conta.padrao ?? false,
      ativa:        true,
    }])
    .select();
  if (error) throw error;
  return data[0];
}

export async function deleteConta(id) {
  const { error } = await supabase
    .from('contas_bancarias')
    .update({ ativa: false })
    .eq('id', id);
  if (error) throw error;
}

export async function updateConta(id, updates) {
  const { data, error } = await supabase
    .from('contas_bancarias')
    .update(updates)
    .eq('id', id)
    .select();
  if (error) throw error;
  return data[0];
}

export async function setContaPadrao(userId, id) {
  await supabase
    .from('contas_bancarias')
    .update({ padrao: false })
    .eq('user_id', userId);

  const { error } = await supabase
    .from('contas_bancarias')
    .update({ padrao: true })
    .eq('id', id);
  if (error) throw error;
}

export async function getContaSaldos(userId) {
  // Retorna saldo calculado (saldo_inicial + entradas - saídas) por conta
  const { data: contas, error: ce } = await supabase
    .from('contas_bancarias')
    .select('*')
    .eq('user_id', userId)
    .eq('ativa', true);
  if (ce) throw ce;

  const { data: txs, error: te } = await supabase
    .from('transacoes_financeiras')
    .select('valor, tipo, conta_id')
    .eq('user_id', userId);
  if (te) throw te;

  return (contas ?? []).map(conta => {
    const contaTxs = (txs ?? []).filter(t => t.conta_id === conta.id);
    const entradas = contaTxs.filter(t => t.tipo === 'RECEBER').reduce((s, t) => s + parseFloat(t.valor), 0);
    const saidas   = contaTxs.filter(t => t.tipo === 'PAGAR').reduce((s, t) => s + parseFloat(t.valor), 0);
    return {
      ...conta,
      saldo: parseFloat(conta.saldo_inicial || 0) + entradas - saidas,
      entradas,
      saidas,
    };
  });
}

/**
 * Categorias
 */
export async function getCategories(userId, type) {
  let query = supabase.from('categorias').select('*').eq('user_id', userId);

  if (type) {
    const dbType = type === 'receita' || type === 'income' ? 'RECEITA' : 'DESPESA';
    query = query.eq('tipo', dbType);
  }

  const { data, error } = await query.order('nome');
  if (error) throw error;
  return data ?? [];
}

export async function createCategory(userId, category) {
  const dbType = category.tipo === 'receita' || category.tipo === 'income' ? 'RECEITA' : 'DESPESA';
  
  const { data, error } = await supabase
    .from('categorias')
    .insert([{ 
      user_id: userId,
      nome: category.nome, 
      icone: category.icone, 
      tipo: dbType,
      meta: category.meta ? parseFloat(category.meta) : null
    }])
    .select();
  if (error) throw error;
  return data[0];
}

export async function updateCategoryMeta(id, meta) {
  const { data, error } = await supabase
    .from('categorias')
    .update({ meta: meta !== null && meta !== '' ? parseFloat(meta) : null })
    .eq('id', id)
    .select();
  if (error) throw error;
  return data[0];
}

export async function getCategorySpending(userId) {
  // Gastos do mês atual agrupados por categoria
  const startOfMonth = new Date();
  startOfMonth.setDate(1);
  const startISO = startOfMonth.toLocaleDateString('sv-SE');

  const { data: cats, error: catErr } = await supabase
    .from('categorias')
    .select('id, nome, icone, tipo, meta')
    .eq('user_id', userId);
  if (catErr) throw catErr;

  const { data: txs, error: txErr } = await supabase
    .from('transacoes_financeiras')
    .select('valor, tipo, categoria_id')
    .eq('user_id', userId)
    .gte('data_vencimento', startISO);
  if (txErr) throw txErr;

  return (cats ?? []).map(cat => {
    const gasto = (txs ?? [])
      .filter(t => t.categoria_id === cat.id)
      .reduce((acc, t) => acc + parseFloat(t.valor), 0);
    return { ...cat, gasto };
  });
}

export async function deleteCategory(id) {
  const { error } = await supabase.from('categorias').delete().eq('id', id);
  if (error) throw error;
}

export async function updateCategory(id, { nome, icone, meta }) {
  const updates = {};
  if (nome !== undefined) updates.nome = nome;
  if (icone !== undefined) updates.icone = icone;
  if (meta !== undefined) updates.meta = meta !== null && meta !== '' ? parseFloat(meta) : null;

  const { data, error } = await supabase
    .from('categorias')
    .update(updates)
    .eq('id', id)
    .select();
  if (error) throw error;
  return data[0];
}

/**
 * Transações Financeiras
 */
export async function saveTransaction(userId, transaction) {
  const dbType = transaction.type === 'receita' || transaction.type === 'income' ? 'RECEBER' : 'PAGAR';
  const installments = transaction.installments || 1;
  const isRecurrent = transaction.isFixed || false;

  const insertions = [];
  const baseDateStr = transaction.date || new Date().toISOString().split('T')[0];
  
  // Criar múltiplas inserções se for parcelado
  for (let i = 0; i < installments; i++) {
    const dueDate = new Date(baseDateStr + 'T12:00:00'); // Usar T12:00:00 para evitar problemas de fuso horário
    dueDate.setMonth(dueDate.getMonth() + i);
    
    insertions.push({
      user_id: userId,
      descricao: installments > 1 ? `${transaction.description} (${i + 1}/${installments})` : transaction.description,
      valor: transaction.value,
      categoria_id: transaction.categoryId,
      conta_id: transaction.contaId || null,
      data_vencimento: dueDate.toISOString().split('T')[0],
      tipo: dbType,
      forma_pagamento: 'DINHEIRO',
      status: transaction.status || 'PENDENTE',
      anexos: transaction.anexos || null,
      recorrente: isRecurrent,
      parcelado: installments > 1,
      total_parcelas: installments > 1 ? installments : null,
      frequencia_recorrencia: isRecurrent ? 'MENSAL' : null
    });
  }

  const { data, error } = await supabase
    .from('transacoes_financeiras')
    .insert(insertions)
    .select();

  if (error) throw error;
  notificarLancamentosWhatsapp(data.map((t) => t.id)); // avisa no WhatsApp e pergunta a categoria (silencioso se não houver)
  return data[0];
}

export async function updateTransaction(id, transaction) {
  const dbType = transaction.type === 'receita' || transaction.type === 'income' ? 'RECEBER' : 'PAGAR';

  const { data, error } = await supabase
    .from('transacoes_financeiras')
    .update({
      descricao: transaction.description,
      valor: transaction.value,
      categoria_id: transaction.categoryId,
      conta_id: transaction.contaId,
      data_vencimento: transaction.date,
      tipo: dbType,
      status: transaction.status,
      anexos: transaction.anexos || null,
      data_atualizacao: new Date().toISOString()
    })
    .eq('id', id)
    .select();

  if (error) throw error;
  return data[0];
}

export async function deleteTransaction(id) {
  // Se houver parcelas, o banco deve lidar via cascade ou deletamos manualmente
  // Por segurança, vamos deletar parcelas associadas primeiro se o cascade não estiver configurado
  await supabase.from('parcelas').delete().eq('transacao_id', id);
  const { error } = await supabase.from('transacoes_financeiras').delete().eq('id', id);
  if (error) throw error;
}

/**
 * Registra um pagamento parcial dividindo a transação
 */
export async function recordPartialPayment(txId, valorPago, proximaData, contaId) {
  // 1. Buscar transação original
  const { data: original, error: fetchError } = await supabase
    .from('transacoes_financeiras')
    .select('*')
    .eq('id', txId)
    .single();

  if (fetchError) throw fetchError;

  const contaUsada = contaId !== undefined ? contaId : original.conta_id;
  const valorRestante = original.valor - valorPago;

  if (valorRestante <= 0) {
    // Pagamento total ou maior que o valor
    return await updateTransaction(txId, {
      ...original,
      value: original.valor,
      status: 'PAGO',
      date: original.data_vencimento,
      type: original.tipo === 'RECEBER' ? 'receita' : 'despesa',
      contaId: contaUsada,
    });
  }

  // 2. Atualizar a original para o valor pago, status PAGO e conta usada no pagamento
  await supabase
    .from('transacoes_financeiras')
    .update({
      valor: valorPago,
      status: 'PAGO',
      conta_id: contaUsada,
      data_atualizacao: new Date().toISOString()
    })
    .eq('id', txId);

  // 3. Criar uma nova transação com o saldo restante (apenas colunas válidas)
  const { data: newTx, error: createError } = await supabase
    .from('transacoes_financeiras')
    .insert([{
      user_id: original.user_id,
      descricao: `${original.descricao} (Restante)`,
      valor: valorRestante,
      categoria_id: original.categoria_id,
      conta_id: contaUsada,
      data_vencimento: proximaData || original.data_vencimento,
      tipo: original.tipo,
      forma_pagamento: original.forma_pagamento || 'DINHEIRO',
      status: 'PENDENTE',
      anexos: original.anexos || null,
      recorrente: original.recorrente || false,
      parcelado: original.parcelado || false,
      total_parcelas: original.total_parcelas || null,
      frequencia_recorrencia: original.frequencia_recorrencia || null,
    }])
    .select();

  if (createError) throw createError;
  return newTx[0];
}

export async function getUpcomingTransactions(userId, limit = 10) {
  const today = new Date().toISOString().split('T')[0];
  const { data, error } = await supabase
    .from('transacoes_financeiras')
    .select('*, categorias (nome, icone), contas_bancarias!transacoes_financeiras_conta_id_fkey (nome, banco_nome, banco_cor, banco_codigo)')
    .eq('user_id', userId)
    .gte('data_vencimento', today)
    .order('data_vencimento', { ascending: true })
    .limit(limit);
  if (error) throw error;
  return data ?? [];
}

export async function getTransactions(userId, options = {}) {
  let query = supabase
    .from('transacoes_financeiras')
    .select(`
      *,
      categorias (nome, icone),
      contas_bancarias!transacoes_financeiras_conta_id_fkey (nome, banco_nome, banco_cor, banco_codigo)
    `)
    .eq('user_id', userId)
    .order('data_vencimento', { ascending: false });

  if (options.limit) query = query.limit(options.limit);
  
  if (options.type && options.type !== 'Todos') {
    const dbType = options.type === 'Receitas' ? 'RECEBER' : 'PAGAR';
    query = query.eq('tipo', dbType);
  }

  if (options.startDate) {
    query = query.gte('data_vencimento', options.startDate);
  }
  if (options.endDate) {
    query = query.lte('data_vencimento', options.endDate);
  }
  if (options.categoryId) {
    query = query.eq('categoria_id', options.categoryId);
  }
  if (options.status && options.status !== 'Todos') {
    query = query.eq('status', options.status.toUpperCase());
  }
  if (options.contaId) {
    query = query.eq('conta_id', options.contaId);
  }

  const { data, error } = await query;
  if (error) throw error;
  return data;
}

/**
 * Agenda / Eventos
 */
export async function saveEvent(userId, event) {
  const tagMapping = {
    'Reunião': 'REUNIAO_CLIENTE',
    'Cliente': 'REUNIAO_CLIENTE',
    'IA': 'PROFISSIONAL',
    'Fiscal': 'PRAZO_ENTREGA',
    'Lembrete': 'PESSOAL',
    'Pessoal': 'PESSOAL',
    'Saúde': 'PESSOAL',
    'Pagar': 'PRAZO_ENTREGA',
    'Vencimento': 'PRAZO_ENTREGA',
    'Trabalho': 'PROFISSIONAL',
  };
  const tipo = tagMapping[event.tag] || 'PROFISSIONAL';

  const { data, error } = await supabase
    .from('agendamentos')
    .insert([{
      user_id: userId,
      titulo: event.title,
      descricao: event.description,
      data_inicio: `${event.date}T${event.time || '00:00'}:00`,
      tipo: tipo,
      status: 'ATIVO'
    }])
    .select();

  if (error) throw error;
  return data[0];
}

export async function getEventsByDate(userId, date) {
  const startOfDay = `${date}T00:00:00`;
  const endOfDay = `${date}T23:59:59`;

  const { data, error } = await supabase
    .from('agendamentos')
    .select('*')
    .eq('user_id', userId)
    .gte('data_inicio', startOfDay)
    .lte('data_inicio', endOfDay)
    .order('data_inicio', { ascending: true });

  if (error) throw error;
  return data;
}

export async function getEventsByDateRange(userId, startDate, endDate) {
  const { data, error } = await supabase
    .from('agendamentos')
    .select('*')
    .eq('user_id', userId)
    .gte('data_inicio', `${startDate}T00:00:00`)
    .lte('data_inicio', `${endDate}T23:59:59`)
    .order('data_inicio', { ascending: true });

  if (error) throw error;
  return data;
}

export async function getUpcomingEvents(userId, limit = 10) {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const startISO = startOfToday.toISOString();
  
  const { data, error } = await supabase
    .from('agendamentos')
    .select('*')
    .eq('user_id', userId)
    .gte('data_inicio', startISO)
    .order('data_inicio', { ascending: true })
    .limit(limit);
  if (error) throw error;
  return data ?? [];
}

/**
 * Tarefas
 */
export async function saveTask(userId, task) {
  const { data, error } = await supabase
    .from('tarefas')
    .insert([{
      user_id: userId,
      titulo: task.title,
      descricao: task.description,
      data_vencimento: task.dueDate,
      horario_vencimento: task.dueTime,
      prioridade: task.priority,
      tag: task.tag,
      concluida: false
    }])
    .select();

  if (error) throw error;
  return data[0];
}

export async function getTasks(userId) {
  const { data, error } = await supabase
    .from('tarefas')
    .select('*')
    .eq('user_id', userId)
    .order('data_vencimento', { ascending: true });

  if (error) throw error;
  return data;
}

/**
 * Dashboard Stats
 */
/**
 * Intervalo [início, fim] (YYYY-MM-DD) de um mês no formato 'YYYY-MM'.
 */
export function getMonthRange(month) {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(y, m, 0).getDate(); // dia 0 do mês seguinte = último dia deste
  return { start: `${month}-01`, end: `${month}-${String(last).padStart(2, '0')}` };
}

/**
 * Resumo financeiro.
 * - Sem `month`: comportamento original (do 1º dia do mês atual em diante) — usado pelo Financeiro.
 * - Com `month` ('YYYY-MM'): só aquele mês, e `saldoAnterior` traz o que sobrou (pago) dos meses
 *   anteriores, para o saldo passar de um mês para o outro de forma contínua.
 */
export async function getSummaryStats(userId, month) {
  let query = supabase
    .from('transacoes_financeiras')
    .select('valor, tipo, status')
    .eq('user_id', userId);

  if (month) {
    const { start, end } = getMonthRange(month);
    query = query.gte('data_vencimento', start).lte('data_vencimento', end);
  } else {
    // Pega as transações do mês atual (e seguintes) para os cards
    const startOfMonth = new Date();
    startOfMonth.setDate(1);
    query = query.gte('data_vencimento', startOfMonth.toLocaleDateString('sv-SE'));
  }

  const { data, error } = await query;
  if (error) throw error;

  // Saldo transportado: tudo que já foi pago antes do mês selecionado
  let saldoAnterior = 0;
  if (month) {
    const { start } = getMonthRange(month);
    const { data: prev, error: prevError } = await supabase
      .from('transacoes_financeiras')
      .select('valor, tipo')
      .eq('user_id', userId)
      .eq('status', 'PAGO')
      .lt('data_vencimento', start);
    if (prevError) throw prevError;
    saldoAnterior = (prev ?? []).reduce(
      (acc, t) => acc + (t.tipo === 'RECEBER' ? 1 : -1) * parseFloat(t.valor), 0
    );
  }

  // Valores Pagos
  const receitasPagas = data
    .filter(t => t.tipo === 'RECEBER' && t.status === 'PAGO')
    .reduce((acc, t) => acc + parseFloat(t.valor), 0);

  const despesasPagas = data
    .filter(t => t.tipo === 'PAGAR' && t.status === 'PAGO')
    .reduce((acc, t) => acc + parseFloat(t.valor), 0);

  // Valores Pendentes
  const receitasPendentes = data
    .filter(t => t.tipo === 'RECEBER' && t.status !== 'PAGO')
    .reduce((acc, t) => acc + parseFloat(t.valor), 0);

  const despesasPendentes = data
    .filter(t => t.tipo === 'PAGAR' && t.status !== 'PAGO')
    .reduce((acc, t) => acc + parseFloat(t.valor), 0);

  // Totais Previstos
  const receitasTotal = receitasPagas + receitasPendentes;
  const despesasTotal = despesasPagas + despesasPendentes;

  return {
    receitas: receitasPagas,
    despesas: despesasPagas,
    saldo: receitasPagas - despesasPagas,
    receitasPendentes,
    despesasPendentes,
    receitasTotal,
    despesasTotal,
    saldoTotal: receitasTotal - despesasTotal,
    saldoAnterior,
    saldoAcumulado: saldoAnterior + (receitasTotal - despesasTotal)
  };
}

/**
 * Preferências do Usuário
 */
export async function getUserPreferences(userId) {
  const { data, error } = await supabase
    .from('preferencias_usuario')
    .select('*')
    .eq('user_id', userId)
    .single();
  
  if (error && error.code !== 'PGRST116') {
    console.error('Erro ao buscar preferências:', error);
    return null;
  }
  return data;
}

export async function updateUserPreferences(userId, prefs) {
  const { data, error } = await supabase
    .from('preferencias_usuario')
    .upsert({
      user_id: userId,
      notif_vencimento: prefs.notifVencimento,
      notif_ia: prefs.notifIA,
      whatzap: prefs.whatsapp,
      phone: prefs.whatsapp,
      dark_mode: prefs.darkMode,
      biometria: prefs.biometria,
      relatorio_semanal: prefs.relatorio,
      data_atualizacao: new Date().toISOString()
    })
    .select();

  if (error) {
    console.error('Erro ao atualizar preferências:', error);
    throw error;
  }
  return data[0];
}

// ─── Import em Massa ──────────────────────────────────────────────────────

export async function bulkImportTransactions(userId, rows) {
  const insertions = rows.map(r => ({
    user_id: userId,
    descricao: r.descricao,
    valor: r.valor,
    categoria_id: r.categoria_id || null,
    conta_id: null,
    data_vencimento: r.data_vencimento,
    tipo: r.tipo,
    forma_pagamento: 'DINHEIRO',
    status: r.status || 'PENDENTE',
    recorrente: false,
    parcelado: false,
  }));

  const BATCH = 50;
  for (let i = 0; i < insertions.length; i += BATCH) {
    const { error } = await supabase
      .from('transacoes_financeiras')
      .insert(insertions.slice(i, i + BATCH));
    if (error) throw error;
  }
  notificarImportacaoWhatsapp({
    total: insertions.length,
    despesas: insertions.filter((i) => i.tipo === 'PAGAR').length,
    receitas: insertions.filter((i) => i.tipo === 'RECEBER').length,
    semCategoria: insertions.filter((i) => !i.categoria_id).length,
  });
}

// ─── WhatsApp ─────────────────────────────────────────────────────────────

export async function getWhatsappConnection(userId) {
  const { data, error } = await supabase
    .from('whatsapp_usuarios')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function connectWhatsapp(userId, phone, nome) {
  const cleanPhone = phone.replace(/\D/g, '');
  const { data, error } = await supabase
    .from('whatsapp_usuarios')
    .upsert(
      { user_id: userId, phone: cleanPhone, nome, ativo: true },
      { onConflict: 'user_id' }
    )
    .select()
    .single();
  if (error) throw error;
  return data;
}

/** Liga/desliga o aviso de cada novo lançamento no WhatsApp (coluna criada por whatsapp_agente.sql). */
export async function setWhatsappNotificar(userId, notificar) {
  const { error } = await supabase.from('whatsapp_usuarios').update({ notificar }).eq('user_id', userId);
  if (error) throw error;
}

export async function disconnectWhatsapp(userId) {
  const { error } = await supabase
    .from('whatsapp_usuarios')
    .delete()
    .eq('user_id', userId);
  if (error) throw error;
}

/**
 * Fluxo de caixa mês a mês, para o gráfico do Painel.
 * Devolve `count` meses terminando em `endMonth` ('YYYY-MM'). Para cada mês:
 *  - receitas/despesas: previsto (todos os lançamentos do mês, pagos ou pendentes)
 *  - recebido/pago: realizado (apenas lançamentos com status PAGO)
 *  - anterior: saldo dos lançamentos PAGOS de todos os meses antes deste (o que "vem" do mês anterior)
 */
export async function getMonthlyFlow(userId, endMonth, count = 6) {
  const shift = (m, delta) => {
    const [y, mo] = m.split('-').map(Number);
    const d = new Date(y, mo - 1 + delta, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  };
  const months = Array.from({ length: count }, (_, i) => shift(endMonth, i - (count - 1)));
  const { start } = getMonthRange(months[0]);
  const { end } = getMonthRange(endMonth);

  const [{ data: rows, error }, { data: prev, error: prevError }] = await Promise.all([
    supabase
      .from('transacoes_financeiras')
      .select('valor, tipo, status, data_vencimento')
      .eq('user_id', userId)
      .gte('data_vencimento', start)
      .lte('data_vencimento', end),
    supabase
      .from('transacoes_financeiras')
      .select('valor, tipo')
      .eq('user_id', userId)
      .eq('status', 'PAGO')
      .lt('data_vencimento', start),
  ]);
  if (error) throw error;
  if (prevError) throw prevError;

  const sign = (t) => (t.tipo === 'RECEBER' ? 1 : -1) * parseFloat(t.valor);
  let carry = (prev ?? []).reduce((acc, t) => acc + sign(t), 0);

  return months.map((month) => {
    const doMes = (rows ?? []).filter((t) => t.data_vencimento.slice(0, 7) === month);
    const soma = (tipo, soPagos) =>
      doMes
        .filter((t) => t.tipo === tipo && (!soPagos || t.status === 'PAGO'))
        .reduce((acc, t) => acc + parseFloat(t.valor), 0);
    const item = {
      month,
      receitas: soma('RECEBER', false),
      despesas: soma('PAGAR', false),
      recebido: soma('RECEBER', true),
      pago: soma('PAGAR', true),
      anterior: carry,
    };
    carry += item.recebido - item.pago; // só o que foi pago passa para o mês seguinte
    return item;
  });
}

/**
 * Lançamentos dos últimos `count` meses (terminando em `endMonth`, 'YYYY-MM') com a categoria,
 * para o gráfico de pizza. A soma por categoria é feita no cliente.
 */
export async function getCategoryBreakdown(userId, endMonth, count = 1) {
  const [y, m] = endMonth.split('-').map(Number);
  const first = new Date(y, m - 1 - (count - 1), 1);
  const startMonth = `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, '0')}`;
  const { data, error } = await supabase
    .from('transacoes_financeiras')
    .select('valor, tipo, status, categorias (nome, icone)')
    .eq('user_id', userId)
    .gte('data_vencimento', getMonthRange(startMonth).start)
    .lte('data_vencimento', getMonthRange(endMonth).end);
  if (error) throw error;
  return data ?? [];
}
