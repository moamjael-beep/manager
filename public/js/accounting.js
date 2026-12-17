import { ACCOUNTS, ACCOUNT_MAP, ACCOUNT_TYPES, TYPE_MAP } from './store.js';
import { toJalali, addJalaliMonths, MONTHS } from './jalali.js';

export { ACCOUNTS, ACCOUNT_MAP, ACCOUNT_TYPES, TYPE_MAP };

export function accountLabel(code) { return ACCOUNT_MAP[code]?.label || code; }
export function accountType(code) { return ACCOUNT_MAP[code]?.type || null; }
export function normalSide(code) { return ACCOUNT_MAP[code]?.normal || 'debit'; }

/** خلاصهٔ کامل دفتر: معادلهٔ حسابداری، تراز، گردش ماهانه و اشخاص */
export function summarizeBooks(documents = []) {
  const byAccount = {};
  for (const a of ACCOUNTS) byAccount[a.code] = { debit: 0, credit: 0, type: a.type, label: a.label, group: a.group };
  let totalDebit = 0, totalCredit = 0;
  const typeTotals = Object.fromEntries(ACCOUNT_TYPES.map(t => [t.key, 0]));
  const monthlyMap = new Map();
  const contactMap = new Map();
  const nowJ = toJalali(new Date());
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const m = addJalaliMonths(nowJ.jy, nowJ.jm, -i);
    months.push({ ...m, label: MONTHS[m.jm - 1], income: 0, expense: 0, key: `${m.jy}-${m.jm}` });
  }
  const monthIndex = new Map(months.map((m, i) => [m.key, i]));

  for (const doc of documents) {
    const contactAgg = doc.contactId ? (contactMap.get(doc.contactId) || { contactId: doc.contactId, debit: 0, credit: 0, docs: 0 }) : null;
    if (contactAgg) contactAgg.docs += 1;
    let docDebit = 0, docCredit = 0;
    const j = doc.date ? toJalali(new Date(doc.date + 'T00:00:00')) : null;
    const mi = j ? monthIndex.get(`${j.jy}-${j.jm}`) : undefined;
    for (const e of doc.entries || []) {
      const amt = Number(e.amount) || 0;
      const acc = byAccount[e.account];
      if (!acc) continue;
      if (e.side === 'debit') { acc.debit += amt; totalDebit += amt; docDebit += amt; }
      else { acc.credit += amt; totalCredit += amt; docCredit += amt; }
      if (mi !== undefined) {
        if (acc.type === 'income') months[mi].income += e.side === 'credit' ? amt : -amt;
        if (acc.type === 'expense') months[mi].expense += e.side === 'debit' ? amt : -amt;
      }
    }
    if (contactAgg) { contactAgg.debit += docDebit; contactAgg.credit += docCredit; contactMap.set(doc.contactId, contactAgg); }
  }

  for (const a of ACCOUNTS) {
    const b = byAccount[a.code];
    // مانده با علامت طرف طبیعی: دارایی/هزینه (بدهکار - بستانکار)، بدهی/سرمایه/درآمد (بستانکار - بدهکار)
    b.normalBalance = a.type === 'asset' || a.type === 'expense' ? b.debit - b.credit : b.credit - b.debit;
    typeTotals[a.type] += b.normalBalance;
  }
  const assets = typeTotals.asset;
  const liabilities = typeTotals.liability;
  const equityAccounts = typeTotals.equity;
  const income = typeTotals.income;
  const expense = typeTotals.expense;
  const netProfit = income - expense;
  const equity = equityAccounts + netProfit;
  const diff = assets - (liabilities + equity);
  const balanced = Math.abs(diff) < 0.01 && Math.abs(totalDebit - totalCredit) < 0.01;

  const accountList = ACCOUNTS.map(a => ({ ...a, ...byAccount[a.code] }));
  const expenseBreakdown = accountList.filter(a => a.type === 'expense' && a.normalBalance > 0)
    .sort((a, b) => b.normalBalance - a.normalBalance);
  const incomeBreakdown = accountList.filter(a => a.type === 'income' && a.normalBalance > 0)
    .sort((a, b) => b.normalBalance - a.normalBalance);
  const assetBreakdown = accountList.filter(a => a.type === 'asset' && a.normalBalance !== 0).sort((a, b) => b.normalBalance - a.normalBalance);
  const liabilityBreakdown = accountList.filter(a => a.type === 'liability' && a.normalBalance !== 0).sort((a, b) => b.normalBalance - a.normalBalance);
  const equityBreakdown = accountList.filter(a => a.type === 'equity' && a.normalBalance !== 0).sort((a, b) => b.normalBalance - a.normalBalance);

  const contacts = [...contactMap.values()].map(c => ({ ...c, net: c.debit - c.credit })).sort((a, b) => Math.abs(b.net) - Math.abs(a.net));

  return {
    totalDebit, totalCredit, byAccount, accountList, typeTotals, assets, liabilities, equityAccounts, income, expense,
    netProfit, equity, diff, balanced, months, expenseBreakdown, incomeBreakdown, assetBreakdown, liabilityBreakdown,
    equityBreakdown, contacts, documentCount: documents.length
  };
}

/** جمع سادهٔ یک سند */
export function docTotal(doc) {
  return (doc.entries || []).filter(e => e.side === 'debit').reduce((s, e) => s + (Number(e.amount) || 0), 0);
}

export const ACCOUNT_GROUPS = (() => {
  const map = new Map();
  for (const a of ACCOUNTS) {
    if (!map.has(a.type)) map.set(a.type, new Map());
    const gm = map.get(a.type);
    if (!gm.has(a.group)) gm.set(a.group, []);
    gm.get(a.group).push(a);
  }
  return [...map.entries()].map(([type, gm]) => ({ type, label: TYPE_MAP[type].label, groups: [...gm.entries()].map(([group, accounts]) => ({ group, accounts })) }));
})();
