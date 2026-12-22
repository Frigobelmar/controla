import React from 'react';
import Icon from './Icon';

const tabs = [
  { id: 'painel',     label: 'Painel',     icon: 'home'           },
  { id: 'financeiro', label: 'Financeiro', icon: 'swap_horiz'     },
  { id: 'cartoes',    label: 'Cartões',    icon: 'credit_card'    },
  { id: 'agenda',     label: 'Agenda',     icon: 'calendar_today' },
  { id: 'ajustes',    label: 'Ajustes',    icon: 'person'         },
];

// Barra de abas plana: ícone de contorno + rótulo curto; a aba ativa ganha cor da marca
// e um traço no topo (como na tab bar do modelo).
const BottomNav = ({ active, onChange }) => (
  <nav
    className="fixed bottom-0 inset-x-0 z-50 glass-panel border-x-0 border-b-0"
    style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
  >
    <div className="w-full flex justify-around items-stretch max-w-2xl mx-auto">
      {tabs.map(({ id, label, icon }) => {
        const isActive = active === id;
        return (
          <button
            key={id}
            onClick={() => onChange(id)}
            aria-current={isActive ? 'page' : undefined}
            className={`relative flex-1 flex flex-col items-center justify-center gap-1 pt-3 pb-4 transition-colors active:opacity-70 ${
              isActive ? 'text-primary-fixed' : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            {isActive && (
              <span className="absolute top-0 h-[3px] w-9 rounded-b-full bg-primary-fixed" />
            )}
            <Icon name={icon} style={{ fontSize: 24 }} />
            <span className="text-[11px] font-medium leading-none">{label}</span>
          </button>
        );
      })}
    </div>
  </nav>
);

export default BottomNav;
