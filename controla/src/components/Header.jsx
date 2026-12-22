import React from 'react';
import Icon from './Icon';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuth } from '../contexts/AuthContext';

const Header = ({ isDarkMode, toggleTheme, onLogoClick }) => {
  const { signOut, user } = useAuth();

  const fullName = user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Usuário';
  const firstName = fullName.trim().split(/\s+/)[0];
  const initial = firstName.charAt(0).toUpperCase();

  const iconBtn =
    'w-10 h-10 rounded-full bg-surface-container flex items-center justify-center active:scale-90 duration-200';

  return (
    <header className="fixed top-0 inset-x-0 z-50 glass-panel border-x-0 border-t-0">
      <div className="flex items-center justify-between px-5 h-16 w-full max-w-7xl mx-auto">

        {/* Avatar + saudação */}
        <button
          onClick={onLogoClick}
          className="flex items-center gap-3 text-left active:opacity-70 transition-opacity"
        >
          <span className="w-10 h-10 rounded-full bg-primary-fixed text-on-primary flex items-center justify-center font-bold text-base shrink-0">
            {initial}
          </span>
          <span className="flex flex-col leading-tight min-w-0">
            <span className="font-semibold text-on-surface text-[15px] truncate max-w-[9rem] sm:max-w-xs">
              Olá, {firstName}
            </span>
            <span className="text-[11px] text-on-surface-variant flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-success" />
              Controla+
            </span>
          </span>
        </button>

        {/* Ações */}
        <div className="flex items-center gap-2">
          <button onClick={toggleTheme} className={`${iconBtn} relative overflow-hidden`} aria-label="Alternar tema">
            <AnimatePresence mode="wait">
              {isDarkMode ? (
                <motion.div
                  key="moon"
                  initial={{ y: 16, opacity: 0, rotate: 45 }}
                  animate={{ y: 0, opacity: 1, rotate: 0 }}
                  exit={{ y: -16, opacity: 0, rotate: -45 }}
                  transition={{ duration: 0.2 }}
                  className="flex items-center justify-center"
                >
                  <Icon name="dark_mode" className="text-on-surface" style={{ fontSize: 20 }} />
                </motion.div>
              ) : (
                <motion.div
                  key="sun"
                  initial={{ y: 16, opacity: 0, rotate: 45 }}
                  animate={{ y: 0, opacity: 1, rotate: 0 }}
                  exit={{ y: -16, opacity: 0, rotate: -45 }}
                  transition={{ duration: 0.2 }}
                  className="flex items-center justify-center"
                >
                  <Icon name="light_mode" className="text-amber-500" style={{ fontSize: 20 }} />
                </motion.div>
              )}
            </AnimatePresence>
          </button>

          <button
            onClick={() => signOut()}
            title="Sair"
            aria-label="Sair"
            className={`${iconBtn} hover:bg-error/15`}
          >
            <Icon name="logout" className="text-error" style={{ fontSize: 20 }} />
          </button>
        </div>

      </div>
    </header>
  );
};

export default Header;
