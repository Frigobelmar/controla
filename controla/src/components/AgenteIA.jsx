import React, { useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import Icon from './Icon';
import { supabase } from '../lib/supabase';

const SUGESTOES = [
  '💸 Quanto gastei este mês?',
  '⏰ Quais contas vencem esta semana?',
  '🛒 Lance uma despesa de R$ 50 no mercado, hoje',
  '💳 Resuma as faturas dos meus cartões',
];

const BOAS_VINDAS = {
  id: 'boas-vindas',
  role: 'assistant',
  content:
    'Olá! 👋 Sou o **Agente IA** do Controla+.\n\nPosso consultar e alterar tudo da sua conta:\n- 💰 Lançamentos e categorias\n- 🏦 Contas, cartões e faturas\n- 📅 Agenda e tarefas\n\nÉ só pedir em linguagem natural. Antes de excluir qualquer coisa, eu confirmo com você ✅',
  timestamp: new Date(),
};

// Formatação leve (sem dependências): **negrito**, listas "- item" e "1. item".
const inline = (texto) =>
  texto.split(/(\*\*[^*]+\*\*)/g).map((parte, i) =>
    /^\*\*[^*]+\*\*$/.test(parte)
      ? <strong key={i} className="font-semibold">{parte.slice(2, -2)}</strong>
      : <React.Fragment key={i}>{parte}</React.Fragment>
  );

const TextoFormatado = ({ texto }) => (
  <div className="text-sm leading-relaxed break-words space-y-1">
    {String(texto ?? '').split('\n').map((linha, i) => {
      if (!linha.trim()) return <div key={i} className="h-1.5" />;
      const num = linha.match(/^\s*(\d+)[.)]\s+(.*)$/);
      if (num) {
        return (
          <div key={i} className="flex gap-2">
            <span className="text-on-surface-variant tabular-nums shrink-0">{num[1]}.</span>
            <span className="min-w-0">{inline(num[2])}</span>
          </div>
        );
      }
      const item = linha.match(/^\s*[-*•]\s+(.*)$/);
      if (item) {
        return (
          <div key={i} className="flex gap-2">
            <span className="text-on-surface-variant shrink-0">•</span>
            <span className="min-w-0">{inline(item[1])}</span>
          </div>
        );
      }
      return <p key={i}>{inline(linha)}</p>;
    })}
  </div>
);

