import { useState, useEffect } from 'react';
import Icon from './components/Icon';
import Admin from './pages/Admin';
import { useAuth } from './contexts/AuthContext';
import { statusAdmin } from './lib/admin';

/**
 * Página de administração do Controla+ — acessada em /admin, separada do app e da tela de login dele.
 * Tem login próprio; quem não for administrador (checado no banco) não vê nada.
 */
const AdminApp = () => {
  const { session, user, signIn, signOut } = useAuth();
  const [isDarkMode, setIsDarkMode] = useState(() => (localStorage.getItem('theme') ?? 'dark') === 'dark');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [erro, setErro] = useState('');
  const [entrando, setEntrando] = useState(false);
  const [papel, setPapel] = useState({ de: null, valor: null }); // resultado da checagem, por usuário

  useEffect(() => { document.title = 'Controla+ Admin'; }, []);
  useEffect(() => {
    document.documentElement.classList.toggle('light-mode', !isDarkMode);
    localStorage.setItem('theme', isDarkMode ? 'dark' : 'light');
  }, [isDarkMode]);

  const userId = user?.id;
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    statusAdmin().then((valor) => { if (!cancelled) setPapel({ de: userId, valor }); });
    return () => { cancelled = true; };
  }, [userId]);
  const verificando = !!userId && papel.de !== userId;
  const valorPapel = papel.de === userId ? papel.valor : null;

  const entrar = async (e) => {
    e.preventDefault();
    setEntrando(true);
    setErro('');
    const { error } = await signIn({ email: email.trim(), password: senha });
    if (error) setErro('E-mail ou senha incorretos.');
    setEntrando(false);
  };

  const campo = 'w-full h-12 bg-surface-container border border-transparent rounded-2xl px-4 text-on-surface outline-none focus:border-primary-fixed transition-colors';

  let conteudo;
  if (!session) {
    conteudo = (
      <div className="min-h-[calc(100dvh-4rem)] flex items-center justify-center px-5">
        <form onSubmit={entrar} className="w-full max-w-sm bg-surface-container-low rounded-3xl p-7 shadow-xl space-y-4">
          <div className="text-center mb-2">
            <span className="inline-flex w-14 h-14 rounded-2xl bg-primary-fixed text-on-primary items-center justify-center mb-3">
              <Icon name="admin_panel_settings" style={{ fontSize: 30 }} />
            </span>
            <h1 className="font-headline font-bold text-xl">Administração</h1>
            <p className="text-sm text-on-surface-variant mt-1">Acesso restrito à equipe do Controla+</p>
          </div>
          <label className="block">
            <span className="block text-xs font-medium text-on-surface-variant mb-1.5 ml-1">E-mail</span>
            <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} className={campo} />
          </label>
          <label className="block">
            <span className="block text-xs font-medium text-on-surface-variant mb-1.5 ml-1">Senha</span>
            <div className="relative">
              <input type={mostrarSenha ? 'text' : 'password'} autoComplete="current-password" required value={senha} onChange={(e) => setSenha(e.target.value)} className={`${campo} pr-12`} />
              <button type="button" onClick={() => setMostrarSenha((v) => !v)}
                aria-label={mostrarSenha ? 'Ocultar senha' : 'Mostrar senha'} aria-pressed={mostrarSenha}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full flex items-center justify-center text-on-surface-variant hover:text-on-surface active:scale-90 transition">
                <Icon name={mostrarSenha ? 'visibility_off' : 'visibility'} style={{ fontSize: 22 }} />
              </button>
            </div>
          </label>
          {erro && <p role="alert" className="text-sm text-error px-1">{erro}</p>}
          <button type="submit" disabled={entrando} className="w-full h-12 rounded-2xl bg-primary-fixed text-on-primary font-bold active:scale-[0.98] transition disabled:opacity-60">
            {entrando ? 'Entrando…' : 'Entrar'}
          </button>
        </form>
      </div>
    );
  } else if (verificando) {
    conteudo = (
      <div className="py-32 flex justify-center">
        <div className="w-8 h-8 border-2 border-primary-fixed/30 border-t-primary-fixed rounded-full animate-spin" />
      </div>
    );
  } else if (valorPapel === 'ADMIN') {
    conteudo = <Admin />;
  } else if (valorPapel === 'SETUP') {
    conteudo = (
      <div className="max-w-xl mx-auto px-5 pt-16 text-center">
        <Icon name="build_circle" className="text-primary-fixed mb-2" style={{ fontSize: 48 }} />
        <h1 className="font-headline font-bold text-xl">Falta ativar a administração no banco</h1>
        <p className="text-sm text-on-surface-variant mt-2">
          Rode o arquivo <code className="px-1.5 py-0.5 rounded bg-surface-container text-on-surface">admin_schema.sql</code> no SQL Editor do Supabase
          e, no final dele, o comando que torna a sua conta administradora. Depois recarregue esta página.
        </p>
      </div>
    );
  } else {
    conteudo = (
      <div className="max-w-xl mx-auto px-5 pt-16 text-center">
        <Icon name="lock" className="text-error mb-2" style={{ fontSize: 48 }} />
        <h1 className="font-headline font-bold text-xl">Acesso restrito</h1>
        <p className="text-sm text-on-surface-variant mt-2">Esta conta não é administradora do Controla+.</p>
        <button onClick={() => signOut()} className="mt-5 h-11 px-5 rounded-full bg-surface-container text-sm font-semibold active:scale-95 transition">Sair e usar outra conta</button>
      </div>
    );
  }

  return (
    <div className="font-body text-on-surface antialiased bg-background min-h-dvh">
      <header className="h-16 border-b border-outline-variant/20 bg-surface-container-low/80 backdrop-blur">
        <div className="h-full max-w-6xl mx-auto px-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-primary-fixed text-on-primary flex items-center justify-center shrink-0">
              <Icon name="admin_panel_settings" style={{ fontSize: 22 }} />
            </span>
            <div className="leading-tight min-w-0">
              <p className="font-headline font-bold">Controla+ <span className="text-primary-fixed">Admin</span></p>
              {session && <p className="text-[11px] text-on-surface-variant truncate">{user?.email}</p>}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <a href="/" className="hidden sm:flex h-10 px-4 rounded-full bg-surface-container text-sm font-medium items-center gap-1.5 hover:bg-surface-container-high transition">
              <Icon name="open_in_new" style={{ fontSize: 18 }} /> Abrir o app
            </a>
            <button onClick={() => setIsDarkMode((d) => !d)} aria-label="Alternar tema" className="w-10 h-10 rounded-full bg-surface-container flex items-center justify-center active:scale-90 transition">
              <Icon name={isDarkMode ? 'dark_mode' : 'light_mode'} style={{ fontSize: 20 }} />
            </button>
            {session && (
              <button onClick={() => signOut()} aria-label="Sair" title="Sair" className="w-10 h-10 rounded-full bg-surface-container text-error flex items-center justify-center active:scale-90 transition">
                <Icon name="logout" style={{ fontSize: 20 }} />
              </button>
            )}
          </div>
        </div>
      </header>
      {conteudo}
    </div>
  );
};

export default AdminApp;
