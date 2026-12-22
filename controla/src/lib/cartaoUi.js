// Bandeiras desenhadas em SVG/texto (sem imagens externas)
export const BANDEIRAS = [
  { id: 'MASTERCARD', label: 'Mastercard' },
  { id: 'VISA', label: 'Visa' },
  { id: 'ELO', label: 'Elo' },
  { id: 'AMEX', label: 'Amex' },
  { id: 'HIPERCARD', label: 'Hipercard' },
];


// Emissores com as cores do cartão (início → fim do degradê)
export const EMISSORES = [
  { nome: 'Nubank',          ini: '#8a05be', fim: '#4a0272', bandeira: 'MASTERCARD' },
  { nome: 'Inter',           ini: '#ff7a00', fim: '#c24e00', bandeira: 'MASTERCARD' },
  { nome: 'Itaú',            ini: '#ec7000', fim: '#14233f', bandeira: 'VISA' },
  { nome: 'Bradesco',        ini: '#cc092f', fim: '#6e0418', bandeira: 'ELO' },
  { nome: 'Santander',       ini: '#ec0000', fim: '#8a0000', bandeira: 'VISA' },
  { nome: 'C6 Bank',         ini: '#3b3b3f', fim: '#0d0d0f', bandeira: 'MASTERCARD' },
  { nome: 'Banco do Brasil', ini: '#f9d000', fim: '#1f4fa8', bandeira: 'ELO' },
  { nome: 'Caixa',           ini: '#005ca9', fim: '#00305a', bandeira: 'VISA' },
  { nome: 'Outro',           ini: '#5b5ff5', fim: '#2a2d9c', bandeira: 'MASTERCARD' },
];


export const inputCls =
  'w-full h-12 bg-surface-container border border-transparent rounded-2xl px-4 text-on-surface outline-none focus:border-primary-fixed transition-colors';

