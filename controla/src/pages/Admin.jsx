import { useState, useEffect, useCallback, useMemo } from 'react';
import { AnimatePresence } from 'framer-motion';
import Icon from '../components/Icon';
import Sheet from '../components/Sheet';
import AdminIA from './AdminIA';
import AdminWhatsApp from './AdminWhatsApp';
import { useAuth } from '../contexts/AuthContext';
import {
  getUsuariosAdmin, definirStatusUsuario, excluirUsuario, funcaoAusente, acessoNegado,
  ultimaAtividade, diasDesde, situacaoUso, situacaoAcesso, resumoAdmin,
} from '../lib/admin';

const ACESSO = {
  EM_DIA:       { label: 'Em dia',       cls: 'bg-success/15 text-success' },
  PENDENTE:     { label: 'Pendente',     cls: 'bg-amber-500/15 text-amber-500' },
  BLOQUEADO:    { label: 'Bloqueado',    cls: 'bg-error/15 text-error' },
  SEM_REGISTRO: { label: 'Sem registro', cls: 'bg-on-surface/10 text-on-surface-variant' },
};
const USO = {
  RODANDO: { label: 'Rodando', dot: 'var(--success)',          cls: 'text-success' },
  PARADO:  { label: 'Parado',  dot: '#f5a623',                 cls: 'text-amber-500' },
  INATIVO: { label: 'Inativo', dot: 'var(--error)',            cls: 'text-error' },
  NUNCA:   { label: 'Nunca usou', dot: 'var(--on-surface-variant)', cls: 'text-on-surface-variant' },
};

const FILTROS = [
  ['todos',      'Todos',      () => true],
  ['emdia',      'Em dia',     (u) => situacaoAcesso(u) === 'EM_DIA'],
  ['pendentes',  'Pendentes',  (u) => situacaoAcesso(u) === 'PENDENTE'],
  ['bloqueados', 'Bloqueados', (u) => situacaoAcesso(u) === 'BLOQUEADO'],
  ['rodando',    'Rodando',    (u) => situacaoUso(u) === 'RODANDO'],
  ['parados',    'Parados',    (u) => situacaoUso(u) === 'PARADO'],
  ['inativos',   'Inativos',   (u) => ['INATIVO', 'NUNCA'].includes(situacaoUso(u))],
];

const ORDENS = [
  ['atividade',   'Último acesso'],
  ['nome',        'Nome (A–Z)'],
  ['cadastro',    'Cadastro (recentes)'],
  ['lancamentos', 'Mais lançamentos'],
];
const COMPARAR = {
  atividade:   (a, b) => (ultimaAtividade(b) ?? 0) - (ultimaAtividade(a) ?? 0),
  nome:        (a, b) => (a.nome || a.email || '').localeCompare(b.nome || b.email || '', 'pt-BR'),
  cadastro:    (a, b) => new Date(b.cadastro) - new Date(a.cadastro),
  lancamentos: (a, b) => b.lancamentos - a.lancamentos,
};

const relativo = (ts) => {
  const d = diasDesde(ts);
  if (d == null) return 'sem registro';
  if (d === 0) return 'hoje';
  if (d === 1) return 'ontem';
  if (d < 30) return `há ${d} dias`;
  const m = Math.floor(d / 30);
  return m === 1 ? 'há 1 mês' : m < 12 ? `há ${m} meses` : 'há mais de 1 ano';
};
const dataHora = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const dataCurta = (iso) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : '—');

const Kpi = ({ icon, label, value, tone, hint }) => (
  <div className="app-card p-4">
    <div className="flex items-center gap-2 text-xs text-on-surface-variant">
      <Icon name={icon} className={tone} style={{ fontSize: 18 }} /> {label}
    </div>
    <p className={`font-headline font-extrabold text-3xl mt-1.5 leading-none ${tone ?? ''}`}>{value}</p>
    {hint && <p className="text-[11px] text-on-surface-variant mt-1.5">{hint}</p>}
  </div>
);

