import { useEffect, useMemo, useState } from 'react';
import { readSheet } from 'read-excel-file/browser';
import { api, cloudConfigured, cloudMode, guestRead, productionCloudMisconfigured, readSession, refreshSession, revokeSession, saveSession, signIn, supabaseConfigError, type CloudSession, type MemberRole } from './cloud';
import { deleteReceipt, RECEIPT_MAX_BYTES, signedReceiptUrl, uploadReceipt, validateReceipt } from './receipts';

type Block = 'A' | 'B' | 'C';
type Expense = { id: string; date: string; month: string; paidBy: Block; vendor: string; category: string; amount: number; notes: string; receiptPath?: string | null };
type Config = Record<Block, number>;
type ExpenseImportRow = Omit<Expense, 'id'>;
type WorkbookImportResult = { entries: ExpenseImportRow[]; skipped: Record<string, number>; warnings: Record<string, number>; incomeRows: number };
type PositionRow = { block: Block; flats: number; paid: number; share: number; net: number };
type Settlement = { from: Block; to: Block; amount: number };
type MonthReport = { month: string; total: number; entries: Expense[]; rows: PositionRow[]; settlements: Settlement[] };
const DEFAULT_CONFIG: Config = { A: 70, B: 85, C: 60 };
const STORAGE_KEY = 'society-finance-manager-v1';
const localMode = !import.meta.env.PROD && !cloudMode;
const blocks: Block[] = ['A', 'B', 'C'];
const categories = ['Security', 'Electricity', 'Water', 'Staff Salary', 'Gardening', 'Housekeeping', 'Repairs & Maintenance', 'Other'];
const money = (n: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(n);
const assetPath = (path: string) => `${import.meta.env.BASE_URL}${path.replace(/^\//, '')}`;
const normalizeHeader = (value: string) => value.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"' && quoted && text[i + 1] === '"') { cell += '"'; i++; }
    else if (char === '"' && quoted) quoted = false;
    else if (char === '"' && cell.trim() === '') quoted = true;
    else if (char === '"') cell += char;
    else if (char === ',' && !quoted) { row.push(cell); cell = ''; }
    else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += char;
  }
  if (quoted) throw new Error('The CSV contains an unclosed quoted field.');
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(v => v.trim()));
}
function readTextFile(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('The selected file could not be read. Try saving it in Files or Downloads and select it again.'));
    reader.readAsText(file, 'UTF-8');
  });
}
function parseExpenseCsv(text: string): ExpenseImportRow[] {
  const [rawHeaders, ...records] = parseCsv(text);
  if (!rawHeaders?.length) throw new Error('The file is empty.');
  const headers = rawHeaders.map(normalizeHeader);
  const findColumn = (...names: string[]) => headers.findIndex(h => names.includes(h));
  const dateCol = findColumn('date', 'transactiondate');
  const payerCol = findColumn('paidbyblock', 'blockpaid', 'paidby');
  const vendorCol = findColumn('vendorpayee', 'vendor', 'payee');
  const categoryCol = findColumn('category', 'expensecategory');
  const amountCol = findColumn('amountinr', 'amount', 'amountrupees');
  const notesCol = findColumn('notes', 'description');
  if ([dateCol, payerCol, vendorCol, categoryCol, amountCol].some(i => i < 0)) {
    throw new Error('Required columns: Date, Paid by block, Vendor / Payee, Category, Amount (INR). Download the template for the expected format.');
  }
  const errors: string[] = [];
  const parsed = records.map((record, index) => {
    const rowNo = index + 2;
    const rawDate = record[dateCol]?.trim() ?? '';
    let date = rawDate;
    const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(rawDate);
    if (dmy) date = `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
    const dateCheck = !!dateMatch && new Date(Date.UTC(Number(dateMatch[1]), Number(dateMatch[2]) - 1, Number(dateMatch[3]))).toISOString().slice(0, 10) === date;
    const payer = (record[payerCol] ?? '').trim().toUpperCase().replace(/^BLOCK\s*/, '') as Block;
    const vendor = (record[vendorCol] ?? '').trim();
    const category = (record[categoryCol] ?? '').trim();
    const rawAmount = (record[amountCol] ?? "").trim().replace(/,/g, "").replace(/^(?:INR|Rs\.?|\u20b9)\s*/i, "");
    const amount = Number(rawAmount);
    const notes = notesCol >= 0 ? (record[notesCol] ?? '').trim() : '';
    const problems: string[] = [];
    if (!dateCheck) problems.push('valid date (YYYY-MM-DD or DD/MM/YYYY)');
    if (!blocks.includes(payer)) problems.push('Paid by block A, B, or C');
    if (!vendor) problems.push('Vendor / Payee');
    if (!category) problems.push('Category');
    if (!/^\d+(\.\d{1,2})?$/.test(rawAmount) || !Number.isFinite(amount) || amount <= 0 || !Number.isSafeInteger(Math.round(amount * 100))) problems.push('positive amount with at most 2 decimals');
    if (vendor.length > 200) problems.push('Vendor / Payee up to 200 characters');
    if (category.length > 100) problems.push('Category up to 100 characters');
    if (notes.length > 2000) problems.push('Notes up to 2,000 characters');
    if (problems.length) { errors.push(`Row ${rowNo}: ${problems.join(', ')}`); return null; }
    return { date, month: date.slice(0, 7), paidBy: payer, vendor, category, amount, notes };
  });
  if (errors.length) throw new Error(errors.slice(0, 8).join("\n") + (errors.length > 8 ? "\nAnd " + (errors.length - 8) + " more invalid rows." : ""));
  if (!parsed.length) throw new Error('No expense rows were found in the file.');
  return parsed as ExpenseImportRow[];
}
function workbookDate(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  if (typeof value === 'number' && Number.isFinite(value)) {
    const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86_400_000);
    return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
  }
  if (typeof value !== 'string') return null;
  const text = value.trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text);
  const ordinal = /^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\s+(\d{4})$/i.exec(text);
  let normalized: string | null = null;
  if (iso) normalized = `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  else if (dmy) normalized = `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  else if (ordinal) {
    const month = new Date(`${ordinal[2]} 1, 2000 UTC`);
    if (!Number.isNaN(month.getTime())) normalized = `${ordinal[3]}-${String(month.getUTCMonth() + 1).padStart(2, '0')}-${ordinal[1].padStart(2, '0')}`;
  }
  if (!normalized) return null;
  const parts = normalized.split('-').map(Number);
  const checked = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return checked.toISOString().slice(0, 10) === normalized ? normalized : null;
}
function parseSocietyWorkbook(rows: unknown[][]): WorkbookImportResult {
  if (!rows.length) throw new Error('The workbook is empty.');
  const headers = rows[0].map(value => normalizeHeader(String(value ?? '')));
  const column = (...names: string[]) => headers.findIndex(header => names.includes(header));
  const debitCol = column('expensesdebit', 'expense', 'debit');
  const creditCol = column('incomecredit', 'income', 'credit');
  const vendorCol = column('particulars', 'vendorpayee', 'vendor');
  const categoryCol = column('category', 'expensecategory');
  const commentsCol = column('comments', 'notes', 'description');
  const dateCol = column('dateddmmyyyy', 'date', 'transactiondate');
  const monthCol = column('monthmonthyyyy', 'month');
  const payerCol = column('blockspent', 'paidbyblock', 'paidby');
  if ([debitCol, vendorCol, payerCol].some(index => index < 0)) {
    throw new Error('This workbook does not have the expected expense register columns (Expenses (Debit), Particulars, and Block spent).');
  }
  const result: WorkbookImportResult = { entries: [], skipped: {}, warnings: {}, incomeRows: 0 };
  const skip = (reason: string) => { result.skipped[reason] = (result.skipped[reason] ?? 0) + 1; };
  const warn = (reason: string) => { result.warnings[reason] = (result.warnings[reason] ?? 0) + 1; };
  rows.slice(1).forEach(row => {
    const rawDebit = row[debitCol];
    const rawCredit = creditCol >= 0 ? row[creditCol] : null;
    if ((rawDebit === null || rawDebit === undefined || String(rawDebit).trim() === '') && Number(rawCredit) > 0) { result.incomeRows++; return; }
    if (rawDebit === null || rawDebit === undefined || String(rawDebit).trim() === '') return;
    const amountText = String(rawDebit).replace(/,/g, "").replace(/^(?:INR|Rs\.?|\u20b9)\s*/i, "");
    const amount = Number(amountText);
    if (!/^\d+(\.\d{1,2})?$/.test(amountText) || !Number.isFinite(amount) || amount <= 0 || !Number.isSafeInteger(Math.round(amount * 100))) { skip('invalid or missing debit amount'); return; }
    const rawVendor = String(row[vendorCol] ?? '').trim();
    const rawCategory = categoryCol >= 0 ? String(row[categoryCol] ?? '').trim() : '';
    const rawDate = dateCol >= 0 ? row[dateCol] : null;
    const fallbackDate = monthCol >= 0 ? row[monthCol] : null;
    const date = workbookDate(rawDate) ?? workbookDate(fallbackDate);
    if (!date) { skip('missing or ambiguous transaction date'); return; }
    let payerText = String(payerCol >= 0 ? row[payerCol] ?? '' : '').trim();
    let payerMatch = /^Block\s*([ABC])$/i.exec(payerText);
    if (!payerMatch) payerMatch = /\bpaid\s+by\s+([ABC])\s*Block\b/i.exec(rawVendor);
    const payer = payerMatch?.[1].toUpperCase() as Block | undefined;
    if (!payer || !blocks.includes(payer)) { skip(`unmapped paying block: ${payerText || 'blank'}`); return; }
    const details = `${rawVendor} ${rawCategory}`;
    if (/(?:\bto\s*block\s*[ABC]\b|\bpaid\s+to\s+block\s*[ABC]\b|\bblock\s*[ABC]\s+(?:due|dues|excess|balance)\b)/i.test(details)) { skip('inter-block transfer or dues entry'); return; }
    const comments = commentsCol >= 0 ? String(row[commentsCol] ?? '').trim() : '';
    const vendor = rawVendor || 'Unspecified payee';
    const category = rawCategory || 'Uncategorized';
    if (vendor.length > 200 || category.length > 100 || comments.length > 2000) { skip('vendor, category, or notes exceed allowed text limits'); return; }
    result.entries.push({ date, month: date.slice(0, 7), paidBy: payer, vendor, category, amount, notes: comments });
    if (!rawVendor) warn('source row has no payee; imported as Unspecified payee');
  });
  return result;
}
function calculateSettlements(rows: PositionRow[]): Settlement[] {
  const debtors = rows.filter(r => r.net < -0.005).map(r => ({ block: r.block, amount: -r.net }));
  const creditors = rows.filter(r => r.net > 0.005).map(r => ({ block: r.block, amount: r.net }));
  const result: Settlement[] = [];
  let i = 0, j = 0;
  while (i < debtors.length && j < creditors.length) {
    const amount = Math.min(debtors[i].amount, creditors[j].amount);
    if (amount > 0.005) result.push({ from: debtors[i].block, to: creditors[j].block, amount });
    debtors[i].amount -= amount; creditors[j].amount -= amount;
    if (debtors[i].amount < 0.005) i++;
    if (creditors[j].amount < 0.005) j++;
  }
  return result;
}
const currentMonth = new Date().toISOString().slice(0, 7);
const monthLabel = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

function App() {
  const [session, setSession] = useState<CloudSession | null>(() => cloudMode ? readSession() : null);
  const [guestMode, setGuestMode] = useState(false);
  const [role, setRole] = useState<MemberRole | null>(null);
  const [cloudLoading, setCloudLoading] = useState(cloudConfigured);
  const [cloudError, setCloudError] = useState('');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [configSaving, setConfigSaving] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [importMessage, setImportMessage] = useState('');
  const [cleanupPhrase, setCleanupPhrase] = useState('');
  const [cleanupBusy, setCleanupBusy] = useState(false);
  const [cleanupMessage, setCleanupMessage] = useState('');
  const [expenses, setExpenses] = useState<Expense[]>(() => { if (!localMode) return []; try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); } catch { return []; } });
  const [config, setConfig] = useState<Config>(() => { if (!localMode) return DEFAULT_CONFIG; try { return { ...DEFAULT_CONFIG, ...JSON.parse(localStorage.getItem('society-config-v1') || '{}') }; } catch { return DEFAULT_CONFIG; } });
  const [month, setMonth] = useState(currentMonth);
  const [tab, setTab] = useState<'dashboard' | 'payments' | 'reports' | 'consolidated' | 'settings'>('dashboard');
  const [selectedExportMonths, setSelectedExportMonths] = useState<string[]>([]);
  const [consolidatedFromMonth, setConsolidatedFromMonth] = useState('');
  const [consolidatedToMonth, setConsolidatedToMonth] = useState('');
  const [form, setForm] = useState({ date: `${currentMonth}-01`, paidBy: 'A' as Block, vendor: '', category: 'Other', amount: '', notes: '' });
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptBusy, setReceiptBusy] = useState(false);
  const [receiptProgress, setReceiptProgress] = useState(0);
  const [receiptMessage, setReceiptMessage] = useState('');

  useEffect(() => { if (localMode) localStorage.setItem(STORAGE_KEY, JSON.stringify(expenses)); }, [expenses]);
  useEffect(() => { if (localMode) localStorage.setItem('society-config-v1', JSON.stringify(config)); }, [config]);

  useEffect(() => {
    const handleAuthRequired = () => {
      setSession(null); setRole(null); setExpenses([]); setConfig(DEFAULT_CONFIG);
      setEditingExpenseId(null); setCloudLoading(false);
      setCloudError('Your sign-in session has expired. Please sign in again.');
    };
    window.addEventListener('green-hills-auth-required', handleAuthRequired);
    return () => window.removeEventListener('green-hills-auth-required', handleAuthRequired);
  }, []);

  useEffect(() => {
    if (!cloudMode || !cloudConfigured) return;
    if (!session) { setCloudLoading(false); setRole(null); setExpenses([]); return; }
    let cancelled = false;
    setCloudLoading(true); setCloudError('');
    (async () => {
      try {
        const freshSession = await refreshSession(session);
        if (freshSession !== session) { saveSession(freshSession); setSession(freshSession); }
        const members = await api<{ role: MemberRole; active: boolean }[]>(`app_members?select=role,active&user_id=eq.${encodeURIComponent(freshSession.user.id)}&limit=1`, freshSession);
        if (!members.length || !members[0].active) throw new Error('This account has no active Green Hills membership. Ask an administrator to invite and assign your role.');
        const [cloudExpenses, cloudConfig] = await Promise.all([
          api<any[]>(`expenses?select=id,transaction_date,accounting_month,paid_by_block,vendor,category,amount_paise,notes,receipt_path&order=transaction_date.desc,created_at.desc`, freshSession),
          api<any[]>(`society_config?select=block_a_flats,block_b_flats,block_c_flats&id=eq.true&limit=1`, freshSession),
        ]);
        if (cancelled) return;
        setRole(members[0].role);
        setExpenses(cloudExpenses.map(row => ({ id: row.id, date: row.transaction_date, month: row.accounting_month, paidBy: row.paid_by_block, vendor: row.vendor, category: row.category, amount: Number(row.amount_paise) / 100, notes: row.notes || '', receiptPath: row.receipt_path || null })));
        if (cloudConfig[0]) setConfig({ A: cloudConfig[0].block_a_flats, B: cloudConfig[0].block_b_flats, C: cloudConfig[0].block_c_flats });
      } catch (err) {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : 'Unable to load shared society data.';
        if (!readSession()) { setSession(null); setRole(null); }
        setCloudError(message);
      } finally { if (!cancelled) setCloudLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [session]);

  useEffect(() => {
    if (!cloudMode || !cloudConfigured || !session) return;
    let cancelled = false;
    const verifyMembership = async () => {
      try {
        const members = await api<{ role: MemberRole; active: boolean }[]>(`app_members?select=role,active&user_id=eq.${encodeURIComponent(session.user.id)}&limit=1`, session);
        if (cancelled) return;
        if (!members.length || !members[0].active) {
          const activeSession = readSession() || session;
          saveSession(null); void revokeSession(activeSession);
          setSession(null); setRole(null); setExpenses([]); setConfig(DEFAULT_CONFIG);
          setCloudError('This account no longer has active Green Hills membership. Contact the administrator.');
          return;
        }
        setRole(members[0].role);
      } catch {
        // A transient network failure does not grant access; database RLS still guards every read and write.
      }
    };
    const onFocus = () => { void verifyMembership(); };
    const interval = window.setInterval(() => { void verifyMembership(); }, 120_000);
    window.addEventListener('focus', onFocus);
    return () => { cancelled = true; window.clearInterval(interval); window.removeEventListener('focus', onFocus); };
  }, [session]);

  async function handleSignIn(event: React.FormEvent) {
    event.preventDefault(); setLoginBusy(true); setCloudLoading(true); setCloudError('');
    try { const next = await signIn(loginEmail.trim(), loginPassword); saveSession(next); setSession(next); setLoginPassword(''); }
    catch (err) { setCloudError(err instanceof Error ? err.message : 'Unable to sign in. Please try again.'); setLoginPassword(''); setCloudLoading(false); }
    finally { setLoginBusy(false); }
  }
  async function handleGuestAccess() {
    if (!cloudConfigured || cloudLoading) return;
    setCloudLoading(true); setCloudError(''); setGuestMode(true);
    try {
      const [guestExpenses, guestConfig] = await Promise.all([
        guestRead<Array<{ id: string; transaction_date: string; accounting_month: string; paid_by_block: Block; vendor: string; category: string; amount_paise: number }>>('expenses'),
        guestRead<Array<{ block_a_flats: number; block_b_flats: number; block_c_flats: number }>>('society_config'),
      ]);
      setExpenses(guestExpenses.map(row => ({
        id: row.id, date: row.transaction_date, month: row.accounting_month, paidBy: row.paid_by_block,
        vendor: row.vendor, category: row.category, amount: Number(row.amount_paise) / 100, notes: '', receiptPath: null,
      })));
      if (guestConfig[0]) setConfig({ A: guestConfig[0].block_a_flats, B: guestConfig[0].block_b_flats, C: guestConfig[0].block_c_flats });
      const months = [...new Set(guestExpenses.map(row => row.accounting_month))].sort();
      if (months.length) setMonth(months[months.length - 1]);
    } catch (err) {
      setGuestMode(false);
      setCloudError(err instanceof Error ? err.message : 'The public report could not be loaded.');
    } finally { setCloudLoading(false); }
  }
  function signOut() {
    const activeSession = readSession() || session;
    saveSession(null); setSession(null); setRole(null); setExpenses([]); setConfig(DEFAULT_CONFIG);
    setGuestMode(false); setEditingExpenseId(null); setCloudError(''); setCloudLoading(false);
    void revokeSession(activeSession);
  }
  const canEditExpenses = localMode || (cloudConfigured && Boolean(session) && (role === 'admin' || role === 'treasurer'));
  const canEditConfig = localMode || (cloudConfigured && Boolean(session) && role === 'admin');
  const canCleanupExpenses = localMode || (cloudConfigured && Boolean(session) && role === 'admin');

  const monthExpenses = useMemo(() => expenses.filter(e => e.month === month), [expenses, month]);
  const totalFlats = blocks.reduce((s, b) => s + config[b], 0);
  const availableMonths = useMemo(() => [...new Set(expenses.map(e => e.month))].sort().reverse(), [expenses]);
  const monthReports = useMemo<MonthReport[]>(() => availableMonths.map(reportMonth => {
    const entries = expenses.filter(e => e.month === reportMonth);
    const reportTotal = entries.reduce((sum, expense) => sum + expense.amount, 0);
    const reportRows = blocks.map(block => {
      const paid = entries.filter(e => e.paidBy === block).reduce((sum, expense) => sum + expense.amount, 0);
      const share = totalFlats > 0 ? reportTotal * config[block] / totalFlats : 0;
      return { block, flats: config[block], paid, share, net: paid - share };
    });
    return { month: reportMonth, total: reportTotal, entries, rows: reportRows, settlements: calculateSettlements(reportRows) };
  }), [availableMonths, expenses, config, totalFlats]);
  const total = monthExpenses.reduce((s, e) => s + e.amount, 0);
  const rows = blocks.map(block => {
    const paid = monthExpenses.filter(e => e.paidBy === block).reduce((s, e) => s + e.amount, 0);
    const share = totalFlats > 0 ? total * config[block] / totalFlats : 0;
    return { block, flats: config[block], paid, share, net: paid - share };
  });
  const settlements = calculateSettlements(rows);

  async function addExpense(e: React.FormEvent) {
    e.preventDefault(); setError('');
    if (!canEditExpenses) { setError('Your member account is read-only.'); return; }
    const amount = Number(form.amount);
    if (!form.date || !/^\d{4}-\d{2}-\d{2}$/.test(form.date) || !form.vendor.trim() || form.vendor.trim().length > 200 || form.category.trim().length > 100 || form.notes.trim().length > 2000 || !/^\d+(?:\.\d{1,2})?$/.test(form.amount.trim()) || !Number.isFinite(amount) || amount <= 0 || !Number.isSafeInteger(Math.round(amount * 100))) { setError('Check the date, vendor (up to 200 characters), category (up to 100 characters), notes (up to 2,000 characters), and positive amount with up to 2 decimal places.'); return; }
    const id = editingExpenseId || crypto.randomUUID();
    const existing = expenses.find(item => item.id === id);
    const entry: Expense = { id, date: form.date, month: form.date.slice(0, 7), paidBy: form.paidBy, vendor: form.vendor.trim(), category: form.category, amount: Math.round(amount * 100) / 100, notes: form.notes.trim(), receiptPath: existing?.receiptPath || null };
    if (receiptFile && !cloudConfigured) { setError('Receipt attachments require the shared Supabase member portal.'); return; }
    if (receiptFile) {
      try { validateReceipt(receiptFile); }
      catch (err) { setError(err instanceof Error ? err.message : 'This receipt file is not supported.'); return; }
    }
    let uploadedPath: string | null = null;
    setReceiptBusy(true); setReceiptMessage('');
    try {
      if (receiptFile) {
        setReceiptMessage('Preparing secure upload…');
        uploadedPath = await uploadReceipt(receiptFile, id, percent => { setReceiptProgress(percent); setReceiptMessage(`Uploading receipt: ${percent}%`); });
        entry.receiptPath = uploadedPath;
      }
      const payload = { transaction_date: entry.date, accounting_month: entry.month, paid_by_block: entry.paidBy, vendor: entry.vendor, category: entry.category, amount_paise: Math.round(entry.amount * 100), notes: entry.notes, receipt_path: entry.receiptPath || null };
      if (cloudConfigured && session) {
        if (editingExpenseId) {
          const updated = await api<unknown[]>(`expenses?id=eq.${encodeURIComponent(editingExpenseId)}`, session, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(payload) });
          if (!updated?.length) throw new Error('The expense was not changed. It may have been deleted or your edit access was removed.');
        }
        else await api('expenses', session, { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ id: entry.id, ...payload }) });
      }
      setExpenses(prev => editingExpenseId ? prev.map(existing => existing.id === entry.id ? entry : existing) : [entry, ...prev]); setMonth(entry.month); setForm({ ...form, vendor: '', amount: '', notes: '' }); setEditingExpenseId(null); setReceiptFile(null); setReceiptMessage(''); setReceiptProgress(0); setTab('payments');
    } catch (err) {
      if (uploadedPath && uploadedPath !== existing?.receiptPath && session) {
        try { await deleteReceipt(uploadedPath); } catch (cleanupError) { console.error('Could not clean up unattached private receipt', cleanupError); }
      }
      setError(err instanceof Error ? err.message : 'Could not save expense to the shared ledger.');
    } finally { setReceiptBusy(false); }
  }
  async function removeExpense(id: string) {
    if (!canEditExpenses) { alert('Your active member role does not allow expense changes.'); return; }
    try {
      if (cloudConfigured && session) {
        const deleted = await api<unknown[]>(`expenses?id=eq.${encodeURIComponent(id)}`, session, { method: 'DELETE', headers: { Prefer: 'return=representation' } });
        if (!deleted?.length) throw new Error('The expense was not deleted. It may have already been removed or your edit access was removed.');
      }
      setExpenses(prev => prev.filter(entry => entry.id !== id));
      if (editingExpenseId === id) { setEditingExpenseId(null); setForm({ date: `${currentMonth}-01`, paidBy: 'A', vendor: '', category: 'Other', amount: '', notes: '' }); }
    } catch (err) { alert(err instanceof Error ? err.message : 'Could not delete expense.'); }
  }
  function editExpense(entry: Expense) {
    if (!canEditExpenses) return;
    setEditingExpenseId(entry.id);
    setReceiptFile(null); setReceiptMessage(''); setReceiptProgress(0);
    setForm({ date: entry.date, paidBy: entry.paidBy, vendor: entry.vendor, category: entry.category, amount: entry.amount.toFixed(2), notes: entry.notes });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  async function openReceipt(path: string) {
    const popup = window.open('about:blank', '_blank');
    try {
      if (!popup) throw new Error('Your browser blocked the receipt window. Allow pop-ups for this site and try again.');
      popup.opener = null;
      popup.document.title = 'Opening receipt…';
      popup.document.body.textContent = 'Opening your private receipt…';
      popup.location.href = await signedReceiptUrl(path);
    } catch (err) {
      popup?.close();
      setCloudError(err instanceof Error ? err.message : 'Could not open receipt. Check your connection and try again.');
    }
  }
  async function changeBlockCount(block: Block, count: number) {
    const normalizedCount = Number.isFinite(count) ? Math.min(10000, Math.max(1, Math.trunc(count))) : 1;
    const next = { ...config, [block]: normalizedCount };
    setConfig(next);
  }
  async function saveBlockConfig() {
    if (!cloudConfigured || !session) return;
    if (!canEditConfig) { setCloudError('Only an active administrator can update block configuration.'); return; }
    if (blocks.some(block => !Number.isInteger(config[block]) || config[block] < 1 || config[block] > 10000)) {
      setCloudError('Each block must have between 1 and 10,000 flats.'); return;
    }
    setConfigSaving(true); setCloudError('');
    try {
      const updated = await api<unknown[]>('society_config?id=eq.true', session, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ block_a_flats: config.A, block_b_flats: config.B, block_c_flats: config.C, updated_by: session.user.id }) });
      if (!updated?.length) throw new Error('Block counts were not saved. Please verify administrator access.');
    }
    catch (err) { setCloudError(err instanceof Error ? err.message : 'Could not save block configuration.'); }
    finally { setConfigSaving(false); }
  }
  function exportCsv() {
    const header = ['Date','Month','Paid by block','Vendor / Payee','Category','Amount (INR)','Notes'];
    downloadCsv(monthExpenses, `green-hills-expenses-${month}.csv`, header);
  }
  function downloadCsv(entries: Expense[], filename: string, header = ['Date','Month','Paid by block','Vendor / Payee','Category','Amount (INR)','Notes']) {
    const lines = [header, ...entries.map(e => [e.date,e.month,`Block ${e.paidBy}`,e.vendor,e.category,e.amount,e.notes])];
    const csv = lines.map(row => row.map(v => `"${String(v).replaceAll('"','""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' })); const a = document.createElement('a'); a.href = url; a.download = filename; a.click(); URL.revokeObjectURL(url);
  }
  function exportAllMonthsCsv() {
    downloadCsv([...expenses].sort((a, b) => a.date.localeCompare(b.date)), 'green-hills-expenses-all-months.csv');
  }
  function exportSelectedMonthsCsv() {
    const selected = expenses.filter(e => selectedExportMonths.includes(e.month)).sort((a, b) => a.date.localeCompare(b.date));
    if (selected.length) downloadCsv(selected, 'green-hills-expenses-selected-months.csv');
  }
  function downloadImportTemplate() {
    const csv = 'Date,Paid by block,Vendor / Payee,Category,Amount (INR),Notes\n2026-01-15,A,Electricity Board,Electricity,12500.00,January bill\n';
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a'); a.href = url; a.download = 'green-hills-expense-import-template.csv'; a.click(); URL.revokeObjectURL(url);
  }
  async function importExpenses(file?: File) {
    if (!file) return;
    if (!canEditExpenses) { alert('Your member account is read-only.'); return; }
    if (importBusy) return;
    setImportBusy(true);
    setImportMessage('');
    try {
      if (!file.size) throw new Error('The selected file is empty.');
      if (file.size > 15 * 1024 * 1024) throw new Error('For mobile reliability, choose a file smaller than 15 MB.');
      const fileName = file.name.toLowerCase();
      if (!fileName.endsWith('.xlsx') && !fileName.endsWith('.csv')) throw new Error('Choose an .xlsx workbook or .csv file. Older .xls files are not supported; save them as .xlsx or CSV first.');
      let imported: ExpenseImportRow[];
      let report = '';
      if (fileName.endsWith('.xlsx')) {
        const result = parseSocietyWorkbook(await readSheet(file));
        imported = result.entries;
        const skippedCount = Object.values(result.skipped).reduce((sum, count) => sum + count, 0);
        const skipped = Object.entries(result.skipped).map(([reason, count]) => "- " + count + " " + reason).join(String.fromCharCode(10));
        const warnings = Object.entries(result.warnings).map(([reason, count]) => "- " + count + " " + reason).join(String.fromCharCode(10));
        report = [skippedCount ? `Excluded debit rows (${skippedCount}):\n${skipped}` : '', result.incomeRows ? `Ignored income/credit rows: ${result.incomeRows}` : '', warnings ? `Review after import:\n${warnings}` : ''].filter(Boolean).join('\n\n');
        if (!imported.length) { setImportMessage(`No common expense rows could be imported.${report ? `\n\n${report}` : ''}`); return; }
      } else {
        imported = parseExpenseCsv(await readTextFile(file));
      }
      const prompt = `Import ${imported.length} expense row${imported.length === 1 ? '' : 's'} from ${file.name}? Existing entries will be kept.${report ? `\n\n${report}` : ''}`;
      if (!confirm(prompt)) return;
      const entries = imported.map(e => ({ ...e, id: crypto.randomUUID() }));
      if (cloudConfigured && session) {
        await api('expenses', session, { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(entries.map(entry => ({ id: entry.id, transaction_date: entry.date, accounting_month: entry.month, paid_by_block: entry.paidBy, vendor: entry.vendor, category: entry.category, amount_paise: Math.round(entry.amount * 100), notes: entry.notes }))) });
      }
      setExpenses(prev => [...entries, ...prev]);
      setMonth(entries[0].month);
      setImportMessage(`Imported ${entries.length} expenses successfully.${report ? `\n\n${report}` : ''}`);
    } catch (error) {
      setImportMessage(`Could not import file: ${error instanceof Error ? error.message : 'Invalid spreadsheet or CSV file.'}`);
    } finally { setImportBusy(false); }
  }
  async function clearExpenseData() {
    if (!canCleanupExpenses || cleanupBusy) return;
    if (cleanupPhrase.trim() !== 'CLEAR ALL EXPENSES') return;
    if (!expenses.length) {
      setCleanupMessage('There are no expense records to clear.');
      return;
    }
    const count = expenses.length;
    setCleanupBusy(true);
    setCleanupMessage('');
    try {
      if (cloudConfigured && session) {
        await api('expenses?id=not.is.null', session, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
      } else if (!localMode) {
        throw new Error('Shared expense cleanup is not configured.');
      }
      setExpenses([]);
      setCleanupPhrase('');
      setCleanupMessage(`Cleared ${count} expense record${count === 1 ? '' : 's'}. Audit history and society settings were retained.`);
    } catch (err) {
      setCleanupMessage(err instanceof Error ? `Cleanup failed: ${err.message}` : 'Cleanup failed. Please try again.');
    } finally {
      setCleanupBusy(false);
    }
  }
  function backup() {
    const blob = new Blob([JSON.stringify({ version: 1, config, expenses }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = 'green-hills-mega-city-finance-backup.json'; a.click(); URL.revokeObjectURL(url);
  }
  function restore(file?: File) {
    if (cloudMode) { alert('JSON restore is disabled for the shared ledger. Import an approved Excel or CSV expense register instead.'); return; }
    if (!file) return; const reader = new FileReader(); reader.onload = () => { try { const data = JSON.parse(String(reader.result)); if (!Array.isArray(data.expenses) || !data.config) throw new Error('Invalid backup'); setExpenses(data.expenses); setConfig({ ...DEFAULT_CONFIG, ...data.config }); alert('Backup restored.'); } catch { alert('Could not restore: invalid backup file.'); } }; reader.readAsText(file);
  }

  if (productionCloudMisconfigured) return <AuthFrame><section className="auth-card"><BrandLogo/><p className="eyebrow">MEMBER PORTAL</p><h1>Secure hosting setup required</h1><p className="muted">This production build is not configured for authenticated shared access. Local browser mode is disabled here. Configure VITE_APP_MODE=cloud and valid Supabase project credentials in the hosting environment.</p></section></AuthFrame>;
  if (cloudMode && !cloudConfigured) return <AuthFrame><section className="auth-card"><BrandLogo/><p className="eyebrow">MEMBER PORTAL</p><h1>Hosting setup required</h1><p className="muted">{supabaseConfigError || 'Shared mode is enabled, but the Supabase settings are missing or invalid.'}</p></section></AuthFrame>;
  if (cloudMode && cloudLoading) return <AuthFrame><section className="auth-card"><BrandLogo/><p className="eyebrow">MEMBER PORTAL</p><h1>{guestMode ? 'Loading public reports' : 'Loading shared ledger'}</h1><p className="muted">{guestMode ? 'Loading the public read-only society expense report.' : 'Checking your membership and loading the society\'s shared expenses.'}</p><div className="loading-bar" aria-label="Loading"/></section></AuthFrame>;
  if (cloudMode && !session && !guestMode) return <AuthFrame><form className="auth-card" onSubmit={handleSignIn}><BrandLogo/><p className="eyebrow">MEMBER PORTAL</p><h1>Welcome back</h1><p className="muted">Sign in to view the shared society finance reports.</p><label>Email<input type="email" autoComplete="username" maxLength={254} autoCapitalize="none" spellCheck={false} value={loginEmail} onChange={e => setLoginEmail(e.target.value)} required/></label><label>Password<input type="password" autoComplete="current-password" maxLength={256} value={loginPassword} onChange={e => setLoginPassword(e.target.value)} required/></label>{cloudError && <p className="error" role="alert">{cloudError}</p>}<button className="primary" type="submit" disabled={loginBusy}>{loginBusy ? 'Signing in…' : 'Sign in'}</button><div className="auth-divider"><span>or</span></div><button className="secondary guest-login-button" type="button" onClick={() => void handleGuestAccess()} disabled={cloudLoading}>Continue as guest</button><small>Guest mode is read-only and shows live society expense reports publicly. Notes, receipts, member accounts, and audit history stay private. Accounts are invitation-only for editing access.</small></form></AuthFrame>;
  if (cloudMode && session && !role) return <AuthFrame><section className="auth-card"><BrandLogo/><p className="eyebrow">MEMBER PORTAL</p><h1>{cloudError.includes('membership') || cloudError.includes('active Green Hills') ? 'Membership required' : 'Could not load the shared ledger'}</h1><p className="muted">{cloudError || 'This account is not assigned an active society role.'}</p><button className="secondary" onClick={signOut}>Sign out</button></section></AuthFrame>;

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><img src={assetPath('assets/green-hills-mark.svg')} alt="" className="brand-mark"/><div className="brand-copy"><strong>GREEN HILLS<br/>MEGA CITY</strong><small>COMMUNITY FINANCE</small></div></div>
      <div className="nav-label">WORKSPACE</div>
      <nav aria-label="Main navigation">
      {(['dashboard','payments','reports','consolidated','settings'] as const).map(t => <button key={t} type="button" className={`nav-button ${tab === t ? 'active' : ''}`} aria-current={tab === t ? 'page' : undefined} onClick={() => setTab(t)}><span className="nav-icon"><NavIcon name={t}/></span><span>{({dashboard:'Dashboard',payments:'Payments & expenses',reports:'Reports & settlement',consolidated:'Consolidated reports',settings:'Settings & backup'})[t]}</span></button>)}
      </nav>
      <div className="sidebar-bottom"><div className="account-chip"><span className="account-avatar">{(session?.user.email?.[0] || 'G').toUpperCase()}</span><span className="account-details"><strong>{guestMode ? 'Guest viewer' : cloudConfigured ? session?.user.email : 'Local workspace'}</strong><small>{guestMode ? 'Public read-only view' : cloudConfigured ? `${role} account` : 'Data stored in this browser'}</small></span>{cloudConfigured && (session || guestMode) && <button className="signout-button" onClick={signOut} aria-label={guestMode ? 'Exit guest view' : 'Sign out'} title={guestMode ? 'Exit guest view' : 'Sign out'}>↗</button>}</div><div className="sidebar-tagline">Together We Grow, Together We Live.</div></div>
    </aside>
    <main className="main"><header className="topbar"><div className="page-heading"><div className="eyebrow"><span className="eyebrow-dot"/> GREEN HILLS MEGA CITY <span className="breadcrumb-separator">/</span> COMMUNITY FINANCE</div><h1>{({dashboard:'Dashboard',payments:'Payments & expenses',reports:'Reports & settlement',consolidated:'Consolidated reports',settings:'Settings & backup'})[tab]}</h1><p>{guestMode ? 'Public read-only access to shared society expenses.' : 'Manage shared costs and keep every block in the picture.'}</p></div><div className="topbar-actions">{tab !== "consolidated" && <label className="month-picker"><span>REPORTING MONTH</span><input type="month" value={month} onChange={e => setMonth(e.target.value)}/></label>}<div className="header-account" title={guestMode ? 'Guest viewer' : session?.user.email || 'Green Hills member'}>{(session?.user.email?.[0] || 'G').toUpperCase()}</div></div></header>      {tab === 'dashboard' && <>
        <section className="welcome"><div className="welcome-copy"><span className="pill"><span className="pill-mark"/> {guestMode ? 'PUBLIC READ-ONLY VIEW' : 'MONTHLY OVERVIEW'}</span><h2>Shared costs.<br/><span>Clearer together.</span></h2><p>{monthLabel(month)} · A simple view of community expenses, block contributions, and settlement suggestions.</p></div><div className="welcome-actions"><div className="hero-metric"><span>THIS MONTH'S SPEND</span><strong>{money(total)}</strong><small>{monthExpenses.length} expense entries</small></div><button className="primary" onClick={() => setTab('payments')}><span aria-hidden="true">{canEditExpenses ? '＋' : '→'}</span> {canEditExpenses ? 'Add an expense' : 'View expenses'}</button></div><div className="hero-hills" aria-hidden="true"/></section>
        <section className="stats"><Stat label="Total common expenses" value={money(total)} hint={`${monthExpenses.length} recorded entries`}/><Stat label="Total flats" value={String(totalFlats)} hint="Across all 3 blocks"/><Stat label="Blocks in credit" value={String(rows.filter(r => r.net > .005).length)} hint="Paid more than allocated share"/></section>
        <Panel title="Block-wise monthly position" subtitle="Payments compared with each block's share of common expenses"><div className="table-wrap"><table><thead><tr><th>Block</th><th>Flats</th><th>Paid by block</th><th>Allocated share</th><th>Net position</th></tr></thead><tbody>{rows.map(r => <tr key={r.block}><td><BlockTag block={r.block}/></td><td>{r.flats}</td><td>{money(r.paid)}</td><td>{money(r.share)}</td><td className={r.net >= 0 ? 'positive' : 'negative'}>{r.net >= 0 ? '+' : '-'}{money(Math.abs(r.net))}<small>{r.net >= 0 ? 'Receivable' : 'Payable'}</small></td></tr>)}</tbody></table></div></Panel>
        <Panel title="Settlement guidance" subtitle="Suggested transfers to balance this month's common expenses"><SettlementList items={settlements}/></Panel>
      </>}
      {cloudError && <div className="cloud-banner" role="alert">{cloudError}</div>}
      {tab === 'payments' && <>{canEditExpenses && <Panel title="Import expenses from Excel or CSV" subtitle="Upload an .xlsx workbook or CSV expense register to add multiple entries at once"><div className="import-actions"><label className="file-button">Choose .xlsx or .csv file<input aria-label="Choose an Excel workbook or CSV expense file" type="file" accept=".csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={importBusy} onChange={e => { void importExpenses(e.target.files?.[0]); e.currentTarget.value = ''; }}/></label><button className="secondary" type="button" onClick={downloadImportTemplate}>Download CSV template</button><p className="muted">CSV requires Date, Paid by block (A/B/C), Vendor / Payee, Category, Amount (INR), and optional Notes. Excel workbooks matching the Green Hills expense register are supported. Income and inter-block dues are excluded and shown for review. Existing expenses are kept. On your phone, choose Files or Downloads when prompted.</p><p className="import-status" role="status" aria-live="polite">{importBusy ? "Reading and importing file…" : importMessage}</p></div></Panel>}{!canEditExpenses && <div className="readonly-banner">You have read-only access. A treasurer or administrator manages expense entries.</div>}<div className="content-grid">{canEditExpenses && <Panel title={editingExpenseId ? "Edit payment / expense" : "Add a payment / expense"} subtitle={editingExpenseId ? "Update this expense. The change is audit logged." : "Record a common expense paid by one of the blocks"}><form className="expense-form" onSubmit={addExpense}><label>Date<input type="date" value={form.date} onChange={e => setForm({...form,date:e.target.value})} required/></label><label>Paid by block<select value={form.paidBy} onChange={e => setForm({...form,paidBy:e.target.value as Block})}>{blocks.map(b=><option key={b} value={b}>Block {b}</option>)}</select></label><label>Vendor / payee<input maxLength={200} value={form.vendor} onChange={e => setForm({...form,vendor:e.target.value})} placeholder="e.g. Electricity board" required/></label><label>Expense category<select value={form.category} onChange={e => setForm({...form,category:e.target.value})}>{categories.map(c=><option key={c}>{c}</option>)}</select></label><label>Amount (INR)<input type="number" min="0.01" step="0.01" value={form.amount} onChange={e => setForm({...form,amount:e.target.value})} placeholder="0.00" required/></label><label>Notes (optional)<textarea value={form.notes} onChange={e => setForm({...form,notes:e.target.value})} placeholder="Bill reference or additional details" maxLength={2000} rows={3}/></label>
          {cloudConfigured && <fieldset className="receipt-picker"><legend>Receipt attachment (optional)</legend><p>PDF, JPG, PNG, HEIC, or HEIF · up to {RECEIPT_MAX_BYTES / 1024 / 1024} MB. Private to Green Hills members.</p><div className="receipt-picker-actions"><label className="file-button">{receiptFile ? 'Choose another file' : 'Choose from Gallery or Files'}<input type="file" accept=".pdf,.jpg,.jpeg,.png,.heic,.heif,application/pdf,image/jpeg,image/png,image/heic,image/heif" disabled={receiptBusy} onChange={e => { const file = e.currentTarget.files?.[0]; setError(''); if (file) { try { validateReceipt(file); setReceiptFile(file); setReceiptMessage('Ready to upload when you save the expense.'); } catch (err) { setReceiptFile(null); setError(err instanceof Error ? err.message : 'Unsupported receipt file.'); } } e.currentTarget.value = ''; }}/></label><label className="file-button">Use camera<input type="file" accept="image/*" capture="environment" disabled={receiptBusy} onChange={e => { const file = e.currentTarget.files?.[0]; setError(''); if (file) { try { validateReceipt(file); setReceiptFile(file); setReceiptMessage('Camera image ready to upload when you save the expense.'); } catch (err) { setReceiptFile(null); setError(err instanceof Error ? err.message : 'Unsupported camera image.'); } } e.currentTarget.value = ''; }}/></label></div>{receiptFile && <div className="receipt-selected"><span>{receiptFile.name} ({(receiptFile.size / 1024 / 1024).toFixed(1)} MB)</span><button className="text-button" type="button" disabled={receiptBusy} onClick={() => { setReceiptFile(null); setReceiptMessage(''); }}>Remove</button></div>}{editingExpenseId && expenses.find(item => item.id === editingExpenseId)?.receiptPath && <p className="muted">An existing receipt is attached. Choosing a new file will replace the expense link.</p>}<p className="receipt-status" role="status" aria-live="polite">{receiptMessage}</p></fieldset>}
          {error && <p className="error" role="alert">{error}</p>}<div className="form-actions"><button className="primary" type="submit" disabled={receiptBusy}>{receiptBusy ? `Uploading ${receiptProgress}%…` : editingExpenseId ? "Save changes" : "Save expense"}</button>{editingExpenseId && <button className="secondary" type="button" disabled={receiptBusy} onClick={()=>{setEditingExpenseId(null);setReceiptFile(null);setReceiptMessage('');setForm({...form,vendor:"",amount:"",notes:""});}}>Cancel edit</button>}</div></form></Panel>}
        <Panel title={`${monthLabel(month)} entries`} subtitle="All expenses recorded for the selected month"><div className="table-wrap"><table><thead><tr><th>Date</th><th>Paid by</th><th>Vendor / payee</th><th>Category</th><th>Amount</th><th></th></tr></thead><tbody>{monthExpenses.length ? monthExpenses.map(e=><tr key={e.id}><td>{e.date}</td><td><BlockTag block={e.paidBy}/></td><td>{e.vendor}{e.notes && <small>{e.notes}</small>}{e.receiptPath && <button className="receipt-link" type="button" onClick={() => { void openReceipt(e.receiptPath!); }}>View receipt</button>}</td><td>{e.category}</td><td>{money(e.amount)}</td><td>{canEditExpenses && <div className="row-actions"><button className="text-button" type="button" onClick={()=>editExpense(e)}>Edit</button><button className="icon-button" title="Delete entry" aria-label="Delete expense" onClick={()=>{if(confirm("Delete this expense entry? The change will be recorded in the audit history.")) removeExpense(e.id);}}>X</button></div>}</td></tr>) : <tr><td colSpan={6} className="empty">No expenses recorded for this month.</td></tr>}</tbody></table></div></Panel></div></>}
      {tab === 'reports' && <><div className="report-actions"><div><h2>{monthLabel(month)} report</h2><p>Block-wise allocation, payments, excess and settlement.</p></div><button className="secondary" onClick={exportCsv}>Export selected month CSV</button></div><Panel title="Monthly block-wise report" subtitle={`Total common expenses: ${money(total)} | Allocation based on ${totalFlats} flats`}><div className="table-wrap"><table><thead><tr><th>Block</th><th>Flat count</th><th>Allocation %</th><th>Expense share</th><th>Paid amount</th><th>Excess / shortfall</th><th>Status</th></tr></thead><tbody>{rows.map(r=><tr key={r.block}><td><BlockTag block={r.block}/></td><td>{r.flats}</td><td>{totalFlats ? (r.flats/totalFlats*100).toFixed(2)+'%' : '--'}</td><td>{money(r.share)}</td><td>{money(r.paid)}</td><td className={r.net>=0?'positive':'negative'}>{r.net >= 0 ? '+' : '-'}{money(Math.abs(r.net))}</td><td><span className={`status ${r.net>=-.005?'credit':'due'}`}>{r.net>=-.005?'Receivable':'Payable'}</span></td></tr>)}</tbody></table></div></Panel><Panel title="Who pays whom?" subtitle="Suggested settlement transfers for the selected month"><SettlementList items={settlements}/></Panel><Panel title="Expense details" subtitle="Line-item audit trail"><div className="table-wrap"><table><thead><tr><th>Date</th><th>Block paid</th><th>Vendor</th><th>Category</th><th>Amount</th></tr></thead><tbody>{monthExpenses.length?monthExpenses.map(e=><tr key={e.id}><td>{e.date}</td><td>Block {e.paidBy}</td><td>{e.vendor}</td><td>{e.category}</td><td>{money(e.amount)}</td></tr>):<tr><td colSpan={5} className="empty">No data for this month.</td></tr>}</tbody></table></div></Panel></>}
      {tab === 'consolidated' && <ConsolidatedPage reports={monthReports} months={availableMonths} config={config} fromMonth={consolidatedFromMonth || availableMonths[availableMonths.length - 1] || ''} toMonth={consolidatedToMonth || availableMonths[0] || ''} onFromMonthChange={value => { setConsolidatedFromMonth(value); const end = consolidatedToMonth || availableMonths[0] || ''; if (end && value > end) setConsolidatedToMonth(value); }} onToMonthChange={value => { setConsolidatedToMonth(value); const start = consolidatedFromMonth || availableMonths[availableMonths.length - 1] || ''; if (start && value < start) setConsolidatedFromMonth(value); }} onShowAllMonths={() => { setConsolidatedFromMonth(''); setConsolidatedToMonth(''); }} selectedMonths={selectedExportMonths} onToggleMonth={m => setSelectedExportMonths(prev => prev.includes(m) ? prev.filter(x => x !== m) : [...prev, m])} onSelectAll={() => setSelectedExportMonths(availableMonths)} onClearSelection={() => setSelectedExportMonths([])} onExportAll={exportAllMonthsCsv} onExportSelected={exportSelectedMonthsCsv} />}
      {tab === 'settings' && <div className="content-grid"><Panel title="Block configuration" subtitle={canEditConfig ? 'Update flat counts for the whole society' : 'Only an administrator can change block configuration'}><div className="settings-form">{blocks.map(b=><label key={b}>Block {b}: number of flats<input type="number" min="1" max="10000" step="1" value={config[b]} disabled={!canEditConfig} onChange={e=>changeBlockCount(b,Number(e.target.value))}/></label>)}<div className="total-line">Total flats <strong>{totalFlats}</strong></div>{canEditConfig && cloudConfigured && <button className="primary" type="button" disabled={configSaving} onClick={saveBlockConfig}>{configSaving ? 'Saving…' : 'Save block counts'}</button>}<p className="muted">Changing flat counts recalculates allocation percentages for all months. Existing expense entries are retained.</p></div></Panel><Panel title="Data backup" subtitle={cloudMode ? 'Download a copy of the shared society ledger' : 'Keep a copy of your local accounting data'}><div className="backup-actions"><button className="primary" onClick={backup}>Download full JSON backup</button>{!cloudMode && <label className="file-button">Restore JSON backup<input type="file" accept="application/json" onChange={e=>restore(e.target.files?.[0])}/></label>}<p className="muted">{cloudMode ? 'Shared data is stored in the society database. Database permissions control each member access; use provider backups plus periodic exports.' : 'This starter version stores information in the current browser only. Export backups regularly.'}</p></div></Panel>{canCleanupExpenses && <Panel title="Clear expense records" subtitle="Reset the ledger before testing another spreadsheet import"><div className="backup-actions cleanup-panel"><p className="cleanup-warning">This permanently removes all {expenses.length} expense record{expenses.length === 1 ? '' : 's'} from the ledger. Download a backup first. Audit history and society settings are retained.</p><label className="cleanup-confirm-label">Type <strong>CLEAR ALL EXPENSES</strong> to enable this action<input value={cleanupPhrase} onChange={e=>{setCleanupPhrase(e.target.value);setCleanupMessage('');}} autoComplete="off" spellCheck={false} placeholder="CLEAR ALL EXPENSES" disabled={cleanupBusy}/></label><button className="secondary danger" type="button" disabled={cleanupBusy || !expenses.length || cleanupPhrase.trim() !== 'CLEAR ALL EXPENSES'} onClick={() => void clearExpenseData()}>{cleanupBusy ? 'Clearing expenses…' : `Clear ${expenses.length} expense${expenses.length === 1 ? '' : 's'}`}</button><p className="import-status" role="status" aria-live="polite">{cleanupMessage}</p></div></Panel>}</div>}
      <footer>GREEN HILLS MEGA CITY · TOGETHER WE GROW, TOGETHER WE LIVE · {cloudConfigured ? 'Shared member portal' : 'Local browser app'} · Verify figures before transfers.</footer>
    </main>
  </div>;
}
type NavigationName = 'dashboard' | 'payments' | 'reports' | 'consolidated' | 'settings';
function NavIcon({ name }: { name: NavigationName }) {
  const shared = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  if (name === 'dashboard') return <svg viewBox="0 0 24 24" aria-hidden="true" {...shared}><rect x="3.5" y="3.5" width="7" height="7" rx="1.7"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.7"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.7"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.7"/></svg>;
  if (name === 'payments') return <svg viewBox="0 0 24 24" aria-hidden="true" {...shared}><path d="M6 3.8h12a1.8 1.8 0 0 1 1.8 1.8v14.6L16 17.8l-4 2.4-4-2.4-3.8 2.4V5.6A1.8 1.8 0 0 1 6 3.8Z"/><path d="M8 8h8M8 12h8"/></svg>;
  if (name === 'reports') return <svg viewBox="0 0 24 24" aria-hidden="true" {...shared}><path d="M4 19.5h16M6.5 16V11m5 5V5.5m5 10.5v-7"/><path d="m5.5 8 5.8-3.5 4.8 4 3.3-2"/></svg>;
  if (name === 'consolidated') return <svg viewBox="0 0 24 24" aria-hidden="true" {...shared}><path d="M4 7h13l-2.5-2.5M20 17H7l2.5 2.5"/><path d="M17 4.5 19.5 7 17 9.5M7 14.5 4.5 17 7 19.5"/></svg>;
  return <svg viewBox="0 0 24 24" aria-hidden="true" {...shared}><path d="M4 7h9m4 0h3M4 17h3m4 0h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg>;
}
function BrandLogo() { return <><img className="auth-logo auth-logo-desktop" src={assetPath('assets/green-hills-logo.svg')} alt="Green Hills Mega City — Together We Grow, Together We Live"/><img className="auth-logo auth-logo-mobile" src={assetPath('assets/green-hills-mobile.svg')} alt="Green Hills Mega City — Together We Grow, Together We Live"/></>; }
function AuthFrame({ children }: { children: React.ReactNode }) {
  return <main className="auth-screen"><section className="auth-brand-panel"><img className="auth-brand-symbol" src={assetPath('assets/green-hills-mark.svg')} alt=""/><p className="eyebrow">THE NEIGHBORHOOD, IN BALANCE</p><h2>Good communities<br/>grow together.</h2><p>One trusted place to follow shared costs, block contributions, and community reports.</p><div className="auth-brand-footer"><span/>Together We Grow, Together We Live.</div></section>{children}</main>;
}

type ConsolidatedPageProps = {
  reports: MonthReport[];
  months: string[];
  config: Config;
  fromMonth: string;
  toMonth: string;
  onFromMonthChange: (month: string) => void;
  onToMonthChange: (month: string) => void;
  onShowAllMonths: () => void;
  selectedMonths: string[];
  onToggleMonth: (month: string) => void;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onExportAll: () => void;
  onExportSelected: () => void;
};
function ConsolidatedPage({reports,months,config,fromMonth,toMonth,onFromMonthChange,onToMonthChange,onShowAllMonths,selectedMonths,onToggleMonth,onSelectAll,onClearSelection,onExportAll,onExportSelected}:ConsolidatedPageProps) {
  const periodReports = reports.filter(report => report.month >= fromMonth && report.month <= toMonth);
  const expenses = periodReports.flatMap(report => report.entries);
  const total = periodReports.reduce((sum, report) => sum + report.total, 0);
  const totalFlats = blocks.reduce((sum, block) => sum + config[block], 0);
  const consolidatedRows: PositionRow[] = blocks.map(block => {
    const paid = expenses.filter(expense => expense.paidBy === block).reduce((sum, expense) => sum + expense.amount, 0);
    const share = totalFlats > 0 ? total * config[block] / totalFlats : 0;
    return { block, flats: config[block], paid, share, net: paid - share };
  });
  const consolidatedSettlements = calculateSettlements(consolidatedRows);
  const positions = periodReports.flatMap(report => report.rows.map(row => ({...row, month: report.month})));
  const transfers = periodReports.flatMap(report => report.settlements.map(settlement => ({...settlement, month: report.month})));
  return <>
    <div className="report-actions consolidated-heading"><div><h2>{fromMonth && toMonth ? `${monthLabel(fromMonth)} to ${monthLabel(toMonth)} consolidated report` : 'All-month consolidated report'}</h2><p>Combined block balances and settlement suggestions for the selected period.</p></div><button className="primary" onClick={onExportAll} disabled={!months.length}>Export all months</button></div>
    <Panel title="Choose consolidated period" subtitle="Select the first and last month to calculate combined excess and settlement"><div className="period-filter"><label>From month<select value={fromMonth} onChange={e=>onFromMonthChange(e.target.value)} disabled={!months.length}>{months.slice().reverse().map(m=><option key={m} value={m}>{monthLabel(m)}</option>)}</select></label><label>To month<select value={toMonth} onChange={e=>onToMonthChange(e.target.value)} disabled={!months.length}>{months.slice().reverse().map(m=><option key={m} value={m}>{monthLabel(m)}</option>)}</select></label><button className="secondary" type="button" onClick={onShowAllMonths} disabled={!months.length}>Show all months</button></div></Panel>
    <section className="stats"><Stat label="Common expenses in period" value={money(total)} hint={`${expenses.length} recorded entries`}/><Stat label="Months in period" value={String(periodReports.length)} hint="With recorded expenses"/><Stat label="Combined settlement transfers" value={String(consolidatedSettlements.length)} hint="Calculated for the selected period"/></section>
    <Panel title="Export selected months" subtitle="Choose one or more months to export only those expense entries"><div className="month-export-tools"><div className="month-export-actions"><button className="secondary" type="button" onClick={onSelectAll} disabled={!months.length}>Select all</button><button className="text-button" type="button" onClick={onClearSelection} disabled={!selectedMonths.length}>Clear selection</button><button className="primary" type="button" onClick={onExportSelected} disabled={!selectedMonths.length}>Export selected ({selectedMonths.length})</button></div>{months.length ? <div className="month-export-list">{months.map(m=><label key={m} className="month-option"><input type="checkbox" checked={selectedMonths.includes(m)} onChange={()=>onToggleMonth(m)}/><span>{monthLabel(m)}</span></label>)}</div> : <div className="empty-state">No expense months are available to export yet.</div>}</div></Panel>
    <Panel title="Consolidated excess and shortfall by block" subtitle="Combined position across all recorded months. Positive is receivable; negative is payable."><div className="table-wrap"><table><thead><tr><th>Block</th><th>Flats</th><th>Total paid</th><th>Consolidated allocated share</th><th>Consolidated excess / shortfall</th><th>Status</th></tr></thead><tbody>{consolidatedRows.map(row=><tr key={row.block}><td><BlockTag block={row.block}/></td><td>{row.flats}</td><td>{money(row.paid)}</td><td>{money(row.share)}</td><td className={row.net >= 0 ? 'positive' : 'negative'}>{row.net >= 0 ? '+' : '-'}{money(Math.abs(row.net))}</td><td><span className={`status ${row.net > .005 ? 'credit' : row.net < -.005 ? 'due' : 'balanced'}`}>{row.net > .005 ? 'Receivable' : row.net < -.005 ? 'Payable' : 'Balanced'}</span></td></tr>)}</tbody></table></div></Panel>
    <Panel title="Consolidated settlement suggestions" subtitle="Suggested transfers that balance the combined all-month positions"><div className="table-wrap"><table><thead><tr><th>Paying block</th><th>Receiving block</th><th>Suggested amount</th><th>Instruction</th></tr></thead><tbody>{consolidatedSettlements.length ? consolidatedSettlements.map((transfer,index)=><tr key={`${transfer.from}-${transfer.to}-${index}`}><td><BlockTag block={transfer.from}/></td><td><BlockTag block={transfer.to}/></td><td>{money(transfer.amount)}</td><td>Block {transfer.from} pays Block {transfer.to}</td></tr>) : <tr><td colSpan={4} className="empty">No consolidated settlement suggestion is required.</td></tr>}</tbody></table></div></Panel>
    <Panel title="Monthly excess and shortfall by block" subtitle="Positive net positions are receivable; negative positions are payable"><div className="table-wrap"><table><thead><tr><th>Month</th><th>Block</th><th>Flats</th><th>Paid by block</th><th>Allocated share</th><th>Excess / shortfall</th><th>Status</th></tr></thead><tbody>{positions.length ? positions.map((row,index)=><tr key={`${row.month}-${row.block}-${index}`}><td>{monthLabel(row.month)}</td><td><BlockTag block={row.block}/></td><td>{row.flats}</td><td>{money(row.paid)}</td><td>{money(row.share)}</td><td className={row.net >= 0 ? 'positive' : 'negative'}>{row.net >= 0 ? '+' : '-'}{money(Math.abs(row.net))}</td><td><span className={`status ${row.net > .005 ? 'credit' : row.net < -.005 ? 'due' : 'balanced'}`}>{row.net > .005 ? 'Receivable' : row.net < -.005 ? 'Payable' : 'Balanced'}</span></td></tr>) : <tr><td colSpan={7} className="empty">Add expenses to see monthly block positions.</td></tr>}</tbody></table></div></Panel>
    <Panel title="Who pays whom, by month" subtitle="Suggestions reconcile each month's positive and negative positions"><div className="table-wrap"><table><thead><tr><th>Month</th><th>Paying block</th><th>Receiving block</th><th>Suggested amount</th><th>Instruction</th></tr></thead><tbody>{transfers.length ? transfers.map((transfer,index)=><tr key={`${transfer.month}-${transfer.from}-${transfer.to}-${index}`}><td>{monthLabel(transfer.month)}</td><td><BlockTag block={transfer.from}/></td><td><BlockTag block={transfer.to}/></td><td>{money(transfer.amount)}</td><td>Block {transfer.from} pays Block {transfer.to}</td></tr>) : <tr><td colSpan={5} className="empty">No settlement suggestions for the recorded months.</td></tr>}</tbody></table></div></Panel>
    <p className="report-disclaimer">Consolidated settlement suggestions balance all recorded months together. They are not records of completed payments. Monthly suggestions remain separate.</p>
  </>;
}
function Stat({label,value,hint}:{label:string;value:string;hint:string}) { return <div className="stat-card"><span>{label}</span><strong>{value}</strong><small>{hint}</small></div>; }
function Panel({title,subtitle,children}:{title:string;subtitle:string;children:React.ReactNode}) { return <section className="panel"><div className="panel-heading"><div><h3>{title}</h3><p>{subtitle}</p></div></div>{children}</section>; }
function BlockTag({block}:{block:Block}) { return <span className={`block-tag block-${block}`}>Block {block}</span>; }
function SettlementList({items}:{items:{from:Block;to:Block;amount:number}[]}) { return items.length ? <div className="settlements">{items.map((s,i)=><div className="settlement" key={i}><div><BlockTag block={s.from}/><span className="arrow">pays</span><BlockTag block={s.to}/></div><strong>{money(s.amount)}</strong><small>Block {s.from} pays Block {s.to}</small></div>)}</div> : <div className="empty-state">No settlement is required for this month. Add expense entries to calculate the balances.</div>; }
export default App;
