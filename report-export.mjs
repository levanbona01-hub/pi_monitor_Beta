const DATE_RE=/^\d{4}-\d{2}-\d{2}$/;
function parseDate(value){
  const s=String(value||'');
  if(!DATE_RE.test(s))throw new Error('Ngày báo cáo phải theo định dạng YYYY-MM-DD.');
  const [year,month,day]=s.split('-').map(Number);
  const stamp=Date.UTC(year,month-1,day);
  const d=new Date(stamp);
  if(d.getUTCFullYear()!==year||d.getUTCMonth()!==month-1||d.getUTCDate()!==day)throw new Error('Ngày báo cáo không hợp lệ.');
  return {year,month,day,stamp};
}
export function validReportTimeZone(value){
  try{new Intl.DateTimeFormat('en-US',{timeZone:String(value||'')});return true}catch{return false}
}
function localMidnightUtc(dateString,timeZone){
  const {stamp}=parseDate(dateString);
  let guess=stamp;
  const formatter=new Intl.DateTimeFormat('en-US',{
    timeZone,year:'numeric',month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
  });
  for(let i=0;i<5;i++){
    const parts=Object.fromEntries(formatter.formatToParts(new Date(guess)).map(p=>[p.type,p.value]));
    const localAsUtc=Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day),Number(parts.hour),Number(parts.minute),Number(parts.second));
    const next=stamp-(localAsUtc-guess);
    if(next===guess)break;
    guess=next;
  }
  return new Date(guess);
}
function addDateDays(dateString,days){
  const {stamp}=parseDate(dateString);
  const d=new Date(stamp+days*86400000);
  return d.toISOString().slice(0,10);
}
export function defaultReportDateRange(timeZone='Asia/Ho_Chi_Minh',now=Date.now()){
  if(!validReportTimeZone(timeZone))throw new Error('Múi giờ IANA không hợp lệ.');
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{
    timeZone,year:'numeric',month:'2-digit',day:'2-digit'
  }).formatToParts(new Date(now)).map(p=>[p.type,p.value]));
  const today=parts.year+'-'+parts.month+'-'+parts.day;
  return {from:addDateDays(today,-29),to:today,timezone:timeZone};
}
export function reportDateRangeToUtc(from,to,timeZone='Asia/Ho_Chi_Minh'){
  if(!validReportTimeZone(timeZone))throw new Error('Múi giờ IANA không hợp lệ.');
  const start=parseDate(from),finish=parseDate(to);
  if(start.stamp>finish.stamp)throw new Error('Ngày bắt đầu không được sau ngày kết thúc.');
  const days=Math.floor((finish.stamp-start.stamp)/86400000)+1;
  if(days>366)throw new Error('Mỗi lần xuất CSV chỉ hỗ trợ tối đa 366 ngày.');
  return {
    fromUtc:localMidnightUtc(from,timeZone).toISOString(),
    toUtc:localMidnightUtc(addDateDays(to,1),timeZone).toISOString(),
    days
  };
}
function csvText(value){
  let s=String(value??'');
  if(/^[\u0000-\u0020]*[=+\-@]/.test(s))s="'"+s;
  return '"'+s.replace(/"/g,'""')+'"';
}
function csvNumber(value){
  if(value===null||value===undefined||value==='')return '';
  const n=Number(value);
  return Number.isFinite(n)?String(n):'';
}
export function formatReportLocalTime(value,timeZone){
  const d=new Date(value);
  if(!Number.isFinite(d.getTime()))return String(value||'');
  const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{
    timeZone,year:'numeric',month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
  }).formatToParts(d).map(x=>[x.type,x.value]));
  return p.year+'-'+p.month+'-'+p.day+' '+p.hour+':'+p.minute+':'+p.second;
}
export function buildWalletHistoryCsv(rows,timeZone='Asia/Ho_Chi_Minh'){
  if(!validReportTimeZone(timeZone))throw new Error('Múi giờ IANA không hợp lệ.');
  const header=['Wallet ID','Wallet name','Wallet address','Local time','UTC time','Change type','Effect type','Amount','Asset type','Asset code','Asset issuer','Fee stroops','From address','To address','Source account','Ledger','Memo type','Memo','Transaction hash','Effect ID'];
  const lines=[header.map(csvText).join(',')];
  for(const row of rows||[]){
    lines.push([
      csvNumber(row.wallet_id),csvText(row.wallet_name),csvText(row.wallet_address),
      csvText(formatReportLocalTime(row.time_utc,timeZone)),csvText(row.time_utc),
      csvText(row.change_type),csvText(row.effect_type),csvNumber(row.asset_amount),
      csvText(row.asset_type),csvText(row.asset_code),csvText(row.asset_issuer),
      csvNumber(row.fee_stroops),csvText(row.from_address),csvText(row.to_address),
      csvText(row.source_account),csvNumber(row.ledger),csvText(row.memo_type),
      csvText(row.memo),csvText(row.tx_hash),csvText(row.effect_id)
    ].join(','));
  }
  return '\uFEFF'+lines.join('\r\n')+'\r\n';
}

