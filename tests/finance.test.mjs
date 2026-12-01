import assert from 'node:assert/strict';
import {test} from 'node:test';
import {money, net, periodKey, summarize, units, validate} from '../docs/finance.mjs';

function record(ticket, kind, time, profit, costs = {}) {
  return {ticket, kind, time, profit, fee: '0', swap: '0', commission: '0',
    side: '', symbol: '', comment: '', volume: '0', price: '0', ...costs};
}
const rows = [
  record('1', 'balance operation', '2026-11-01T00:00:00Z', '100.00'),
  record('2', 'entry', '2026-11-25T10:00:00Z', '0', {commission: '-0.20'}),
  record('3', 'exit', '2026-11-29T18:29:00Z', '10.2', {swap: '-0.09', fee: '-0.01'}),
  record('4', 'exit', '2026-11-29T18:30:00Z', '-2.10', {commission: '-0.15'}),
  record('5', 'balance operation', '2026-12-01T03:00:00Z', '-20.00'),
  record('6', 'trading charge', '2026-12-01T03:00:00Z', '-0.5'),
  record('7', 'adjustment', '2026-12-01T03:00:00Z', '5.00'),
];
test('fees, partial exits and cash moves remain distinct', () => {
  const week = summarize(rows, 'week');
  const month = summarize(rows, 'month');
  assert.equal(week.trading, units('7.15'));
  assert.equal(month.trading, week.trading);
  assert.equal(week.flows, units('80'));
  assert.equal(week.periods.get('2026-11-23'), units('9.90'));
  assert.equal(week.periods.get('2026-11-30'), units('-2.75'));
  assert.equal(month.periods.get('2026-11'), units('7.65'));
  assert.equal(net(rows[2]), units('10.10'));
});
test('IST month boundary and decimal rounding', () => {
  assert.equal(periodKey('2026-11-30T18:30:00Z', 'month'), '2026-12');
  assert.equal(money(units('-0.125'), 2), '-0.13');
  assert.equal(money(units('123456.23'), 2), '1,23,456.23');
});
test('malformed or duplicate records are rejected', () => {
  const payload = {schema: 'mt5-journal-v1', fetchedAt: '2026-12-01T00:00:00Z',
    account: {id: 'a'.repeat(24), currency: 'USD', digits: 2, balance: '80', equity: '80'},
    deals: rows};
  assert.equal(validate(payload), payload);
  assert.throws(() => validate({...payload, deals: [...rows, rows[0]]}), /duplicate/);
  assert.throws(() => units('0.123456789'), /Invalid decimal/);
});
