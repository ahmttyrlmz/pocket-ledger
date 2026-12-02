import {CURRENCIES, CATEGORIES, MAX_BACKUP_BYTES, amountInput, budgetProgress, demoData, emptyData, filterTransactions, isDate, isMonth, localDate, money, parseAmount, parseBackup, setBudget, summarize, toCSV, validateData} from './core.mjs';
import {openStorage, loadData, saveData} from './storage.mjs';

const $ = id => document.getElementById(id);
let state = {data: emptyData(), revision: 0};
let ready = false;
let working = false;
let selectedMonth = localDate().slice(0, 7);
let activeView = 'overview';
let editingId = null;
let entryType = 'expense';
let undoAction = null;
let toastTimer;
let installPrompt;
let confirmResolve;
const monthNames = new Intl.DateTimeFormat('en-GB', {month: 'long', year: 'numeric', timeZone: 'UTC'});
const dayNames = new Intl.DateTimeFormat('en-GB', {day: 'numeric', month: 'short', timeZone: 'UTC'});
const viewCopy = {
  overview: ['YOUR MONEY, AT A GLANCE', 'A little more clarity.'],
  activity: ['THE SMALL THINGS ADD UP', 'Every entry, in view.'],
  budgets: ['ROOM FOR WHAT MATTERS', 'A plan with breathing room.'],
  reports: ['TURN ENTRIES INTO INSIGHT', 'See the bigger picture.'],
  data: ['YOUR LEDGER BELONGS TO YOU', 'Keep it. Move it. Own it.'],
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function fmt(value) { return money(value, state.data.currency); }
function monthName() { return monthNames.format(new Date(`${selectedMonth}-01T12:00:00Z`)); }
function writeStatus(message) { $('save-state').textContent = message; }

function notify(message, error = false, undo = null) {
  clearTimeout(toastTimer);
  $('toast-message').textContent = message;
  $('toast').classList.toggle('error', error);
  $('toast').hidden = false;
  undoAction = undo;
  $('undo').hidden = !undo;
  if (!undo) toastTimer = setTimeout(() => { $('toast').hidden = true; }, 6500);
}

function lockWrites() {
  for (const button of document.querySelectorAll('[data-write]')) button.disabled = !ready || working;
  $('currency').disabled = !ready || working || state.data.transactions.length > 0 || state.data.budgets.length > 0;
}

async function mutate(transform, message) {
  if (!ready) { notify('Your local ledger is not ready. Reload to try again.', true); return false; }
  if (working) return false;
  working = true;
  lockWrites();
  writeStatus('Saving on this device…');
  try {
    const next = validateData(transform(structuredClone(state.data)));
    state = await saveData(next, state.revision);
    undoAction = null;
    $('undo').hidden = true;
    render();
    writeStatus(`Saved on this device · ${state.data.transactions.length} ${state.data.transactions.length === 1 ? 'entry' : 'entries'}`);
    if (message) notify(message);
    return true;
  } catch (error) {
    writeStatus('Changes were not saved. Your previous ledger is unchanged.');
    notify(error.message, true);
    if ($('entry-dialog').open) { $('entry-error').textContent = error.message; $('entry-error').hidden = false; }
    return false;
  } finally {
    working = false;
    lockWrites();
  }
}

function empty(target, title, description, action) {
  const wrapper = el('div', 'empty-state');
  wrapper.append(el('span', 'empty-mark', '+'), el('strong', '', title), el('p', '', description));
  if (action) {
    const button = el('button', 'secondary', action.label);
    button.type = 'button';
    button.addEventListener('click', action.run);
    wrapper.append(button);
  }
  target.replaceChildren(wrapper);
}

function transactionList(target, transactions, isRecent = false) {
  target.replaceChildren();
  if (!transactions.length) {
    empty(target, isRecent ? 'Your next chapter starts here.' : 'No entries to show.', isRecent ? 'Add an income or expense to start seeing your month.' : 'Try a different month or clear your filters.', {label: 'Add an entry', run: () => openEntry()});
    return;
  }
  for (const item of transactions) {
    const row = el('button', 'transaction');
    row.type = 'button';
    row.setAttribute('aria-label', `Edit ${item.type}, ${fmt(item.amountMinor)}, ${item.category}, ${item.note || item.date}`);
    const icon = el('span', `tx-icon ${item.type}`, item.type === 'income' ? '+' : item.category.slice(0, 1));
    icon.setAttribute('aria-hidden', 'true');
    const copy = el('span', 'tx-copy');
    copy.append(el('span', 'tx-title', item.note || item.category), el('span', 'tx-meta', `${item.category} · ${dayNames.format(new Date(`${item.date}T12:00:00Z`))}`));
    const value = el('span', `tx-value ${item.type}`, `${item.type === 'income' ? '+' : '−'}${fmt(item.amountMinor)}`);
    value.append(el('small', '', item.type === 'income' ? 'Income' : 'Expense'));
    row.append(icon, copy, value);
    row.addEventListener('click', () => openEntry(item));
    target.append(row);
  }
}

function renderBudgets(target, items, editable = false) {
  target.replaceChildren();
  if (!items.length) {
    empty(target, 'A little intention goes a long way.', 'Set a monthly limit for a category you want to keep an eye on.', editable ? null : {label: 'Create a budget', run: () => switchView('budgets')});
    return;
  }
  for (const item of items) {
    const card = el('div', `budget-item${item.remaining < 0 ? ' over' : ''}`);
    const top = el('div', 'budget-item-top');
    top.append(el('strong', '', item.category), el('span', '', `${fmt(item.spent)} / ${fmt(item.amountMinor)}`));
    const progress = el('div', 'progress');
    progress.setAttribute('role', 'img');
    progress.setAttribute('aria-label', `${item.category}: ${Math.round(item.percent)} percent of budget used`);
    const bar = el('span');
    bar.style.width = `${Math.min(100, item.percent)}%`;
    progress.append(bar);
    const bottom = el('div', 'budget-item-bottom');
    bottom.append(el('span', '', item.remaining < 0 ? `${fmt(-item.remaining)} over budget` : `${fmt(item.remaining)} remaining`), el('span', '', `${Math.round(item.percent)}% used`));
    card.append(top, progress, bottom);
    if (editable) {
      const actions = el('div', 'budget-actions');
      const edit = el('button', '', 'Edit limit');
      edit.type = 'button';
      edit.setAttribute('aria-label', `Edit ${item.category} budget`);
      edit.addEventListener('click', () => {
        $('budget-category').value = item.category;
        $('budget-amount').value = amountInput(item.amountMinor);
        $('budget-amount').focus();
        $('budget-amount').select();
      });
      const remove = el('button', '', 'Remove');
      remove.type = 'button';
      remove.setAttribute('aria-label', `Remove ${item.category} budget`);
      remove.addEventListener('click', async () => {
        const original = {month: item.month, category: item.category, amountMinor: item.amountMinor};
        if (await mutate(data => ({...data, budgets: data.budgets.filter(budget => !(budget.month === item.month && budget.category === item.category))}))) {
          notify(`${item.category} budget removed.`, false, () => mutate(data => setBudget(data, original), 'Budget restored.'));
        }
      });
      actions.append(edit, remove);
      card.append(actions);
    }
    target.append(card);
  }
}

function renderReports(summary) {
  $('report-stats').replaceChildren();
  for (const [label, value] of [['Month balance', fmt(summary.balance)], ['Total income', fmt(summary.income)], ['Total expenses', fmt(summary.expenses)]]) {
    const stat = el('div', 'report-stat');
    stat.append(el('span', '', label), el('strong', '', value));
    $('report-stats').append(stat);
  }
  $('category-chart').replaceChildren();
  if (!summary.categories.length) empty($('category-chart'), 'A picture is taking shape.', 'Your expense categories will appear here as you add entries.');
  for (const item of summary.categories) {
    const row = el('div', 'chart-row');
    const label = el('div', 'chart-label');
    const percent = item.amountMinor / summary.expenses * 100;
    label.append(el('span', '', item.category), el('span', '', `${fmt(item.amountMinor)} · ${percent.toFixed(1)}%`));
    const progress = el('div', 'progress');
    progress.setAttribute('aria-hidden', 'true');
    const bar = el('span');
    bar.style.width = `${percent}%`;
    progress.append(bar);
    row.append(label, progress);
    $('category-chart').append(row);
  }
  $('report-insights').replaceChildren();
  const biggest = summary.categories[0];
  const count = filterTransactions(state.data.transactions, {month: selectedMonth, type: 'expense'}).length;
  const rows = [
    ['Entries this month', String(summary.count), `${count} ${count === 1 ? 'expense' : 'expenses'} recorded.`],
    ['Largest expense category', biggest ? biggest.category : 'Not enough entries yet', biggest ? `${fmt(biggest.amountMinor)} across the selected month.` : 'Add an expense to begin.'],
    ['Average expense', count ? fmt(Math.round(summary.expenses / count)) : fmt(0), 'Average of recorded expenses, rounded to the nearest cent.'],
  ];
  for (const [label, value, description] of rows) {
    const insight = el('div', 'insight');
    insight.append(el('span', '', label), el('strong', '', value), el('p', '', description));
    $('report-insights').append(insight);
  }
}

function render() {
  const summary = summarize(state.data.transactions, selectedMonth);
  $('balance').textContent = fmt(summary.balance);
  $('income').textContent = fmt(summary.income);
  $('expenses').textContent = fmt(summary.expenses);
  transactionList($('recent-list'), filterTransactions(state.data.transactions, {month: selectedMonth}).slice(0, 4), true);
  const filtered = filterTransactions(state.data.transactions, {month: selectedMonth, category: $('category-filter').value, type: $('type-filter').value, query: $('search').value});
  transactionList($('activity-list'), filtered);
  $('activity-count').textContent = `${filtered.length} ${filtered.length === 1 ? 'entry' : 'entries'} · ${monthName()}`;
  const budgets = budgetProgress(state.data, selectedMonth);
  renderBudgets($('overview-budgets'), budgets.slice(0, 3));
  renderBudgets($('budget-list'), budgets, true);
  $('budget-month-label').textContent = monthName();
  $('welcome').hidden = state.data.transactions.length > 0;
  $('currency').value = state.data.currency;
  $('currency-hint').textContent = state.data.transactions.length || state.data.budgets.length ? 'Currency is locked for this ledger. A fresh empty ledger can use a different currency.' : 'Your ledger is empty. You can choose a currency now.';
  for (const label of document.querySelectorAll('.currency-label')) label.textContent = state.data.currency;
  renderReports(summary);
  lockWrites();
}

function switchView(view) {
  if (!viewCopy[view]) return;
  activeView = view;
  for (const section of document.querySelectorAll('.view')) section.hidden = section.id !== `view-${view}`;
  for (const button of document.querySelectorAll('[data-view]')) {
    if (button.dataset.view === view) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  $('view-eyebrow').textContent = viewCopy[view][0];
  $('view-title').textContent = viewCopy[view][1];
  document.querySelector('.month-control').hidden = view === 'data';
  window.scrollTo({top: 0, behavior: 'auto'});
}

function setType(type) {
  entryType = type;
  for (const button of document.querySelectorAll('[data-type]')) button.setAttribute('aria-pressed', String(button.dataset.type === type));
}

function openEntry(item) {
  if (!ready || working) { notify('Wait until your ledger is ready.', true); return; }
  editingId = item?.id || null;
  $('entry-title').textContent = item ? 'Edit your entry' : 'Add an entry';
  $('entry-amount').value = item ? amountInput(item.amountMinor) : '';
  $('entry-date').value = item?.date || (localDate().startsWith(selectedMonth) ? localDate() : `${selectedMonth}-01`);
  $('entry-category').value = item?.category || 'Food';
  $('entry-note').value = item?.note || '';
  $('entry-error').hidden = true;
  $('delete-entry').hidden = !item;
  setType(item?.type || 'expense');
  $('entry-dialog').showModal();
  $('entry-amount').focus();
}

function confirm(title, message, action = 'Continue') {
  $('confirm-title').textContent = title;
  $('confirm-message').textContent = message;
  $('confirm-accept').textContent = action;
  $('confirm-dialog').showModal();
  $('confirm-cancel').focus();
  return new Promise(resolve => { confirmResolve = resolve; });
}

function resolveConfirm(value) {
  $('confirm-dialog').close();
  confirmResolve?.(value);
  confirmResolve = null;
}

function download(filename, content, type) {
  const url = URL.createObjectURL(new Blob([content], {type}));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function exportSnapshot() {
  if (!ready) throw new Error('Your ledger is not ready to export.');
  if (working) throw new Error('Wait for the current save to finish, then export again.');
  working = true;
  lockWrites();
  try {
    // Read the committed database, not this tab's possibly stale display state.
    // Keep this tab's revision unchanged so an open draft cannot overwrite a
    // second tab's edits after an export has refreshed only the backup snapshot.
    return (await loadData()).data;
  } finally {
    working = false;
    lockWrites();
  }
}

async function exportJSON() {
  try {
    const snapshot = await exportSnapshot();
    download(`pocket-ledger-${localDate()}.json`, JSON.stringify(snapshot, null, 2), 'application/json');
    $('backup-status').textContent = `Backup download requested with ${snapshot.transactions.length} saved entries at ${new Date().toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'})}. Check your downloads to keep the file.`;
    notify('Your JSON backup contains the latest saved ledger.');
  } catch (error) { notify(`No backup was exported. ${error.message}`, true); }
}

async function exportCSV(month = '') {
  try {
    const snapshot = await exportSnapshot();
    const entries = month ? filterTransactions(snapshot.transactions, {month}) : snapshot.transactions;
    download(`pocket-ledger-${month || 'all-' + localDate()}.csv`, toCSV(snapshot, entries), 'text/csv;charset=utf-8');
    notify('CSV prepared from the latest saved ledger.');
  } catch (error) { notify(`No CSV was exported. ${error.message}`, true); }
}

for (const id of ['entry-category', 'category-filter', 'budget-category']) {
  for (const category of CATEGORIES) $(id).append(new Option(category, category));
}
for (const currency of CURRENCIES) $('currency').append(new Option(currency, currency));
$('month').value = selectedMonth;
for (const button of document.querySelectorAll('[data-view]')) button.addEventListener('click', () => switchView(button.dataset.view));
for (const button of document.querySelectorAll('[data-go]')) button.addEventListener('click', () => switchView(button.dataset.go));
for (const button of document.querySelectorAll('[data-add]')) button.addEventListener('click', () => openEntry());
for (const button of document.querySelectorAll('[data-type]')) button.addEventListener('click', () => setType(button.dataset.type));
for (const id of ['search', 'category-filter', 'type-filter']) $(id).addEventListener('input', render);
$('clear-filters').addEventListener('click', () => { for (const id of ['search', 'category-filter', 'type-filter']) $(id).value = ''; render(); $('search').focus(); });
$('month').addEventListener('change', () => {
  if (!isMonth($('month').value)) { $('month').value = selectedMonth; return; }
  selectedMonth = $('month').value;
  $('budget-error').hidden = true;
  render();
});
$('close-entry').addEventListener('click', () => $('entry-dialog').close());
$('entry-form').addEventListener('submit', async event => {
  event.preventDefault();
  $('entry-error').hidden = true;
  try {
    const amountMinor = parseAmount($('entry-amount').value);
    const date = $('entry-date').value;
    if (!isDate(date)) throw new Error('Choose a valid date from 1900 onward.');
    const original = state.data.transactions.find(item => item.id === editingId);
    const item = {id: editingId || crypto.randomUUID(), type: entryType, date, category: $('entry-category').value, amountMinor, note: $('entry-note').value.trim(), createdAt: original?.createdAt || new Date().toISOString()};
    const wasEditing = Boolean(editingId);
    if (await mutate(data => ({...data, transactions: [...data.transactions.filter(tx => tx.id !== item.id), item]}), wasEditing ? 'Entry updated.' : 'Entry saved on this device.')) {
      selectedMonth = date.slice(0, 7);
      $('month').value = selectedMonth;
      render();
      $('entry-dialog').close();
    }
  } catch (error) {
    $('entry-error').textContent = error.message;
    $('entry-error').hidden = false;
  }
});
$('delete-entry').addEventListener('click', async () => {
  const original = state.data.transactions.find(item => item.id === editingId);
  if (!original) return;
  if (await mutate(data => ({...data, transactions: data.transactions.filter(item => item.id !== original.id)}))) {
    $('entry-dialog').close();
    notify('Entry deleted.', false, () => mutate(data => ({...data, transactions: [...data.transactions, original]}), 'Entry restored.'));
  }
});
$('budget-form').addEventListener('submit', async event => {
  event.preventDefault();
  $('budget-error').hidden = true;
  try {
    const budget = {month: selectedMonth, category: $('budget-category').value, amountMinor: parseAmount($('budget-amount').value)};
    if (await mutate(data => setBudget(data, budget), `${budget.category} budget saved for ${monthName()}.`)) $('budget-amount').value = '';
  } catch (error) {
    $('budget-error').textContent = error.message;
    $('budget-error').hidden = false;
  }
});
$('currency').addEventListener('change', async () => {
  const currency = $('currency').value;
  if (!await mutate(data => {
    if (data.transactions.length || data.budgets.length) throw new Error('Currency can only change when the ledger is empty.');
    return {...data, currency};
  }, `Ledger currency set to ${currency}.`)) $('currency').value = state.data.currency;
});
for (const button of document.querySelectorAll('[data-demo]')) button.addEventListener('click', async () => {
  if (state.data.transactions.length || state.data.budgets.length) {
    if (!await confirm('Replace with sample data?', `This replaces ${state.data.transactions.length} entries and ${state.data.budgets.length} budgets. Download a JSON backup first if you want to keep them.`, 'Load sample')) return;
  }
  if (await mutate(data => demoData(selectedMonth, data.currency), 'Loaded labelled sample data. You can edit it or clear it in Your data.')) switchView('overview');
});
$('clear-data').addEventListener('click', async () => {
  if (!await confirm('Clear your local ledger?', `This permanently removes ${state.data.transactions.length} entries and ${state.data.budgets.length} budgets from this browser. A downloaded JSON backup can restore them later.`, 'Clear ledger')) return;
  await mutate(data => emptyData(data.currency), 'Ledger cleared. Your downloaded backups are unchanged.');
});
$('export-json').addEventListener('click', exportJSON);
$('export-csv').addEventListener('click', () => exportCSV());
$('export-month').addEventListener('click', () => exportCSV(selectedMonth));
$('import-label').addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); $('import-file').click(); } });
$('import-file').addEventListener('change', async () => {
  const file = $('import-file').files[0];
  $('import-file').value = '';
  if (!file) return;
  try {
    if (file.size > MAX_BACKUP_BYTES) throw new Error('Choose a JSON backup smaller than 10 MB.');
    const imported = parseBackup(await file.text());
    if (!await confirm('Restore this backup?', `Validated: ${imported.transactions.length} entries, ${imported.budgets.length} budgets, currency ${imported.currency}. Restoring replaces your complete current ledger, including other months.`, 'Restore backup')) return;
    if (await mutate(() => imported, 'Backup restored and saved on this device.')) {
      if (imported.transactions.length) {
        selectedMonth = [...imported.transactions].sort((a, b) => b.date.localeCompare(a.date))[0].date.slice(0, 7);
        $('month').value = selectedMonth;
      }
      for (const id of ['search', 'category-filter', 'type-filter']) $(id).value = '';
      render();
    }
  } catch (error) { notify(`Nothing was imported. ${error.message}`, true); }
});
$('confirm-cancel').addEventListener('click', () => resolveConfirm(false));
$('confirm-accept').addEventListener('click', () => resolveConfirm(true));
$('confirm-dialog').addEventListener('cancel', event => { event.preventDefault(); resolveConfirm(false); });
$('undo').addEventListener('click', async () => { const action = undoAction; undoAction = null; $('undo').hidden = true; if (action) await action(); });
$('dismiss-toast').addEventListener('click', () => { $('toast').hidden = true; });