function xmlEscape(value){
  return String(value??'').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,'')
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;').replace(/'/g,'&apos;');
}
function excelColumn(index){
  let n=index+1,out='';
  while(n){const rem=(n-1)%26;out=String.fromCharCode(65+rem)+out;n=Math.floor((n-1)/26)}
  return out;
}
const crcTable=(()=>{
  const table=new Uint32Array(256);
  for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=(c&1)?(0xedb88320^(c>>>1)):(c>>>1);table[n]=c>>>0}
  return table;
})();
function crc32(bytes){
  let crc=0xffffffff;
  for(const byte of bytes)crc=crcTable[(crc^byte)&0xff]^(crc>>>8);
  return (crc^0xffffffff)>>>0;
}
function concatBuffers(parts){
  const arrays=parts.map(x=>x instanceof Uint8Array?x:new Uint8Array(x));
  const out=new Uint8Array(arrays.reduce((n,x)=>n+x.length,0));
  let offset=0;for(const part of arrays){out.set(part,offset);offset+=part.length}
  return out;
}
function zipStore(files){
  const localParts=[],centralParts=[];
  let offset=0;
  for(const file of files){
    const name=new TextEncoder().encode(file.name),data=new TextEncoder().encode(file.content),crc=crc32(data);
    const local=new Uint8Array(30+name.length+data.length),lv=new DataView(local.buffer);
    lv.setUint32(0,0x04034b50,true);lv.setUint16(4,20,true);lv.setUint16(6,0x0800,true);
    lv.setUint16(8,0,true);lv.setUint16(10,0,true);lv.setUint16(12,0x0021,true);
    lv.setUint32(14,crc,true);lv.setUint32(18,data.length,true);lv.setUint32(22,data.length,true);
    lv.setUint16(26,name.length,true);lv.setUint16(28,0,true);
    local.set(name,30);local.set(data,30+name.length);localParts.push(local);
    const central=new Uint8Array(46+name.length),cv=new DataView(central.buffer);
    cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);
    cv.setUint16(8,0x0800,true);cv.setUint16(10,0,true);cv.setUint16(12,0,true);cv.setUint16(14,0x0021,true);
    cv.setUint32(16,crc,true);cv.setUint32(20,data.length,true);cv.setUint32(24,data.length,true);
    cv.setUint16(28,name.length,true);cv.setUint16(30,0,true);cv.setUint16(32,0,true);
    cv.setUint16(34,0,true);cv.setUint16(36,0,true);cv.setUint32(38,0,true);cv.setUint32(42,offset,true);
    central.set(name,46);centralParts.push(central);offset+=local.length;
  }
  const centralSize=centralParts.reduce((n,x)=>n+x.length,0),centralOffset=offset;
  const end=new Uint8Array(22),ev=new DataView(end.buffer);
  ev.setUint32(0,0x06054b50,true);ev.setUint16(4,0,true);ev.setUint16(6,0,true);
  ev.setUint16(8,files.length,true);ev.setUint16(10,files.length,true);
  ev.setUint32(12,centralSize,true);ev.setUint32(16,centralOffset,true);ev.setUint16(20,0,true);
  return concatBuffers([...localParts,...centralParts,end]);
}
export function buildWalletHistoryXlsx(rows,timeZone='Asia/Ho_Chi_Minh'){
  if(!validReportTimeZone(timeZone))throw new Error('Múi giờ IANA không hợp lệ.');
  const headers=['Wallet ID','Wallet name','Wallet address','Local time','UTC time','Change type','Effect type','Amount','Asset type','Asset code','Asset issuer','Fee stroops','From address','To address','Source account','Ledger','Memo type','Memo','Transaction hash','Effect ID'];
  const numericColumns=new Set([0,7,11,15]);
  const values=(rows||[]).map(row=>[
    row.wallet_id,row.wallet_name,row.wallet_address,formatReportLocalTime(row.time_utc,timeZone),
    row.time_utc,row.change_type,row.effect_type,row.asset_amount,row.asset_type,row.asset_code,
    row.asset_issuer,row.fee_stroops,row.from_address,row.to_address,row.source_account,row.ledger,
    row.memo_type,row.memo,row.tx_hash,row.effect_id
  ]);
  const table=[headers,...values];
  const sheetRows=table.map((row,ri)=>{
    const cells=row.map((value,ci)=>{
      const ref=excelColumn(ci)+(ri+1);
      if(value===null||value===undefined||value==='')return '<c r="'+ref+'"/>';
      if(ri>0&&numericColumns.has(ci)){
        const n=Number(value);
        if(Number.isFinite(n))return '<c r="'+ref+'" t="n"><v>'+String(n)+'</v></c>';
      }
      return '<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+xmlEscape(value)+'</t></is></c>';
    }).join('');
    return '<row r="'+(ri+1)+'">'+cells+'</row>';
  }).join('');
  const lastRow=Math.max(1,table.length);
  const sheet='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'+
    '<dimension ref="A1:T'+lastRow+'"/><sheetViews><sheetView workbookViewId="0"/></sheetViews>'+
    '<sheetFormatPr defaultRowHeight="15"/><sheetData>'+sheetRows+'</sheetData><autoFilter ref="A1:T'+lastRow+'"/></worksheet>';
  const files=[
    {name:'[Content_Types].xml',content:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>'},
    {name:'_rels/.rels',content:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>'},
    {name:'xl/workbook.xml',content:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Wallet History" sheetId="1" r:id="rId1"/></sheets></workbook>'},
    {name:'xl/_rels/workbook.xml.rels',content:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'},
    {name:'xl/worksheets/sheet1.xml',content:sheet},
    {name:'xl/styles.xml',content:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'},
    {name:'docProps/core.xml',content:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Pi Monitor Wallet History</dc:title><dc:creator>Pi Monitor</dc:creator></cp:coreProperties>'},
    {name:'docProps/app.xml',content:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Pi Monitor</Application></Properties>'}
  ];
  return zipStore(files);
}
