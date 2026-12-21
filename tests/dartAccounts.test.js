import test from 'node:test';
import assert from 'node:assert/strict';
import { mapDartAccounts } from '../shared/dartAccounts.js';

const revenue = [{ key: 'revenue', label: '매출액', required: true }];
const account = (account_nm, sj_div = 'IS') => ({
  account_nm, sj_div, thstrm_amount: '100000000', frmtrm_q_amount: '90000000',
});

test('maps an alternative revenue label', () => {
  const result = mapDartAccounts([account('영업수익')], '11014', revenue);
  assert.equal(result.mapped.revenue.current, 1);
  assert.equal(result.mapped.revenue.prev, 0.9);
  assert.deepEqual(result.issues, []);
});

test('distinguishes financial income presentation using industry and statement evidence', () => {
  const list = [account('보험수익'), account('재보험수익')];
  assert.equal(mapDartAccounts(list, '11014', revenue, { industryCode: '65110' }).issues[0].kind, 'industry');
  assert.equal(mapDartAccounts(list, '11014', revenue).issues[0].kind, 'unmatched');
  assert.equal(mapDartAccounts(list, '11014', revenue, { industryCode: '221' }).issues[0].kind, 'unmatched');
  assert.equal(mapDartAccounts([account('보험수익', 'BS')], '11014', revenue, { industryCode: '65110' }).issues[0].kind, 'unmatched');
});

test('does not substitute missing period values', () => {
  const result = mapDartAccounts([{ ...account('매출액'), frmtrm_q_amount: '' }], '11014', revenue);
  assert.equal(result.mapped.revenue.prev, '');
  assert.equal(result.issues[0].kind, 'period');
});
