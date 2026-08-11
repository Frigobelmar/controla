import React, { useState, useRef, forwardRef, useImperativeHandle } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import Icon from './Icon';
import { useAuth } from '../contexts/AuthContext';
import { getCategories, bulkImportTransactions } from '../lib/database';

/**
 * Componente headless de importação de planilha (Excel/CSV).
 * Não renderiza nenhum botão visível — expõe openFilePicker() e downloadTemplate()
 * via ref, para que cada tela use o gatilho visual que fizer sentido no seu layout.
 */
const ImportarPlanilha = forwardRef(({ onImported }, ref) => {
  const { user } = useAuth();
  const [importPreview, setImportPreview] = useState(null);
  const [importLoading, setImportLoading] = useState(false);
  const [importError, setImportError] = useState('');
  const [importSuccess, setImportSuccess] = useState(null);
  const fileInputRef = useRef(null);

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
    subCell.value = 'Preencha o arquivo seguindo as regras abaixo e importe na tela Finanças → Dados → Importar (ou em Ajustes → Importar Planilha)';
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
  };

  // ── Import Excel/CSV ────────────────────────────────────────────────────
  const handleFileSelect = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError('');
    setImportSuccess(null);

    try {
      const cats = await getCategories(user.id);
      const findCat = (nome) => cats.find(c =>
        c.nome.toLowerCase() === String(nome).toLowerCase().trim()
      );

      const xlsxMod = await import('xlsx');
      const XLSX = xlsxMod.default ?? xlsxMod;
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const wb = XLSX.read(ev.target.result, { type: 'binary', cellDates: true });
          const ws = wb.Sheets[wb.SheetNames[0]];
          const raw = XLSX.utils.sheet_to_json(ws, { defval: '' });

          const parseDate = (v) => {
            if (!v) return new Date().toISOString().split('T')[0];
            if (v instanceof Date) return v.toISOString().split('T')[0];
            const s = String(v).trim();
            if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
            const parts = s.split(/[/\-.]/);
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
            const get = (...names) => {
              const k = Object.keys(r).find(k => names.includes(k.toLowerCase()));
              return k ? r[k] : '';
            };

            const catNome = get('categoria', 'category', 'cat');
            const catMatch = findCat(catNome);
            return {
              _row: i + 2,
              descricao: get('descrição', 'descricao', 'description', 'desc') || `Importado #${i + 1}`,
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
        } catch (err) {
          setImportError('Erro ao ler o arquivo: ' + err.message);
        }
      };
      reader.readAsBinaryString(file);
    } catch (err) {
      setImportError('Erro ao preparar a importação: ' + err.message);
    }
    e.target.value = '';
  };

  const handleConfirmImport = async () => {
    if (!importPreview?.length) return;
    setImportLoading(true);
    try {
      await bulkImportTransactions(user.id, importPreview);
      const count = importPreview.length;
      setImportPreview(null);
      setImportSuccess(`${count} transaç${count === 1 ? 'ão importada' : 'ões importadas'} com sucesso.`);
      onImported?.(count);
    } catch (err) {
      setImportError(err.message || 'Erro ao importar. Tente novamente.');
    } finally {
      setImportLoading(false);
    }
  };

  useImperativeHandle(ref, () => ({
    openFilePicker: () => fileInputRef.current?.click(),
    downloadTemplate,
  }));

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        className="hidden"
        onChange={handleFileSelect}
      />

      {/* Sucesso (some sozinho) */}
      <AnimatePresence>
        {importSuccess && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            onAnimationComplete={() => {
              const t = setTimeout(() => setImportSuccess(null), 4000);
              return () => clearTimeout(t);
            }}
            className="fixed top-20 left-1/2 -translate-x-1/2 z-[100] px-5 py-3 rounded-xl bg-primary-fixed text-on-primary text-sm font-semibold shadow-2xl flex items-center gap-2"
          >
            <Icon name="check_circle" className="text-lg" />
            {importSuccess}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Erro avulso (fora do preview, ex.: leitura do arquivo falhou) */}
      <AnimatePresence>
        {importError && !importPreview && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="fixed top-20 left-1/2 -translate-x-1/2 z-[100] px-5 py-3 rounded-xl bg-error text-white text-sm font-semibold shadow-2xl flex items-center gap-2 max-w-[90vw]"
          >
            <Icon name="error" className="text-lg shrink-0" />
            <span className="truncate">{importError}</span>
            <button onClick={() => setImportError('')} className="ml-1 opacity-80 hover:opacity-100">
              <Icon name="close" className="text-base" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Modal Preview de Importação */}
      <AnimatePresence>
        {importPreview && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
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
                  <Icon name="error" className="text-error text-[18px] flex-shrink-0" />
                  <p className="text-error text-xs">{importError}</p>
                </div>
              )}

              {/* Aviso */}
              <div className="mx-6 mt-4 p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-start gap-2">
                <Icon name="info" className="text-amber-500 text-[16px] flex-shrink-0 mt-0.5" />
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
});

ImportarPlanilha.displayName = 'ImportarPlanilha';

export default ImportarPlanilha;
