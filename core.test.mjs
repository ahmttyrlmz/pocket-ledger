import test from 'node:test';
import assert from 'node:assert/strict';
import {MAX_MINOR, MAX_BACKUP_BYTES, amountInput, budgetProgress, demoData, emptyData, filterTransactions, isDate, isMonth, localDate, money, parseAmount, parseBackup, safeSum, setBudget, summarize, toCSV, validateData} from './core.mjs';

const example = () => ({id: 'entry_1', type: 'expense', date: '2026-12-02', category: 'Food', amountMinor: 1250, note: 'Lunch', createdAt: '2026-12-02T12:00:00.000Z'});
const one = () => ({...emptyData(), transactions: [example()]});

test('decimal strings convert exactly to integer minor units', () => {
  assert.equal(parseAmount('0.01'), 1);
  assert.equal(parseAmount('0.1'), 10);
  assert.equal(parseAmount('1.10'), 110);
  assert.equal(parseAmount(' 0012.50 '), 1250);
  assert.equal(parseAmount('99999999.99'), MAX_MINOR);
  assert.equal(amountInput(5), '0.05');
  assert.equal(amountInput(1250), '12.50');
});
test('rejects ambiguous, negative, zero, excessive, and nondecimal amounts', () => {
  for (const value of ['', '0', '0.00', '-1', '1,000', '.50', '1.', '1.001', '1e3', 'Infinity', 'NaN', '100000000', '4 50']) assert.throws(() => parseAmount(value), value);
});
test('dates reject rollover and accept leap days only on leap years', () => {
  assert.ok(isDate('2024-02-29'));
  assert.ok(isDate('2026-12-31'));
  for (const value of ['2026-02-29', '2026-04-31', '2026-13-01', '2026-12-00', '2026-2-02', '1899-12-31', '2026-02-02x']) assert.equal(isDate(value), false, value);
  assert.ok(isMonth('2026-12'));
  assert.equal(isMonth('2026-13'), false);
  assert.equal(isMonth('2026-01-01'), false);
  assert.equal(localDate(new Date(2026, 11, 2)), '2026-12-02');
});
test('monthly totals keep income and expenses separate and ignore other months', () => {
  const data = one();
  data.transactions.push({...example(), id: 'salary', type: 'income', amountMinor: 100000}, {...example(), id: 'previous', date: '2026-11-02', amountMinor: 50000});
  const report = summarize(data.transactions, '2026-12');
  assert.equal(report.income, 100000);
  assert.equal(report.expenses, 1250);
  assert.equal(report.balance, 98750);
  assert.equal(report.count, 2);
  assert.deepEqual(report.categories, [{category: 'Food', amountMinor: 1250}]);
});
test('overspend and budget replacement preserve month and category boundaries', () => {
  let data = setBudget(one(), {month: '2026-12', category: 'Food', amountMinor: 1000});
  data = setBudget(data, {month: '2026-11', category: 'Food', amountMinor: 3000});
  assert.equal(budgetProgress(data, '2026-12')[0].remaining, -250);
  assert.equal(budgetProgress(data, '2026-12')[0].percent, 125);
  data = setBudget(data, {month: '2026-12', category: 'Food', amountMinor: 2000});
  assert.equal(data.budgets.length, 2);
  assert.equal(budgetProgress(data, '2026-12')[0].remaining, 750);
  assert.equal(budgetProgress(data, '2026-11')[0].spent, 0);
});
test('search, type and category filters compose without changing source order', () => {
  const data = demoData('2026-12');
  const before = JSON.stringify(data);
  assert.equal(filterTransactions(data.transactions, {month: '2026-12', category: 'Food'}).length, 2);
  assert.equal(filterTransactions(data.transactions, {type: 'income'}).length, 1);
  assert.equal(filterTransactions(data.transactions, {query: 'GROCERIES'})[0].category, 'Food');
  assert.equal(filterTransactions(data.transactions, {month: '2026-11'}).length, 0);
  assert.equal(JSON.stringify(data), before);
});
test('valid backup roundtrip produces an independent sanitized object', () => {
  const data = demoData('2026-12', 'TRY');
  const result = parseBackup(JSON.stringify(data));
  assert.deepEqual(result, data);
  result.transactions[0].note = 'Changed';
  assert.notEqual(result.transactions[0].note, data.transactions[0].note);
});
test('rejects duplicate IDs, invalid types, unknown categories, unsafe amounts and dates', () => {
  const duplicate = one(); duplicate.transactions.push(example());
  assert.throws(() => validateData(duplicate), /unique/);
  for (const [field, value] of [['id', 'has spaces'], ['type', 'transfer'], ['category', 'Secret'], ['amountMinor', -100], ['amountMinor', 1.5], ['amountMinor', Number.MAX_SAFE_INTEGER], ['date', '2026-02-30'], ['note', null], ['createdAt', 'today'], ['createdAt', '2026-02-30T12:00:00.000Z']]) {
    const data = one(); data.transactions[0][field] = value;
    assert.throws(() => validateData(data), `${field}: ${value}`);
  }
});
test('rejects duplicate budgets, unknown schema fields and wrong versions', () => {
  const data = setBudget(one(), {month: '2026-12', category: 'Food', amountMinor: 1000});
  data.budgets.push({...data.budgets[0]});
  assert.throws(() => validateData(data), /one budget/);
  assert.throws(() => validateData({...emptyData(), version: 2}), /version/);
  assert.throws(() => validateData({...emptyData(), currency: 'ABC'}), /currency/);
  assert.throws(() => parseBackup('{"version":1,"currency":"EUR","transactions":[],"budgets":[],"__proto__":{"x":1}}'), /unsupported/);
  assert.throws(() => validateData({...one(), injected: true}), /unsupported/);
});
test('invalid and oversized imports fail before replacing any data', () => {
  const data = one(); const previous = JSON.stringify(data);
  assert.throws(() => parseBackup('not json'), /valid JSON/);
  assert.throws(() => parseBackup(' '.repeat(MAX_BACKUP_BYTES + 1)), /10 MB/);
  assert.throws(() => parseBackup('[]'), /object/);
  assert.throws(() => parseBackup('null'), /object/);
  assert.equal(JSON.stringify(data), previous);
});
test('CSV quotes values, preserves multiline notes and neutralizes formula starts', () => {
  for (const note of ['=HYPERLINK("https://example.invalid")', '+SUM(1,1)', '-42', '@cmd', ' \t=1+1']) {
    const data = one(); data.transactions[0].note = note;
    const csv = toCSV(data);
    assert.ok(csv.includes(`"'${note.replaceAll('"', '""')}"`), note);
  }
  const data = one(); data.transactions[0].note = 'Coffee, "small"\nwith milk';
  assert.ok(toCSV(data).includes('"Coffee, ""small""\nwith milk"'));
  assert.ok(toCSV(data).startsWith('\uFEFF'));
});
test('empty reports, supported formatting and integer overflow stay explicit', () => {
  assert.deepEqual(summarize([], '2026-12'), {income: 0, expenses: 0, balance: 0, count: 0, categories: []});
  assert.match(money(1250, 'EUR'), /12\.50/);
  assert.throws(() => money(1.5));
  assert.throws(() => safeSum([Number.MAX_SAFE_INTEGER, 1]), /range/);
});
