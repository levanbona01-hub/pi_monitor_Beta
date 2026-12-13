import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validReportTimeZone,defaultReportDateRange,reportDateRangeToUtc,
  formatReportLocalTime,buildWalletHistoryCsv
} from '../report-export.mjs';

test('report date ranges use IANA local midnights and handle DST boundaries',()=>{
  const vietnam=reportDateRangeToUtc('2026-12-01','2026-12-02','Asia/Ho_Chi_Minh');
  assert.equal(vietnam.fromUtc,'2026-11-30T17:00:00.000Z');
  assert.equal(vietnam.toUtc,'2026-12-02T17:00:00.000Z');
  assert.equal(vietnam.days,2);
  const dst=reportDateRangeToUtc('2026-03-08','2026-03-08','America/New_York');
  assert.equal(dst.fromUtc,'2026-03-08T05:00:00.000Z');
  assert.equal(dst.toUtc,'2026-03-09T04:00:00.000Z');
  assert.equal(new Date(dst.toUtc)-new Date(dst.fromUtc),23*60*60*1000);
  assert.equal(validReportTimeZone('Asia/Ho_Chi_Minh'),true);
  assert.equal(validReportTimeZone('Not/A_Zone'),false);
});

test('report range rejects invalid dates, reversed ranges and overlong exports',()=>{
  assert.throws(()=>reportDateRangeToUtc('2026-02-30','2026-03-01','UTC'),/không hợp lệ/);
  assert.throws(()=>reportDateRangeToUtc('2026-03-02','2026-03-01','UTC'),/không được sau/);
  assert.throws(()=>reportDateRangeToUtc('2025-01-01','2026-01-02','UTC'),/366 ngày/);
  assert.throws(()=>reportDateRangeToUtc('2026-01-01','2026-01-02','Nope/Timezone'),/IANA/);
});

test('CSV quotes fields, neutralizes spreadsheet formulas and formats local timestamps',()=>{
  const csv=buildWalletHistoryCsv([{
    wallet_id:7,wallet_name:'=IMPORTXML("x")',wallet_address:'GABC',
    time_utc:'2026-12-13T17:00:00.000Z',change_type:'out',effect_type:'payment',
    asset_amount:-1.25,asset_type:'credit_alphanum4',asset_code:'PI',
    asset_issuer:'GISSUER',fee_stroops:100,from_address:'GFROM',to_address:'GTO',
    source_account:'GSOURCE',ledger:123,memo_type:'text',memo:'hello, "world"',
    tx_hash:'=cmd|x',effect_id:'effect-1'
  }],'Asia/Ho_Chi_Minh');
  assert.ok(csv.startsWith('\uFEFF'));
  assert.match(csv,/'=IMPORTXML/);
  assert.match(csv,/'=cmd\|x/);
  assert.match(csv,/"hello, ""world"""/);
  assert.match(csv,/"2026-12-14 00:00:00"/);
  assert.match(csv,/,\"payment\",-1\.25,/);
  assert.equal(formatReportLocalTime('2026-12-13T17:00:00.000Z','Asia/Ho_Chi_Minh'),'2026-12-14 00:00:00');
});

test('default report window is the last 30 local calendar days',()=>{
  const range=defaultReportDateRange('Asia/Ho_Chi_Minh',Date.UTC(2026,11,13,17,0,0));
  assert.deepEqual(range,{from:'2026-11-15',to:'2026-12-14',timezone:'Asia/Ho_Chi_Minh'});
});
