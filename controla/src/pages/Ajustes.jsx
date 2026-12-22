import React, { useState, useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import Icon from '../components/Icon';
import GerenciarContas, { BancoBadge, BANCOS } from '../components/GerenciarContas';
import ExtratoConta from '../components/ExtratoConta';
import ImportarPlanilha from '../components/ImportarPlanilha';
import { useAuth } from '../contexts/AuthContext';
import {
  getUserPreferences, updateUserPreferences, getContaSaldos,
  getWhatsappConnection, connectWhatsapp, disconnectWhatsapp, setWhatsappNotificar,
} from '../lib/database';

const Toggle = ({ enabled, onChange }) => (
  <button
    onClick={() => onChange(!enabled)}
    className={`relative w-10 h-5 rounded-full transition-colors duration-200 ${
      enabled ? 'bg-primary-fixed' : 'bg-surface-container-highest'
    }`}
  >
    <span
      className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform duration-200 ${
        enabled ? 'translate-x-5' : 'translate-x-0.5'
      }`}
    />
  </button>
);

const SettingRow = ({ icon, label, description, action }) => (
  <div className="flex items-center justify-between py-4 border-b border-outline-variant/10 last:border-0">
    <div className="flex items-center gap-3">
      <div className="w-8 h-8 rounded-lg bg-surface-container-highest flex items-center justify-center">
        <Icon name={icon} className="text-on-surface-variant text-[18px]" />
      </div>
      <div>
        <p className="font-body font-semibold text-on-surface text-sm">{label}</p>
        {description && <p className="text-on-surface-variant text-xs">{description}</p>}
      </div>
    </div>
    {action}
  </div>
);

const Ajustes = () => {
  const { user, signOut } = useAuth();
  const [loading, setLoading] = useState(true);
  const [prefs, setPrefs] = useState({
    notifVencimento: true,
    notifIA:         true,
    whatsapp:        true,
    darkMode:        true,
    biometria:       false,
    relatorio:       true,
    whatzapRegistered: '',
  });
  const [contaSaldos, setContaSaldos] = useState([]);
  const [loadingContas, setLoadingContas] = useState(false);
  const [isContasOpen, setIsContasOpen] = useState(false);
  const [extratoConta, setExtratoConta] = useState(null);

  const importRef = useRef(null);

  const [whatsappConn, setWhatsappConn] = useState(null);
  const [loadingWhatsapp, setLoadingWhatsapp] = useState(true);
  const [showConnectModal, setShowConnectModal] = useState(false);
  const [connectPhone, setConnectPhone] = useState('');
  const [connectLoading, setConnectLoading] = useState(false);
  const [connectError, setConnectError] = useState('');
  const [disconnectLoading, setDisconnectLoading] = useState(false);

  useEffect(() => {
    if (user) {
      loadPreferences();
      loadContas();
      loadWhatsappConnection();
    }
  }, [user]);

  const loadPreferences = async () => {
    try {
      const data = await getUserPreferences(user.id);
      if (data) {
        setPrefs({
          notifVencimento: data.notif_vencimento,
          notifIA:         data.notif_ia,
          whatsapp:        data.whatsapp,
          darkMode:        data.dark_mode,
          biometria:       data.biometria,
          relatorio:       data.relatorio_semanal,
          whatzapRegistered: data.phone || data.whatzap || '',
        });
      }
    } catch (error) {
      console.error('Erro ao carregar preferências:', error);
    } finally {
      setLoading(false);
    }
  };

  const loadContas = async () => {
    setLoadingContas(true);
    try {
      const data = await getContaSaldos(user.id);
      setContaSaldos(data);
    } catch (e) {
      console.error('Erro ao carregar contas:', e);
    } finally {
      setLoadingContas(false);
    }
  };

  const toggle = async (key) => {
    const newPrefs = { ...prefs, [key]: !prefs[key] };
    setPrefs(newPrefs);
    try {
      await updateUserPreferences(user.id, newPrefs);
    } catch (error) {
      console.error('Erro ao salvar preferência:', error);
      setPrefs(prefs);
    }
  };

  const formatCurrency = (v) =>
    Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

  const formatWhatsApp = (value) => {
    if (!value) return '';
    const numbers = value.replace(/\D/g, '');
    if (numbers.length >= 12) { // Ex: 5511999999999
      return `+${numbers.slice(0, 2)} (${numbers.slice(2, 4)}) ${numbers.slice(4, 9)}-${numbers.slice(9)}`;
    }
    return value;
  };

  const loadWhatsappConnection = async () => {
    setLoadingWhatsapp(true);
    try {
      const data = await getWhatsappConnection(user.id);
      setWhatsappConn(data);
    } catch (e) {
      console.error('Erro ao carregar WhatsApp:', e);
    } finally {
      setLoadingWhatsapp(false);
    }
  };

  const formatPhoneInput = (value) => {
    const nums = value.replace(/\D/g, '').slice(0, 11);
    if (nums.length <= 2) return nums.length ? `(${nums}` : '';
    if (nums.length <= 7) return `(${nums.slice(0, 2)}) ${nums.slice(2)}`;
    return `(${nums.slice(0, 2)}) ${nums.slice(2, 7)}-${nums.slice(7)}`;
  };

  const handleConnect = async () => {
    const nums = connectPhone.replace(/\D/g, '');
    if (nums.length < 10 || nums.length > 11) {
      setConnectError('Informe um número válido com DDD (ex: 11999999999)');
      return;
    }
    setConnectError('');
    setConnectLoading(true);
    try {
      const phone = `55${nums}`;
      const nome = user.user_metadata?.name || user.email?.split('@')[0] || 'Usuário';
      const data = await connectWhatsapp(user.id, phone, nome);
      setWhatsappConn(data);
      setShowConnectModal(false);
      setConnectPhone('');
    } catch (e) {
      setConnectError(e.message || 'Erro ao conectar. Tente novamente.');
    } finally {
      setConnectLoading(false);
    }
  };

  const handleToggleAvisos = async () => {
    const novo = whatsappConn?.notificar === false; // estava desligado → liga
    setWhatsappConn((c) => ({ ...c, notificar: novo }));
    try {
      await setWhatsappNotificar(user.id, novo);
    } catch (e) {
      console.error('Erro ao alterar avisos do WhatsApp:', e);
      setWhatsappConn((c) => ({ ...c, notificar: !novo }));
    }
  };

  const handleDisconnect = async () => {
    setDisconnectLoading(true);
    try {
      await disconnectWhatsapp(user.id);
      setWhatsappConn(null);
    } catch (e) {
      console.error('Erro ao desconectar:', e);
    } finally {
      setDisconnectLoading(false);
    }
  };

  const saldoTotal = contaSaldos.reduce((s, c) => s + (c.saldo || 0), 0);

  if (loading) {
    return (
      <main className="pt-24 pb-32 px-6 max-w-7xl mx-auto flex items-center justify-center min-h-[50vh]">
        <div className="w-8 h-8 border-3 border-primary-fixed/30 border-t-primary-fixed rounded-full animate-spin" />
      </main>
    );
  }

  return (
    <>
      <main className="pt-24 pb-32 px-6 max-w-7xl mx-auto">

        {/* ── Header ── */}
        <div className="mb-10">
          <p className="font-label text-[10px] uppercase tracking-[0.2em] text-on-surface-variant mb-1">
            Configurações
          </p>
          <h2 className="font-headline font-extrabold text-3xl text-on-surface tracking-[-0.04em]">
            Ajustes
          </h2>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">

          {/* ── Coluna esquerda ── */}
          <div className="lg:col-span-5 space-y-4">

            {/* Perfil */}
            <div className="p-6 rounded-xl bg-surface-container-low">
              <div className="flex items-center gap-4 mb-5">
                <div className="w-14 h-14 rounded-full bg-surface-container-highest flex items-center justify-center border-2 border-primary-fixed/20">
                  <Icon name="person" className="text-on-surface-variant" style={{ fontSize: 28 }} />
                </div>
                <div>
                  <p className="font-headline font-bold text-on-surface text-lg">Usuário</p>
                  <p className="text-on-surface-variant text-sm">Administrador</p>
                </div>
                <button className="ml-auto p-2 rounded-lg bg-surface-container-highest text-on-surface-variant hover:text-on-surface transition-colors">
                  <Icon name="edit" className="text-[18px]" />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-3 text-center">
                {[
                  { label: 'Transações', value: '128' },
                  { label: 'Este mês',   value: 'R$ 12k' },
                  { label: 'Agentes IA', value: '3' },
                ].map(({ label, value }) => (
                  <div key={label} className="p-3 rounded-lg bg-surface-container">
                    <p className="font-headline font-bold text-on-surface text-lg">{value}</p>
                    <p className="font-label text-[9px] uppercase tracking-widest text-on-surface-variant">{label}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* ── CONTAS BANCÁRIAS ── */}
            <div className="p-6 rounded-xl bg-surface-container-low">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <Icon name="account_balance" className="text-primary-fixed text-[20px]" />
                  <h3 className="font-headline font-bold text-on-surface">Contas Bancárias</h3>
                </div>
                <button
                  onClick={() => setIsContasOpen(true)}
                  className="flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-widest text-primary-fixed hover:opacity-80 transition-opacity"
                >
                  <Icon name="settings" className="text-sm" />
                  Gerenciar
                </button>
              </div>

              {/* Saldo consolidado */}
              <div className="mb-4 p-4 rounded-xl bg-primary-fixed/5 border border-primary-fixed/10">
                <p className="font-label text-[9px] uppercase tracking-widest text-on-surface-variant mb-1">Patrimônio Consolidado</p>
                <p className={`font-headline font-extrabold text-2xl tracking-tight ${saldoTotal >= 0 ? 'text-success' : 'text-error'}`}>
                  {loadingContas ? '...' : formatCurrency(saldoTotal)}
                </p>
              </div>

              {loadingContas ? (
                <div className="py-4 flex justify-center">
                  <div className="w-5 h-5 border-2 border-primary-fixed/30 border-t-primary-fixed rounded-full animate-spin" />
                </div>
              ) : contaSaldos.length === 0 ? (
                <div className="text-center py-4">
                  <p className="text-on-surface-variant text-xs mb-3">Nenhuma conta cadastrada</p>
                  <button
                    onClick={() => setIsContasOpen(true)}
                    className="h-9 px-4 rounded-xl bg-primary-fixed text-on-primary font-bold text-xs flex items-center gap-1.5 mx-auto hover:brightness-110 transition-all"
                  >
                    <Icon name="add" className="text-sm" />
                    Criar Primeira Conta
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  {contaSaldos.map(conta => (
                    <button
                      key={conta.id}
                      onClick={() => setExtratoConta(conta)}
                      title="Ver extrato da conta"
                      className={`w-full flex items-center gap-3 p-3 rounded-xl text-left transition-colors ${
                        conta.padrao ? 'bg-primary-fixed/10 hover:bg-primary-fixed/15' : 'bg-surface-container hover:bg-surface-container-high'
                      }`}
                    >
                      <BancoBadge
                        logoKey={BANCOS.find(b => b.nome === conta.banco_nome || b.codigo === conta.banco_codigo)?.logoKey}
                        cor={conta.banco_cor || '#6B7280'}
                        banco={{ sigla: conta.banco_nome?.slice(0,2).toUpperCase() ?? '??' }}
                        size="sm"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="font-body font-semibold text-on-surface text-xs truncate">{conta.nome}</p>
                          {conta.padrao && (
                            <Icon name="star" className="text-primary-fixed text-[12px] flex-shrink-0" />
                          )}
                        </div>
                        <p className="text-on-surface-variant text-[10px]">{conta.banco_nome || conta.tipo}</p>
                      </div>
                      <p className={`font-headline font-bold text-sm flex-shrink-0 ${conta.saldo >= 0 ? 'text-success' : 'text-error'}`}>
                        {formatCurrency(conta.saldo)}
                      </p>
                      <Icon name="chevron_right" className="text-on-surface-variant text-base flex-shrink-0" />
                    </button>
                  ))}

                  <button
                    onClick={() => setIsContasOpen(true)}
                    className="w-full mt-1 py-2.5 rounded-xl border border-dashed border-outline-variant/20 text-on-surface-variant text-[10px] font-bold uppercase tracking-widest hover:bg-on-surface/5 transition-colors flex items-center justify-center gap-2"
                  >
                    <Icon name="add" className="text-sm" />
                    Adicionar Conta
                  </button>
                </div>
              )}
            </div>

            {/* Integração WhatsApp */}
            <div className="p-6 rounded-xl bg-surface-container-low">
              <div className="flex items-center gap-2 mb-4">
                <Icon name="chat" className="text-primary-fixed text-[20px]" />
                <h3 className="font-headline font-bold text-on-surface">WhatsApp IA</h3>
                {loadingWhatsapp ? (
                  <div className="ml-auto w-4 h-4 border-2 border-primary-fixed/30 border-t-primary-fixed rounded-full animate-spin" />
                ) : whatsappConn ? (
                  <span className="ml-auto flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary-fixed/10 border border-primary-fixed/20">
                    <span className="w-1.5 h-1.5 rounded-full bg-primary-fixed animate-pulse" />
                    <span className="font-label text-[9px] uppercase tracking-widest text-primary-fixed">Conectado</span>
                  </span>
                ) : (
                  <span className="ml-auto flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface-container-highest border border-outline-variant/20">
                    <span className="w-1.5 h-1.5 rounded-full bg-on-surface-variant" />
                    <span className="font-label text-[9px] uppercase tracking-widest text-on-surface-variant">Desconectado</span>
                  </span>
                )}
              </div>

              {whatsappConn ? (
                <>
                  <div className="flex items-center gap-3 p-3 rounded-xl bg-primary-fixed/5 border border-primary-fixed/10 mb-4">
                    <div className="w-9 h-9 rounded-full bg-primary-fixed/10 flex items-center justify-center flex-shrink-0">
                      <Icon name="person" className="text-primary-fixed text-[18px]" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-on-surface text-sm font-semibold">{formatWhatsApp(whatsappConn.phone)}</p>
                      <p className="text-on-surface-variant text-[10px]">Registra lançamentos pelo chat</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 mb-4">
                    <div className="min-w-0 flex-1">
                      <p className="text-on-surface text-xs font-semibold">Avisar cada novo lançamento</p>
                      <p className="text-on-surface-variant text-[10px]">Você recebe uma mensagem e pode responder com a categoria</p>
                    </div>
                    <Toggle enabled={whatsappConn.notificar !== false} onChange={handleToggleAvisos} />
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={handleDisconnect}
                      disabled={disconnectLoading}
                      className="flex-1 py-2.5 rounded-lg bg-error/10 text-error border border-error/20 font-label text-[10px] uppercase tracking-widest hover:bg-error/20 transition-colors disabled:opacity-50"
                    >
                      {disconnectLoading ? '...' : 'Desconectar'}
                    </button>
                    <button
                      onClick={() => { setConnectPhone(''); setConnectError(''); setShowConnectModal(true); }}
                      className="flex-1 py-2.5 rounded-lg bg-primary-fixed text-on-primary font-label text-[10px] uppercase tracking-widest font-bold hover:brightness-110 transition-all"
                    >
                      Alterar Número
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-on-surface-variant text-xs leading-relaxed mb-4">
                    Conecte seu WhatsApp para conversar com o agente, tirar dúvidas sobre suas contas e registrar lançamentos com mensagens como{' '}
                    <span className="text-on-surface font-semibold">"paguei R$50 no mercado"</span>{' '}
                    diretamente pelo chat.
                  </p>
                  <button
                    onClick={() => { setConnectPhone(''); setConnectError(''); setShowConnectModal(true); }}
                    className="w-full py-3 rounded-xl bg-primary-fixed text-on-primary font-headline font-bold text-xs flex items-center justify-center gap-2 hover:brightness-110 transition-all"
                  >
                    <Icon name="link" className="text-sm" />
                    Conectar WhatsApp
                  </button>
                </>
              )}
            </div>

          </div>

          {/* ── Coluna direita ── */}
          <div className="lg:col-span-7 space-y-4">

            {/* Notificações */}
            <div className="p-6 rounded-xl bg-surface-container-low">
              <h3 className="font-headline font-bold text-on-surface mb-1">Notificações</h3>
              <p className="text-on-surface-variant text-xs mb-5">
                Gerencie os alertas do app e do agente IA.
              </p>
              <SettingRow
                icon="notification_important"
                label="Alertas de Vencimento"
                description="Avisa 1 dia antes do vencimento"
                action={<Toggle enabled={prefs.notifVencimento} onChange={() => toggle('notifVencimento')} />}
              />
              <SettingRow
                icon="smart_toy"
                label="Notificações do Agente IA"
                description="Análises e sugestões automáticas"
                action={<Toggle enabled={prefs.notifIA} onChange={() => toggle('notifIA')} />}
              />
              <SettingRow
                icon="chat"
                label="Alertas via WhatsApp"
                description="Receba resumos diários no chat"
                action={<Toggle enabled={prefs.whatsapp} onChange={() => toggle('whatsapp')} />}
              />
              <SettingRow
                icon="summarize"
                label="Relatório Semanal"
                description="Toda segunda-feira às 08:00"
                action={<Toggle enabled={prefs.relatorio} onChange={() => toggle('relatorio')} />}
              />
            </div>

            {/* Dados: Importar Planilha */}
            <div className="p-6 rounded-xl bg-surface-container-low">
              <h3 className="font-headline font-bold text-on-surface mb-1">Importar Dados</h3>
              <p className="text-on-surface-variant text-xs mb-5">
                Traga gastos e receitas de uma planilha Excel para o Controla+.
              </p>
              <SettingRow
                icon="upload_file"
                label="Importar Planilha"
                description="Arquivo .xlsx ou .csv com seus lançamentos"
                action={
                  <button
                    onClick={() => importRef.current?.openFilePicker()}
                    className="h-9 px-4 rounded-xl bg-primary-fixed text-on-primary font-bold text-[10px] uppercase tracking-widest flex items-center gap-1.5 hover:brightness-110 transition-all"
                  >
                    <Icon name="upload_file" className="text-sm" />
                    Importar
                  </button>
                }
              />
              <SettingRow
                icon="file_download"
                label="Baixar Modelo de Planilha"
                description="Modelo pronto com exemplos e instruções"
                action={
                  <button
                    onClick={() => importRef.current?.downloadTemplate()}
                    className="h-9 px-4 rounded-xl bg-surface-container-highest text-on-surface font-bold text-[10px] uppercase tracking-widest flex items-center gap-1.5 hover:bg-surface-container-high transition-all border border-outline-variant/20"
                  >
                    <Icon name="file_download" className="text-sm" />
                    Baixar
                  </button>
                }
              />
            </div>

            {/* Preferências */}
            <div className="p-6 rounded-xl bg-surface-container-low">
              <h3 className="font-headline font-bold text-on-surface mb-1">Preferências</h3>
              <p className="text-on-surface-variant text-xs mb-5">
                Personalização visual e de segurança.
              </p>
              <SettingRow
                icon="dark_mode"
                label="Modo Escuro"
                description="Interface escura (recomendado)"
                action={<Toggle enabled={prefs.darkMode} onChange={() => toggle('darkMode')} />}
              />
              <SettingRow
                icon="fingerprint"
                label="Biometria"
                description="Acesso rápido com digital"
                action={<Toggle enabled={prefs.biometria} onChange={() => toggle('biometria')} />}
              />
              <SettingRow
                icon="language"
                label="Idioma"
                description="Português (Brasil)"
                action={<Icon name="chevron_right" className="text-on-surface-variant" />}
              />
            </div>

            {/* Segurança */}
            <div className="p-6 rounded-xl bg-surface-container-low">
              <h3 className="font-headline font-bold text-on-surface mb-1">Segurança</h3>
              <p className="text-on-surface-variant text-xs mb-5">
                Proteção da sua conta e dados.
              </p>
              <SettingRow
                icon="lock"
                label="Alterar Senha"
                description="Atualizada há 3 meses"
                action={<button className="text-primary-fixed text-[10px] font-bold uppercase tracking-widest hover:underline">Alterar</button>}
              />
              <SettingRow
                icon="devices"
                label="Dispositivos Conectados"
                description="2 sessões ativas no momento"
                action={<Icon name="chevron_right" className="text-on-surface-variant" />}
              />
              <SettingRow
                icon="history"
                label="Log de Atividades"
                description="Ver histórico de acessos"
                action={<Icon name="chevron_right" className="text-on-surface-variant" />}
              />
            </div>

            {/* Ações da Conta */}
            <div className="flex flex-col gap-3">
              <button
                onClick={() => signOut()}
                className="w-full py-4 rounded-xl bg-surface-container-high text-error font-headline font-bold flex items-center justify-center gap-2 hover:bg-error/10 transition-colors"
              >
                <Icon name="logout" />
                Sair da Conta
              </button>
              <p className="text-[9px] text-center text-on-surface-variant uppercase tracking-widest">
                Controla+ Financial Institutional Edition
              </p>
            </div>

          </div>
        </div>
      </main>

      {/* Modal de Contas Bancárias */}
      <AnimatePresence>
        {isContasOpen && (
          <GerenciarContas
            onClose={() => setIsContasOpen(false)}
            onContasChange={loadContas}
          />
        )}
      </AnimatePresence>

      {/* Modal Conectar WhatsApp */}
      <AnimatePresence>
        {showConnectModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
            onClick={() => setShowConnectModal(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 24 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 24 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="w-full max-w-sm bg-surface-container rounded-2xl p-6 shadow-2xl"
              onClick={e => e.stopPropagation()}
            >
              {/* Cabeçalho */}
              <div className="flex items-center gap-3 mb-6">
                <div className="w-10 h-10 rounded-xl bg-primary-fixed/10 flex items-center justify-center">
                  <Icon name="chat" className="text-primary-fixed text-[20px]" />
                </div>
                <div>
                  <h3 className="font-headline font-bold text-on-surface">Conectar WhatsApp</h3>
                  <p className="text-on-surface-variant text-xs">Vincule seu número ao Controla+</p>
                </div>
                <button
                  onClick={() => setShowConnectModal(false)}
                  className="ml-auto p-1.5 rounded-lg hover:bg-surface-container-highest text-on-surface-variant transition-colors"
                >
                  <Icon name="close" className="text-[18px]" />
                </button>
              </div>

              {/* Passos */}
              <div className="mb-5 space-y-3">
                {[
                  'Informe seu número com DDD abaixo',
                  'Salve o número do bot nos seus contatos',
                  'Envie "Oi" para ativar e começar a registrar',
                ].map((text, i) => (
                  <div key={i} className="flex items-center gap-3">
                    <span className="w-6 h-6 rounded-full bg-primary-fixed text-on-primary text-[10px] font-bold flex items-center justify-center flex-shrink-0">
                      {i + 1}
                    </span>
                    <p className="text-on-surface-variant text-xs leading-relaxed">{text}</p>
                  </div>
                ))}
              </div>

              {/* Input do telefone */}
              <div className="mb-5">
                <label className="font-label text-[10px] uppercase tracking-widest text-on-surface-variant mb-2 block">
                  Seu número do WhatsApp
                </label>
                <div className={`flex items-center gap-2 p-3 rounded-xl border bg-surface-container-lowest transition-colors ${
                  connectError ? 'border-error' : 'border-outline-variant/20 focus-within:border-primary-fixed'
                }`}>
                  <span className="text-on-surface-variant text-sm select-none">🇧🇷 +55</span>
                  <input
                    type="tel"
                    value={connectPhone}
                    onChange={e => { setConnectError(''); setConnectPhone(formatPhoneInput(e.target.value)); }}
                    onKeyDown={e => e.key === 'Enter' && handleConnect()}
                    placeholder="(11) 99999-9999"
                    maxLength={15}
                    autoFocus
                    className="flex-1 bg-transparent text-on-surface text-sm outline-none placeholder:text-on-surface-variant/40"
                  />
                </div>
                {connectError && (
                  <p className="text-error text-xs mt-1.5 flex items-center gap-1">
                    <Icon name="error_outline" className="text-[14px]" />
                    {connectError}
                  </p>
                )}
              </div>

              {/* Ações */}
              <div className="flex gap-2">
                <button
                  onClick={() => setShowConnectModal(false)}
                  className="flex-1 py-3 rounded-xl border border-outline-variant/20 text-on-surface-variant text-xs font-bold uppercase tracking-widest hover:bg-surface-container-highest transition-colors"
                >
                  Cancelar
                </button>
                <button
                  onClick={handleConnect}
                  disabled={connectLoading}
                  className="flex-1 py-3 rounded-xl bg-primary-fixed text-on-primary text-xs font-bold uppercase tracking-widest hover:brightness-110 transition-all disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  {connectLoading ? (
                    <div className="w-4 h-4 border-2 border-on-primary/30 border-t-on-primary rounded-full animate-spin" />
                  ) : (
                    <>
                      <Icon name="link" className="text-sm" />
                      Conectar
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <ImportarPlanilha ref={importRef} />

      <AnimatePresence>
        {extratoConta && (
          <ExtratoConta
            conta={extratoConta}
            onClose={() => setExtratoConta(null)}
            onUpdated={loadContas}
          />
        )}
      </AnimatePresence>
    </>
  );
};

export default Ajustes;
