

const Bandeira = ({ id }) => {
  switch (id) {
    case 'MASTERCARD':
      return (
        <svg viewBox="0 0 48 30" width="46" height="29" aria-label="Mastercard" role="img">
          <circle cx="17" cy="15" r="13" fill="#eb001b" />
          <circle cx="31" cy="15" r="13" fill="#f79e1b" fillOpacity="0.95" />
          <path d="M24 4.6a13 13 0 0 1 0 20.8 13 13 0 0 1 0-20.8Z" fill="#ff5f00" />
        </svg>
      );
    case 'VISA':
      return <span className="font-extrabold italic text-[22px] leading-none tracking-tight" aria-label="Visa">VISA</span>;
    case 'ELO':
      return (
        <span className="flex items-center gap-0.5 font-extrabold text-[22px] leading-none lowercase" aria-label="Elo">
          el<span className="w-4 h-4 rounded-full bg-[#ffcb05] inline-block" />
        </span>
      );
    case 'AMEX':
      return <span className="font-extrabold text-[13px] leading-tight tracking-wider border-2 border-white/90 rounded px-1.5 py-0.5" aria-label="American Express">AMEX</span>;
    default:
      return <span className="font-bold text-[15px] leading-none" aria-label="Hipercard">Hipercard</span>;
  }
};

const Chip = () => (
  <svg viewBox="0 0 44 34" width="40" height="31" aria-hidden="true">
    <defs>
      <linearGradient id="chipg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#f6e3a1" />
        <stop offset="1" stopColor="#c9a24a" />
      </linearGradient>
    </defs>
    <rect x="1" y="1" width="42" height="32" rx="7" fill="url(#chipg)" stroke="#a8842f" strokeWidth="1" />
    <path d="M1 12h14M1 22h14M29 12h14M29 22h14M15 1v32M29 1v32M15 17h14" stroke="#a8842f" strokeWidth="1" fill="none" />
  </svg>
);

/**
 * Imagem do cartão de crédito (proporção 85,6 × 54 mm).
 * `cartao`: { nome, banco_nome, bandeira, cor_inicio, cor_fim, final_cartao, titular }
 */
const CartaoVisual = ({ cartao, className = '' }) => {
  const ini = cartao.cor_inicio || '#5b5ff5';
  const fim = cartao.cor_fim || '#2a2d9c';
  return (
    <div
      className={`relative overflow-hidden text-white select-none rounded-[20px] shadow-xl ${className}`}
      style={{
        aspectRatio: '1.586 / 1',
        background: `linear-gradient(135deg, ${ini} 0%, ${fim} 100%)`,
      }}
    >
      {/* brilho e curvas decorativas */}
      <div className="absolute -top-16 -right-10 w-56 h-56 rounded-full bg-white/10" />
      <div className="absolute -bottom-24 -left-12 w-64 h-64 rounded-full bg-black/10" />
      <div className="absolute inset-0 bg-gradient-to-tr from-transparent via-white/5 to-white/15" />

      <div className="relative h-full flex flex-col justify-between p-[6%]">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-headline font-bold text-[15px] leading-tight truncate">{cartao.banco_nome || cartao.nome}</p>
            {cartao.banco_nome && cartao.nome !== cartao.banco_nome && (
              <p className="text-[11px] text-white/75 leading-tight truncate mt-0.5">{cartao.nome}</p>
            )}
          </div>
          <svg viewBox="0 0 24 24" width="26" height="26" className="shrink-0 text-white/85" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M8 6.5a8 8 0 0 1 0 11" /><path d="M12 4a12 12 0 0 1 0 16" /><path d="M16 1.5a16 16 0 0 1 0 21" />
          </svg>
        </div>

        <div className="flex items-center gap-3">
          <Chip />
        </div>

        <div>
          <p className="font-mono text-[15px] tracking-[0.18em] mb-2 drop-shadow-sm">
            •••• •••• •••• {cartao.final_cartao || '••••'}
          </p>
          <div className="flex items-end justify-between gap-2">
            <p className="text-[11px] uppercase tracking-wider text-white/85 truncate">{cartao.titular || 'Titular do cartão'}</p>
            <div className="shrink-0 flex items-center"><Bandeira id={cartao.bandeira} /></div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CartaoVisual;