const AgenteIA = ({ onClose, onDataChanged }) => {
  const [messages, setMessages] = useState([BOAS_VINDAS]);
  const [inputValue, setInputValue] = useState('');
  const [loading, setLoading] = useState(false);
  const chatEndRef = useRef(null);
  const idRef = useRef(0);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const enviar = async (texto) => {
    const content = texto.trim();
    if (!content || loading) return;

    const userMsg = { id: `u${++idRef.current}`, role: 'user', content, timestamp: new Date() };
    const proximas = [...messages, userMsg];
    setMessages(proximas);
    setInputValue('');
    setLoading(true);

    try {
      const { data: { session } } = await supabase.auth.getSession();
      // só o texto da conversa vai ao servidor (sem mensagens de erro)
      const historico = proximas
        .filter((m) => !m.erro)
        .map((m) => ({ role: m.role, content: m.content }));

      const resp = await fetch('/api/agente', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
        body: JSON.stringify({ messages: historico }),
      });
      const data = await resp.json().catch(() => ({}));

      if (!resp.ok) {
        const msg = data.mensagem || data.error || '⚠️ Não foi possível falar com o agente agora.';
        setMessages((prev) => [...prev, { id: `a${++idRef.current}`, role: 'assistant', content: msg, erro: true, acoes: data.acoes, timestamp: new Date() }]);
      } else {
        setMessages((prev) => [...prev, { id: `a${++idRef.current}`, role: 'assistant', content: data.reply, acoes: data.acoes, timestamp: new Date() }]);
      }
      if (data.alterou) onDataChanged?.(); // recarrega a tela atrás do chat com os dados novos
    } catch {
      setMessages((prev) => [...prev, { id: `a${++idRef.current}`, role: 'assistant', content: '📡 Sem conexão com o servidor. Verifique sua internet e tente de novo.', erro: true, timestamp: new Date() }]);
    } finally {
      setLoading(false);
    }
  };

  const handleSend = (e) => {
    e.preventDefault();
    enviar(inputValue);
  };

  const soBoasVindas = messages.length === 1;

  return (
    <>
      {/* Backdrop */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[60]"
      />

      {/* Drawer */}
      <motion.div
        initial={{ x: '100%' }}
        animate={{ x: 0 }}
        exit={{ x: '100%' }}
        transition={{ type: 'spring', damping: 25, stiffness: 200 }}
        className="fixed top-0 right-0 h-full w-full md:w-[420px] bg-surface border-l border-outline-variant/20 z-[70] shadow-2xl flex flex-col"
        role="dialog"
        aria-label="Agente IA"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-outline-variant/10 flex items-center justify-between bg-surface-container-low">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary-fixed flex items-center justify-center">
              <Icon name="smart_toy" className="text-on-primary text-xl" style={{ fontVariationSettings: "'FILL' 1" }} />
            </div>
            <div>
              <h3 className="font-headline font-bold text-on-surface text-lg leading-tight">Agente IA</h3>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="w-1.5 h-1.5 rounded-full bg-success" />
                <span className="text-[11px] text-on-surface-variant">Conectado à sua conta</span>
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Fechar"
            className="w-10 h-10 rounded-full hover:bg-surface-container-highest text-on-surface-variant hover:text-on-surface transition-colors flex items-center justify-center"
          >
            <Icon name="close" />
          </button>
        </div>

        {/* Mensagens */}
        <div className="flex-1 overflow-y-auto px-4 py-5 space-y-4" aria-live="polite">
          {messages.map((msg) => (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              key={msg.id}
              className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div className={`max-w-[88%] ${msg.role === 'user' ? '' : 'space-y-2'}`}>
                <div className={`rounded-2xl px-4 py-3 ${
                  msg.role === 'user'
                    ? 'bg-primary-fixed text-on-primary rounded-tr-md'
                    : msg.erro
                      ? 'bg-error/10 text-error rounded-tl-md border border-error/20'
                      : 'bg-surface-container-high text-on-surface rounded-tl-md border border-outline-variant/10'
                }`}>
                  {msg.role === 'user'
                    ? <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">{msg.content}</p>
                    : <TextoFormatado texto={msg.content} />}
                </div>

                {/* Ações executadas no banco de dados */}
                {msg.acoes?.length > 0 && (
                  <ul className="space-y-1">
                    {msg.acoes.map((a, i) => (
                      <li key={i} className={`flex items-start gap-1.5 text-xs px-2.5 py-1.5 rounded-lg ${a.ok ? 'bg-success/10 text-success' : 'bg-error/10 text-error'}`}>
                        <Icon name={a.ok ? 'check_circle' : 'error'} style={{ fontSize: 15 }} />
                        <span>{a.resumo}</span>
                      </li>
                    ))}
                  </ul>
                )}

                <p className="text-[10px] opacity-50 px-1">
                  {msg.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </p>
              </div>
            </motion.div>
          ))}

          {soBoasVindas && (
            <div className="flex flex-wrap gap-2 pt-1">
              {SUGESTOES.map((s) => (
                <button
                  key={s}
                  onClick={() => enviar(s)}
                  className="text-left text-xs px-3 py-2 rounded-full border border-primary-fixed/30 text-primary-fixed hover:bg-primary-fixed/10 active:scale-95 transition"
                >
                  {s}
                </button>
              ))}
            </div>
          )}

          {loading && (
            <div className="flex justify-start" role="status" aria-label="O agente está respondendo">
              <div className="rounded-2xl rounded-tl-md bg-surface-container-high px-4 py-3.5 flex gap-1.5">
                {[0, 1, 2].map((i) => (
                  <motion.span
                    key={i}
                    className="w-2 h-2 rounded-full bg-on-surface-variant/60"
                    animate={{ opacity: [0.3, 1, 0.3], y: [0, -3, 0] }}
                    transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.15 }}
                  />
                ))}
              </div>
            </div>
          )}
          <div ref={chatEndRef} />
        </div>

        {/* Campo de mensagem */}
        <div className="px-4 pt-3 border-t border-outline-variant/10 bg-surface-container-low" style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}>
          <form onSubmit={handleSend} className="relative">
            <input
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              disabled={loading}
              maxLength={1000}
              placeholder="Peça algo: consultar, lançar, alterar, excluir…"
              className="w-full bg-surface-container-highest border border-outline-variant/20 rounded-xl py-4 pl-4 pr-14 text-sm text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:border-primary-fixed/50 transition-all disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={!inputValue.trim() || loading}
              aria-label="Enviar"
              className="absolute right-2 top-2 bottom-2 w-10 flex items-center justify-center rounded-lg bg-primary-fixed text-on-primary disabled:bg-surface-container-highest disabled:text-on-surface-variant transition-all hover:brightness-110 active:scale-95"
            >
              <Icon name="send" className="text-lg" />
            </button>
          </form>
          <p className="text-[11px] text-on-surface-variant text-center mt-3 leading-snug">
            O agente acessa só os dados da sua conta. As mensagens e os dados consultados são processados por um serviço de IA.
          </p>
        </div>
      </motion.div>
    </>
  );
};

export default AgenteIA;
