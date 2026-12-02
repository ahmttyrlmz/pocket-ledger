export const CURRENCIES = Object.freeze(['EUR', 'USD', 'TRY', 'GBP']);
export const CATEGORIES = Object.freeze(['Food', 'Transport', 'Shopping', 'Home', 'Learning', 'Health', 'Travel', 'Leisure', 'Other']);
export const MAX_MINOR = 9999999999;
export const MAX_BACKUP_BYTES = 10 * 1024 * 1024;

export function parseAmount(value) {
  const text = String(value).trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) throw new Error('Enter a positive amount with up to two decimal places, using a dot.');
  const [whole, fraction = ''] = text.split('.');
  const minor = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(minor) || minor < 1 || minor > MAX_MINOR) throw new Error('Amount must be between 0.01 and 99,999,999.99.');
  return minor;
}

export function amountInput(minor) {
  if (!Number.isSafeInteger(minor)) throw new Error('Invalid amount.');
  return `${Math.floor(minor / 100)}.${String(minor % 100).padStart(2, '0')}`;
}

export function money(minor, currency = 'EUR') {
  if (!Number.isSafeInteger(minor) || !CURRENCIES.includes(currency)) throw new Error('Invalid money value.');
  return new Intl.NumberFormat('en-GB', {style: 'currency', currency}).format(minor / 100);
}

export function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.slice(0, 4) < '1900') return false;
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function isMonth(value) {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && value.slice(0, 4) >= '1900';
}

export function localDate(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function emptyData(currency = 'EUR') {
  if (!CURRENCIES.includes(currency)) throw new Error('Choose a supported currency.');
  return {version: 1, currency, transactions: [], budgets: []};
}

function record(value, message) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(message);
}

function exactKeys(value, keys, message) {
  if (Object.keys(value).some(key => !keys.includes(key))) throw new Error(message);
}

function validId(id) { return typeof id === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(id); }
function validMinor(value) { return Number.isSafeInteger(value) && value >= 1 && value <= MAX_MINOR; }

export function validateData(input) {
  record(input, 'Backup must be a JSON object.');
  exactKeys(input, ['version', 'currency', 'transactions', 'budgets'], 'Backup contains an unsupported field.');
  if (input.version !== 1) throw new Error('This backup version is not supported.');
  if (!CURRENCIES.includes(input.currency)) throw new Error('Backup currency is not supported.');
  if (!Array.isArray(input.transactions) || !Array.isArray(input.budgets)) throw new Error('Backup must contain transactions and budgets.');
  const ids = new Set();
  const transactions = input.transactions.map(item => {
    record(item, 'A transaction is invalid.');
    exactKeys(item, ['id', 'type', 'date', 'category', 'amountMinor', 'note', 'createdAt'], 'A transaction contains an unsupported field.');
    if (!validId(item.id) || ids.has(item.id)) throw new Error('Transaction IDs must be valid and unique.');
    ids.add(item.id);
    if (!['income', 'expense'].includes(item.type)) throw new Error('A transaction has an invalid type.');
    if (!isDate(item.date)) throw new Error('A transaction has an invalid date.');
    if (!CATEGORIES.includes(item.category)) throw new Error('A transaction has an unknown category.');
    if (!validMinor(item.amountMinor)) throw new Error('A transaction has an invalid amount.');
    if (typeof item.note !== 'string' || item.note.length > 500) throw new Error('A transaction note is invalid or longer than 500 characters.');
    if (typeof item.createdAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(item.createdAt) || !Number.isFinite(Date.parse(item.createdAt)) || new Date(item.createdAt).toISOString() !== item.createdAt) throw new Error('A transaction has an invalid creation timestamp.');
    return {id: item.id, type: item.type, date: item.date, category: item.category, amountMinor: item.amountMinor, note: item.note, createdAt: item.createdAt};
  });
  const budgetKeys = new Set();
  const budgets = input.budgets.map(item => {
    record(item, 'A budget is invalid.');
    exactKeys(item, ['month', 'category', 'amountMinor'], 'A budget contains an unsupported field.');
    if (!isMonth(item.month) || !CATEGORIES.includes(item.category) || !validMinor(item.amountMinor)) throw new Error('A budget has an invalid month, category, or amount.');
    const key = `${item.month}/${item.category}`;
    if (budgetKeys.has(key)) throw new Error('Each category can have only one budget per month.');
    budgetKeys.add(key);
    return {month: item.month, category: item.category, amountMinor: item.amountMinor};
  });
  safeSum(transactions.map(item => item.amountMinor));
  safeSum(budgets.map(item => item.amountMinor));
  return {version: 1, currency: input.currency, transactions, budgets};
}