function updateConnection() {
  $('connection').textContent = navigator.onLine ? 'Online' : 'Offline';
  $('connection').classList.toggle('offline', !navigator.onLine);
}
window.addEventListener('online', updateConnection);
window.addEventListener('offline', updateConnection);
updateConnection();
window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installPrompt = event; $('install').textContent = 'Install Pocket Ledger'; });
window.addEventListener('appinstalled', () => { installPrompt = null; $('install').textContent = 'Pocket Ledger installed'; notify('Pocket Ledger was added to your device.'); });
$('install').addEventListener('click', async () => {
  if (installPrompt) {
    await installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
  } else $('install-help').hidden = !$('install-help').hidden;
});

async function setupOffline() {
  if (!('serviceWorker' in navigator)) { $('offline-ready').textContent = 'This browser does not support offline app installation. Your entries can still be saved locally.'; return; }
  try {
    await navigator.serviceWorker.register('./sw.js');
    await navigator.serviceWorker.ready;
    $('offline-ready').textContent = 'Offline ready · The app can open without a connection on this browser.';
  } catch { $('offline-ready').textContent = 'Offline setup did not finish. Stay online and reload to try again.'; }
}

lockWrites();
try {
  state = await openStorage();
  ready = true;
  render();
  writeStatus(`Saved on this device · ${state.data.transactions.length} ${state.data.transactions.length === 1 ? 'entry' : 'entries'}`);
} catch (error) {
  $('persistent-error').textContent = error.message;
  const reload = el('button', 'secondary', 'Reload app');
  reload.type = 'button';
  reload.addEventListener('click', () => location.reload());
  $('persistent-error').append(el('br'), reload);
  $('persistent-error').hidden = false;
  writeStatus('Local ledger unavailable. No saved data has been replaced.');
  lockWrites();
}
setupOffline();
