import React, { useState, useEffect } from 'react';
import { AnimatePresence } from 'framer-motion';
import Header from './components/Header';
import BottomNav from './components/BottomNav';
import Painel from './pages/Painel';
import Financeiro from './pages/Financeiro';
import Agenda from './pages/Agenda';
import Cartoes from './pages/Cartoes';
import Ajustes from './pages/Ajustes';
import Lancamento from './pages/Lancamento';
import AgenteIA from './components/AgenteIA';
import NovoEvento from './components/NovoEvento';
import NovaTarefa from './components/NovaTarefa';
import Login from './pages/Login';
import { useAuth } from './contexts/AuthContext';
import { registrarAcesso } from './lib/admin';

const App = () => {
  const [activeTab, setActiveTab] = useState('painel');
  const [transactionModal, setTransactionModal] = useState(null); // 'expense', 'income', or null
  const [isAIModalOpen, setIsAIModalOpen] = useState(false);
  const [isEventModalOpen, setIsEventModalOpen] = useState(false);
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [dataVersion, setDataVersion] = useState(0); // sobe quando o Agente IA altera dados: recarrega a tela atual
  const [isDarkMode, setIsDarkMode] = useState(() => {
    const saved = localStorage.getItem('theme');
    return saved ? saved === 'dark' : true;
  });

  useEffect(() => {
    localStorage.setItem('theme', isDarkMode ? 'dark' : 'light');
    if (isDarkMode) {
      document.documentElement.classList.remove('light-mode');
    } else {
      document.documentElement.classList.add('light-mode');
    }
  }, [isDarkMode]);

  const { session, signOut } = useAuth();
  const userId = session?.user?.id;

  // Ao abrir o app: registra o acesso (alimenta a página /admin) e encerra a sessão de quem foi bloqueado.
  useEffect(() => {
    if (!userId) return;
    const chave = 'controla:ultimo-acesso';
    if (Date.now() - Number(sessionStorage.getItem(chave) || 0) < 30 * 60 * 1000) return;
    sessionStorage.setItem(chave, String(Date.now()));
    let cancelled = false;
    registrarAcesso().then((status) => {
      if (!cancelled && status === 'BLOQUEADO') {
        alert('Seu acesso ao Controla+ está bloqueado. Entre em contato com o suporte.');
        signOut();
      }
    });
    return () => { cancelled = true; };
  }, [userId, signOut]);

  // A rolagem agora é do #root (o documento é fixo): volta ao topo ao trocar de aba.
  useEffect(() => {
    document.getElementById('root')?.scrollTo({ top: 0 });
  }, [activeTab]);

  const toggleTheme = () => setIsDarkMode(!isDarkMode);

  if (!session) {
    return <Login />;
  }

  const renderPage = () => {
    switch (activeTab) {
      case 'painel':     return <Painel setTab={setActiveTab} openTransaction={setTransactionModal} openAI={() => setIsAIModalOpen(true)} openTask={() => setIsTaskModalOpen(true)} />;
      case 'financeiro': return <Financeiro setTab={setActiveTab} openTransaction={setTransactionModal} />;
      case 'cartoes':    return <Cartoes />;
      case 'agenda':     return <Agenda openEvent={() => setIsEventModalOpen(true)} />;
      case 'ajustes':    return <Ajustes />;
      default:           return <Painel setTab={setActiveTab} openTransaction={setTransactionModal} openAI={() => setIsAIModalOpen(true)} openTask={() => setIsTaskModalOpen(true)} />;
    }
  };

  return (
    <div className={`font-body text-on-surface antialiased bg-background min-h-dvh relative overflow-x-hidden ${isDarkMode ? '' : 'light-mode'}`}>
      <Header isDarkMode={isDarkMode} toggleTheme={toggleTheme} onLogoClick={() => setActiveTab('painel')} />
      <React.Fragment key={dataVersion}>{renderPage()}</React.Fragment>
      <BottomNav active={activeTab} onChange={setActiveTab} />

      {/* Transaction Overlay Modal */}
      <AnimatePresence>
        {transactionModal && (
          <Lancamento 
            initialData={typeof transactionModal === 'object' ? transactionModal : null}
            type={typeof transactionModal === 'object' 
              ? (transactionModal.tipo === 'RECEBER' ? 'income' : 'expense') 
              : transactionModal} 
            onBack={() => setTransactionModal(null)} 
          />
        )}
      </AnimatePresence>

      {/* AI Agent Floating Drawer */}
      <AnimatePresence>
        {isAIModalOpen && (
          <AgenteIA onClose={() => setIsAIModalOpen(false)} onDataChanged={() => setDataVersion((v) => v + 1)} />
        )}
      </AnimatePresence>

      {/* Event Modal */}
      <AnimatePresence>
        {isEventModalOpen && (
          <NovoEvento onBack={() => setIsEventModalOpen(false)} />
        )}
      </AnimatePresence>

      {/* Task Modal */}
      <AnimatePresence>
        {isTaskModalOpen && (
          <NovaTarefa onBack={() => setIsTaskModalOpen(false)} />
        )}
      </AnimatePresence>
    </div>
  );
};

export default App;