export function parseBackup(text) {
  if (typeof text !== 'string' || new TextEncoder().encode(text).length > MAX_BACKUP_BYTES) throw new Error('Choose a JSON backup smaller than 10 MB.');
  let parsed;
  try { parsed = JSON.parse(text); } catch { throw new Error('This file is not valid JSON.'); }
  return validateData(parsed);
}

export function safeSum(values) {
  return values.reduce((sum, value) => {
    const next = sum + value;
    if (!Number.isSafeInteger(next)) throw new Error('The total exceeds the supported integer range.');
    return next;
  }, 0);
}

export function filterTransactions(transactions, {month = '', category = '', type = '', query = ''} = {}) {
  const normalized = query.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase().trim();
  return transactions.filter(item => (!month || item.date.startsWith(`${month}-`)) && (!category || item.category === category) && (!type || item.type === type) && (!normalized || `${item.note} ${item.category} ${item.date}`.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase().includes(normalized))).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
}

export function summarize(transactions, month) {
  const items = filterTransactions(transactions, {month});
  const income = safeSum(items.filter(item => item.type === 'income').map(item => item.amountMinor));
  const expenses = safeSum(items.filter(item => item.type === 'expense').map(item => item.amountMinor));
  const categories = CATEGORIES.map(category => ({category, amountMinor: safeSum(items.filter(item => item.type === 'expense' && item.category === category).map(item => item.amountMinor))})).filter(item => item.amountMinor > 0).sort((a, b) => b.amountMinor - a.amountMinor || a.category.localeCompare(b.category));
  return {income, expenses, balance: income - expenses, count: items.length, categories};
}

export function budgetProgress(data, month) {
  const summary = summarize(data.transactions, month);
  return data.budgets.filter(item => item.month === month).map(item => {
    const spent = summary.categories.find(category => category.category === item.category)?.amountMinor || 0;
    return {...item, spent, remaining: item.amountMinor - spent, percent: spent / item.amountMinor * 100};
  }).sort((a, b) => a.category.localeCompare(b.category));
}

export function setBudget(data, budget) {
  return validateData({...data, budgets: [...data.budgets.filter(item => !(item.month === budget.month && item.category === budget.category)), budget]});
}

function csvCell(value) {
  let text = String(value);
  // A leading apostrophe prevents spreadsheet formula execution, including after whitespace.
  if (/^[\s\u0000-\u001f]*[=+@-]/u.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export function toCSV(data, transactions = data.transactions) {
  const rows = [['Date', 'Type', 'Category', 'Amount', 'Currency', 'Note'], ...transactions.map(item => [item.date, item.type, item.category, amountInput(item.amountMinor), data.currency, item.note])];
  return '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function demoData(month = localDate().slice(0, 7), currency = 'EUR') {
  if (!isMonth(month)) throw new Error('Invalid demo month.');
  const rows = [
    ['income', '01', 'Other', 95000, 'Demo · part-time work'],
    ['expense', '02', 'Home', 28000, 'Demo · shared room'],
    ['expense', '03', 'Food', 3250, 'Demo · weekly groceries'],
    ['expense', '04', 'Transport', 1800, 'Demo · transit pass'],
    ['expense', '05', 'Learning', 2400, 'Demo · course book'],
    ['expense', '06', 'Food', 1200, 'Demo · lunch with friends'],
    ['expense', '07', 'Leisure', 1500, 'Demo · cinema'],
    ['expense', '08', 'Shopping', 3900, 'Demo · headphones'],
  ];
  return validateData({version: 1, currency, transactions: rows.map(([type, day, category, amountMinor, note], i) => ({id: `demo-${month}-${i}`, type, date: `${month}-${day}`, category, amountMinor, note, createdAt: `${month}-${day}T12:00:00.000Z`})), budgets: [{month, category: 'Food', amountMinor: 12000}, {month, category: 'Transport', amountMinor: 4000}, {month, category: 'Leisure', amountMinor: 5000}]});
}