const Linha = ({ label, children }) => (
  <div className="flex items-baseline justify-between gap-4 py-2.5 border-b border-outline-variant/15 last:border-0 text-sm">
    <span className="text-on-surface-variant shrink-0">{label}</span>
    <span className="font-medium text-right break-words min-w-0">{children}</span>
  </div>
);

const Caixa = ({ marcado, onChange, label }) => (
  <input type="checkbox" checked={marcado} onChange={onChange} aria-label={label}
    className="w-5 h-5 accent-[var(--primary-fixed)] cursor-pointer" />
);

const Admin = () => {
  const { user } = useAuth();
  const [aba, setAba] = useState('usuarios');   // 'usuarios' | 'ia' | 'whatsapp'
  const [ordem, setOrdem] = useState('atividade');
  const [selecao, setSelecao] = useState(() => new Set());
  const [paraExcluir, setParaExcluir] = useState(null);   // lista de usuários na confirmação
  const [confirmaTexto, setConfirmaTexto] = useState('');
  const [excluindo, setExcluindo] = useState(false);
  const [resultado, setResultado] = useState(null);       // { feitos, falhas[] }
  const [usuarios, setUsuarios] = useState([]);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState(null);     // 'setup' | 'negado' | 'falha'
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState('todos');
  const [sel, setSel] = useState(null);       // id do usuário aberto
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState('');

  const carregar = useCallback(async () => {
    try {
      setUsuarios(await getUsuariosAdmin());
      setErro(null);
    } catch (err) {
      if (funcaoAusente(err)) setErro('setup');
      else if (acessoNegado(err)) setErro('negado');
      else { console.error('Erro na administração:', err); setErro('falha'); }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { carregar(); }, [carregar]);

  const resumo = useMemo(() => resumoAdmin(usuarios), [usuarios]);
  const lista = useMemo(() => {
    const pred = FILTROS.find((f) => f[0] === filtro)[2];
    const q = busca.trim().toLowerCase();
    return usuarios
      .filter((u) => pred(u) && (!q || `${u.nome ?? ''} ${u.email ?? ''}`.toLowerCase().includes(q)))
      .sort(COMPARAR[ordem]);
  }, [usuarios, filtro, busca, ordem]);
  const aberto = usuarios.find((u) => u.user_id === sel) ?? null;

  // administradores e a própria conta nunca entram na exclusão (o banco também recusa)
  const podeSelecionar = (u) => !u.administrador && u.user_id !== user?.id;
  const selecionaveis = useMemo(() => lista.filter(podeSelecionar), [lista, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // só vale o que está visível no filtro atual: nada some da seleção "escondido" e é apagado sem ninguém ver
  const selecionados = useMemo(() => selecionaveis.filter((u) => selecao.has(u.user_id)), [selecionaveis, selecao]);
  const todosMarcados = selecionaveis.length > 0 && selecionados.length === selecionaveis.length;

  const alternar = (id) => setSelecao((atual) => { const n = new Set(atual); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const alternarTodos = () => setSelecao(todosMarcados ? new Set() : new Set(selecionaveis.map((u) => u.user_id)));
  const pedirExclusao = (lote) => { setParaExcluir(lote); setConfirmaTexto(''); setResultado(null); };
  const fecharExclusao = () => { if (!excluindo) { setParaExcluir(null); setResultado(null); } };

  const confirmarExclusao = async () => {
    setExcluindo(true);
    const falhas = [];
    let feitos = 0;
    for (const u of paraExcluir) {
      try { await excluirUsuario(u.user_id); feitos++; }
      catch (err) {
        console.error(err);
        falhas.push(`${u.email}: ${funcaoAusente(err) ? 'rode o admin_extras.sql no Supabase' : err.message || 'erro desconhecido'}`);
      }
    }
    await carregar();
    setSelecao(new Set());
    setSel(null);
    setResultado({ feitos, falhas });
    setExcluindo(false);
  };

  const alterarStatus = async (u, status) => {
    if (status === 'BLOQUEADO' && !confirm(`Bloquear o acesso de ${u.nome || u.email}? Ele não conseguirá mais entrar no Controla+.`)) return;
    setSalvando(true);
    setMsg('');
    try {
      await definirStatusUsuario(u.user_id, status);
      await carregar();
      setMsg(`Acesso de ${u.nome || u.email}: ${ACESSO[situacaoAcesso({ status })].label.toLowerCase()}.`);
    } catch (err) {
      console.error(err);
      setMsg(`Não foi possível alterar: ${err.message || 'erro desconhecido'}`);
    } finally {
      setSalvando(false);
    }
  };

  const barra = [
    ['RODANDO', resumo.rodando], ['PARADO', resumo.parados], ['INATIVO', resumo.inativos], ['NUNCA', resumo.nunca],
  ];

  return (
    <main className="pt-6 pb-16 px-5 max-w-6xl mx-auto">
      <div className="flex items-center gap-3 mb-5">
        <div className="min-w-0 flex-1">
          <h1 className="font-headline font-bold text-2xl leading-tight">Administração</h1>
          <p className="text-sm text-on-surface-variant">Acompanhe quem está em dia e quem está rodando</p>
        </div>
        <button onClick={() => { setLoading(true); carregar(); }} aria-label="Atualizar" className="w-10 h-10 rounded-full bg-surface-container flex items-center justify-center active:scale-90 transition shrink-0">
          <Icon name="refresh" style={{ fontSize: 22 }} />
        </button>
      </div>

      <div className="flex gap-2 mb-5" role="tablist" aria-label="Seções da administração">
        {[['usuarios', 'group', 'Usuários'], ['ia', 'smart_toy', 'Agente IA'], ['whatsapp', 'chat', 'WhatsApp']].map(([id, icon, label]) => (
          <button key={id} role="tab" aria-selected={aba === id} onClick={() => setAba(id)}
            className={`h-10 px-4 rounded-full text-sm font-semibold flex items-center gap-2 border transition-colors ${
              aba === id ? 'bg-primary-fixed text-on-primary border-primary-fixed' : 'border-outline-variant/40 text-on-surface-variant'
            }`}>
            <Icon name={icon} style={{ fontSize: 18 }} /> {label}
          </button>
        ))}
      </div>

      {aba === 'ia' ? (
        <AdminIA />
      ) : aba === 'whatsapp' ? (
        <AdminWhatsApp />
      ) : loading ? (
        <div className="py-24 flex justify-center">
          <div className="w-8 h-8 border-2 border-primary-fixed/30 border-t-primary-fixed rounded-full animate-spin" />
        </div>
      ) : erro === 'setup' ? (
        <div className="app-card p-6 text-center">
          <Icon name="build_circle" className="text-primary-fixed mb-2" style={{ fontSize: 44 }} />
          <h2 className="font-headline font-bold text-lg">Falta ativar a administração no banco</h2>
          <p className="text-sm text-on-surface-variant mt-2 max-w-md mx-auto">
            Rode o arquivo <code className="px-1.5 py-0.5 rounded bg-surface-container text-on-surface">admin_schema.sql</code> no SQL Editor do Supabase
            e, no final dele, o comando que torna a sua conta administradora. Depois recarregue esta página.
          </p>
        </div>
      ) : erro === 'negado' ? (
        <div className="app-card p-6 text-center">
          <Icon name="lock" className="text-error mb-2" style={{ fontSize: 44 }} />
          <h2 className="font-headline font-bold text-lg">Acesso restrito</h2>
          <p className="text-sm text-on-surface-variant mt-2">Esta área é só para administradores do Controla+.</p>
        </div>
      ) : erro === 'falha' ? (
        <p role="alert" className="text-sm text-error">Não foi possível carregar os usuários. Tente atualizar.</p>
      ) : (
        <>
          {/* Indicadores */}
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            <Kpi icon="group" label="Usuários" value={resumo.total} hint={`${resumo.novos30d} novo(s) em 30 dias`} />
            <Kpi icon="verified" label="Em dia" value={resumo.emDia} tone="text-success" hint="acesso liberado" />
            <Kpi icon="bolt" label="Rodando" value={resumo.rodando} tone="text-primary-fixed" hint="usaram nos últimos 7 dias" />
            <Kpi icon="pause_circle" label="Parados / inativos" value={resumo.parados + resumo.inativos + resumo.nunca} tone="text-amber-500" hint="sem uso há mais de 7 dias" />
            <Kpi icon="hourglass_top" label="Pendentes" value={resumo.pendentes + resumo.semRegistro} hint={resumo.semRegistro ? `${resumo.semRegistro} sem registro de acesso` : 'aguardando liberação'} />
            <Kpi icon="block" label="Bloqueados" value={resumo.bloqueados} tone="text-error" />
          </div>

          {/* Distribuição de uso */}
          {resumo.total > 0 && (
            <div className="app-card p-4 mt-3">
              <p className="text-xs text-on-surface-variant mb-2">Atividade dos usuários</p>
              <div className="flex h-3 rounded-full overflow-hidden bg-surface-container" role="img"
                aria-label={barra.map(([k, n]) => `${USO[k].label}: ${n}`).join(', ')}>
                {barra.map(([k, n]) => n > 0 && <span key={k} style={{ width: `${(n / resumo.total) * 100}%`, background: USO[k].dot }} />)}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2.5 text-xs text-on-surface-variant">
                {barra.map(([k, n]) => (
                  <span key={k} className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full" style={{ background: USO[k].dot }} />{USO[k].label} <b className="text-on-surface">{n}</b>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Busca e filtros */}
          <div className="mt-5 flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Icon name="search" className="absolute left-3.5 top-1/2 -translate-y-1/2 text-on-surface-variant" style={{ fontSize: 20 }} />
              <input
                value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por nome ou e-mail"
                className="w-full h-12 bg-surface-container-low border border-transparent rounded-2xl pl-11 pr-4 text-on-surface outline-none focus:border-primary-fixed transition-colors"
              />
            </div>
            <select value={ordem} onChange={(e) => setOrdem(e.target.value)} aria-label="Ordenar por"
              className="h-12 bg-surface-container-low border border-transparent rounded-2xl px-4 text-on-surface outline-none focus:border-primary-fixed transition-colors sm:w-56">
              {ORDENS.map(([id, label]) => <option key={id} value={id}>Ordenar: {label}</option>)}
            </select>
          </div>
          <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-5 px-5 py-3" role="group" aria-label="Filtros">
            {FILTROS.map(([id, label]) => (
              <button key={id} onClick={() => setFiltro(id)} aria-pressed={filtro === id}
                className={`shrink-0 h-9 px-4 rounded-full text-sm font-medium border transition-colors ${
                  filtro === id ? 'bg-primary-fixed text-on-primary border-primary-fixed' : 'border-outline-variant/40 text-on-surface-variant'
                }`}>
                {label}
              </button>
            ))}
          </div>

          {msg && <p role="status" className="text-sm text-primary-fixed px-1 mb-2">{msg}</p>}

          {/* Lista de usuários */}
          {lista.length === 0 ? (
            <p className="text-center text-sm text-on-surface-variant py-12">Nenhum usuário nesse filtro.</p>
          ) : (
            <>
            <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:hidden">
              {lista.map((u) => {
                const acesso = ACESSO[situacaoAcesso(u)];
                const uso = USO[situacaoUso(u)];
                const ult = ultimaAtividade(u);
                return (
                  <li key={u.user_id} className="relative">
                    {podeSelecionar(u) && (
                      <span className="absolute top-3 right-3 z-10 p-1">
                        <Caixa marcado={selecao.has(u.user_id)} onChange={() => alternar(u.user_id)} label={`Selecionar ${u.nome || u.email}`} />
                      </span>
                    )}
                    <button onClick={() => { setSel(u.user_id); setMsg(''); }}
                      className="w-full text-left app-card p-4 flex gap-3 active:scale-[0.99] transition-transform">
                      <span className="w-11 h-11 rounded-full bg-primary-fixed/15 text-primary-fixed font-bold flex items-center justify-center shrink-0 uppercase">
                        {(u.nome || u.email || '?').charAt(0)}
                      </span>
                      <span className={`min-w-0 flex-1 ${podeSelecionar(u) ? 'pr-8' : ''}`}>
                        <span className="flex items-center gap-2">
                          <span className="font-semibold truncate">{u.nome || 'Sem nome'}</span>
                          {u.administrador && <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary-fixed/15 text-primary-fixed font-bold">ADMIN</span>}
                        </span>
                        <span className="block text-xs text-on-surface-variant truncate">{u.email}</span>
                        <span className="flex flex-wrap items-center gap-2 mt-2">
                          <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${acesso.cls}`}>{acesso.label}</span>
                          <span className={`flex items-center gap-1.5 text-[11px] font-semibold ${uso.cls}`}>
                            <span className="w-2 h-2 rounded-full" style={{ background: uso.dot }} />{uso.label}
                          </span>
                        </span>
                        <span className="block text-[11px] text-on-surface-variant mt-2">
                          Último acesso: <b className="text-on-surface">{relativo(ult)}</b> · {u.lancamentos} lançamento(s), {u.lancamentos_30d} em 30 dias
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            {/* Tabela (telas largas) */}
            <div className="hidden lg:block app-card overflow-hidden">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-on-surface-variant border-b border-outline-variant/20">
                  <tr>
                    <th className="pl-5 pr-0 py-3 w-8">
                      {selecionaveis.length > 0 && <Caixa marcado={todosMarcados} onChange={alternarTodos} label="Selecionar todos os usuários do filtro" />}
                    </th>
                    <th className="px-5 py-3 font-medium">Usuário</th>
                    <th className="px-3 py-3 font-medium">Acesso</th>
                    <th className="px-3 py-3 font-medium">Uso</th>
                    <th className="px-3 py-3 font-medium">Último acesso</th>
                    <th className="px-3 py-3 font-medium text-right">Lançamentos (30 dias)</th>
                    <th className="px-5 py-3 font-medium">Cadastro</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant/15">
                  {lista.map((u) => {
                    const acesso = ACESSO[situacaoAcesso(u)];
                    const uso = USO[situacaoUso(u)];
                    return (
                      <tr key={u.user_id} onClick={() => { setSel(u.user_id); setMsg(''); }} className="hover:bg-surface-container/60 cursor-pointer transition-colors">
                        <td className="pl-5 pr-0 py-3 w-8" onClick={(e) => e.stopPropagation()}>
                          {podeSelecionar(u) && <Caixa marcado={selecao.has(u.user_id)} onChange={() => alternar(u.user_id)} label={`Selecionar ${u.nome || u.email}`} />}
                        </td>
                        <td className="px-5 py-3">
                          <button className="flex items-center gap-3 text-left" onClick={(e) => { e.stopPropagation(); setSel(u.user_id); setMsg(''); }}>
                            <span className="w-9 h-9 rounded-full bg-primary-fixed/15 text-primary-fixed font-bold flex items-center justify-center shrink-0 uppercase">
                              {(u.nome || u.email || '?').charAt(0)}
                            </span>
                            <span className="min-w-0">
                              <span className="flex items-center gap-2">
                                <span className="font-semibold truncate max-w-[16rem]">{u.nome || 'Sem nome'}</span>
                                {u.administrador && <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary-fixed/15 text-primary-fixed font-bold">ADMIN</span>}
                              </span>
                              <span className="block text-xs text-on-surface-variant truncate max-w-[18rem]">{u.email}</span>
                            </span>
                          </button>
                        </td>
                        <td className="px-3 py-3"><span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${acesso.cls}`}>{acesso.label}</span></td>
                        <td className="px-3 py-3">
                          <span className={`flex items-center gap-1.5 text-xs font-semibold ${uso.cls}`}>
                            <span className="w-2 h-2 rounded-full" style={{ background: uso.dot }} />{uso.label}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-on-surface-variant">{relativo(ultimaAtividade(u))}</td>
                        <td className="px-3 py-3 text-right font-medium">{u.lancamentos_30d} <span className="text-on-surface-variant font-normal">/ {u.lancamentos}</span></td>
                        <td className="px-5 py-3 text-on-surface-variant">{dataCurta(u.cadastro)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
          )}
        </>
      )}

      {/* Detalhe do usuário */}
      <AnimatePresence>
        {aberto && (
          <Sheet title={aberto.nome || 'Sem nome'} subtitle={aberto.email} onClose={() => setSel(null)}>
            <div className="flex flex-wrap gap-2 mb-3">
              <span className={`px-3 py-1 rounded-full text-xs font-semibold ${ACESSO[situacaoAcesso(aberto)].cls}`}>{ACESSO[situacaoAcesso(aberto)].label}</span>
              <span className={`px-3 py-1 rounded-full text-xs font-semibold bg-surface-container flex items-center gap-1.5 ${USO[situacaoUso(aberto)].cls}`}>
                <span className="w-2 h-2 rounded-full" style={{ background: USO[situacaoUso(aberto)].dot }} />{USO[situacaoUso(aberto)].label}
              </span>
            </div>

            <div className="rounded-2xl bg-surface-container px-4">
              <Linha label="Cadastro">{dataCurta(aberto.cadastro)}</Linha>
              <Linha label="Último acesso ao app">{dataHora(aberto.ultimo_acesso)}</Linha>
              <Linha label="Último login">{dataHora(aberto.ultimo_login)}</Linha>
              <Linha label="Aberturas do app">{aberto.acessos}</Linha>
              <Linha label="Lançamentos">{aberto.lancamentos} ({aberto.lancamentos_30d} em 30 dias)</Linha>
              <Linha label="Último lançamento">{dataCurta(aberto.ultimo_lancamento)}</Linha>
              <Linha label="Agenda / Tarefas / Cartões">{aberto.agendamentos} / {aberto.tarefas} / {aberto.cartoes}</Linha>
              <Linha label="WhatsApp">{aberto.whatsapp_vinculado ? 'Vinculado' : 'Não vinculado'}{aberto.telefone ? ` · ${aberto.telefone}` : ''}</Linha>
            </div>

            {msg && <p role="status" className="text-sm text-primary-fixed mt-3 px-1">{msg}</p>}

            {aberto.administrador ? (
              <p className="text-xs text-on-surface-variant mt-4 px-1">Administradores não podem ter o acesso alterado nem ser excluídos por aqui.</p>
            ) : aberto.user_id === user?.id ? null : (
              <div className="grid gap-2 mt-4">
                {situacaoAcesso(aberto) !== 'EM_DIA' && (
                  <button disabled={salvando} onClick={() => alterarStatus(aberto, 'LIBERADO')}
                    className="h-12 rounded-2xl bg-success/15 text-success font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-60">
                    <Icon name="check_circle" style={{ fontSize: 20 }} /> Liberar acesso (em dia)
                  </button>
                )}
                {situacaoAcesso(aberto) !== 'PENDENTE' && (
                  <button disabled={salvando} onClick={() => alterarStatus(aberto, 'PENDENTE')}
                    className="h-12 rounded-2xl bg-amber-500/15 text-amber-500 font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-60">
                    <Icon name="hourglass_top" style={{ fontSize: 20 }} /> Marcar como pendente
                  </button>
                )}
                {situacaoAcesso(aberto) !== 'BLOQUEADO' && (
                  <button disabled={salvando} onClick={() => alterarStatus(aberto, 'BLOQUEADO')}
                    className="h-12 rounded-2xl bg-error/15 text-error font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-60">
                    <Icon name="block" style={{ fontSize: 20 }} /> Bloquear acesso
                  </button>
                )}
                <button disabled={salvando} onClick={() => pedirExclusao([aberto])}
                  className="h-12 rounded-2xl border border-error/50 text-error font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-60 mt-2">
                  <Icon name="delete_forever" style={{ fontSize: 20 }} /> Excluir usuário
                </button>
              </div>
            )}
          </Sheet>
        )}
      </AnimatePresence>

      {/* Barra de seleção */}
      {aba === 'usuarios' && selecionados.length > 0 && !paraExcluir && (
        <div className="fixed z-40 left-1/2 -translate-x-1/2 bottom-4 w-[calc(100%-2rem)] max-w-xl rounded-2xl bg-surface-container-highest text-on-surface shadow-2xl border border-outline-variant/30 px-4 py-3 flex items-center gap-3"
          style={{ marginBottom: 'env(safe-area-inset-bottom)' }} role="region" aria-label="Seleção de usuários">
          <span className="text-sm font-semibold flex-1">{selecionados.length} selecionado(s)</span>
          <button onClick={() => setSelecao(new Set())} className="h-10 px-3 rounded-xl text-sm text-on-surface-variant">Limpar</button>
          <button onClick={() => pedirExclusao(selecionados)}
            className="h-10 px-4 rounded-xl bg-error text-white text-sm font-semibold flex items-center gap-1.5 active:scale-95 transition">
            <Icon name="delete" style={{ fontSize: 18 }} /> Excluir
          </button>
        </div>
      )}

      {/* Confirmação de exclusão */}
      <AnimatePresence>
        {paraExcluir && (
          <Sheet title={resultado ? 'Exclusão concluída' : `Excluir ${paraExcluir.length} usuário(s)`} onClose={fecharExclusao}>
            {resultado ? (
              <>
                <p className="text-sm">
                  {resultado.feitos > 0 && <span className="text-success font-semibold">{resultado.feitos} usuário(s) excluído(s). </span>}
                  {resultado.falhas.length > 0 && <span className="text-error font-semibold">{resultado.falhas.length} não puderam ser excluídos.</span>}
                </p>
                {resultado.falhas.length > 0 && (
                  <ul className="mt-2 text-xs text-error list-disc pl-5 space-y-1">{resultado.falhas.map((f) => <li key={f} className="break-words">{f}</li>)}</ul>
                )}
                <button onClick={fecharExclusao} className="mt-4 w-full h-12 rounded-2xl bg-surface-container font-semibold">Fechar</button>
              </>
            ) : (
              <>
                <div className="rounded-2xl bg-error/10 text-error p-4 text-sm flex gap-3">
                  <Icon name="warning" style={{ fontSize: 22 }} />
                  <p>Isto apaga a conta e <b>todos os dados</b> (lançamentos, contas, cartões, agenda e tarefas) de cada usuário abaixo. <b>Não dá para desfazer.</b></p>
                </div>
                <ul className="mt-3 text-sm space-y-1.5 rounded-2xl bg-surface-container p-4">
                  {paraExcluir.slice(0, 8).map((u) => (
                    <li key={u.user_id} className="flex justify-between gap-3">
                      <span className="font-medium truncate">{u.nome || 'Sem nome'}</span>
                      <span className="text-on-surface-variant truncate">{u.email}</span>
                    </li>
                  ))}
                  {paraExcluir.length > 8 && <li className="text-on-surface-variant">e mais {paraExcluir.length - 8}…</li>}
                </ul>
                <label className="block mt-4">
                  <span className="block text-xs font-medium text-on-surface-variant mb-1.5 ml-1">Digite EXCLUIR para confirmar</span>
                  <input value={confirmaTexto} onChange={(e) => setConfirmaTexto(e.target.value)} autoComplete="off" spellCheck={false} placeholder="EXCLUIR"
                    className="w-full h-12 bg-surface-container border border-transparent rounded-2xl px-4 text-on-surface outline-none focus:border-error transition-colors" />
                </label>
                <div className="grid grid-cols-2 gap-2 mt-4">
                  <button onClick={fecharExclusao} disabled={excluindo} className="h-12 rounded-2xl bg-surface-container font-semibold disabled:opacity-60">Cancelar</button>
                  <button onClick={confirmarExclusao} disabled={excluindo || confirmaTexto.trim().toUpperCase() !== 'EXCLUIR'}
                    className="h-12 rounded-2xl bg-error text-white font-semibold flex items-center justify-center gap-2 disabled:opacity-40 active:scale-[0.98] transition">
                    <Icon name="delete_forever" style={{ fontSize: 20 }} /> {excluindo ? 'Excluindo…' : 'Excluir'}
                  </button>
                </div>
              </>
            )}
          </Sheet>
        )}
      </AnimatePresence>
    </main>
  );
};

export default Admin;
