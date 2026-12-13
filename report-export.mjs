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
