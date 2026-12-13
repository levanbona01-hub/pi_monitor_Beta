import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validReportTimeZone,defaultReportDateRange,reportDateRangeToUtc,
  formatReportLocalTime,buildWalletHistoryCsv,buildWalletHistoryXlsx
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


test('XLSX export is a valid stored ZIP workbook with typed cells and no formulas',()=>{
  const bytes=buildWalletHistoryXlsx([{
    wallet_id:7,wallet_name:'=HYPERLINK("x")',wallet_address:'GABC',
    time_utc:'2026-12-13T17:00:00.000Z',change_type:'out',effect_type:'payment',
    asset_amount:-1.25,asset_type:'credit_alphanum4',asset_code:'PI',
    asset_issuer:'GISSUER',fee_stroops:100,from_address:'GFROM',to_address:'GTO',
    source_account:'GSOURCE',ledger:123,memo_type:'text',memo:'hello & goodbye',
    tx_hash:'TX1',effect_id:'E1'
  }],'Asia/Ho_Chi_Minh');
  assert.deepEqual([...bytes.slice(0,4)],[0x50,0x4b,0x03,0x04]);
  const endView=new DataView(bytes.buffer,bytes.byteOffset+bytes.length-22,22);
  assert.equal(endView.getUint32(0,true),0x06054b50);
  assert.equal(endView.getUint16(10,true),8);
  const centralOffset=endView.getUint32(16,true);
  let centralCursor=centralOffset,centralCount=0;
  while(centralCursor<bytes.length-22){
    const cv=new DataView(bytes.buffer,bytes.byteOffset+centralCursor);
    assert.equal(cv.getUint32(0,true),0x02014b50);
    const nameLength=cv.getUint16(28,true),extraLength=cv.getUint16(30,true),commentLength=cv.getUint16(32,true);
    centralCursor+=46+nameLength+extraLength+commentLength;centralCount++;
  }
  assert.equal(centralCount,8);
  const files={};let offset=0;
  while(offset+30<=bytes.length){
    const view=new DataView(bytes.buffer,bytes.byteOffset+offset);
    if(view.getUint32(0,true)!==0x04034b50)break;
    const size=view.getUint32(18,true),nameLength=view.getUint16(26,true),extraLength=view.getUint16(28,true);
    const name=new TextDecoder().decode(bytes.slice(offset+30,offset+30+nameLength));
    const start=offset+30+nameLength+extraLength;
    files[name]=new TextDecoder().decode(bytes.slice(start,start+size));
    offset=start+size;
  }
  assert.ok(files['[Content_Types].xml']);
  assert.ok(files['xl/workbook.xml']?.includes('Wallet History'));
  const sheet=files['xl/worksheets/sheet1.xml'];
  assert.ok(sheet.includes('t="inlineStr"'));
  assert.ok(sheet.includes('=HYPERLINK(&quot;x&quot;)'));
  assert.ok(sheet.includes('&amp;'));
  assert.ok(sheet.includes('<c r="H2" t="n"><v>-1.25</v></c>'));
  assert.ok(!sheet.includes('<f>'));
});
