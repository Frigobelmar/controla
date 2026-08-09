import React, { useState, useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import Icon from '../components/Icon';
import GerenciarCategorias from '../components/GerenciarCategorias';
import { BancoBadge, BANCOS } from '../components/GerenciarContas';
import { useAuth } from '../contexts/AuthContext';
import { getTransactions, getSummaryStats, getCategorySpending, recordPartialPayment, updateTransaction, getCategories, bulkImportTransactions, getContas, createConta } from '../lib/database';
import ModalPagamento from '../components/ModalPagamento';
import { formatDate } from '../lib/utils';

const filters = ['Todos', 'Receitas', 'Despesas'];
const viewTabs = ['Extrato', 'Metas'];

// ── Barra de progresso da meta ────────────────────────────────────────────────
const MetaBar = ({ gasto, meta }) => {
  const pct = meta > 0 ? Math.min((gasto / meta) * 100, 100) : 0;
  const over = meta > 0 && gasto > meta;
  return (
    <div className="w-full h-1.5 bg-on-surface/10 rounded-full overflow-hidden mt-2">
      <motion.div
        initial={{ width: 0 }}
        animate={{ width: `${pct}%` }}
        transition={{ duration: 0.6, ease: 'easeOut' }}
        className={`h-full rounded-full ${over ? 'bg-error' : pct > 80 ? 'bg-amber-400' : 'bg-primary-fixed'}`}
      />
    </div>
  );
};

// ── Card de categoria com meta ────────────────────────────────────────────────
const CatMetaCard = ({ cat, formatCurrency }) => {
  const hasMeta = cat.meta != null && cat.meta > 0;
  const pct = hasMeta ? Math.min((cat.gasto / cat.meta) * 100, 100) : null;
  const over = hasMeta && cat.gasto > cat.meta;
  const pctColor = over ? 'text-error' : pct > 80 ? 'text-amber-400' : 'text-primary-fixed';

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="p-4 bg-surface-container-low rounded-xl"
    >
      <div className="flex items-center justify-between mb-1">
        <div className="flex items-center gap-3">
          <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${
            cat.tipo === 'despesa' ? 'bg-error/10 text-error' : 'bg-primary-fixed/10 text-primary-fixed'
          }`}>
            <Icon name={cat.icone || 'category'} className="text-[18px]" />
          </div>
          <div>
            <p className="font-body font-semibold text-on-surface text-sm">{cat.nome}</p>
            <p className="text-on-surface-variant text-[10px] uppercase tracking-widest">
              {cat.tipo === 'despesa' ? 'Despesa' : 'Receita'}
            </p>
          </div>
        </div>
        <div className="text-right">
          <p className={`font-headline font-bold text-sm ${cat.tipo === 'despesa' ? 'text-error' : 'text-primary-fixed'}`}>
            {formatCurrency(cat.gasto)}
          </p>
          {hasMeta && (
            <p className={`font-label text-[10px] font-bold ${pctColor}`}>
              {pct?.toFixed(0)}% da meta
            </p>
          )}
        </div>
      </div>

      {hasMeta ? (
        <>
          <MetaBar gasto={cat.gasto} meta={cat.meta} />
          <div className="flex justify-between mt-1">
            <span className="text-on-surface-variant text-[10px]">Gasto</span>
            <span className={`text-[10px] font-semibold ${over ? 'text-error' : 'text-on-surface-variant'}`}>
              Meta: {formatCurrency(cat.meta)}
              {over && <span className="ml-1 text-error">⚠ Excedeu!</span>}
            </span>
          </div>
        </>
      ) : (
        <p className="text-on-surface-variant/50 text-[10px] mt-2 italic">Sem meta definida</p>
      )}
    </motion.div>
  );
};

// ── Componente principal ──────────────────────────────────────────────────────
const Financeiro = ({ setTab, openTransaction }) => {
  const { user } = useAuth();
  const [activeFilter, setActiveFilter] = useState('Todos');
  const [activeView, setActiveView] = useState('Extrato');
  const [transactions, setTransactions] = useState([]);
  const [stats, setStats] = useState({ saldo: 0, receitas: 0, despesas: 0 });
  const [catSpending, setCatSpending] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMetas, setLoadingMetas] = useState(false);
  const [isCategoriasOpen, setIsCategoriasOpen] = useState(false);
  const [pagamentoTx, setPagamentoTx] = useState(null);
  const [loadingPagamento, setLoadingPagamento] = useState(false);
  const [contas, setContas] = useState([]);

  // Export / Import
  const [showDataMenu, setShowDataMenu] = useState(false);
  const [importPreview, setImportPreview] = useState(null);
  const [importLoading, setImportLoading] = useState(false);
  const [importError, setImportError] = useState('');
  const fileInputRef = useRef(null);

  // Novos filtros
  const [selectedStatus, setSelectedStatus] = useState('Todos');
  const [selectedCategory, setSelectedCategory] = useState('Todos');
  const [periodType, setPeriodType] = useState('Mês'); // Todos, Mês, 7dias, 30dias, Custom
  const [customDates, setCustomDates] = useState({ start: '', end: '' });
  const [allCategories, setAllCategories] = useState([]);

  useEffect(() => {
    async function loadData() {
      if (!user) return;
      setLoading(true);
      try {
        let startDate = null;
        let endDate = null;

        if (periodType === 'Mês') {
          const start = new Date();
          start.setDate(1);
          startDate = start.toISOString().split('T')[0];
        } else if (periodType === '7dias') {
          const start = new Date();
          start.setDate(start.getDate() - 7);
          startDate = start.toISOString().split('T')[0];
        } else if (periodType === '30dias') {
          const start = new Date();
          start.setDate(start.getDate() - 30);
          startDate = start.toISOString().split('T')[0];
        } else if (periodType === 'Custom') {
          startDate = customDates.start;
          endDate = customDates.end;
        }

        const [txData, statsData, catsData] = await Promise.all([
          getTransactions(user.id, { 
            type: activeFilter,
            status: selectedStatus,
            categoryId: selectedCategory === 'Todos' ? null : selectedCategory,
            startDate,
            endDate
          }),
          getSummaryStats(user.id),
          getCategories(user.id)
        ]);

        setTransactions(txData);
        setStats(statsData);
        setAllCategories(catsData);
      } catch (err) {
        console.error('Erro ao carregar dados financeiros:', err);
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, [user, activeFilter, selectedStatus, selectedCategory, periodType, customDates]);

  const contasInitRef = useRef(null);

  useEffect(() => {
    if (!user) return;
    // Evita disparar a criação da Carteira duas vezes (StrictMode roda efeitos 2x em dev)
    if (contasInitRef.current === user.id) return;
    contasInitRef.current = user.id;

    (async () => {
      try {
        const data = await getContas(user.id);
        if (data.length > 0) {
          setContas(data);
          return;
        }
        // Sem contas cadastradas: cria a Carteira automaticamente como conta padrão
        const carteira = await createConta(user.id, {
          nome: 'Carteira',
          tipo: 'CARTEIRA',
          banco_nome: 'Carteira',
          banco_codigo: 'CARTEIRA',
          banco_cor: '#6B7280',
          padrao: true,
        });
        setContas([carteira]);
      } catch (err) {
        console.error('Erro ao carregar/criar contas:', err);
        // Recarrega para garantir estado consistente (ex.: outra chamada já criou a conta)
        try {
          const data = await getContas(user.id);
          setContas(data);
        } catch (err2) {
          console.error('Erro ao recarregar contas:', err2);
        }
      }
    })();
  }, [user]);

  // Carrega dados de metas quando a aba é aberta
  useEffect(() => {
    if (activeView !== 'Metas' || !user) return;
    setLoadingMetas(true);
    getCategorySpending(user.id)
      .then(data => {
        const normalized = data.map(c => ({ ...c, tipo: c.tipo?.toLowerCase() || 'despesa' }));
        setCatSpending(normalized);
      })
      .catch(console.error)
      .finally(() => setLoadingMetas(false));
  }, [activeView, user, isCategoriasOpen]); // recarrega ao fechar o modal de categorias

  const formatCurrency = (val) =>
    Number(val).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });


  // ── Cálculos de metas agregadas ──────────────────────────────────────────
  const handlePagamento = async (txId, valor, tipo, proximaData, contaId) => {
    setLoadingPagamento(true);
    try {
      if (tipo === 'total') {
        const tx = transactions.find(t => t.id === txId);
        await updateTransaction(txId, {
          description: tx.descricao,
          value: tx.valor,
          categoryId: tx.categoria_id,
          contaId: contaId ?? tx.conta_id,
          date: tx.data_vencimento,
          type: tx.tipo === 'RECEBER' ? 'receita' : 'despesa',
          status: 'PAGO',
        });
      } else {
        await recordPartialPayment(txId, valor, proximaData, contaId);
      }
      // Recarrega lista
      const txData = await getTransactions(user.id, { type: activeFilter });
      setTransactions(txData);
      setPagamentoTx(null);
    } catch (err) {
      alert('Erro ao registrar pagamento: ' + (err.message || err));
    } finally {
      setLoadingPagamento(false);
    }
  };

  // ── Export Excel ─────────────────────────────────────────────────────────
  const exportExcel = async () => {
    const { default: ExcelJS } = await import('exceljs');

    const periodo = periodType === 'Mês'
      ? new Date().toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
      : periodType;

    const wb = new ExcelJS.Workbook();
    wb.creator = 'Controla+';
    wb.created = new Date();

    const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1A1A2E' } };
    const BORDER_BOTTOM = { bottom: { style: 'thin', color: { argb: 'FF6366F1' } } };
    const ROW_EVEN = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF5F5FA' } };
    const ROW_ODD  = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
    const fmtBRL = 'R$ #,##0.00';
    const GREEN = 'FF16A34A';
    const RED   = 'FFDC2626';
    const GREY  = 'FF6B7280';

    // ── Aba Extrato ─────────────────────────────────────────────────────────
    const ws = wb.addWorksheet('Extrato', { views: [{ state: 'frozen', ySplit: 1 }] });

    ws.columns = [
      { header: 'Data',       key: 'data',      width: 14 },
      { header: 'Descrição',  key: 'desc',       width: 34 },
      { header: 'Categoria',  key: 'cat',        width: 20 },
      { header: 'Tipo',       key: 'tipo',       width: 12 },
      { header: 'Valor (R$)', key: 'valor',      width: 18 },
      { header: 'Status',     key: 'status',     width: 13 },
      { header: 'Conta',      key: 'conta',      width: 22 },
    ];

    const hRow = ws.getRow(1);
    hRow.height = 32;
    hRow.eachCell(cell => {
      cell.fill = HEADER_FILL;
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10, name: 'Calibri' };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = BORDER_BOTTOM;
    });

    transactions.forEach((t, i) => {
      const receita = t.tipo === 'RECEBER';
      const row = ws.addRow({
        data:   t.data_vencimento,
        desc:   t.descricao,
        cat:    t.categorias?.nome || '-',
        tipo:   receita ? 'Receita' : 'Despesa',
        valor:  Number(t.valor),
        status: t.status === 'PAGO' ? 'Pago' : 'Pendente',
        conta:  t.contas_bancarias?.nome || '-',
      });
      row.height = 22;
      const bg = i % 2 === 0 ? ROW_EVEN : ROW_ODD;
      row.eachCell({ includeEmpty: true }, cell => {
        cell.fill = bg;
        cell.alignment = { vertical: 'middle' };
        cell.font = { size: 10, name: 'Calibri' };
        cell.border = { bottom: { style: 'hair', color: { argb: 'FFE5E7EB' } } };
      });
      const vCell = row.getCell('valor');
      vCell.numFmt = fmtBRL;
      vCell.font = { bold: true, color: { argb: receita ? GREEN : RED }, size: 10, name: 'Calibri' };
      vCell.alignment = { horizontal: 'right', vertical: 'middle' };

      row.getCell('tipo').font   = { color: { argb: receita ? GREEN : RED }, size: 10, name: 'Calibri' };
      row.getCell('tipo').alignment = { horizontal: 'center', vertical: 'middle' };
      row.getCell('status').alignment = { horizontal: 'center', vertical: 'middle' };
      row.getCell('status').font = {
        color: { argb: t.status === 'PAGO' ? GREEN : GREY }, size: 10, name: 'Calibri',
      };
    });

    ws.autoFilter = { from: 'A1', to: 'G1' };

    // ── Aba Resumo ──────────────────────────────────────────────────────────
    const wsR = wb.addWorksheet('Resumo');
    wsR.columns = [{ key: 'label', width: 32 }, { key: 'valor', width: 22 }];

    // Título
    wsR.mergeCells('A1:B1');
    const tCell = wsR.getCell('A1');
    tCell.value = 'Relatório Financeiro — Controla+';
    tCell.fill  = HEADER_FILL;
    tCell.font  = { bold: true, size: 14, color: { argb: 'FFFFFFFF' }, name: 'Calibri' };
    tCell.alignment = { horizontal: 'center', vertical: 'middle' };
    wsR.getRow(1).height = 40;

    wsR.mergeCells('A2:B2');
    const pCell = wsR.getCell('A2');
    pCell.value = periodo;
    pCell.font  = { size: 11, color: { argb: GREY }, name: 'Calibri' };
    pCell.alignment = { horizontal: 'center', vertical: 'middle' };
    wsR.getRow(2).height = 26;
    wsR.addRow([]).height = 8;

    const rHdr = wsR.addRow(['Métrica', 'Valor']);
    rHdr.height = 28;
    rHdr.eachCell(cell => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2D2D44' } };
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10, name: 'Calibri' };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
    });

    const metricas = [
      { label: 'Receitas Recebidas',  valor: stats.receitas,       color: GREEN },
      { label: 'Receitas Previstas',  valor: stats.receitasTotal,  color: GREEN },
      { label: 'Despesas Pagas',      valor: stats.despesas,       color: RED },
      { label: 'Despesas Previstas',  valor: stats.despesasTotal,  color: RED },
      { label: 'Saldo Atual',         valor: stats.saldo,          color: stats.saldo    >= 0 ? GREEN : RED },
      { label: 'Saldo Previsto',      valor: stats.saldoTotal,     color: stats.saldoTotal >= 0 ? GREEN : RED },
    ];
    metricas.forEach((m, i) => {
      const row = wsR.addRow([m.label, m.valor]);
      row.height = 26;
      const bg = i % 2 === 0 ? ROW_EVEN : ROW_ODD;
      row.eachCell({ includeEmpty: true }, cell => {
        cell.fill = bg;
        cell.font = { size: 10, name: 'Calibri' };
        cell.alignment = { vertical: 'middle' };
        cell.border = { bottom: { style: 'hair', color: { argb: 'FFE5E7EB' } } };
      });
      const vCell = row.getCell(2);
      vCell.numFmt = fmtBRL;
      vCell.font = { bold: true, color: { argb: m.color }, size: 11, name: 'Calibri' };
      vCell.alignment = { horizontal: 'right', vertical: 'middle' };
    });

    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `controla-financeiro-${periodo}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
    setShowDataMenu(false);
  };

  // ── Export PDF ──────────────────────────────────────────────────────────
  const exportPDF = async () => {
    const { jsPDF } = await import('jspdf');
    const { default: autoTable } = await import('jspdf-autotable');
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const periodo = periodType === 'Mês'
      ? new Date().toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
      : periodType;

    // Cabeçalho
    doc.setFillColor(30, 30, 40);
    doc.rect(0, 0, 210, 35, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(20);
    doc.setFont('helvetica', 'bold');
    doc.text('Controla+', 14, 15);
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text('Relatório Financeiro', 14, 22);
    doc.text(periodo, 14, 29);
    doc.setFontSize(8);
    doc.text(`Gerado em ${new Date().toLocaleDateString('pt-BR')}`, 140, 22);

    // Cards de resumo
    doc.setTextColor(30, 30, 40);
    const fmt = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    const cards = [
      { label: 'Receitas',  value: fmt(stats.receitasTotal), color: [22, 163, 74] },
      { label: 'Despesas',  value: fmt(stats.despesasTotal), color: [220, 38, 38] },
      { label: 'Saldo',     value: fmt(stats.saldoTotal),    color: stats.saldoTotal >= 0 ? [22, 163, 74] : [220, 38, 38] },
    ];
    cards.forEach((c, i) => {
      const x = 14 + i * 62;
      doc.setFillColor(245, 245, 250);
      doc.roundedRect(x, 42, 58, 22, 2, 2, 'F');
      doc.setFontSize(8);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(100, 100, 120);
      doc.text(c.label, x + 4, 50);
      doc.setFontSize(11);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...c.color);
      doc.text(c.value, x + 4, 59);
    });

    // Tabela de transações
    autoTable(doc, {
      startY: 72,
      head: [['Data', 'Descrição', 'Categoria', 'Tipo', 'Valor', 'Status']],
      body: transactions.map(t => [
        t.data_vencimento,
        t.descricao,
        t.categorias?.nome || '-',
        t.tipo === 'RECEBER' ? 'Receita' : 'Despesa',
        fmt(t.valor),
        t.status === 'PAGO' ? 'Pago' : 'Pendente',
      ]),
      headStyles: { fillColor: [30, 30, 40], textColor: 255, fontStyle: 'bold', fontSize: 8 },
      bodyStyles: { fontSize: 8, textColor: [40, 40, 60] },
      alternateRowStyles: { fillColor: [248, 248, 252] },
      columnStyles: {
        0: { cellWidth: 22 },
        4: { halign: 'right' },
        5: { halign: 'center' },
      },
      didDrawCell: (data) => {
        if (data.section === 'body' && data.column.index === 3) {
          const isReceita = data.cell.raw === 'Receita';
          doc.setTextColor(isReceita ? 22 : 220, isReceita ? 163 : 38, isReceita ? 74 : 38);
        }
      },
    });

    doc.save(`controla-financeiro-${periodo}.pdf`);
    setShowDataMenu(false);
  };

  // ── Import Excel/CSV ────────────────────────────────────────────────────
  const handleFileSelect = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError('');
    const xlsxMod = await import('xlsx');
    const XLSX = xlsxMod.default ?? xlsxMod;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const wb = XLSX.read(ev.target.result, { type: 'binary', cellDates: true });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const raw = XLSX.utils.sheet_to_json(ws, { defval: '' });

        const cats = allCategories;
        const findCat = (nome) => cats.find(c =>
          c.nome.toLowerCase() === String(nome).toLowerCase().trim()
        );

        const parseDate = (v) => {
          if (!v) return new Date().toISOString().split('T')[0];
          if (v instanceof Date) return v.toISOString().split('T')[0];
          const s = String(v).trim();
          if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
          const parts = s.split(/[\/\-\.]/);
          if (parts.length === 3) {
            const [a, b, c] = parts;
            if (a.length === 4) return `${a}-${b.padStart(2,'0')}-${c.padStart(2,'0')}`;
            return `${c}-${b.padStart(2,'0')}-${a.padStart(2,'0')}`;
          }
          return new Date().toISOString().split('T')[0];
        };

        const parseTipo = (v) => {
          const s = String(v).toLowerCase().trim();
          if (s.includes('rec') || s === 'r' || s.includes('entr') || s.includes('ganho')) return 'RECEBER';
          return 'PAGAR';
        };

        const rows = raw.map((r, i) => {
          const keys = Object.keys(r).map(k => k.toLowerCase());
          const get = (...names) => {
            const k = Object.keys(r).find(k => names.includes(k.toLowerCase()));
            return k ? r[k] : '';
          };

          const catNome = get('categoria', 'category', 'cat');
          const catMatch = findCat(catNome);
          return {
            _row: i + 2,
            descricao: get('descrição', 'descricao', 'descrição', 'description', 'desc') || `Importado #${i + 1}`,
            valor: Math.abs(parseFloat(String(get('valor', 'value', 'amount', 'vlr')).replace(',', '.')) || 0),
            tipo: parseTipo(get('tipo', 'type', 'categoria_tipo')),
            data_vencimento: parseDate(get('data', 'date', 'data_vencimento', 'vencimento')),
            categoria_id: catMatch?.id || null,
            categoria_nome: catNome || '-',
            status: String(get('status', 'situacao') || '').toLowerCase().includes('pag') ? 'PAGO' : 'PENDENTE',
          };
        }).filter(r => r.valor > 0);

        if (rows.length === 0) {
          setImportError('Nenhuma linha válida encontrada. Verifique o formato do arquivo.');
          return;
        }

        setImportPreview(rows);
        setShowDataMenu(false);
      } catch (err) {
        setImportError('Erro ao ler o arquivo: ' + err.message);
      }
    };
    reader.readAsBinaryString(file);
    e.target.value = '';
  };

  // ── Download Modelo ─────────────────────────────────────────────────────
  const downloadTemplate = async () => {
    const { default: ExcelJS } = await import('exceljs');

    const wb = new ExcelJS.Workbook();
    wb.creator = 'Controla+';

    const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1A1A2E' } };
    const GREEN = 'FF16A34A';
    const RED   = 'FFDC2626';
    const GREY  = 'FF6B7280';
    const AMBER = 'FFD97706';

    // ── Aba Modelo ──────────────────────────────────────────────────────────
    const ws = wb.addWorksheet('Modelo', { views: [{ state: 'frozen', ySplit: 1 }] });

    ws.columns = [
      { header: 'Data',       key: 'data',      width: 16 },
      { header: 'Descrição',  key: 'desc',      width: 32 },
      { header: 'Tipo',       key: 'tipo',      width: 13 },
      { header: 'Valor',      key: 'valor',     width: 16 },
      { header: 'Categoria',  key: 'cat',       width: 22 },
      { header: 'Status',     key: 'status',    width: 13 },
    ];

    const hRow = ws.getRow(1);
    hRow.height = 32;
    hRow.eachCell(cell => {
      cell.fill = HEADER_FILL;
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10, name: 'Calibri' };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = { bottom: { style: 'medium', color: { argb: 'FF6366F1' } } };
    });

    // Validação: Tipo
    ws.dataValidations.add('C2:C10000', {
      type: 'list', allowBlank: false,
      formulae: ['"Receita,Despesa"'],
      showErrorMessage: true,
      errorStyle: 'error',
      errorTitle: 'Tipo inválido',
      error: 'Selecione "Receita" ou "Despesa"',
      showInputMessage: true,
      promptTitle: 'Tipo',
      prompt: 'Selecione Receita ou Despesa',
    });
    // Validação: Status
    ws.dataValidations.add('F2:F10000', {
      type: 'list', allowBlank: true,
      formulae: ['"Pago,Pendente"'],
      showErrorMessage: true,
      errorStyle: 'warning',
      errorTitle: 'Status inválido',
      error: 'Selecione "Pago" ou "Pendente"',
    });

    const exemplos = [
      { data: '2025-05-01', desc: 'Supermercado',     tipo: 'Despesa', valor: 250.90, cat: 'Alimentação', status: 'Pago' },
      { data: '2025-05-05', desc: 'Salário maio',      tipo: 'Receita', valor: 5000.00, cat: 'Salário',   status: 'Pago' },
      { data: '2025-05-10', desc: 'Conta de luz',      tipo: 'Despesa', valor: 180.00, cat: 'Contas',     status: 'Pendente' },
      { data: '2025-05-15', desc: 'Freelance design',  tipo: 'Receita', valor: 1200.00, cat: 'Freelance', status: 'Pendente' },
      { data: '2025-05-20', desc: 'Farmácia',          tipo: 'Despesa', valor: 65.50,  cat: 'Saúde',      status: 'Pago' },
    ];

    exemplos.forEach((ex, i) => {
      const receita = ex.tipo === 'Receita';
      const row = ws.addRow(ex);
      row.height = 22;
      const bg = i % 2 === 0
        ? { type: 'pattern', pattern: 'solid', fgColor: { argb: receita ? 'FFF0FDF4' : 'FFFFF5F5' } }
        : { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFAFAFA' } };
      row.eachCell({ includeEmpty: true }, cell => {
        cell.fill = bg;
        cell.font = { size: 10, name: 'Calibri' };
        cell.alignment = { vertical: 'middle' };
        cell.border = { bottom: { style: 'hair', color: { argb: 'FFE5E7EB' } } };
      });
      const vCell = row.getCell('valor');
      vCell.numFmt = '#,##0.00';
      vCell.font = { bold: true, color: { argb: receita ? GREEN : RED }, size: 10, name: 'Calibri' };
      vCell.alignment = { horizontal: 'right', vertical: 'middle' };
      row.getCell('tipo').font = { color: { argb: receita ? GREEN : RED }, size: 10, name: 'Calibri' };
      row.getCell('tipo').alignment = { horizontal: 'center', vertical: 'middle' };
      row.getCell('status').alignment = { horizontal: 'center', vertical: 'middle' };
    });

    ws.autoFilter = { from: 'A1', to: 'F1' };

    // ── Aba Instruções ──────────────────────────────────────────────────────
    const wsI = wb.addWorksheet('Instruções');
    wsI.columns = [
      { key: 'campo', width: 16 },
      { key: 'formato', width: 46 },
      { key: 'obrig', width: 16 },
      { key: 'exemplo', width: 24 },
    ];

    wsI.mergeCells('A1:D1');
    const tCell = wsI.getCell('A1');
    tCell.value = 'Guia de Importação — Controla+';
    tCell.fill  = HEADER_FILL;
    tCell.font  = { bold: true, size: 13, color: { argb: 'FFFFFFFF' }, name: 'Calibri' };
    tCell.alignment = { horizontal: 'center', vertical: 'middle' };
    wsI.getRow(1).height = 38;

    wsI.mergeCells('A2:D2');
    const subCell = wsI.getCell('A2');
    subCell.value = 'Preencha o arquivo seguindo as regras abaixo e importe na tela Finanças → Dados → Importar';
    subCell.font  = { size: 10, color: { argb: GREY }, name: 'Calibri', italic: true };
    subCell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    wsI.getRow(2).height = 28;
    wsI.addRow([]).height = 6;

    const iHdr = wsI.addRow(['Campo', 'Formato Aceito', 'Obrigatório', 'Exemplo']);
    iHdr.height = 28;
    iHdr.eachCell(cell => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2D2D44' } };
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10, name: 'Calibri' };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
    });

    const instrucoes = [
      { campo: 'Data',       formato: 'AAAA-MM-DD  ou  DD/MM/AAAA',             obrig: '✓ Sim',  exemplo: '2025-05-01',  obrigColor: GREEN },
      { campo: 'Descrição',  formato: 'Qualquer texto',                          obrig: '✓ Sim',  exemplo: 'Supermercado', obrigColor: GREEN },
      { campo: 'Tipo',       formato: '"Receita"  ou  "Despesa"',                obrig: '✓ Sim',  exemplo: 'Despesa',      obrigColor: GREEN },
      { campo: 'Valor',      formato: 'Número com ponto decimal  (ex: 250.90)', obrig: '✓ Sim',  exemplo: '250.90',       obrigColor: GREEN },
      { campo: 'Categoria',  formato: 'Nome exato de categoria cadastrada no app', obrig: 'Não',  exemplo: 'Alimentação',  obrigColor: AMBER },
      { campo: 'Status',     formato: '"Pago"  ou  "Pendente"  (padrão: Pendente)', obrig: 'Não', exemplo: 'Pago',        obrigColor: AMBER },
    ];

    instrucoes.forEach((item, i) => {
      const row = wsI.addRow([item.campo, item.formato, item.obrig, item.exemplo]);
      row.height = 26;
      const bg = i % 2 === 0
        ? { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF5F5FA' } }
        : { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
      row.eachCell({ includeEmpty: true }, cell => {
        cell.fill = bg;
        cell.font = { size: 10, name: 'Calibri' };
        cell.alignment = { vertical: 'middle', wrapText: true };
        cell.border = { bottom: { style: 'hair', color: { argb: 'FFE5E7EB' } } };
      });
      row.getCell('campo').font = { bold: true, size: 10, name: 'Calibri' };
      const oCell = row.getCell('obrig');
      oCell.font = { bold: true, color: { argb: item.obrigColor }, size: 10, name: 'Calibri' };
      oCell.alignment = { horizontal: 'center', vertical: 'middle' };
      row.getCell('exemplo').font = { color: { argb: GREY }, size: 10, name: 'Calibri', italic: true };
    });

    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'controla-modelo-importacao.xlsx';
    a.click();
    URL.revokeObjectURL(url);
    setShowDataMenu(false);
  };

  const handleConfirmImport = async () => {
    if (!importPreview?.length) return;
    setImportLoading(true);
    try {
      await bulkImportTransactions(user.id, importPreview);
      setImportPreview(null);
      // Recarrega lista
      const txData = await getTransactions(user.id, { type: activeFilter, status: selectedStatus });
      setTransactions(txData);
    } catch (err) {
      setImportError(err.message || 'Erro ao importar. Tente novamente.');
    } finally {
      setImportLoading(false);
    }
  };

  const despesasCat = catSpending.filter(c => c.tipo === 'despesa');
  const catComMeta = despesasCat.filter(c => c.meta != null && c.meta > 0);
  const totalMeta = catComMeta.reduce((a, c) => a + parseFloat(c.meta), 0);
  const totalGasto = catComMeta.reduce((a, c) => a + c.gasto, 0);
  const catExcedidas = catComMeta.filter(c => c.gasto > c.meta).length;

  return (
    <>
      <main className="pt-24 pb-32 px-6 max-w-7xl mx-auto">

        {/* ── Header da página ── */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 mb-6">
          <div>
            <p className="font-label text-[10px] uppercase tracking-[0.2em] text-on-surface-variant mb-0.5">
              {new Date().toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}
            </p>
            <h2 className="font-headline font-extrabold text-2xl text-on-surface tracking-[-0.04em]">
              Finanças
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => openTransaction('expense')}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-error/10 border border-error/20 text-error hover:bg-error/20 transition-all text-sm"
            >
              <Icon name="remove_circle_outline" className="text-base" />
              <span className="font-label text-[10px] uppercase tracking-widest font-bold">Despesa</span>
            </button>
            <button
              onClick={() => openTransaction('income')}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-primary-fixed/10 border border-primary-fixed/20 text-primary-fixed hover:bg-primary-fixed/20 transition-all text-sm"
            >
              <Icon name="add_circle_outline" className="text-base" />
              <span className="font-label text-[10px] uppercase tracking-widest font-bold">Receita</span>
            </button>

            {/* Botão Export/Import */}
            <div className="relative">
              <button
                onClick={() => setShowDataMenu(v => !v)}
                title="Exportar / Importar"
                className="flex items-center gap-1.5 px-3 h-10 rounded-xl bg-surface-container-high border border-outline-variant/20 text-on-surface-variant hover:text-on-surface hover:border-primary-fixed/30 transition-all"
              >
                <Icon name="swap_vert" className="text-base" />
                <span className="font-label text-[10px] uppercase tracking-widest hidden sm:block">Dados</span>
              </button>

              <AnimatePresence>
                {showDataMenu && (
                  <>
                    <div className="fixed inset-0 z-10" onClick={() => setShowDataMenu(false)} />
                    <motion.div
                      initial={{ opacity: 0, scale: 0.95, y: -8 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.95, y: -8 }}
                      transition={{ duration: 0.15 }}
                      className="absolute right-0 top-12 z-20 w-52 bg-surface-container rounded-xl border border-outline-variant/20 shadow-xl overflow-hidden"
                    >
                      <div className="px-3 py-2 border-b border-outline-variant/10">
                        <p className="font-label text-[9px] uppercase tracking-widest text-on-surface-variant">Exportar</p>
                      </div>
                      <button
                        onClick={exportExcel}
                        className="w-full flex items-center gap-3 px-4 py-3 text-on-surface hover:bg-surface-container-high transition-colors text-left"
                      >
                        <div className="w-7 h-7 rounded-lg bg-primary-fixed/10 flex items-center justify-center flex-shrink-0">
                          <Icon name="table_view" className="text-primary-fixed text-[16px]" />
                        </div>
                        <div>
                          <p className="text-sm font-semibold">Excel</p>
                          <p className="text-on-surface-variant text-[10px]">Exportar como .xlsx</p>
                        </div>
                      </button>
                      <button
                        onClick={exportPDF}
                        className="w-full flex items-center gap-3 px-4 py-3 text-on-surface hover:bg-surface-container-high transition-colors text-left"
                      >
                        <div className="w-7 h-7 rounded-lg bg-error/10 flex items-center justify-center flex-shrink-0">
                          <Icon name="picture_as_pdf" className="text-error text-[16px]" />
                        </div>
                        <div>
                          <p className="text-sm font-semibold">PDF</p>
                          <p className="text-on-surface-variant text-[10px]">Exportar como .pdf</p>
                        </div>
                      </button>
                      <div className="px-3 py-2 border-t border-b border-outline-variant/10">
                        <p className="font-label text-[9px] uppercase tracking-widest text-on-surface-variant">Importar</p>
                      </div>
                      <button
                        onClick={() => fileInputRef.current?.click()}
                        className="w-full flex items-center gap-3 px-4 py-3 text-on-surface hover:bg-surface-container-high transition-colors text-left"
                      >
                        <div className="w-7 h-7 rounded-lg bg-amber-500/10 flex items-center justify-center flex-shrink-0">
                          <Icon name="upload_file" className="text-amber-500 text-[16px]" />
                        </div>
                        <div>
                          <p className="text-sm font-semibold">Importar</p>
                          <p className="text-on-surface-variant text-[10px]">.xlsx ou .csv</p>
                        </div>
                      </button>
                      <button
                        onClick={downloadTemplate}
                        className="w-full flex items-center gap-3 px-4 py-3 text-on-surface hover:bg-surface-container-high transition-colors text-left border-t border-outline-variant/10"
                      >
                        <div className="w-7 h-7 rounded-lg bg-surface-container-highest flex items-center justify-center flex-shrink-0">
                          <Icon name="file_download" className="text-on-surface-variant text-[16px]" />
                        </div>
                        <div>
                          <p className="text-sm font-semibold">Baixar modelo</p>
                          <p className="text-on-surface-variant text-[10px]">Planilha com exemplos</p>
                        </div>
                      </button>
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={handleFileSelect}
              />
            </div>

            <button
              onClick={() => setIsCategoriasOpen(true)}
              title="Gerenciar Categorias"
              className="flex items-center justify-center w-10 h-10 rounded-xl bg-surface-container-high border border-outline-variant/20 text-on-surface-variant hover:text-on-surface hover:border-primary-fixed/30 transition-all"
            >
              <Icon name="tune" className="text-base" />
            </button>
          </div>
        </div>

        {/* ── Resumo mensal ── */}
        <section className="mb-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-1 p-4 rounded-xl bg-surface-container-low relative overflow-hidden">
              <div className="absolute top-0 right-0 w-32 h-32 bg-primary-fixed/5 rounded-full blur-3xl -mr-10 -mt-10" />
              <div className="flex justify-between items-start mb-1">
                <p className="font-label text-[10px] uppercase tracking-widest text-on-surface-variant">Saldo Previsto</p>
                <div className="text-right">
                  <p className="font-label text-[9px] uppercase tracking-widest text-on-surface-variant">Atual (Pago)</p>
                  <p className={`font-bold text-xs ${stats.saldo >= 0 ? 'text-primary-fixed' : 'text-error'}`}>
                    {loading ? '...' : formatCurrency(stats.saldo)}
                  </p>
                </div>
              </div>
              <p className={`font-headline font-extrabold text-2xl text-glow tracking-[-0.04em] ${stats.saldoTotal >= 0 ? 'text-primary-fixed' : 'text-error'}`}>
                {loading ? '...' : formatCurrency(stats.saldoTotal ?? stats.saldo)}
              </p>
              <div className={`flex items-center gap-1.5 mt-1 text-xs ${stats.saldoTotal >= 0 ? 'text-primary-fixed-dim' : 'text-error/70'}`}>
                <Icon name={stats.saldoTotal >= 0 ? 'trending_up' : 'trending_down'} className="text-sm" />
                <span>{stats.saldoTotal >= 0 ? 'Positivo previsto' : 'Negativo previsto'}</span>
              </div>
            </div>

            <div className="p-4 rounded-xl glass-panel border border-outline-variant/10">
              <div className="flex justify-between items-start mb-1">
                <span className="font-label text-[10px] uppercase tracking-widest text-on-surface-variant">Receitas (Total)</span>
                <Icon name="arrow_upward" className="text-primary-fixed text-sm" />
              </div>
              <p className="font-headline font-bold text-xl text-on-surface mb-1.5">
                {loading ? '...' : formatCurrency(stats.receitasTotal ?? stats.receitas)}
              </p>
              <div className="flex justify-between text-[11px] font-medium border-t border-outline-variant/10 pt-1.5">
                <span className="text-on-surface-variant">Recebido: <span className="text-primary-fixed">{loading ? '...' : formatCurrency(stats.receitas)}</span></span>
                <span className="text-on-surface-variant">Pendente: <span className="text-on-surface">{loading ? '...' : formatCurrency(stats.receitasPendentes ?? 0)}</span></span>
              </div>
            </div>

            <div className="p-4 rounded-xl glass-panel border border-outline-variant/10">
              <div className="flex justify-between items-start mb-1">
                <span className="font-label text-[10px] uppercase tracking-widest text-on-surface-variant">Despesas (Total)</span>
                <Icon name="arrow_downward" className="text-error text-sm" />
              </div>
              <p className="font-headline font-bold text-xl text-on-surface mb-1.5">
                {loading ? '...' : formatCurrency(stats.despesasTotal ?? stats.despesas)}
              </p>
              <div className="flex justify-between text-[11px] font-medium border-t border-outline-variant/10 pt-1.5">
                <span className="text-on-surface-variant">Pago: <span className="text-error">{loading ? '...' : formatCurrency(stats.despesas)}</span></span>
                <span className="text-on-surface-variant">Pendente: <span className="text-on-surface">{loading ? '...' : formatCurrency(stats.despesasPendentes ?? 0)}</span></span>
              </div>
            </div>
          </div>
        </section>

        {/* ── View Tabs: Extrato / Metas ── */}
        <div className="flex gap-2 mb-4">
          {viewTabs.map((v) => (
            <button
              key={v}
              onClick={() => setActiveView(v)}
              className={`flex items-center gap-1.5 px-4 py-1.5 rounded-full font-label text-[10px] uppercase tracking-widest transition-all ${
                activeView === v
                  ? 'bg-primary-fixed text-on-primary font-bold shadow'
                  : 'bg-surface-container-high text-on-surface-variant hover:text-on-surface border border-outline-variant/20'
              }`}
            >
              <Icon name={v === 'Extrato' ? 'receipt_long' : 'track_changes'} className="text-sm" />
              {v}
            </button>
          ))}
        </div>

        {/* ══════════ EXTRATO ══════════ */}
        <AnimatePresence mode="wait">
          {activeView === 'Extrato' && (
            <motion.div
              key="extrato"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.2 }}
            >
              {/* Filtros Avançados */}
              <div className="space-y-2.5 mb-6">
                {/* Linha 1: Tipo e Status */}
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="flex bg-surface-container-high/50 p-1 rounded-xl border border-outline-variant/10">
                    {filters.map((f) => (
                      <button
                        key={f}
                        onClick={() => setActiveFilter(f)}
                        className={`px-3.5 py-1 rounded-lg font-label text-[10px] uppercase tracking-widest transition-all ${
                          activeFilter === f
                            ? 'bg-primary-fixed text-on-primary font-bold shadow-sm'
                            : 'text-on-surface-variant hover:text-on-surface'
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>

                  <div className="flex bg-surface-container-high/50 p-1 rounded-xl border border-outline-variant/10">
                    {['Todos', 'Pago', 'Pendente'].map((s) => (
                      <button
                        key={s}
                        onClick={() => setSelectedStatus(s)}
                        className={`px-3.5 py-1 rounded-lg font-label text-[10px] uppercase tracking-widest transition-all ${
                          selectedStatus === s
                            ? 'bg-primary-fixed text-on-primary font-bold shadow-sm'
                            : 'text-on-surface-variant hover:text-on-surface'
                        }`}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Linha 2: Período e Categoria */}
                <div className="flex flex-wrap items-center gap-2.5">
                  {/* Seletor de Período */}
                  <div className="flex items-center gap-2 bg-surface-container-low p-1.5 rounded-xl border border-outline-variant/10">
                    <Icon name="calendar_month" className="text-on-surface-variant text-sm ml-2" />
                    <select
                      value={periodType}
                      onChange={(e) => setPeriodType(e.target.value)}
                      className="bg-transparent border-none text-[10px] font-label uppercase tracking-widest text-on-surface focus:ring-0 cursor-pointer pr-8"
                    >
                      <option value="Tudo">Tudo</option>
                      <option value="Mês">Este Mês</option>
                      <option value="7dias">Últimos 7 dias</option>
                      <option value="30dias">Últimos 30 dias</option>
                      <option value="Custom">Personalizado</option>
                    </select>
                  </div>

                  {/* Datas Customizadas (se selecionado) */}
                  {periodType === 'Custom' && (
                    <motion.div 
                      initial={{ opacity: 0, x: -10 }} 
                      animate={{ opacity: 1, x: 0 }}
                      className="flex items-center gap-2"
                    >
                      <input
                        type="date"
                        value={customDates.start}
                        onChange={(e) => setCustomDates(prev => ({ ...prev, start: e.target.value }))}
                        className="bg-surface-container-low border border-outline-variant/10 rounded-lg px-2 py-1 text-[10px] font-body text-on-surface outline-none focus:border-primary-fixed/30"
                      />
                      <span className="text-on-surface-variant text-[10px]">até</span>
                      <input
                        type="date"
                        value={customDates.end}
                        onChange={(e) => setCustomDates(prev => ({ ...prev, end: e.target.value }))}
                        className="bg-surface-container-low border border-outline-variant/10 rounded-lg px-2 py-1 text-[10px] font-body text-on-surface outline-none focus:border-primary-fixed/30"
                      />
                    </motion.div>
                  )}

                  {/* Seletor de Categoria */}
                  <div className="flex items-center gap-2 bg-surface-container-low p-1.5 rounded-xl border border-outline-variant/10">
                    <Icon name="category" className="text-on-surface-variant text-sm ml-2" />
                    <select
                      value={selectedCategory}
                      onChange={(e) => setSelectedCategory(e.target.value)}
                      className="bg-transparent border-none text-[10px] font-label uppercase tracking-widest text-on-surface focus:ring-0 cursor-pointer pr-8 max-w-[150px]"
                    >
                      <option value="Todos">Todas Categorias</option>
                      {allCategories.map(cat => (
                        <option key={cat.id} value={cat.id}>{cat.nome}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Transações */}
              <section>
                <div className="flex justify-between items-center mb-3">
                  <h3 className="font-headline font-bold text-lg text-on-surface tracking-tight">
                    Histórico de Transações
                  </h3>
                  <span className="font-label text-[10px] uppercase tracking-widest text-on-surface-variant">
                    {transactions.length} registros
                  </span>
                </div>

                <div className="space-y-1.5">
                  {loading ? (
                    <div className="py-16 text-center">
                      <div className="w-8 h-8 border-2 border-primary-fixed/30 border-t-primary-fixed rounded-full animate-spin mx-auto" />
                    </div>
                  ) : transactions.length > 0 ? (
                    transactions.map((t) => (
                      <div
                        key={t.id}
                        className="group flex items-center justify-between p-3 bg-surface-container-low rounded-lg hover:bg-surface-container transition-colors"
                      >
                        {/* Lado esquerdo — clicável para editar */}
                        <div
                          className="flex items-center gap-3 flex-1 min-w-0 cursor-pointer"
                          onClick={() => openTransaction(t)}
                        >
                          <div className={`w-9 h-9 flex items-center justify-center rounded-lg shrink-0 ${
                            t.tipo === 'RECEBER'
                              ? 'bg-primary-fixed/10 text-primary-fixed'
                              : 'bg-error/10 text-error'
                          }`}>
                            <Icon name={t.categorias?.icone || (t.tipo === 'RECEBER' ? 'add_circle' : 'remove_circle')} className="text-[17px]" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <p className="font-body font-semibold text-on-surface text-sm truncate">{t.descricao}</p>
                              {t.status === 'PAGO' && (
                                <span className="shrink-0 text-[9px] font-bold uppercase tracking-widest bg-primary-fixed/10 text-primary-fixed px-1.5 py-0.5 rounded-md">Pago</span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 text-on-surface-variant text-xs">
                              {t.categorias?.nome || 'Sem categoria'} · {formatDate(t.data_vencimento)}
                              {t.contas_bancarias && (
                                <>
                                  <span className="opacity-40">·</span>
                                  <div className="flex items-center gap-1 bg-surface-container-high/50 px-1.5 py-0.5 rounded-md">
                                    <BancoBadge
                                      logoKey={BANCOS.find(b => b.nome === t.contas_bancarias.banco_nome || b.codigo === t.contas_bancarias.banco_codigo)?.logoKey}
                                      cor={t.contas_bancarias.banco_cor}
                                      banco={{ sigla: t.contas_bancarias.banco_nome?.slice(0,1) }}
                                      size="sm"
                                    />
                                    <span className="text-[10px] font-medium leading-none">{t.contas_bancarias.nome}</span>
                                  </div>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Lado direito — valor + botão pagar */}
                        <div className="flex items-center gap-3 shrink-0 ml-3">
                          <p className={`font-headline font-bold text-sm ${
                            t.tipo === 'RECEBER' ? 'text-primary-fixed' : 'text-error'
                          } ${t.status === 'PAGO' ? 'opacity-50 line-through' : ''}`}>
                            {t.tipo === 'RECEBER' ? '+' : '-'} {formatCurrency(t.valor)}
                          </p>

                          {t.status !== 'PAGO' && (
                            <button
                              onClick={(e) => { e.stopPropagation(); setPagamentoTx(t); }}
                              className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-primary-fixed text-on-primary text-[10px] font-bold uppercase tracking-widest hover:brightness-110 active:scale-95 transition-all shrink-0"
                            >
                              <Icon name="payments" className="text-sm" />
                              {t.tipo === 'RECEBER' ? 'Receber' : 'Pagar'}
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="py-16 text-center bg-surface-container-low rounded-xl border border-dashed border-outline-variant/20">
                      <Icon name="history" className="text-on-surface-variant/40 text-4xl mb-4" />
                      <p className="text-on-surface-variant text-sm">Nenhuma transação encontrada.</p>
                    </div>
                  )}
                </div>
              </section>
            </motion.div>
          )}

          {/* ══════════ METAS ══════════ */}
          {activeView === 'Metas' && (
            <motion.div
              key="metas"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.2 }}
            >
              {loadingMetas ? (
                <div className="py-20 text-center">
                  <div className="w-8 h-8 border-2 border-primary-fixed/30 border-t-primary-fixed rounded-full animate-spin mx-auto" />
                </div>
              ) : (
                <>
                  {/* Resumo de metas */}
                  {catComMeta.length > 0 && (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
                      <div className="p-5 rounded-xl bg-surface-container-low">
                        <p className="font-label text-[10px] uppercase tracking-widest text-on-surface-variant mb-2">Total Orçado</p>
                        <p className="font-headline font-bold text-2xl text-on-surface">{formatCurrency(totalMeta)}</p>
                        <p className="text-on-surface-variant text-xs mt-1">{catComMeta.length} categoria(s) com meta</p>
                      </div>
                      <div className="p-5 rounded-xl bg-surface-container-low">
                        <p className="font-label text-[10px] uppercase tracking-widest text-on-surface-variant mb-2">Total Gasto</p>
                        <p className={`font-headline font-bold text-2xl ${totalGasto > totalMeta ? 'text-error' : 'text-on-surface'}`}>
                          {formatCurrency(totalGasto)}
                        </p>
                        <MetaBar gasto={totalGasto} meta={totalMeta} />
                      </div>
                      <div className="p-5 rounded-xl bg-surface-container-low">
                        <p className="font-label text-[10px] uppercase tracking-widest text-on-surface-variant mb-2">Categorias Excedidas</p>
                        <p className={`font-headline font-bold text-2xl ${catExcedidas > 0 ? 'text-error' : 'text-primary-fixed'}`}>
                          {catExcedidas}
                        </p>
                        <p className="text-on-surface-variant text-xs mt-1">
                          {catExcedidas === 0 ? '✓ Tudo dentro do orçamento' : 'Atenção: metas ultrapassadas'}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Seção Despesas */}
                  {despesasCat.length > 0 && (
                    <section className="mb-8">
                      <div className="flex items-center gap-2 mb-4">
                        <Icon name="arrow_downward" className="text-error text-sm" />
                        <h3 className="font-headline font-bold text-on-surface">Despesas por Categoria</h3>
                        <span className="ml-auto font-label text-[10px] uppercase tracking-widest text-on-surface-variant">
                          {despesasCat.length} categorias
                        </span>
                      </div>
                      <div className="space-y-3">
                        {despesasCat
                          .sort((a, b) => b.gasto - a.gasto)
                          .map(cat => (
                            <CatMetaCard key={cat.id} cat={cat} formatCurrency={formatCurrency} />
                          ))}
                      </div>
                    </section>
                  )}

                  {/* Seção Receitas */}
                  {catSpending.filter(c => c.tipo === 'receita').length > 0 && (
                    <section>
                      <div className="flex items-center gap-2 mb-4">
                        <Icon name="arrow_upward" className="text-primary-fixed text-sm" />
                        <h3 className="font-headline font-bold text-on-surface">Receitas por Categoria</h3>
                      </div>
                      <div className="space-y-3">
                        {catSpending
                          .filter(c => c.tipo === 'receita')
                          .sort((a, b) => b.gasto - a.gasto)
                          .map(cat => (
                            <CatMetaCard key={cat.id} cat={cat} formatCurrency={formatCurrency} />
                          ))}
                      </div>
                    </section>
                  )}

                  {catSpending.length === 0 && (
                    <div className="py-20 text-center bg-surface-container-low rounded-xl border border-dashed border-outline-variant/20">
                      <Icon name="track_changes" className="text-on-surface-variant/40 text-4xl mb-4" />
                      <p className="text-on-surface-variant text-sm mb-2">Nenhuma categoria criada ainda.</p>
                      <button
                        onClick={() => setIsCategoriasOpen(true)}
                        className="text-primary-fixed text-xs font-bold uppercase tracking-widest hover:underline"
                      >
                        Gerenciar Categorias
                      </button>
                    </div>
                  )}
                </>
              )}
            </motion.div>
          )}
        </AnimatePresence>

      </main>

      <AnimatePresence>
        {isCategoriasOpen && (
          <GerenciarCategorias onClose={() => setIsCategoriasOpen(false)} />
        )}
      </AnimatePresence>

      {pagamentoTx && (
        <ModalPagamento
          transacao={pagamentoTx}
          contas={contas}
          onClose={() => setPagamentoTx(null)}
          onConfirm={handlePagamento}
          loading={loadingPagamento}
        />
      )}

      {/* Modal Preview de Importação */}
      <AnimatePresence>
        {importPreview && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
            onClick={() => !importLoading && setImportPreview(null)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 20 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="w-full max-w-2xl bg-surface-container rounded-2xl shadow-2xl overflow-hidden"
              onClick={e => e.stopPropagation()}
            >
              {/* Header */}
              <div className="flex items-center gap-3 p-6 border-b border-outline-variant/10">
                <div className="w-10 h-10 rounded-xl bg-amber-500/10 flex items-center justify-center">
                  <Icon name="upload_file" className="text-amber-500 text-[20px]" />
                </div>
                <div>
                  <h3 className="font-headline font-bold text-on-surface">Prévia da Importação</h3>
                  <p className="text-on-surface-variant text-xs">{importPreview.length} transações encontradas</p>
                </div>
                {!importLoading && (
                  <button
                    onClick={() => setImportPreview(null)}
                    className="ml-auto p-1.5 rounded-lg hover:bg-surface-container-highest text-on-surface-variant transition-colors"
                  >
                    <Icon name="close" className="text-[18px]" />
                  </button>
                )}
              </div>

              {/* Tabela preview */}
              <div className="overflow-auto max-h-80">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-surface-container-high">
                    <tr>
                      {['Data', 'Descrição', 'Categoria', 'Tipo', 'Valor', 'Status'].map(h => (
                        <th key={h} className="text-left px-4 py-2.5 font-label text-[9px] uppercase tracking-widest text-on-surface-variant border-b border-outline-variant/10">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {importPreview.slice(0, 50).map((r, i) => (
                      <tr key={i} className="border-b border-outline-variant/5 hover:bg-surface-container-high/50 transition-colors">
                        <td className="px-4 py-2.5 text-on-surface-variant">{r.data_vencimento}</td>
                        <td className="px-4 py-2.5 text-on-surface font-medium max-w-[180px] truncate">{r.descricao}</td>
                        <td className="px-4 py-2.5 text-on-surface-variant">{r.categoria_nome}</td>
                        <td className="px-4 py-2.5">
                          <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase ${
                            r.tipo === 'RECEBER'
                              ? 'bg-primary-fixed/10 text-primary-fixed'
                              : 'bg-error/10 text-error'
                          }`}>
                            {r.tipo === 'RECEBER' ? 'Receita' : 'Despesa'}
                          </span>
                        </td>
                        <td className={`px-4 py-2.5 font-headline font-bold ${r.tipo === 'RECEBER' ? 'text-primary-fixed' : 'text-error'}`}>
                          {Number(r.valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase ${
                            r.status === 'PAGO'
                              ? 'bg-primary-fixed/10 text-primary-fixed'
                              : 'bg-surface-container-highest text-on-surface-variant'
                          }`}>
                            {r.status === 'PAGO' ? 'Pago' : 'Pendente'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {importPreview.length > 50 && (
                  <p className="text-center text-on-surface-variant text-xs py-3">
                    + {importPreview.length - 50} linhas não exibidas
                  </p>
                )}
              </div>

              {/* Erro */}
              {importError && (
                <div className="mx-6 mt-4 p-3 rounded-xl bg-error/10 border border-error/20 flex items-center gap-2">
                  <Icon name="error_outline" className="text-error text-[18px] flex-shrink-0" />
                  <p className="text-error text-xs">{importError}</p>
                </div>
              )}

              {/* Aviso */}
              <div className="mx-6 mt-4 p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-start gap-2">
                <Icon name="info_outline" className="text-amber-500 text-[16px] flex-shrink-0 mt-0.5" />
                <p className="text-amber-600 dark:text-amber-400 text-xs leading-relaxed">
                  As transações serão adicionadas ao seu histórico. Categorias não reconhecidas serão importadas sem categoria.
                </p>
              </div>

              {/* Ações */}
              <div className="flex gap-3 p-6">
                <button
                  onClick={() => setImportPreview(null)}
                  disabled={importLoading}
                  className="flex-1 py-3 rounded-xl border border-outline-variant/20 text-on-surface-variant text-xs font-bold uppercase tracking-widest hover:bg-surface-container-high transition-colors disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  onClick={handleConfirmImport}
                  disabled={importLoading}
                  className="flex-1 py-3 rounded-xl bg-primary-fixed text-on-primary text-xs font-bold uppercase tracking-widest hover:brightness-110 transition-all disabled:opacity-60 flex items-center justify-center gap-2"
                >
                  {importLoading ? (
                    <>
                      <div className="w-4 h-4 border-2 border-on-primary/30 border-t-on-primary rounded-full animate-spin" />
                      Importando...
                    </>
                  ) : (
                    <>
                      <Icon name="check_circle" className="text-sm" />
                      Importar {importPreview.length} registros
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};

export default Financeiro;
