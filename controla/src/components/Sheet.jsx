import { useEffect } from 'react';
import { motion } from 'framer-motion';
import Icon from './Icon';

/** Folha modal: sobe da base no celular, centralizada no desktop. Fecha com X, toque fora ou Esc. */
const Sheet = ({ title, subtitle, onClose, children }) => {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <motion.div
      className="fixed inset-0 z-[80] flex items-end md:items-center justify-center"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <button aria-label="Fechar" onClick={onClose} className="absolute inset-0 bg-black/55 cursor-default" />
      <motion.div
        className="relative w-full max-w-xl max-h-[92dvh] overflow-y-auto bg-surface-container-low text-on-surface rounded-t-3xl md:rounded-3xl px-5 pt-5 shadow-2xl"
        style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}
        initial={{ y: 60 }}
        animate={{ y: 0 }}
        exit={{ y: 60 }}
        transition={{ type: 'spring', damping: 30, stiffness: 320 }}
      >
        <div className="flex items-center justify-between mb-4">
          <div className="min-w-0">
            <h2 className="font-headline font-bold text-lg leading-tight">{title}</h2>
            {subtitle && <p className="text-xs text-on-surface-variant mt-0.5">{subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            aria-label="Fechar"
            className="w-10 h-10 rounded-full bg-surface-container flex items-center justify-center active:scale-90 transition shrink-0"
          >
            <Icon name="close" style={{ fontSize: 22 }} />
          </button>
        </div>
        {children}
      </motion.div>
    </motion.div>
  );
};

export const Field = ({ label, children, hint }) => (
  <label className="block">
    <span className="block text-xs font-medium text-on-surface-variant mb-1.5 ml-1">{label}</span>
    {children}
    {hint && <span className="block text-[11px] text-on-surface-variant/80 mt-1 ml-1">{hint}</span>}
  </label>
);

export default Sheet;
