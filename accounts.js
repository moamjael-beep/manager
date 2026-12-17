'use strict';

/**
 * دفتر حساب‌های یادآور — ساختار درختی دو سطحی.
 * نوع حساب تعیین می‌کند طرف طبیعی مانده کدام است:
 *   asset / expense  → بدهکار (debit)
 *   liability / equity / income → بستانکار (credit)
 */
const ACCOUNT_TYPES = [
  { key: 'asset', label: 'دارایی', normal: 'debit', color: '#0f6b57' },
  { key: 'liability', label: 'بدهی', normal: 'credit', color: '#d95d6a' },
  { key: 'equity', label: 'سرمایه', normal: 'credit', color: '#7c5cbf' },
  { key: 'income', label: 'درآمد', normal: 'credit', color: '#2f8f6b' },
  { key: 'expense', label: 'هزینه', normal: 'debit', color: '#e08a2e' }
];

const ACCOUNTS = [
  { code: 'asset.cash', type: 'asset', group: 'دارایی‌های جاری', label: 'صندوق', normal: 'debit' },
  { code: 'asset.bank', type: 'asset', group: 'دارایی‌های جاری', label: 'بانک و حساب‌ها', normal: 'debit' },
  { code: 'asset.ar', type: 'asset', group: 'دارایی‌های جاری', label: 'حساب‌های دریافتنی', normal: 'debit' },
  { code: 'asset.inventory', type: 'asset', group: 'دارایی‌های جاری', label: 'موجودی کالا', normal: 'debit' },
  { code: 'asset.equipment', type: 'asset', group: 'دارایی‌های ثابت', label: 'املاک و تجهیزات', normal: 'debit' },
  { code: 'asset.other', type: 'asset', group: 'سایر دارایی‌ها', label: 'سایر دارایی‌ها', normal: 'debit' },

  { code: 'liability.ap', type: 'liability', group: 'بدهی‌های جاری', label: 'حساب‌های پرداختنی', normal: 'credit' },
  { code: 'liability.loan', type: 'liability', group: 'بدهی‌های بلندمدت', label: 'وام و تسهیلات', normal: 'credit' },
  { code: 'liability.other', type: 'liability', group: 'سایر بدهی‌ها', label: 'سایر بدهی‌ها', normal: 'credit' },

  { code: 'equity.capital', type: 'equity', group: 'سرمایه', label: 'سرمایه مالک', normal: 'credit' },
  { code: 'equity.drawings', type: 'equity', group: 'سرمایه', label: 'برداشت مالک', normal: 'debit' },

  { code: 'income.sales', type: 'income', group: 'درآمدها', label: 'فروش کالا و خدمات', normal: 'credit' },
  { code: 'income.service', type: 'income', group: 'درآمدها', label: 'درآمد پروژه و مشاوره', normal: 'credit' },
  { code: 'income.other', type: 'income', group: 'درآمدها', label: 'سایر درآمدها', normal: 'credit' },

  { code: 'expense.purchase', type: 'expense', group: 'هزینه‌های عملیاتی', label: 'خرید کالا و مواد', normal: 'debit' },
  { code: 'expense.rent', type: 'expense', group: 'هزینه‌های عملیاتی', label: 'اجاره', normal: 'debit' },
  { code: 'expense.salary', type: 'expense', group: 'هزینه‌های عملیاتی', label: 'حقوق و دستمزد', normal: 'debit' },
  { code: 'expense.marketing', type: 'expense', group: 'هزینه‌های عملیاتی', label: 'تبلیغات و بازاریابی', normal: 'debit' },
  { code: 'expense.utilities', type: 'expense', group: 'هزینه‌های عملیاتی', label: 'آب، برق، اینترنت', normal: 'debit' },
  { code: 'expense.transport', type: 'expense', group: 'هزینه‌های عملیاتی', label: 'حمل و نقل', normal: 'debit' },
  { code: 'expense.other', type: 'expense', group: 'سایر هزینه‌ها', label: 'سایر هزینه‌ها', normal: 'debit' }
];

const ACCOUNT_MAP = Object.fromEntries(ACCOUNTS.map(a => [a.code, a]));
const TYPE_MAP = Object.fromEntries(ACCOUNT_TYPES.map(t => [t.key, t]));

function accountType(code) {
  return ACCOUNT_MAP[code] ? ACCOUNT_MAP[code].type : null;
}

function normalSide(code) {
  const a = ACCOUNT_MAP[code];
  return a ? a.normal : 'debit';
}

function summarize(entries) {
  const totals = { debit: 0, credit: 0 };
  const balances = {};
  for (const e of entries) {
    const amt = Number(e.amount) || 0;
    if (e.side === 'debit') totals.debit += amt; else totals.credit += amt;
    if (!ACCOUNT_MAP[e.account]) continue;
    if (!balances[e.account]) balances[e.account] = { debit: 0, credit: 0 };
    balances[e.account][e.side] += amt;
  }
  return { totals, balances };
}

module.exports = { ACCOUNT_TYPES, ACCOUNTS, ACCOUNT_MAP, TYPE_MAP, accountType, normalSide, summarize };
