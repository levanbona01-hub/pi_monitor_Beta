/**
 * PI NETWORK HORIZON -> GOOGLE SHEETS | ULTRA v4.2 CORE (SAFE RECOVERY / TELEGRAM QUEUE)
 * Public data only. Never enter seed phrase/private keys.
 * Tabs: DanhSachVi, ThongTinVi, KhoanKhoa_DatCoc, LichSuToanBo, SoDuToken
 */
const CONFIG = {
  BASE_URL: "https://api.mainnet.minepi.com",
  SHEET_VI: "DanhSachVi", SHEET_INFO: "ThongTinVi",
  SHEET_LOCK: "KhoanKhoa_DatCoc", SHEET_HISTORY: "LichSuToanBo",
  SHEET_TOKENS: "SoDuToken",
  SHEET_SYNC_LOG: "NhatKyDongBo",
  SHEET_TG_QUEUE: "Telegram_Pending",
  MAX_CELL_CHARS: 45000, PAGE_SIZE: 200, MAX_PAGES: 40,
  FETCH_RETRIES: 5, DELAY_MS: 300, TIMEZONE: "Asia/Ho_Chi_Minh",
  DELETE_BATCH_SIZE: 200,
  DEFAULT_WALLET_HISTORY_LIMIT: 400,
  MAX_WALLET_HISTORY_LIMIT: 100000,
  HISTORY_COLS: 20,
  HEADERS_INFO: ["Tên tài khoản ví","Khóa công khai","Số dư khả dụng (Pi)","Tổng Pi khóa/đặt cọc","Số khoản khóa","Tổng tài sản Pi","Sequence","Subentry Count","Thresholds JSON","Signers JSON","Flags JSON","Cập nhật (VN)","Account JSON"],
  HEADERS_LOCK: ["Tên tài khoản ví","Khóa công khai","Balance ID","Số lượng tài sản","Sponsor","Predicate / điều kiện","Thời gian mở khóa (VN, nếu xác định)","Ledger sửa đổi","Thời gian sửa đổi","Claimable Balance JSON","Asset Type","Asset Code","Asset Issuer"],
  HEADERS_TOKENS: ["Tên tài khoản ví","Khóa công khai","Tên hiển thị","Asset Type","Asset Code","Asset Issuer","Tổng số dư","Selling liabilities","Số dư khả dụng","Buying liabilities","Cập nhật (VN)"],
  HEADERS_HISTORY: ["Thời gian VN","Thời gian UTC","Khóa công khai","Loại biến động","Effect type","Số lượng tài sản (signed khi xác định)","Phí (stroops)","Ví gửi (From)","Ví nhận (To)","Source Account","Ledger","Memo Type","Memo","Tx Hash","Effect ID","Effect + Operation + Transaction JSON","Asset Type","Asset Code","Asset Issuer","Paging Token (nội bộ)"]
};

function onOpen() {
  // onOpen is intended to run when the spreadsheet UI is opened.
  // Apps Script editor/manual runs and headless trigger contexts may not expose a UI.
  let ui;
  try {
    ui = SpreadsheetApp.getUi();
  } catch (e) {
    Logger.log("onOpen skipped: no spreadsheet UI context. Open/reload the Google Sheets file to build menus. " + e);
    return;
  }
  ui.createMenu("Pi Tracker")
    .addItem("📊 Trạng thái hệ thống", "piTrackShowSystemStatus")
    .addItem("🔄 Làm mới trạng thái", "piTrackShowSystemStatus")
    .addSeparator()
    .addItem("1. Chuẩn hóa 5 tab", "setupPiTracker")
    .addItem("2. Đồng bộ tất cả ví (v4.2 Safe)", "dongBoDuLieuPiUltra")
    .addItem("3. Quét lại lịch sử (không xóa dữ liệu)", "resetPiCursors")
    .addItem("4. Dọn dữ liệu trùng", "dedupePiTrackerData")
    .addItem("5. Thử phục hồi ví lỗi", "piTrackerRetryFailedWallets")
    .addSeparator()
    .addItem("♻️ Xóa toàn bộ dữ liệu & khởi tạo lại", "piTrackResetAllDataKeepWallets")
    .addToUi();

  // Create both menus on every spreadsheet open. The installable onOpen
  // trigger is retained for compatibility, but is no longer required just
  // to make the Telegram menu visible.
  try {
    telegramOnOpenMenu_();
  } catch (e) {
    Logger.log("Telegram menu skipped because the spreadsheet UI is unavailable: " + e);
  }
}
/**
 * Xóa dữ liệu vận hành để bắt đầu lại, nhưng tuyệt đối giữ nguyên mã nguồn
 * Apps Script và toàn bộ nội dung/định dạng của tab DanhSachVi.
 * Chỉ gỡ các trigger do PiTrack tạo ra; không đụng trigger không thuộc PiTrack.
 */
function piTrackResetAllDataKeepWallets() {
  const ui = SpreadsheetApp.getUi();
  const first = ui.alert(
    "XÁC NHẬN LÀM SẠCH PI TRACK",
    "Thao tác này sẽ xóa TẤT CẢ trang tính ngoại trừ DanhSachVi, toàn bộ Script Properties và các trigger tự động của PiTrack.\n\n" +
    "Mã nguồn Apps Script và trang tính DanhSachVi được giữ nguyên.\n\n" +
    "Dữ liệu đã xóa không thể khôi phục. Bạn có muốn tiếp tục?",
    ui.ButtonSet.YES_NO
  );
  if (first !== ui.Button.YES) return;

  const second = ui.alert(
    "XÁC NHẬN LẦN CUỐI",
    "Bạn xác nhận xóa sạch dữ liệu vận hành và chỉ giữ lại trang tính DanhSachVi?",
    ui.ButtonSet.YES_NO
  );
  if (second !== ui.Button.YES) return;

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) {
    ui.alert("PiTrack đang có tiến trình khác chạy. Chưa có dữ liệu nào bị xóa. Hãy thử lại sau.");
    return;
  }

  let deletedSheets = 0;
  let deletedTriggers = 0;
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const walletSheet = ss.getSheetByName("DanhSachVi");
    if (!walletSheet) {
      throw new Error("Không tìm thấy trang tính DanhSachVi. Đã dừng để tránh xóa nhầm toàn bộ bảng tính.");
    }

    // Remove every other tab, including hidden tabs. Never edit DanhSachVi.
    ss.getSheets().forEach(sh => {
      if (sh.getSheetId() !== walletSheet.getSheetId()) {
        ss.deleteSheet(sh);
        deletedSheets++;
      }
    });

    // The Apps Script source files are not spreadsheet data and are not touched.
    // Clear project Script Properties so old cursors, credentials, report periods,
    // queue markers, status values and cached configuration cannot affect a fresh run.
    PropertiesService.getScriptProperties().deleteAllProperties();

    // Remove only known PiTrack-managed triggers; preserve unrelated project triggers.
    const piTrackHandlers = [
      "dongBoDuLieuPiUltra",
      "telegramMonitor",
      "telegramSyncCoreThenMonitor_",
      "piTrackerRetryCoreAfterBusy_",
      "telegramOnOpenMenu_",
      "telegramSyncReportWalletsOnEdit_"
    ];
    ScriptApp.getProjectTriggers().forEach(trigger => {
      if (piTrackHandlers.indexOf(trigger.getHandlerFunction()) >= 0) {
        ScriptApp.deleteTrigger(trigger);
        deletedTriggers++;
      }
    });

    SpreadsheetApp.flush();
    ui.alert(
      "ĐÃ LÀM SẠCH PI TRACK",
      "Đã xóa " + deletedSheets + " trang tính.\n" +
      "Đã gỡ " + deletedTriggers + " trigger thuộc PiTrack.\n\n" +
      "Còn lại duy nhất trang tính DanhSachVi.\n" +
      "Mã nguồn Apps Script được giữ nguyên.\n\n" +
      "Core sẽ không dùng Cursor cũ. Hãy chạy chuẩn hóa/khởi tạo lại và cấu hình Telegram, lịch tự động khi sẵn sàng.",
      ui.ButtonSet.OK
    );
  } catch (err) {
    ui.alert("LÀM SẠCH CHƯA HOÀN TẤT", String(err && err.message || err), ui.ButtonSet.OK);
    throw err;
  } finally {
    lock.releaseLock();
  }
}

function setupPiTracker() {
  const ss=SpreadsheetApp.getActiveSpreadsheet();
  migrateNamedWalletColumns_(ss);
  ensureSheet_(ss,CONFIG.SHEET_VI,["Tên tài khoản ví","Địa chỉ ví","Tải một phần","Giới hạn lịch sử"]);
  ensureWalletHistorySettings_(ss.getSheetByName(CONFIG.SHEET_VI));
  ensureSheet_(ss,CONFIG.SHEET_INFO,CONFIG.HEADERS_INFO);
  ensureSheet_(ss,CONFIG.SHEET_LOCK,CONFIG.HEADERS_LOCK);
  ensureSheet_(ss,CONFIG.SHEET_HISTORY,CONFIG.HEADERS_HISTORY);
  ensureSheet_(ss,CONFIG.SHEET_TOKENS,CONFIG.HEADERS_TOKENS);
  ensureBackupSheet_(ss);
  ensureSyncLogSheet_(ss);
  ensureTelegramQueueSheet_(ss);
  try { ss.getSheetByName(CONFIG.SHEET_HISTORY).hideColumns(20); } catch(e) {}
  try { ss.getSheetByName(CONFIG.SHEET_TG_QUEUE).hideSheet(); } catch(e) {}
  SpreadsheetApp.getUi().alert("Đã chuẩn hóa. Đã tạo NhatKyDongBo và hàng đợi Telegram ẩn. DanhSachVi: A=tên ví, B=địa chỉ công khai, C=checkbox tải một phần, D=giới hạn lịch sử (mặc định 400). C bỏ chọn = lưu toàn bộ lịch sử.");
}
/** Migrate legacy layouts once, preserving existing rows by inserting the new name column at A. */
function migrateNamedWalletColumns_(ss){
  const specs=[
    {name:CONFIG.SHEET_VI,legacy:["DiaChiVi","Địa chỉ ví"],fresh:["Tên tài khoản ví","Địa chỉ ví"]},
    {name:CONFIG.SHEET_INFO,legacy:["Khóa công khai"],fresh:CONFIG.HEADERS_INFO},
    {name:CONFIG.SHEET_LOCK,legacy:["Khóa công khai"],fresh:CONFIG.HEADERS_LOCK},
    {name:CONFIG.SHEET_TOKENS,legacy:["Khóa công khai"],fresh:CONFIG.HEADERS_TOKENS}
  ];
  specs.forEach(spec=>{
    let sh=ss.getSheetByName(spec.name);if(!sh||sh.getLastRow()===0)return;
    const first=String(sh.getRange(1,1).getDisplayValue()||"").trim();
    if(spec.name===CONFIG.SHEET_VI&&spec.legacy.includes(first)){
      sh.insertColumnBefore(1);
      sh.getRange(1,1,1,2).setValues([["Tên tài khoản ví","Địa chỉ ví"]]);
    }else if((spec.name===CONFIG.SHEET_INFO||spec.name===CONFIG.SHEET_LOCK)&&spec.legacy.includes(first)){
      sh.insertColumnBefore(1);
      sh.getRange(1,1).setValue("Tên tài khoản ví");
      sh.getRange(1,2).setValue("Khóa công khai");
    }else if(spec.name===CONFIG.SHEET_TOKENS&&spec.legacy.includes(first)){
      // Legacy SoDuToken stored the public key in column A; insert wallet name at A.
      sh.insertColumnBefore(1);
      sh.getRange(1,1,1,2).setValues([["Tên tài khoản ví","Khóa công khai"]]);
    }
  });
}

function ensureSheet_(ss,name,headers) {
  let sh=ss.getSheetByName(name); if(!sh) sh=ss.insertSheet(name);
  if(sh.getLastRow()===0) sh.getRange(1,1,1,headers.length).setValues([headers]);
  else sh.getRange(1,1,1,headers.length).setValues([headers]);
  sh.setFrozenRows(1); return sh;
}
function ensureWalletHistorySettings_(sh){
  if(!sh)return;
  sh.getRange(1,1,1,4).setValues([["Tên tài khoản ví","Địa chỉ ví","Tải một phần","Giới hạn lịch sử"]]);
  const last=Math.max(2,sh.getLastRow());
  if(last>=2){
    const range=sh.getRange(2,1,last-1,4);
    const values=range.getValues();
    let changed=false;
    values.forEach(r=>{
      const hasWallet=String(r[0]||'').trim()||String(r[1]||'').trim();
      if(!hasWallet)return;
      if(r[2]===''||r[2]===null){r[2]=false;changed=true;}
      if(r[3]===''||r[3]===null||!Number.isFinite(Number(r[3]))||Number(r[3])<1){r[3]=CONFIG.DEFAULT_WALLET_HISTORY_LIMIT;changed=true;}
    });
    if(changed)range.setValues(values);
  }
  const checkboxRule=SpreadsheetApp.newDataValidation().requireCheckbox().build();
  sh.getRange(2,3,Math.max(1,sh.getMaxRows()-1),1).setDataValidation(checkboxRule);
  sh.getRange(2,4,Math.max(1,sh.getMaxRows()-1),1).setNumberFormat('0');
  sh.getRange(1,1,1,4).setFontWeight('bold');
}

function dongBoDuLieuPiUltra() {
  const startedAt = new Date();
  const runId = Utilities.getUuid();
  const result = { runId: runId, total: 0, success: 0, failed: 0, errors: [], startedAt: startedAt, finishedAt: null, ok: false, skipped: false };
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let lock = null;
  let locked = false;
  let alertText = '';

  try {
    // Acquire the shared-data lock BEFORE setup/migration or reading/writing tabs.
    // Core and Telegram still serialize access to shared Sheets, but contention
    // is now a deferred run rather than a false failure for every wallet.
    lock = LockService.getScriptLock();
    if (!lock.tryLock(10000)) {
      result.skipped = true;
      result.skipReason = 'LOCK_BUSY';
      result.errors.push('Đang có tiến trình khác sử dụng dữ liệu chung. Lượt Core này được hoãn, chưa ví nào được xử lý.');
      scheduleCoreRetryAfterBusy_();
    } else {
      locked = true;
      setupQuiet_(ss);
      const walletSheet = ss.getSheetByName(CONFIG.SHEET_VI);
      if (!walletSheet || walletSheet.getLastRow() < 2) {
        throw new Error('Chưa có ví trong DanhSachVi. Nhập tên tài khoản Pi ở cột A và địa chỉ ví ở cột B.');
      }

      const input = walletSheet.getRange(2, 1, walletSheet.getLastRow() - 1, 4).getValues();
      const walletMap = new Map();
      input.forEach(r => {
        const name = String(r[0] || '').trim();
        const address = String(r[1] || '').trim();
        const partial = r[2] === true || String(r[2] || '').toUpperCase() === 'TRUE';
        const rawLimit = Number(r[3] || CONFIG.DEFAULT_WALLET_HISTORY_LIMIT);
        const limit = Math.max(1, Math.min(CONFIG.MAX_WALLET_HISTORY_LIMIT,
          Number.isFinite(rawLimit) && rawLimit > 0 ? Math.floor(rawLimit) : CONFIG.DEFAULT_WALLET_HISTORY_LIMIT));
        if (isWallet_(address) && !walletMap.has(address)) {
          walletMap.set(address, { name: name || 'Ví chưa đặt tên', historyMode: partial ? 'partial' : 'full', historyLimit: limit });
        }
      });
      const wallets = [...walletMap.entries()].map(([address, settings]) => ({
        address: address, name: settings.name, historyMode: settings.historyMode, historyLimit: settings.historyLimit
      }));
      result.total = wallets.length;
      if (!wallets.length) throw new Error('Không tìm thấy địa chỉ ví Pi hợp lệ ở DanhSachVi cột B.');

      const shI = ss.getSheetByName(CONFIG.SHEET_INFO);
      const shL = ss.getSheetByName(CONFIG.SHEET_LOCK);
      const shH = ss.getSheetByName(CONFIG.SHEET_HISTORY);
      const shT = ss.getSheetByName(CONFIG.SHEET_TOKENS);
      dedupeSheets_(ss, [shI, shL, shT]);
      wallets.forEach(item => {
        const walletStarted = new Date();
        const settings = { mode: item.historyMode, limit: item.historyLimit };
        try {
          syncOneWallet_(item.name, item.address, shI, shL, shH, shT, settings);
          result.success++;
          appendSyncLog_(ss, runId, item.name, item.address, settings, 'THÀNH CÔNG', walletStarted, '');
        } catch (e) {
          const detail = String(e && e.stack || e && e.message || e);
          result.errors.push(item.name + ' (' + item.address + ') — ' + String(e && e.message || e));
          appendSyncLog_(ss, runId, item.name, item.address, settings, 'THẤT BẠI', walletStarted, detail);
        }
      });
      result.failed = wallets.length - result.success;
      dedupeSheets_(ss, [shI, shL, shT]);
      formatSheets_(shI, shL, shH, shT);
      // Refresh the report's token-threshold catalog from the latest known
      // balances, but never alter or remove existing user-configured rows.
      if (result.success > 0 && typeof tgAutoUpdateTokenThresholds_ === 'function') {
        try {
          const addedTokens = tgAutoUpdateTokenThresholds_(ss);
          Logger.log('Auto token threshold sync: added ' + addedTokens + ' new token(s).');
        } catch (tokenSyncError) {
          Logger.log('Auto token threshold sync failed: ' + tokenSyncError);
        }
      }
    }
  } catch (e) {
    result.errors.push(String(e && e.stack || e && e.message || e));
    if (result.total > 0) result.failed = Math.max(result.failed, result.total - result.success);
  } finally {
    if (locked && lock) {
      try { lock.releaseLock(); } catch (releaseError) { Logger.log('Core lock release error: ' + releaseError); }
    }
    result.finishedAt = new Date();
    if (result.skipped) {
      // A lock collision is not a wallet/API failure and must not be counted as one.
      result.failed = 0;
      result.ok = false;
      appendSyncLog_(ss, runId, 'TỔNG KẾT', '', {}, 'BỎ QUA – ĐANG BẬN', startedAt,
        'Lượt Core chưa xử lý ví nào. Hệ thống đã lên lịch thử lại nếu chưa có lượt thử lại chờ sẵn.');
      alertText = 'Đồng bộ Core được HOÃN vì đang có tiến trình khác sử dụng dữ liệu chung.\nChưa ví nào bị đánh dấu thất bại. Hệ thống sẽ thử lại tự động nếu còn lượt thử lại.';
    } else {
      try { PropertiesService.getScriptProperties().deleteProperty('PITRACK_CORE_BUSY_RETRY_COUNT'); } catch (retryResetError) { Logger.log('Could not reset Core retry counter: ' + retryResetError); }
      result.failed = Math.max(result.failed, result.total - result.success);
      result.ok = result.failed === 0 && result.errors.length === 0;
      appendSyncLog_(ss, runId, 'TỔNG KẾT', '', {}, result.ok ? 'HOÀN TẤT' : 'CÓ LỖI',
        startedAt, 'Thành công: ' + result.success + '/' + result.total + '; thất bại: ' + result.failed +
        (result.errors.length ? '; ' + result.errors.join(' | ') : ''));
      alertText = 'Đồng bộ Core: ' + result.success + '/' + result.total + ' ví thành công; ' + result.failed + ' ví thất bại.';
      if (result.errors.length) alertText += '\nChi tiết:\n' + result.errors.join('\n');
    }

    piTrackRecordRunStatus_("CORE", result.skipped ? "SKIPPED" : (result.ok ? "SUCCESS" : "FAILED"), result.finishedAt, result.errors.join(" | "));
    if (!result.skipped && typeof telegramNotifyCoreSync_ === 'function') {
      try { telegramNotifyCoreSync_(result); }
      catch (notifyError) { Logger.log('Telegram sync notification failed: ' + notifyError); }
    }
    try { SpreadsheetApp.getUi().alert(alertText); }
    catch (uiError) { Logger.log(alertText); }
  }
  return result;
}

// Queue at most one short-delay retry after lock contention. Limit consecutive
// retries to avoid trigger storms; the regular Core schedule remains the fallback.
function scheduleCoreRetryAfterBusy_() {
  const props = PropertiesService.getScriptProperties();
  const key = 'PITRACK_CORE_BUSY_RETRY_COUNT';
  const count = Number(props.getProperty(key) || 0);
  if (count >= 3) {
    Logger.log('Core busy retry limit reached; the regular Core schedule will retry later.');
    return false;
  }
  const handler = 'piTrackerRetryCoreAfterBusy_';
  const exists = ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === handler);
  if (exists) return true;
  try {
    ScriptApp.newTrigger(handler).timeBased().after(60 * 1000).create();
    props.setProperty(key, String(count + 1));
    return true;
  } catch (e) {
    Logger.log('Could not schedule Core busy retry: ' + e);
    return false;
  }
}

function piTrackerRetryCoreAfterBusy_() {
  // Clear any stale one-shot trigger and retry through the normal guarded path.
  const handler = 'piTrackerRetryCoreAfterBusy_';
  ScriptApp.getProjectTriggers().forEach(t => {
    if (t.getHandlerFunction() === handler) ScriptApp.deleteTrigger(t);
  });
  const props = PropertiesService.getScriptProperties();
  const key = 'PITRACK_CORE_BUSY_RETRY_COUNT';
  try {
    const result = dongBoDuLieuPiUltra();
    if (!result || !result.skipped) props.deleteProperty(key);
    return result;
  } catch (e) {
    Logger.log('Core deferred retry failed: ' + e);
    return null;
  }
}

function setupQuiet_(ss){
  migrateNamedWalletColumns_(ss);
  ensureSheet_(ss,CONFIG.SHEET_VI,["Tên tài khoản ví","Địa chỉ ví","Tải một phần","Giới hạn lịch sử"]);
  ensureWalletHistorySettings_(ss.getSheetByName(CONFIG.SHEET_VI));
  ensureSheet_(ss,CONFIG.SHEET_INFO,CONFIG.HEADERS_INFO);
  ensureSheet_(ss,CONFIG.SHEET_LOCK,CONFIG.HEADERS_LOCK);
  ensureSheet_(ss,CONFIG.SHEET_HISTORY,CONFIG.HEADERS_HISTORY);
  ensureSheet_(ss,CONFIG.SHEET_TOKENS,CONFIG.HEADERS_TOKENS);
  ensureBackupSheet_(ss);
  ensureSyncLogSheet_(ss);
  ensureTelegramQueueSheet_(ss);
  try { ss.getSheetByName(CONFIG.SHEET_HISTORY).hideColumns(20); } catch(e) {}
  try { ss.getSheetByName(CONFIG.SHEET_TG_QUEUE).hideSheet(); } catch(e) {}
}
function ensureBackupSheet_(ss){
  let b=ss.getSheetByName("AntiDuplicate_Backup");
  if(!b)b=ss.insertSheet("AntiDuplicate_Backup");
  const headers=["Thời điểm","Tab","Dòng gốc","Khóa trùng","Dữ liệu dòng (JSON)"];
  if(b.getLastRow()===0)b.getRange(1,1,1,headers.length).setValues([headers]);
  else b.getRange(1,1,1,headers.length).setValues([headers]);
  b.setFrozenRows(1);return b;
}

function ensureSyncLogSheet_(ss){
  let sh=ss.getSheetByName(CONFIG.SHEET_SYNC_LOG);
  if(!sh)sh=ss.insertSheet(CONFIG.SHEET_SYNC_LOG);
  const headers=["Thời điểm (VN)","Mã lượt chạy","Ví","Địa chỉ ví","Chế độ lịch sử","Giới hạn","Trạng thái","Thời lượng (ms)","Chi tiết"];
  if(sh.getLastRow()===0)sh.getRange(1,1,1,headers.length).setValues([headers]);
  else sh.getRange(1,1,1,headers.length).setValues([headers]);
  sh.setFrozenRows(1);
  return sh;
}
function ensureTelegramQueueSheet_(ss){
  let sh=ss.getSheetByName(CONFIG.SHEET_TG_QUEUE);
  if(!sh)sh=ss.insertSheet(CONFIG.SHEET_TG_QUEUE);
  if(sh.getLastRow()===0)sh.getRange(1,1,1,CONFIG.HEADERS_HISTORY.length).setValues([CONFIG.HEADERS_HISTORY]);
  else sh.getRange(1,1,1,CONFIG.HEADERS_HISTORY.length).setValues([CONFIG.HEADERS_HISTORY]);
  sh.setFrozenRows(1);
  try{sh.hideSheet();}catch(e){}
  return sh;
}
function appendSyncLog_(ss,runId,walletName,wallet,settings,status,started,detail){
  try{
    const sh=ensureSyncLogSheet_(ss);
    const now=new Date();
    const elapsed=started?now.getTime()-started.getTime():0;
    sh.appendRow([Utilities.formatDate(now,CONFIG.TIMEZONE,"dd/MM/yyyy HH:mm:ss"),runId||"",
      walletName||"",wallet||"",settings&&settings.mode||"",settings&&settings.limit||"",
      status||"",elapsed,String(detail||"").slice(0,4000)]);
    // Keep the header plus the 100 newest synchronization log records.
    const maxRows=101;
    if(sh.getLastRow()>maxRows)sh.deleteRows(2,sh.getLastRow()-maxRows+1);
  }catch(logError){Logger.log("PiTracker log write failed: "+logError);}
}
function telegramQueueEnabled_(){
  const p=PropertiesService.getScriptProperties();
  return !!(p.getProperty(TG_PROP.TOKEN)&&p.getProperty(TG_PROP.CHAT_ID));
}
function enqueueTelegramEffects_(ss,rows){
  if(!rows||!rows.length||!telegramQueueEnabled_())return 0;
  const sh=ensureTelegramQueueSheet_(ss);
  const last=sh.getLastRow();
  const known=new Set();
  if(last>=2){
    const keys=sh.getRange(2,3,last-1,13).getDisplayValues();
    keys.forEach(r=>{if(r[0]&&r[12])known.add(String(r[0]).trim()+"|"+String(r[12]).trim());});
  }
  const fresh=rows.filter(r=>{
    const k=String(r[2]||"").trim()+"|"+String(r[14]||"").trim();
    if(!r[2]||!r[14]||known.has(k))return false;
    known.add(k);return true;
  });
  if(fresh.length)appendRows_(sh,fresh);
  return fresh.length;
}
function pruneTelegramQueue_(sh,p){
  if(!sh||sh.getLastRow()<2)return 0;
  const wallets=sh.getRange(2,3,sh.getLastRow()-1,13).getDisplayValues();
  const remove=[];
  wallets.forEach((r,i)=>{
    const address=String(r[0]||"").trim(),effectId=String(r[12]||"").trim();
    if(!address||!effectId)return;
    const marker=p.getProperty(TG_PROP.LAST_EFFECT_PREFIX+address);
    if(marker&&marker!=="NO_HISTORY"&&tgCompareEffectIds_(effectId,marker)<=0)remove.push(i+2);
  });
  return remove.length?deleteRowsByIndices_(sh,remove):0;
}
function isWallet_(s){return /^G[A-Z2-7]{55}$/.test(String(s||""));}
function syncOneWallet_(walletName,wallet,shI,shL,shH,shT,historySettings) {
  const account=fetchJson_(CONFIG.BASE_URL+"/accounts/"+encodeURIComponent(wallet));
  if(!account) throw new Error("Không đọc được Account (404 hoặc API lỗi); bỏ qua cập nhật để tránh ghi dữ liệu giả.");
  if(!Array.isArray(account.balances)) throw new Error("Account API không có danh sách balances hợp lệ; giữ nguyên dữ liệu cũ.");
  const claimables=getClaimables_(wallet);
  upsertInfo_(shI,walletName,wallet,account,claimables);
  updateTokenBalances_(walletName,wallet,account,shT);
  updateClaimables_(walletName,wallet,shL,claimables);
  updateEffects_(wallet,shH,historySettings);
}
function validatePiApiUrl_(url) {
  const value = decodeAmp_(url);
  // Pagination URLs originate from API responses. Never follow an off-domain
  // link: this prevents an untrusted next.href from turning UrlFetch into SSRF.
  if (!/^https:\/\/api\.mainnet\.minepi\.com(?:\/|$)/i.test(value) || /[\r\n]/.test(value)) {
    throw new Error("Từ chối URL API không thuộc api.mainnet.minepi.com.");
  }
  return value;
}
function fetchJson_(url) {
  url=validatePiApiUrl_(url);
  let last;
  for(let n=1;n<=CONFIG.FETCH_RETRIES;n++){
    let response;
    try {
      response=UrlFetchApp.fetch(url,{muteHttpExceptions:true,headers:{"Accept":"application/json"}});
    } catch(e) {
      last=e;
      if(n<CONFIG.FETCH_RETRIES) Utilities.sleep(backoffMs_(n));
      continue;
    }
    const c=response.getResponseCode(), body=response.getContentText();
    if(c>=200&&c<300){
      if(!body)return null;
      try{return JSON.parse(body);}catch(e){throw new Error("JSON không hợp lệ từ API: "+String(e.message||e));}
    }
    if(c===404)return null;
    last=new Error("HTTP "+c+" "+body.slice(0,250));
    // Retry only transient/rate-limit failures. Other 4xx errors are permanent.
    if(c!==429&&c<500)throw last;
    if(n<CONFIG.FETCH_RETRIES)Utilities.sleep(backoffMs_(n));
  }
  throw last||new Error("API request failed");
}
function backoffMs_(attempt){
  const base=CONFIG.DELAY_MS*Math.pow(2,Math.max(0,attempt-1));
  return Math.min(8000,base+Math.floor(Math.random()*250));
}
function decodeAmp_(u){return String(u||"").replace(/\\u0026/g,"&").replace(/&amp;/g,"&");}
function getRecords_(url) {
  let out=[],visited=new Set(),pages=0;
  while(url&&pages<CONFIG.MAX_PAGES&&!visited.has(url)){
    url=decodeAmp_(url);visited.add(url);
    const j=fetchJson_(url);
    if(!j||!j._embedded||!Array.isArray(j._embedded.records))throw new Error("Phản hồi phân trang API không hợp lệ; giữ nguyên dữ liệu cũ.");
    const a=j._embedded.records;if(!a.length)break;
    out.push(...a);pages++;
    const next=j._links&&j._links.next&&j._links.next.href;
    url=next&&decodeAmp_(next)!==url?decodeAmp_(next):null;
    if(a.length<CONFIG.PAGE_SIZE)break;
  }
  return out;
}
function upsertInfo_(sh,name,w,a,locks){
  const native=(a.balances||[]).find(x=>x.asset_type==="native");
  const avail=native?Number(native.balance||0):0;
  locks=Array.isArray(locks)?locks:[];
  const locked=locks.reduce((s,b)=>s+Number(b.amount||0),0);
  const row=[name,w,avail,locked,locks.length,avail+locked,a.sequence||"",a.subentry_count||0,"","","",new Date(),""];
  upsertByKey_(sh,w,row,2);
}
/** Sync every asset currently held by this account. Asset identity is type+code+issuer. */
function updateTokenBalances_(name,w,account,sh){
  const balances=Array.isArray(account.balances)?account.balances:[];
  const rows=balances.map(b=>{
    const type=String(b.asset_type||"");
    const code=type==="native"?"PI":String(b.asset_code||"");
    const issuer=type==="native"?"":String(b.asset_issuer||"");
    const total=Number(b.balance||0);
    const selling=Number(b.selling_liabilities||0);
    const buying=Number(b.buying_liabilities||0);
    const available=total-selling;
    const display=type==="native"?"Pi Network (PI)":code;
    return [name,w,display,type,code,issuer,total,selling,available,buying,new Date()];
  });
  // Public key in column B is the stable wallet identity.
  replaceWalletRows_(sh,2,w,rows);
}
function getClaimables_(w){
  const url=CONFIG.BASE_URL+"/claimable_balances?claimant="+encodeURIComponent(w)+"&limit="+CONFIG.PAGE_SIZE+"&order=asc";
  return getRecords_(url);
}
function updateClaimables_(name,w,sh,records){
  records=Array.isArray(records)?records:getClaimables_(w);
  const rows=records.map(b=>{
    const predicates=(b.claimants||[]).map(c=>c.predicate).filter(Boolean);
    const desc=predicates.map(predicateText_).join(" | ");
    const unlock=predicates.map(extractPredicateDate_).filter(Boolean).join(" | ");
    return [name,w,b.id||"",Number(b.amount||0),b.sponsor||"",desc,unlock,b.last_modified_ledger||"",b.last_modified_time||"", "",String(b.asset_type||""),String(b.asset_code||""),String(b.asset_issuer||"")];
  });
  replaceWalletRows_(sh,2,w,rows);
}
function predicateText_(p){
  if(!p)return "";
  if(p.unconditional)return "Unconditional";
  if(p.abs_before)return "Absolute before "+p.abs_before;
  if(p.rel_before)return "Relative before "+p.rel_before;
  if(p.not)return "Not("+predicateText_(p.not)+")";
  if(p.and)return "And("+p.and.map(predicateText_).join("; ")+")";
  if(p.or)return "Or("+p.or.map(predicateText_).join("; ")+")";
  return JSON.stringify(p);
}
function extractPredicateDate_(p){
  if(!p)return "";
  if(p.abs_before)return p.abs_before;
  if(p.not)return extractPredicateDate_(p.not);
  if(p.and){const x=p.and.map(extractPredicateDate_).filter(Boolean);return x.join(" & ");}
  if(p.or){const x=p.or.map(extractPredicateDate_).filter(Boolean);return x.join(" OR ");}
  return "";
}
function updateEffects_(w,sh,settings){
  settings=settings||{};
  const mode=settings.mode==='partial'?'partial':'full';
  const limit=Math.max(1,Math.min(CONFIG.MAX_WALLET_HISTORY_LIMIT,Math.floor(Number(settings.limit)||CONFIG.DEFAULT_WALLET_HISTORY_LIMIT)));
  const props=PropertiesService.getScriptProperties();
  const key="CURSOR_"+w,modeKey="HISTORY_MODE_"+w,bootstrapKey="HISTORY_BOOTSTRAP_"+w;
  let cursor=props.getProperty(key)||"";
  const previousMode=props.getProperty(modeKey)||"";
  const opCache=new Map(),txCache=new Map();
  const txMap=mode==='partial'?Object.create(null):loadTransactionsMap_(w);

  if(mode==='partial'){
    // First entry into rolling mode (including conversion from full history):
    // fetch only the newest N effects, then continue incrementally from newest paging token.
    const limitKey="HISTORY_LIMIT_"+w;
    const needsBootstrap=previousMode!=='partial'||props.getProperty(bootstrapKey)!=='1'||!cursor||props.getProperty(limitKey)!==String(limit);
    if(needsBootstrap){
      props.deleteProperty("PARTIAL_SCAN_URL_"+w);
      props.deleteProperty("PARTIAL_SCAN_NEWEST_"+w);
      const latest=fetchLatestEffects_(w,limit);
      const ids=readEffectSet_(sh,w);
      const ordered=latest.records.slice().sort((a,b)=>comparePagingTokens_(
        String(a.paging_token||a.id||''),String(b.paging_token||b.id||'')));
      const rows=buildEffectRows_(w,ordered,ids,opCache,txCache,txMap);
      if(rows.length){
        // When changing modes/limits, retain the previous cursor so the next run
        // can scan every intervening effect; queue only effects newer than it.
        const notifyRows=cursor?rows.filter(r=>r[19]&&comparePagingTokens_(String(r[19]),cursor)>0):[];
        if(notifyRows.length)enqueueTelegramEffects_(SpreadsheetApp.getActiveSpreadsheet(),notifyRows);
        appendRows_(sh,rows);
      }
      const newestToken=latest.newestPagingToken||'';
      if(!cursor){if(newestToken)props.setProperty(key,newestToken);else props.deleteProperty(key);}
      props.setProperty(modeKey,'partial');
      props.setProperty(bootstrapKey,'1');
      props.setProperty(limitKey,String(limit));
      trimWalletHistory_(sh,w,limit);
      return;
    }
    // Incremental rolling sync: walk backward from the newest effect and stop as soon
    // as the saved cursor is reached, or once the configured window of new effects is collected.
    const scanUrlKey="PARTIAL_SCAN_URL_"+w;
    const scanNewestKey="PARTIAL_SCAN_NEWEST_"+w;
    const scanUrl=props.getProperty(scanUrlKey)||'';
    const scanNewest=props.getProperty(scanNewestKey)||cursor;
    const recent=fetchNewerEffectsDescending_(w,cursor,CONFIG.PAGE_SIZE*CONFIG.MAX_PAGES,scanUrl);
    if(recent.records.length){
      const ids=readEffectSet_(sh,w);
      const ordered=recent.records.slice().sort((a,b)=>comparePagingTokens_(
        String(a.paging_token||a.id||''),String(b.paging_token||b.id||'')));
      const rows=buildEffectRows_(w,ordered,ids,opCache,txCache,txMap);
      if(rows.length){
        enqueueTelegramEffects_(SpreadsheetApp.getActiveSpreadsheet(),rows);
        appendRows_(sh,rows);
      }
    }
    const newestSeen=recent.newestPagingToken&&comparePagingTokens_(recent.newestPagingToken,scanNewest)>0
      ? recent.newestPagingToken : scanNewest;
    if(recent.complete){
      if(newestSeen&&newestSeen!==cursor)props.setProperty(key,newestSeen);
      props.deleteProperty(scanUrlKey);
      props.deleteProperty(scanNewestKey);
    }else if(recent.nextUrl){
      props.setProperty(scanUrlKey,recent.nextUrl);
      if(newestSeen)props.setProperty(scanNewestKey,newestSeen);
    }
    trimWalletHistory_(sh,w,limit);
    props.setProperty(modeKey,'partial');
    props.setProperty(bootstrapKey,'1');
    props.setProperty(limitKey,String(limit));
    return;
  }else if(previousMode==='partial'){
    // Switching back to full history intentionally restarts from the oldest API page.
    props.deleteProperty(key);
    props.deleteProperty(bootstrapKey);
    props.deleteProperty("PARTIAL_SCAN_URL_"+w);
    props.deleteProperty("PARTIAL_SCAN_NEWEST_"+w);
    cursor='';
  }

  const ids=readEffectSet_(sh,w);
  let url=CONFIG.BASE_URL+"/accounts/"+encodeURIComponent(w)+"/effects?limit="+CONFIG.PAGE_SIZE+"&order=asc";
  if(cursor)url+="&cursor="+encodeURIComponent(cursor);
  const seenUrls=new Set();let pages=0,checkpoint=cursor;
  while(url&&pages<CONFIG.MAX_PAGES&&!seenUrls.has(url)){
    url=decodeAmp_(url);seenUrls.add(url);
    const j=fetchJson_(url);
    if(!j||!j._embedded||!Array.isArray(j._embedded.records))throw new Error("Không đọc được trang lịch sử effects; giữ nguyên Cursor của trang chưa hoàn tất để thử lại.");
    const rec=j._embedded.records;if(!rec.length)break;
    let pageToken=checkpoint;
    rec.forEach(e=>{if(e.paging_token)pageToken=String(e.paging_token);});
    const pageRows=buildEffectRows_(w,rec,ids,opCache,txCache,txMap);
    // Persist notification queue and history page before advancing the cursor.
    // The queue survives Rolling-window trimming and is drained by Telegram Monitor.
    if(pageRows.length){
      enqueueTelegramEffects_(SpreadsheetApp.getActiveSpreadsheet(),pageRows);
      appendRows_(sh,pageRows);
    }
    checkpoint=pageToken;
    if(checkpoint)props.setProperty(key,checkpoint);
    const next=j._links&&j._links.next&&j._links.next.href;
    url=next&&decodeAmp_(next)!==url?decodeAmp_(next):null;
    pages++;if(rec.length<CONFIG.PAGE_SIZE)break;
  }
  props.setProperty(modeKey,mode);
}

/** Fetch only the newest N effects for rolling-window wallets. Horizon's descending
 * pagination walks from newest to older records; results are later written oldest-first. */
function fetchLatestEffects_(w,limit){
  let url=CONFIG.BASE_URL+"/accounts/"+encodeURIComponent(w)+"/effects?limit="+CONFIG.PAGE_SIZE+"&order=desc";
  const records=[],visited=new Set();let pages=0,newestPagingToken='';
  while(url&&records.length<limit&&pages<Math.ceil(limit/CONFIG.PAGE_SIZE)+2&&!visited.has(url)){
    url=decodeAmp_(url);visited.add(url);
    const j=fetchJson_(url);
    if(!j||!j._embedded||!Array.isArray(j._embedded.records))throw new Error('Không đọc được trang effects mới nhất; giữ nguyên lịch sử hiện có.');
    const page=j._embedded.records;
    if(!page.length)break;
    page.forEach(e=>{
      const token=String(e.paging_token||'');
      if(token&&(!newestPagingToken||comparePagingTokens_(token,newestPagingToken)>0))newestPagingToken=token;
    });
    records.push(...page);
    const next=j._links&&j._links.next&&j._links.next.href;
    url=next&&decodeAmp_(next)!==url?decodeAmp_(next):null;
    pages++;
    if(page.length<CONFIG.PAGE_SIZE)break;
  }
  return {records:records.slice(0,limit),newestPagingToken:newestPagingToken};
}

/** Collect only effects newer than the saved cursor, using descending pages. This avoids
 * replaying a huge backlog when a large wallet has thousands of new effects between runs. */
function fetchNewerEffectsDescending_(w,cursor,maxRecords,startUrl){
  let url=startUrl||CONFIG.BASE_URL+"/accounts/"+encodeURIComponent(w)+"/effects?limit="+CONFIG.PAGE_SIZE+"&order=desc";
  const records=[],visited=new Set();let pages=0,newestPagingToken='',crossedCursor=false;
  const maxPages=CONFIG.MAX_PAGES;
  while(url&&records.length<maxRecords&&pages<maxPages&&!visited.has(url)){
    url=decodeAmp_(url);visited.add(url);
    const j=fetchJson_(url);
    if(!j||!j._embedded||!Array.isArray(j._embedded.records))throw new Error('Không đọc được trang effects mới; giữ nguyên cursor và lịch sử.');
    const page=j._embedded.records;if(!page.length){crossedCursor=true;break;}
    for(const e of page){
      const token=String(e.paging_token||'');
      if(cursor&&token&&comparePagingTokens_(token,cursor)<=0){crossedCursor=true;break;}
      if(!token)throw new Error('API effects thiếu paging_token; không cập nhật cursor để tránh bỏ sót giao dịch.');
      records.push(e);
      if(!newestPagingToken||comparePagingTokens_(token,newestPagingToken)>0)newestPagingToken=token;
      if(records.length>=maxRecords)break;
    }
    if(crossedCursor||page.length<CONFIG.PAGE_SIZE)break;
    const next=j._links&&j._links.next&&j._links.next.href;
    url=next&&decodeAmp_(next)!==url?decodeAmp_(next):null;
    pages++;
  }
  const complete=crossedCursor||!url;
  return {records:records,newestPagingToken:newestPagingToken,complete:complete,nextUrl:complete?'':url};
}

/** Convert API effects to the existing 19 business columns plus an internal paging-token column. */
function buildEffectRows_(w,records,ids,opCache,txCache,txMap){
  // Skip already-stored effects before making any operation/transaction requests.
  const pending=records.filter(e=>{
    const id=String(e.id||e.paging_token||'');
    return !!id&&!ids.has(id);
  });
  if(!pending.length)return [];

  // Batch unique operation lookups to reduce round trips for a first 400-effect bootstrap.
  const opUrls=[];
  pending.forEach(e=>{
    const href=e._links&&e._links.operation&&e._links.operation.href;
    if(!href)return;
    const url=decodeAmp_(href);
    if(!opCache.has(url)&&opUrls.indexOf(url)<0)opUrls.push(url);
  });
  const fetchedOps=fetchJsonBatch_(opUrls);
  opUrls.forEach((url,i)=>opCache.set(url,fetchedOps[i]||null));

  const txUrls=[],hashByEffect=[];
  pending.forEach(e=>{
    const href=e._links&&e._links.operation&&e._links.operation.href;
    const op=href?opCache.get(decodeAmp_(href)):null;
    const hash=(op&&op.transaction_hash)||e.transaction_hash||'';
    hashByEffect.push(hash);
    if(hash&&!txMap[hash]&&!txCache.has(hash)){
      const url=CONFIG.BASE_URL+'/transactions/'+encodeURIComponent(hash);
      if(txUrls.indexOf(url)<0)txUrls.push(url);
    }
  });
  const fetchedTx=fetchJsonBatch_(txUrls);
  txUrls.forEach((url,i)=>{
    const hash=decodeURIComponent(url.substring(url.lastIndexOf('/')+1));
    txCache.set(hash,fetchedTx[i]||null);
  });

  const rows=[];
  for(let i=0;i<pending.length;i++){
    const e=pending[i];
    const eid=String(e.id||e.paging_token||'');
    const opHref=e._links&&e._links.operation&&e._links.operation.href;
    const op=opHref?opCache.get(decodeAmp_(opHref)):null;
    const hash=hashByEffect[i]||'';
    const tx=hash?(txMap[hash]||txCache.get(hash)||null):null;
    const f=fromTo_(op),classification=classifyEffect_(e),dt=e.created_at?new Date(e.created_at):null;
    rows.push([dt?Utilities.formatDate(dt,CONFIG.TIMEZONE,'dd/MM/yyyy HH:mm:ss'):'',
      e.created_at||'',w,classification.label,e.type||'',classification.amount,
      (tx&&tx.fee_charged)||(op&&op.fee_charged)||'',f.from,f.to,
      (op&&op.source_account)||(tx&&tx.source_account)||w,
      (e.ledger||(op&&op.ledger)||(tx&&tx.ledger)||''),(tx&&tx.memo_type)||'',
      (tx&&tx.memo)||'',hash,eid,'',String(e.asset_type||''),String(e.asset_code||''),
      String(e.asset_issuer||''),String(e.paging_token||'')]);
    ids.add(eid);
  }
  return rows;
}

/** Fetch independent API resources concurrently in bounded batches. Failed/transient
 * responses fall back to the existing retrying single-request path. */
function fetchJsonBatch_(urls){
  if(!urls||!urls.length)return [];
  const output=new Array(urls.length).fill(null);
  for(let offset=0;offset<urls.length;offset+=50){
    const chunk=urls.slice(offset,offset+50).map(validatePiApiUrl_);
    let responses=null;
    try{
      responses=UrlFetchApp.fetchAll(chunk.map(url=>({url:url,muteHttpExceptions:true,headers:{"Accept":"application/json"}})));
    }catch(batchError){
      chunk.forEach((url,i)=>{output[offset+i]=fetchJson_(url);});
      continue;
    }
    responses.forEach((response,i)=>{
      const code=response.getResponseCode(),body=response.getContentText();
      if(code>=200&&code<300){
        if(!body){output[offset+i]=null;return;}
        try{output[offset+i]=JSON.parse(body);}
        catch(parseError){throw new Error("JSON không hợp lệ từ API batch: "+String(parseError.message||parseError));}
      }else if(code===404){output[offset+i]=null;}
      else{output[offset+i]=fetchJson_(chunk[i]);}
    });
  }
  return output;
}

function comparePagingTokens_(a,b){
  a=String(a||'').trim();b=String(b||'').trim();
  if(a===b)return 0;
  if(/^\d+$/.test(a)&&/^\d+$/.test(b)){
    const aa=a.replace(/^0+(?=\d)/,''),bb=b.replace(/^0+(?=\d)/,'');
    if(aa.length!==bb.length)return aa.length<bb.length?-1:1;
    return aa<bb?-1:1;
  }
  return a.localeCompare(b);
}

/** Keep only the newest N rows for one wallet. Other wallets and all non-history tabs are untouched. */
function trimWalletHistory_(sh,w,limit){
  const last=sh.getLastRow();if(last<2)return 0;
  const n=last-1;
  // Read only the identity/time columns instead of materializing every history cell.
  const wallets=sh.getRange(2,3,n,1).getDisplayValues().flat();
  const effectIds=sh.getRange(2,15,n,1).getDisplayValues().flat();
  const utcTimes=sh.getRange(2,2,n,1).getDisplayValues().flat();
  const localTimes=sh.getRange(2,1,n,1).getDisplayValues().flat();
  const pagingTokens=sh.getRange(2,20,n,1).getDisplayValues().flat();
  const walletRows=[],seen=new Set(),remove=[],duplicateRows=[];
  for(let i=0;i<n;i++){
    if(String(wallets[i]||'').trim()!==w)continue;
    const effectId=String(effectIds[i]||'').trim();if(!effectId)continue;
    const row=i+2;
    if(seen.has(effectId)){remove.push(row);duplicateRows.push(row);continue;}
    seen.add(effectId);
    let time=Date.parse(String(utcTimes[i]||''))||0;
    if(!time&&localTimes[i]){
      const m=String(localTimes[i]).match(/^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2})$/);
      if(m)time=new Date(Number(m[3]),Number(m[2])-1,Number(m[1]),Number(m[4]),Number(m[5]),Number(m[6])).getTime();
    }
    walletRows.push({row:row,time:time,token:String(pagingTokens[i]||''),effectId:effectId});
  }
  walletRows.sort((a,b)=>{
    if(a.time!==b.time)return a.time-b.time;
    return comparePagingTokens_(a.token||a.effectId,b.token||b.effectId);
  });
  if(walletRows.length>limit){
    walletRows.slice(0,walletRows.length-limit).forEach(x=>remove.push(x.row));
  }
  if(!remove.length)return 0;

  // Preserve the existing duplicate-backup policy, but do not back up normal rolling-window expiry.
  if(duplicateRows.length){
    const backup=ensureBackupSheet_(SpreadsheetApp.getActiveSpreadsheet());
    const backupRows=[];
    duplicateRows.forEach(row=>{
      const full=sh.getRange(row,1,1,CONFIG.HISTORY_COLS).getValues()[0];
      const id=String(full[14]||'').trim();
      backupRows.push([new Date(),sh.getName(),row,w+'|'+id,jsonSafe_(full)]);
    });
    appendRows_(backup,backupRows);
  }
  return deleteRowsByIndices_(sh,remove);
}

function loadTransactionsMap_(w){
  const map=Object.create(null);
  const url=CONFIG.BASE_URL+"/accounts/"+encodeURIComponent(w)+"/transactions?limit="+CONFIG.PAGE_SIZE+"&order=asc";
  try{
    const records=getRecords_(url);
    records.forEach(t=>{if(t.hash)map[t.hash]=t;});
  }catch(e){Logger.log("Transactions Map preload failed "+w+": "+e);}
  return map;
}
function readEffectSet_(sh,w){
  const s=new Set();if(sh.getLastRow()<2)return s;
  // IDs column 15, wallet column 3. Read only these columns.
  const n=sh.getLastRow()-1, wallets=sh.getRange(2,3,n,1).getDisplayValues().flat(),ids=sh.getRange(2,15,n,1).getDisplayValues().flat();
  for(let i=0;i<n;i++)if(wallets[i]===w&&ids[i])s.add(String(ids[i]).trim());
  return s;
}
function classifyEffect_(e){
  let label=e.type||"Effect",amount=0;
  if(e.type==="account_credited"){label="Cộng tiền";amount=Number(e.amount||0);}
  else if(e.type==="account_debited"){label="Trừ tiền";amount=-Number(e.amount||0);}
  else if(e.type==="account_created"){label="Khởi tạo ví";amount=Number(e.starting_balance||0);}
  else if(e.type==="claimable_balance_created"){label="Tạo khoản khóa";amount=Number(e.amount||0);}
  else if(e.type==="claimable_balance_claimed"){label="Claim khoản khóa";amount=Number(e.amount||0);}
  else if(e.type==="claimable_balance_claimant_created"){label="Thêm claimant";amount=Number(e.amount||0);}
  return {label,amount};
}
function fromTo_(op){
  if(!op)return {from:"",to:""};
  const t=op.type||"",from=op.from||op.funder||op.source_account||"",to=op.to||op.account||op.claimant||"";
  if(t==="create_claimable_balance")return {from:op.source_account||"",to:(op.claimants||[]).map(c=>c.destination).join(", ")};
  if(t==="claim_claimable_balance")return {from:"Claimable Balance "+(op.balance_id||""),to:op.claimant||op.source_account||""};
  return {from,to};
}
function upsertByKey_(sh,key,row,keyCol){
  const n=sh.getLastRow();if(n>1){
    const values=sh.getRange(2,keyCol,n-1,1).getDisplayValues().flat();
    const ix=values.findIndex(v=>v===key);
    if(ix>=0){sh.getRange(ix+2,1,1,row.length).setValues([row]);return;}
  }
  appendRows_(sh,[row]);
}
/** Write replacement rows first; delete prior wallet rows only after the new write succeeds. */
function replaceWalletRows_(sh,keyCol,wallet,rows){
  const oldLast=sh.getLastRow();
  if(rows&&rows.length)appendRows_(sh,rows);
  if(oldLast<2)return;
  const values=sh.getRange(2,keyCol,oldLast-1,1).getDisplayValues().flat();
  const remove=[];for(let i=0;i<values.length;i++)if(values[i]===wallet)remove.push(i+2);
  deleteRowsByIndices_(sh,remove);
}
/**
 * Delete requested body rows (including the first row below the header),
 * processing contiguous blocks from bottom to top. Frozen/header rows are
 * never deleted. Google Sheets must retain at least one non-frozen row; only
 * when every body row is requested do we retain one cleared body row.
 */
function deleteRowsByIndices_(sh,rowNumbers){
  if(!sh||!rowNumbers||!rowNumbers.length)return 0;
  const frozen=Math.max(0,sh.getFrozenRows());
  const firstBodyRow=frozen+1;
  const maxRows=sh.getMaxRows();
  const bodyCapacity=Math.max(0,maxRows-frozen);
  if(!bodyCapacity)return 0;

  const unique=[...new Set(rowNumbers.map(Number).filter(n=>
    Number.isInteger(n)&&n>=firstBodyRow&&n<=maxRows
  ))].sort((a,b)=>a-b);
  if(!unique.length)return 0;

  // Keep one blank body row only if the request would otherwise delete every
  // non-frozen row. This avoids stale data while satisfying Sheets constraints.
  let clearRetainedRow=null;
  if(unique.length>=bodyCapacity){
    clearRetainedRow=unique.shift();
  }
  const sorted=unique.sort((a,b)=>b-a);
  let deleted=0,i=0;
  while(i<sorted.length){
    let end=sorted[i],start=end;i++;
    while(i<sorted.length&&sorted[i]===start-1){start=sorted[i];i++;}
    const count=end-start+1;
    sh.deleteRows(start,count);
    deleted+=count;
  }

  // If all body rows were targeted, clear the single retained row so it cannot
  // preserve an old wallet/effect and appear as a duplicate on the next sync.
  if(clearRetainedRow!==null){
    const lastCol=Math.max(1,sh.getLastColumn());
    sh.getRange(clearRetainedRow,1,1,lastCol).clearContent();
  }
  return deleted;
}
function appendRows_(sh,rows){
  if(!rows||!rows.length)return;
  const cols=rows[0].length;
  for(let i=0;i<rows.length;i+=250){
    const chunk=rows.slice(i,i+250).map(r=>r.map(v=>typeof v==="string"?truncate_(v):v));
    sh.getRange(sh.getLastRow()+1,1,chunk.length,cols).setValues(chunk);
  }
}
function jsonSafe_(obj){
  if(obj===undefined||obj===null)return "";
  try{return truncate_(JSON.stringify(obj));}catch(e){return truncate_(String(obj));}
}
function truncate_(s){s=String(s);return s.length<=CONFIG.MAX_CELL_CHARS?s:s.slice(0,CONFIG.MAX_CELL_CHARS-24)+"...[TRUNCATED]";}
function formatSheets_(a,b,c,d){
  [a,b,c,d].filter(Boolean).forEach(s=>{s.setFrozenRows(1);if(s.getLastColumn())s.getRange(1,1,1,s.getLastColumn()).setFontWeight("bold").setBackground("#e8eaed");});
  if(a.getLastRow()>1){a.getRange(2,3,a.getLastRow()-1,2).setNumberFormat("#,##0.0000000");a.getRange(2,6,a.getLastRow()-1,1).setNumberFormat("#,##0.0000000");}
  if(b.getLastRow()>1)b.getRange(2,4,b.getLastRow()-1,1).setNumberFormat("#,##0.0000000");
  if(c.getLastRow()>1)c.getRange(2,6,c.getLastRow()-1,1).setNumberFormat("+#,##0.0000000;-#,##0.0000000;0");
  if(d&&d.getLastRow()>1)d.getRange(2,7,d.getLastRow()-1,4).setNumberFormat("#,##0.0000000");
}
/** Duplicate cleanup with backup. Keys: INFO wallet; CLAIMABLE wallet+balance ID; HISTORY wallet+effect ID. */
function dedupePiTrackerData(){
  const ss=SpreadsheetApp.getActiveSpreadsheet();setupQuiet_(ss);
  const sheets=[ss.getSheetByName(CONFIG.SHEET_INFO),ss.getSheetByName(CONFIG.SHEET_LOCK),ss.getSheetByName(CONFIG.SHEET_HISTORY),ss.getSheetByName(CONFIG.SHEET_TOKENS)];
  const lock=LockService.getScriptLock();if(!lock.tryLock(1000)){SpreadsheetApp.getUi().alert("Đang có lượt đồng bộ/dọn dữ liệu khác chạy.");return;}
  try {const removed=dedupeSheets_(ss,sheets);SpreadsheetApp.getUi().alert("Đã rà soát các tab dữ liệu. Số dòng trùng được loại: "+removed+". Các dòng trùng đã được sao lưu vào AntiDuplicate_Backup (nếu có)." );}
  finally {lock.releaseLock();}
}
function dedupeSheets_(ss,sheets){
  let total=0;const backup=[];const now=new Date();
  for(const sh of sheets){if(!sh||sh.getLastRow()<3)continue;
    const data=sh.getRange(2,1,sh.getLastRow()-1,sh.getLastColumn()).getValues();
    const seen=new Set(),deleteRows=[];const name=sh.getName();
    for(let i=0;i<data.length;i++){
      const r=data[i];let key="";
      if(name===CONFIG.SHEET_INFO) key=String(r[1]||"").trim();
      else if(name===CONFIG.SHEET_LOCK) {const w=String(r[1]||"").trim(),id=String(r[2]||"").trim();if(w&&id)key=w+"|"+id;}
      else if(name===CONFIG.SHEET_HISTORY) {const w=String(r[2]||"").trim(),id=String(r[14]||"").trim();if(w&&id)key=w+"|"+id;}
      else if(name===CONFIG.SHEET_TOKENS) {const w=String(r[1]||"").trim(),type=String(r[3]||"").trim(),code=String(r[4]||"").trim(),issuer=String(r[5]||"").trim();if(w)key=w+"|"+type+"|"+code+"|"+issuer;}
      // Rows lacking their identity fields are not auto-deleted.
      if(!key||key.replace(/\|/g,"").trim()==="")continue;
      if(seen.has(key)){deleteRows.push(i+2);backup.push([now,name,i+2,key,jsonSafe_(r)]);}
      else seen.add(key);
    }
    deleteRowsByIndices_(sh,deleteRows);total+=deleteRows.length;
  }
  if(backup.length){const b=ensureBackupSheet_(ss);appendRows_(b,backup);}
  return total;
}
function resetPiCursors(){
  const p=PropertiesService.getScriptProperties(),all=p.getProperties();
  Object.keys(all).filter(k=>k.indexOf("CURSOR_")===0 || k.indexOf("HISTORY_BOOTSTRAP_")===0 ||
    k.indexOf("PARTIAL_SCAN_URL_")===0 || k.indexOf("PARTIAL_SCAN_NEWEST_")===0).forEach(k=>p.deleteProperty(k));
  SpreadsheetApp.getUi().alert("Cursor đã xóa. Đồng bộ tiếp theo sẽ khởi tạo lại theo chế độ từng ví; ví tải một phần chỉ lấy số giao dịch mới nhất theo giới hạn đã đặt.");
}

// ============================================================================
// TELEGRAM MONITOR v2.0 — integrated with Core v4.0
// ============================================================================
/**
 * PI NETWORK TELEGRAM MONITOR v2.0 - CONFIGURABLE REPORTS
 * Add as a separate .gs file in the same bound Apps Script project as
 * PiNetwork_Horizon_Ultra_v4_0_Core_SafeSync_NamedWallets.gs.
 * Reads the existing Pi sheets; it does not call Pi API or rewrite Core data.
 * Wallet names/addresses are read from DanhSachVi columns A:B; history mode is read from C:D.
 * Never store seed phrases or private keys.
 */
const TG_MONITOR_CONFIG = {
  SHEET_WALLETS: "DanhSachVi",
  SHEET_HISTORY: "LichSuToanBo",
  SHEET_INFO: "ThongTinVi",
  SHEET_LOCK: "KhoanKhoa_DatCoc",
  SHEET_TOKENS: "SoDuToken",
  SHEET_SYNC_LOG: "NhatKyDongBo",
  SHEET_TG_QUEUE: "Telegram_Pending",
  SHEET_REPORT: "CauHinhBaoCao",
  TIMEZONE: "Asia/Ho_Chi_Minh",
  MAX_NOTIFICATIONS_PER_RUN: 50, // Queue limit per execution, NOT a wallet limit.
  MAX_UNLOCK_REMINDERS_PER_RUN: 20,
  TRIGGER_MINUTES: 1,
  TELEGRAM_CHUNK_CHARS: 3500,
  BALANCE_EPSILON: 0.0000001
};

const TG_PROP = {
  TOKEN: "TG_MONITOR_BOT_TOKEN",
  CHAT_ID: "TG_MONITOR_CHAT_ID",
  SPREADSHEET_ID: "TG_MONITOR_SPREADSHEET_ID",
  LAST_EFFECT_PREFIX: "TG_MONITOR_LAST_EFFECT_",
  INIT_PREFIX: "TG_MONITOR_INIT_",
  UNLOCK_SENT_PREFIX: "TG_UNLOCK_SENT_",
  TOKEN_SEEN_PREFIX: "TG_TOKEN_SEEN_",
  REPORT_START_KEY: "TG_REPORT_START_DATE",
  REPORT_LAST_END: "TG_REPORT_LAST_END",
  REPORT_FIRST_DONE: "TG_REPORT_FIRST_DONE",
  REPORT_CHUNK_PREFIX: "TG_REPORT_CHUNK_SENT_",
  ANOMALY_PREFIX: "TG_DATA_ANOMALY_",
  ERROR_PREFIX: "TG_MONITOR_ERROR_",
  SYNC_PREFIX: "TG_MONITOR_SYNC_",
  MONITOR_STATUS: "TG_MONITOR_LAST_STATUS"
};

// -------------------- Telegram credentials and setup --------------------
function telegramOpenCredentialsDialog() {
  const html = HtmlService.createHtmlOutput(`
    <!doctype html><html><head><base target="_top"><style>
      body{font:14px Arial,sans-serif;padding:18px;color:#202124}label{display:block;font-weight:600;margin:12px 0 6px}
      input{box-sizing:border-box;width:100%;padding:10px;border:1px solid #dadce0;border-radius:6px;font-size:14px}
      button{margin-top:16px;padding:10px 16px;border:0;border-radius:6px;background:#1a73e8;color:#fff;font-weight:600;cursor:pointer}
      button:disabled{opacity:.6;cursor:wait}.hint{color:#5f6368;font-size:12px;margin-top:5px}.status{margin-top:12px;white-space:pre-wrap}
    </style></head><body>
      <h2 style="margin:0 0 8px">Cấu hình Telegram Monitor</h2>
      <div class="hint">Nhập thông tin bạn đã có. Token và Chat ID được lưu trong Script Properties, không ghi vào bảng tính.</div>
      <label for="token">Bot Token</label><input id="token" type="password" autocomplete="off" placeholder="Dán Bot Token từ BotFather">
      <label for="chat">Chat ID</label><input id="chat" autocomplete="off" placeholder="Ví dụ: -1001234567890">
      <button id="save" onclick="saveConfig()">Kiểm tra và lưu</button><div id="status" class="status"></div>
      <script>
        function saveConfig(){const token=document.getElementById('token').value.trim();const chat=document.getElementById('chat').value.trim();
          const b=document.getElementById('save'),st=document.getElementById('status');
          if(!token||!chat){st.textContent='Vui lòng nhập cả Bot Token và Chat ID.';return;}
          b.disabled=true;st.textContent='Đang kiểm tra thông tin với Telegram…';
          google.script.run.withSuccessHandler(r=>{b.disabled=false;st.textContent=r.message||'Đã lưu cấu hình.';if(r.ok)setTimeout(()=>google.script.host.close(),1400);})
            .withFailureHandler(e=>{b.disabled=false;st.textContent='Không thể lưu: '+(e&&e.message?e.message:e);})
            .telegramSaveCredentials(token,chat);
        }
      </script>
    </body></html>`).setWidth(430).setHeight(390);
  SpreadsheetApp.getUi().showModalDialog(html, 'Cấu hình Telegram');
}

function telegramSaveCredentials(token, chatId) {
  token=String(token||'').trim();chatId=String(chatId||'').trim();
  if(!/^\d{6,}:[A-Za-z0-9_-]{20,}$/.test(token))throw new Error('Bot Token không đúng định dạng.');
  if(!/^(?:-?\d{1,20}|@[A-Za-z][A-Za-z0-9_]{4,31})$/.test(chatId))throw new Error('Chat ID phải là ID số hoặc username công khai dạng @tenkenh.');
  const me=tgApiCallWithToken_(token,'getMe',{});
  if(!me.ok)throw new Error('Bot Token không hợp lệ hoặc Telegram từ chối: '+String(me.description||'lỗi không xác định'));
  const chat=tgApiCallWithToken_(token,'getChat',{chat_id:chatId});
  if(!chat.ok)throw new Error('Không truy cập được Chat ID. Hãy kiểm tra ID và bảo đảm bot đã được thêm vào nhóm/được người dùng nhấn Start. Chi tiết: '+String(chat.description||'lỗi không xác định'));
  const props=PropertiesService.getScriptProperties();
  // Commit both values only after both validations pass; a bad entry never
  // partially overwrites the working Telegram configuration.
  props.setProperties({[TG_PROP.TOKEN]:token,[TG_PROP.CHAT_ID]:chatId},false);
  return {ok:true,message:'Đã xác nhận và lưu Bot @'+String(me.result.username||'')+' và Chat ID '+chatId+'.'};
}

function telegramSaveBotToken() {
  const ui = SpreadsheetApp.getUi();
  const p = PropertiesService.getScriptProperties();
  const res = ui.prompt("Telegram Bot Token", "Dán Bot Token lấy từ @BotFather. Token được lưu trong Script Properties, không ghi vào bảng tính.", ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;
  const token = String(res.getResponseText() || "").trim();
  if (!/^\d{6,}:[A-Za-z0-9_-]{20,}$/.test(token)) { ui.alert("Bot Token không hợp lệ."); return; }
  const result = tgApiCallWithToken_(token, "getMe", {});
  if (!result.ok) throw new Error("Telegram không xác nhận được Bot Token: " + JSON.stringify(result));
  p.setProperty(TG_PROP.TOKEN, token);
  ui.alert("Đã xác nhận Bot: @" + (result.result.username || "(không có username)") + ". Tiếp theo mở bot trên Telegram và nhấn Start hoặc gửi /start.");
}

function telegramShowUpdates() {
  const token = tgGetToken_();
  const result = tgApiCallWithToken_(token, "getUpdates", { limit: 20 });
  if (!result.ok) throw new Error("Không lấy được updates: " + JSON.stringify(result));
  // Do not dump full Telegram updates: they may contain private message text,
  // usernames, phone numbers or other personal data in the execution log.
  const updates = Array.isArray(result.result) ? result.result : [];
  const chatIds = [];
  updates.forEach(function(update) {
    const message = update.message || update.channel_post || update.edited_message || update.edited_channel_post;
    if (message && message.chat && message.chat.id !== undefined) chatIds.push(String(message.chat.id));
  });
  Logger.log("Telegram updates: " + updates.length + "; chat IDs: " + (chatIds.length ? chatIds.join(", ") : "chưa tìm thấy"));
  SpreadsheetApp.getUi().alert("Đã ghi Chat ID tìm được vào Execution log (không ghi nội dung tin nhắn). Mở Execution log để xem, sau đó chạy telegramSaveChatId().");
}

function telegramSaveChatId() {
  const ui = SpreadsheetApp.getUi();
  const token = tgGetToken_();
  const res = ui.prompt("Telegram Chat ID", "Nhập chat.id lấy từ telegramShowUpdates(). Chat ID nhóm thường là số âm.", ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;
  const chatId = String(res.getResponseText() || "").trim();
  if (!/^(?:-?\d{1,20}|@[A-Za-z][A-Za-z0-9_]{4,31})$/.test(chatId)) { ui.alert("Chat ID phải là ID số hoặc username công khai dạng @tenkenh."); return; }
  const result = tgApiCallWithToken_(token, "getChat", { chat_id: chatId });
  if (!result.ok) throw new Error("Telegram không truy cập được Chat ID này: " + JSON.stringify(result));
  PropertiesService.getScriptProperties().setProperty(TG_PROP.CHAT_ID, chatId);
  ui.alert("Đã lưu Chat ID: " + chatId + ". Bạn có thể chạy telegramTestMonitor().");
}

function testTelegramMonitor() { return telegramTestMonitor(); }
function telegramTestMonitor() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const wallets = tgReadWallets_(ss);
  const first = wallets.length ? wallets[0] : null;
  const address = first ? String(first.address || '').trim() : '';
  const name = first ? first.name : 'Telegram Monitor';
  // Telegram cannot make a substring inside message text copy to clipboard.
  // Put the shortened address itself on a copy_text inline-keyboard button;
  // the full address is only the button payload and is never printed in chat.
  const msg = '<b>🧪 KIỂM TRA TELEGRAM BOT</b>\n' +
    'Ví: <b>' + tgEscapeHtml_(name) + '</b>\n' +
    'Trạng thái: Đã kết nối thành công.\n' +
    (address ? 'Địa chỉ: ' + tgEscapeHtml_(address) + '\n' : '') +
    'Thời gian: ' + Utilities.formatDate(new Date(), TG_MONITOR_CONFIG.TIMEZONE, 'dd/MM/yyyy HH:mm:ss');
  tgSendMessage_(msg, address);
  SpreadsheetApp.getUi().alert('Đã gửi tin nhắn kiểm tra Telegram. Địa chỉ rút gọn nằm trên nút nhấn để sao chép địa chỉ gốc.');
}

function telegramSetupReportConfig() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  tgEnsureReportConfigSheet_(ss);
  const added = tgSyncReportWalletConfig_(ss);
  tgInitReportSchedule_(ss);
  SpreadsheetApp.getUi().alert("Đã tạo/cập nhật CauHinhBaoCao. Ví mới được bật TRUE: " + added.length + ". Bạn có thể chỉnh lịch và trạng thái báo cáo trực tiếp trên trang tính.");
}

function telegramResetReportSchedule() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  tgEnsureReportConfigSheet_(ss);
  const settings = tgReadReportSettings_(ss);
  const p = PropertiesService.getScriptProperties();
  p.setProperty(TG_PROP.REPORT_START_KEY, settings.startDateKey);
  p.setProperty(TG_PROP.REPORT_LAST_END, tgSetLocalTime_(settings.startDate, settings.sendTime).toISOString());
  p.deleteProperty(TG_PROP.REPORT_FIRST_DONE);
  uiAlertSafe_("Đã đặt lại kỳ báo cáo. Mốc bắt đầu kỳ: " + settings.startDateKey + " " + settings.sendTime + ". Báo cáo đầu tiên sẽ gửi sau đủ một chu kỳ.");
}

function telegramInitializeMonitor() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const wallets = tgReadWallets_(ss);
  const latest = tgLatestEffectByWallet_(ss.getSheetByName(TG_MONITOR_CONFIG.SHEET_HISTORY));
  const p = PropertiesService.getScriptProperties();
  wallets.forEach(w => {
    p.setProperty(TG_PROP.LAST_EFFECT_PREFIX + w.address, latest[w.address] || "NO_HISTORY");
    p.setProperty(TG_PROP.INIT_PREFIX + w.address, "1");
  });
  tgEnsureReportConfigSheet_(ss);
  const added = tgSyncReportWalletConfig_(ss);
  tgInitReportSchedule_(ss);
  tgBaselineKnownTokens_(ss);
  SpreadsheetApp.getUi().alert("Đã đặt mốc thông báo cho " + wallets.length + " ví và khởi tạo cấu hình báo cáo. Lịch sử cũ không bị gửi lại. Ví mới trong cấu hình: " + added.length + ".");
}

function telegramScheduleTrigger_(handler, schedule) {
  const value = String(schedule || '').trim();
  if (value === 'Tắt') return null;
  const minute = value.match(/^(\d+) phút$/);
  const hour = value.match(/^(\d+) giờ$/);
  if (minute) {
    const n = Number(minute[1]);
    if ([1,5,10,15,30].indexOf(n) < 0) throw new Error('Khoảng phút không được Apps Script hỗ trợ: ' + value);
    return ScriptApp.newTrigger(handler).timeBased().everyMinutes(n).create();
  }
  if (hour) {
    const n = Number(hour[1]);
    if ([1,2,4,6,8,12].indexOf(n) < 0) throw new Error('Khoảng giờ không được Apps Script hỗ trợ: ' + value);
    return ScriptApp.newTrigger(handler).timeBased().everyHours(n).create();
  }
  if (value === '1 ngày') return ScriptApp.newTrigger(handler).timeBased().everyDays(1).create();
  throw new Error('Lịch Trigger không hợp lệ: ' + value);
}

function telegramApplyTriggerSchedule_(showAlert) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = tgEnsureReportConfigSheet_(ss);
  const coreSchedule = String(sh.getRange('O2').getDisplayValue() || '5 phút').trim();
  const telegramSchedule = String(sh.getRange('P2').getDisplayValue() || '1 phút').trim();
  const validCore = ['Tắt','1 phút','5 phút','10 phút','15 phút','30 phút',
    '1 giờ','2 giờ','4 giờ','6 giờ','8 giờ','12 giờ','1 ngày'];
  const validTelegram = ['Tắt','1 phút','5 phút','10 phút','15 phút','30 phút'];
  if (validCore.indexOf(coreSchedule) < 0) throw new Error('Giá trị lịch Core ở O2 không hợp lệ.');
  if (validTelegram.indexOf(telegramSchedule) < 0) throw new Error('Giá trị lịch Telegram ở P2 không hợp lệ.');

  // Remove only the time-driven Core/Telegram handlers. Keep installable
  // onOpen/onEdit triggers and every unrelated project trigger untouched.
  let removed = 0;
  ScriptApp.getProjectTriggers().forEach(t => {
    if (['telegramMonitor','telegramSyncCoreThenMonitor_','dongBoDuLieuPiUltra']
        .indexOf(t.getHandlerFunction()) >= 0) {
      ScriptApp.deleteTrigger(t); removed++;
    }
  });
  if (coreSchedule !== 'Tắt') telegramScheduleTrigger_('dongBoDuLieuPiUltra', coreSchedule);
  if (telegramSchedule !== 'Tắt') telegramScheduleTrigger_('telegramMonitor', telegramSchedule);

  const lines = [
    'Đã áp dụng lịch Trigger.',
    'Core: ' + (coreSchedule === 'Tắt' ? 'ĐÃ TẮT' : 'mỗi ' + coreSchedule),
    'Telegram: ' + (telegramSchedule === 'Tắt' ? 'ĐÃ TẮT' : 'mỗi ' + telegramSchedule),
    'Trigger thời gian cũ đã thay thế: ' + removed + '.',
    'Lịch sử, Cursor, hàng đợi, Bot Token, Chat ID và mốc thông báo được giữ nguyên.'
  ];
  if (showAlert !== false) SpreadsheetApp.getUi().alert(lines.join('\n'));
  return {core:coreSchedule, telegram:telegramSchedule, removed:removed};
}

function telegramApplyTriggerSchedule() {
  return telegramApplyTriggerSchedule_(true);
}

function telegramInstallMonitor() {
  tgGetToken_();
  tgGetChatId_();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const p = PropertiesService.getScriptProperties();
  p.setProperty(TG_PROP.SPREADSHEET_ID, ss.getId());
  tgEnsureReportConfigSheet_(ss);
  tgSyncReportWalletConfig_(ss);
  // Also populate newly discovered token rows during full Telegram setup.
  tgAutoUpdateTokenThresholds_(ss);
  tgInitReportSchedule_(ss);
  const wallets = tgReadWallets_(ss);
  const latest = tgLatestEffectByWallet_(ss.getSheetByName(TG_MONITOR_CONFIG.SHEET_HISTORY));
  wallets.forEach(w => {
    const initKey = TG_PROP.INIT_PREFIX + w.address;
    if (p.getProperty(initKey) !== "1") {
      p.setProperty(TG_PROP.LAST_EFFECT_PREFIX + w.address, latest[w.address] || "NO_HISTORY");
      p.setProperty(initKey, "1");
      tgBaselineWalletTokens_(ss, w.address);
    }
  });
  tgBaselineKnownTokens_(ss);

  // Reinstall only the two auxiliary spreadsheet triggers to avoid duplicates.
  ScriptApp.getProjectTriggers().forEach(t => {
    if (['telegramOnOpenMenu_','telegramSyncReportWalletsOnEdit_']
        .indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("telegramOnOpenMenu_").forSpreadsheet(ss).onOpen().create();
  ScriptApp.newTrigger("telegramSyncReportWalletsOnEdit_").forSpreadsheet(ss).onEdit().create();
  const applied = telegramApplyTriggerSchedule_(false);
  SpreadsheetApp.getUi().alert(
    'Đã cài đặt Trigger độc lập.\nCore: ' +
    (applied.core === 'Tắt' ? 'đang tắt' : 'mỗi ' + applied.core) +
    '\nTelegram: ' + (applied.telegram === 'Tắt' ? 'đang tắt' : 'mỗi ' + applied.telegram) +
    '.\nBạn có thể thay đổi lịch tại CauHinhBaoCao cột O:P.'
  );
}

function telegramStopMonitor() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = tgEnsureReportConfigSheet_(ss);
  sh.getRange('O2:P2').setValues([['Tắt','Tắt']]);
  const removed = telegramApplyTriggerSchedule_(false).removed;
  SpreadsheetApp.getUi().alert(
    'Đã tắt tự động cả Core và Telegram. Trigger thời gian đã gỡ: ' + removed +
    '. Các trigger onOpen/onEdit, lịch sử, Cursor, hàng đợi, Token, Chat ID và mốc thông báo vẫn được giữ.'
  );
}

// Installable onEdit trigger: changes in DanhSachVi!A:B synchronize wallet names
// across all named-wallet tabs, and keep the report wallet list keyed by wallet address.
function telegramSyncReportWalletsOnEdit_(e) {
  if (!e || !e.range) return;
  const sh = e.range.getSheet();
  if (sh.getName() !== TG_MONITOR_CONFIG.SHEET_WALLETS) return;

  // Ignore edits outside the wallet name/address columns and the header row.
  const firstCol = e.range.getColumn();
  const lastCol = firstCol + e.range.getNumColumns() - 1;
  const firstRow = e.range.getRow();
  const lastRow = firstRow + e.range.getNumRows() - 1;
  if (lastRow < 2 || lastCol < 1 || firstCol > 2) return;

  const ss = e.source || SpreadsheetApp.getActiveSpreadsheet();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) {
    // A Core sync is currently writing these sheets. A later edit or manual
    // menu action can safely run the same idempotent synchronization again.
    console.log("Wallet-name sync skipped because another Core/Monitor task holds the script lock.");
    return;
  }

  try {
    piSyncWalletNamesAcrossSheets_(ss);
    const added = tgSyncReportWalletConfig_(ss);
    added.forEach(address => tgBaselineWalletTokens_(ss, address));
  } finally {
    lock.releaseLock();
  }
}

/**
 * Synchronize display names from DanhSachVi!A using wallet address in column B.
 * Updates only column A in the named-wallet sheets; balances, history, asset IDs,
 * transaction rows and other fields are left untouched.
 */
function piSyncWalletNamesAcrossSheets_(ss) {
  ss = ss || SpreadsheetApp.getActiveSpreadsheet();
  const source = ss.getSheetByName(CONFIG.SHEET_VI);
  if (!source || source.getLastRow() < 2) return { wallets: 0, updated: 0 };

  const sourceRows = source.getRange(2, 1, source.getLastRow() - 1, 2).getDisplayValues();
  const namesByAddress = new Map();
  sourceRows.forEach(row => {
    const name = String(row[0] || "").trim() || "Ví chưa đặt tên";
    const address = String(row[1] || "").trim();
    if (isWallet_(address) && !namesByAddress.has(address)) {
      namesByAddress.set(address, name);
    }
  });

  const targets = [
    CONFIG.SHEET_INFO,
    CONFIG.SHEET_LOCK,
    CONFIG.SHEET_TOKENS
  ];
  let updated = 0;

  targets.forEach(sheetName => {
    const target = ss.getSheetByName(sheetName);
    if (!target || target.getLastRow() < 2) return;

    // Columns A:B are [wallet name, wallet address] in all three Core tabs.
    const values = target.getRange(2, 1, target.getLastRow() - 1, 2).getDisplayValues();
    const nameUpdates = [];
    let hasChanges = false;

    values.forEach((row, index) => {
      const currentName = String(row[0] || "").trim();
      const address = String(row[1] || "").trim();
      if (!address || !namesByAddress.has(address)) return;

      const latestName = namesByAddress.get(address);
      if (currentName !== latestName) {
        nameUpdates.push({ row: index + 2, name: latestName });
        hasChanges = true;
      }
    });

    if (!hasChanges) return;

    // Write only changed cells, avoiding full-row rewrites or API/data refreshes.
    nameUpdates.forEach(item => {
      target.getRange(item.row, 1).setValue(item.name);
      updated++;
    });
  });

  return { wallets: namesByAddress.size, updated: updated };
}

// Manual fallback: synchronize wallet names without calling the Pi API.
function telegramSyncWalletNamesNow() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    SpreadsheetApp.getUi().alert("Chưa thể đồng bộ tên ví vì Core/Monitor đang chạy. Vui lòng thử lại sau.");
    return;
  }
  try {
    const result = piSyncWalletNamesAcrossSheets_(ss);
    const added = tgSyncReportWalletConfig_(ss);
    added.forEach(address => tgBaselineWalletTokens_(ss, address));
    SpreadsheetApp.getUi().alert(
      "Đã đồng bộ tên ví theo DanhSachVi!A.\n" +
      "Số ví hợp lệ: " + result.wallets + "\n" +
      "Số ô tên đã cập nhật: " + result.updated
    );
    return result;
  } finally {
    lock.releaseLock();
  }
}

function telegramOpenReportConfig_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = tgEnsureReportConfigSheet_(ss);
  ss.setActiveSheet(sh);
  SpreadsheetApp.getUi().alert(
    "Đã mở CauHinhBaoCao. Sau khi chỉnh sửa lịch Core (O2), lịch Telegram (P2) " +
    "hoặc các tùy chọn báo cáo, hãy chọn Telegram Monitor → Cấu hình → Đồng bộ toàn bộ cấu hình."
  );
}

/** Persist truthful operational state for the menu status screen. */
function piTrackRecordRunStatus_(system, status, when, detail) {
  try {
    const p = PropertiesService.getScriptProperties();
    const prefix = 'PITRACK_STATUS_' + system + '_';
    p.setProperty(prefix + 'LAST_AT', (when || new Date()).toISOString());
    p.setProperty(prefix + 'LAST_STATUS', String(status || 'UNKNOWN'));
    p.setProperty(prefix + 'LAST_DETAIL', String(detail || '').slice(0, 1800));
    if (status === 'SUCCESS') p.setProperty(prefix + 'LAST_SUCCESS_AT', (when || new Date()).toISOString());
    if (status === 'FAILED') p.setProperty(prefix + 'LAST_FAILURE_AT', (when || new Date()).toISOString());
  } catch (e) { Logger.log('Could not persist PiTrack status: ' + e); }
}

function piTrackShowSystemStatus() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const p = PropertiesService.getScriptProperties();
  const props = p.getProperties();
  const triggers = ScriptApp.getProjectTriggers();
  const hasCore = triggers.some(t => t.getHandlerFunction() === 'dongBoDuLieuPiUltra');
  const hasTelegram = triggers.some(t => t.getHandlerFunction() === 'telegramMonitor');
  let coreSchedule = 'Chưa rõ', telegramSchedule = 'Chưa rõ';
  try {
    const sh = ss.getSheetByName(TG_MONITOR_CONFIG.SHEET_REPORT);
    if (sh) { coreSchedule = String(sh.getRange('O2').getDisplayValue() || '5 phút').trim(); telegramSchedule = String(sh.getRange('P2').getDisplayValue() || '1 phút').trim(); }
  } catch (e) {}
  const fmt = v => { if (!v) return 'Chưa có dữ liệu'; const d = new Date(v); return isNaN(d.getTime()) ? String(v) : Utilities.formatDate(d, 'Asia/Ho_Chi_Minh', 'dd/MM/yyyy HH:mm:ss'); };
  const statusLine = key => {
    const prefix = 'PITRACK_STATUS_' + key + '_';
    const st = props[prefix + 'LAST_STATUS'] || 'UNKNOWN';
    const label = ({SUCCESS:'Thành công',FAILED:'Thất bại',SKIPPED:'Tạm hoãn',NOT_CONFIGURED:'Chưa cấu hình',UNKNOWN:'Chưa ghi nhận'})[st] || st;
    return 'Lần chạy gần nhất: ' + label + ' (' + fmt(props[prefix + 'LAST_AT']) + ')\nLần thành công gần nhất: ' + fmt(props[prefix + 'LAST_SUCCESS_AT']) + (st === 'FAILED' ? '\nLỗi gần nhất: ' + String(props[prefix + 'LAST_DETAIL'] || '').slice(0, 700) : '');
  };
  let bot = 'Chưa cấu hình';
  const token = p.getProperty(TG_PROP.TOKEN);
  if (token) {
    try {
      const data = tgApiCallWithToken_(token, 'getMe', {});
      bot = data && data.ok ? 'Kết nối tốt' : 'Không kết nối được';
    } catch (e) { bot = 'Kiểm tra thất bại: ' + String(e.message || e).slice(0, 180); }
  }
  const coreOn = coreSchedule !== 'Tắt';
  const telegramOn = telegramSchedule !== 'Tắt';
  const lines = [
    '📊 TRẠNG THÁI HỆ THỐNG PI TRACK',
    '━━━━━━━━━━━━━━━━',
    'CORE SYNC: ' + (coreOn ? 'ĐANG BẬT' : 'ĐANG TẮT'),
    'Trigger: ' + (hasCore ? 'Đã cài' : 'CHƯA CÓ') + ' | Lịch: ' + coreSchedule,
    statusLine('CORE'),
    '━━━━━━━━━━━━━━━━',
    'TELEGRAM MONITOR: ' + (telegramOn ? 'ĐANG BẬT' : 'ĐANG TẮT'),
    'Trigger: ' + (hasTelegram ? 'Đã cài' : 'CHƯA CÓ') + ' | Lịch: ' + telegramSchedule,
    statusLine('TELEGRAM'),
    '━━━━━━━━━━━━━━━━',
    'TELEGRAM BOT: ' + bot,
    'Chat ID: ' + (p.getProperty(TG_PROP.CHAT_ID) ? 'Đã cấu hình' : 'Chưa cấu hình'),
    '',
    'Chọn “Làm mới trạng thái” để kiểm tra lại.'
  ];
  SpreadsheetApp.getUi().alert('📊 Trạng thái hệ thống', lines.join('\n'), SpreadsheetApp.getUi().ButtonSet.OK);
}

/**
 * Giao diện menu gọn: gom thao tác theo mục đích.
 * Một lần cài đặt/đồng bộ sẽ cập nhật danh sách ví, mốc cho ví mới,
 * trigger onOpen/onEdit và lịch Core/Telegram từ CauHinhBaoCao.
 */
function telegramOnOpenMenu_() {
  const ui = SpreadsheetApp.getUi();
  const setupMenu = ui.createMenu("⚙️ Cấu hình")
    .addItem("Kết nối Bot Telegram", "telegramOpenCredentialsDialog")
    .addItem("Đồng bộ toàn bộ cấu hình + lịch tự động", "telegramInstallMonitor")
    .addItem("Mở CauHinhBaoCao", "telegramOpenReportConfig_");

  const runMenu = ui.createMenu("▶️ Vận hành")
    .addItem("Đồng bộ Core + kiểm tra Telegram", "telegramRunCoreSyncAndNotify")
    .addItem("Chạy Telegram Monitor ngay", "telegramMonitor")
    .addItem("Gửi tin nhắn thử", "telegramTestMonitor");

  const dataMenu = ui.createMenu("🧰 Quản lý ví & báo cáo")
    .addItem("Đồng bộ tên ví", "telegramSyncWalletNamesNow")
    .addItem("Đặt mốc ban đầu (không gửi lịch sử cũ)", "telegramInitializeMonitor")
    .addItem("Đặt lại kỳ báo cáo", "telegramResetReportSchedule");

  ui.createMenu("Telegram Monitor")
    .addSubMenu(setupMenu)
    .addSubMenu(runMenu)
    .addSubMenu(dataMenu)
    .addSeparator()
    .addItem("⏸ Tắt tự động Core + Telegram", "telegramStopMonitor")
    .addToUi();
}

// Time-driven coordinator: synchronize Pi data first, then inspect the updated
// sheets for new effects/tokens/reminders. This is sequential, not simultaneous,
// because Core and Monitor intentionally share a ScriptLock and the same sheets.
function telegramSyncCoreThenMonitor_() {
  if (typeof dongBoDuLieuPiUltra !== 'function') {
    throw new Error('Không tìm thấy hàm dongBoDuLieuPiUltra() của Core.');
  }
  const result = dongBoDuLieuPiUltra();
  // Core releases its ScriptLock before returning. Monitor can now read the
  // completed sync and send any applicable event notifications.
  telegramMonitor();
  return result;
}

// Manual menu shortcut. Core sends the actual per-wallet result to Telegram itself.
function telegramRunCoreSyncAndNotify() {
  const result = telegramSyncCoreThenMonitor_();
  // This is an explicit manual request, so it may send the Core result even
  // when the automatic Telegram trigger is switched off. The sent-key check
  // inside telegramNotifyCoreSync_ prevents duplicate messages.
  try { telegramNotifyCoreSync_(result, true); }
  catch (e) { Logger.log('Manual Core Telegram notification failed: ' + e); }
  return result;
}

// -------------------- Main monitor --------------------
function telegramMonitor() {
  const p = PropertiesService.getScriptProperties();
  const started = new Date();
  if (!p.getProperty(TG_PROP.TOKEN) || !p.getProperty(TG_PROP.CHAT_ID)) {
    piTrackRecordRunStatus_("TELEGRAM", "NOT_CONFIGURED", started, "Chưa cấu hình Bot Token hoặc Chat ID.");
    return;
  }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) { piTrackRecordRunStatus_("TELEGRAM", "SKIPPED", new Date(), "Dữ liệu chung đang được Core/tiến trình khác sử dụng; Monitor sẽ thử ở chu kỳ sau."); Logger.log('Telegram Monitor skipped: shared Sheets are busy; the next scheduled cycle will retry.'); return; }
  try {
    const spreadsheetId = p.getProperty(TG_PROP.SPREADSHEET_ID);
    if (!spreadsheetId) throw new Error("Chưa lưu Spreadsheet ID. Hãy chạy telegramInstallMonitor().");
    const ss = SpreadsheetApp.openById(spreadsheetId);
    tgEnsureReportConfigSheet_(ss);
    const newlyAdded = tgSyncReportWalletConfig_(ss);
    newlyAdded.forEach(address => tgBaselineWalletTokens_(ss, address));

    tgProcessUnlockReminders_(ss, p);
    tgDetectNewTokens_(ss, p);
    tgCheckDataAnomalies_(ss, p);
    tgMaybeSendPeriodicReport_(ss, p);
    tgProcessNewEffects_(ss, p);
    if (p.getProperty(TG_PROP.MONITOR_STATUS) === 'ERROR') {
      const recoveredAt = new Date();
      tgSendMessage_('<b>🟢 TELEGRAM MONITOR</b>\n' +
        'Trạng thái: Bình thường\n' +
        'Bot Telegram: Đã kết nối\n' +
        'PiTrack Monitor: Đã kiểm tra thành công\n' +
        'Cập nhật: ' + Utilities.formatDate(recoveredAt, TG_MONITOR_CONFIG.TIMEZONE, 'dd/MM/yyyy HH:mm:ss'));
    }
    p.setProperty(TG_PROP.MONITOR_STATUS, 'SUCCESS');
    piTrackRecordRunStatus_("TELEGRAM", "SUCCESS", new Date(), "Telegram Monitor hoàn tất.");
  } catch (err) {
    const msg = String(err && err.stack || err && err.message || err);
    piTrackRecordRunStatus_("TELEGRAM", "FAILED", new Date(), msg);
    Logger.log("Telegram Monitor error: " + msg);
    tgSendMonitorErrorOnce_(msg, p);
  } finally {
    lock.releaseLock();
  }
}

function tgProcessNewEffects_(ss, p) {
  const historySheet = ss.getSheetByName(TG_MONITOR_CONFIG.SHEET_HISTORY);
  const sh = ss.getSheetByName(CONFIG.SHEET_TG_QUEUE) || ensureTelegramQueueSheet_(ss);
  if (!sh || sh.getLastRow() < 2) return 0;
  const wallets = tgReadWallets_(ss); // All tracked wallets, not only report-enabled wallets.
  const walletNames = {};
  wallets.forEach(w => { walletNames[w.address] = w.name; });
  const tokenNames = tgReadTokenNames_(ss);
  const lastRow = sh.getLastRow();
  const data = sh.getRange(2, 1, lastRow - 1, 19).getDisplayValues();
  // Keep display strings for dates/IDs, but read amount column F as raw numbers.
  // getDisplayValues() turns 0.000314 into locale text '0,000314'; parsing that
  // as a thousands-separated value would inflate it to 314.
  const queueAmounts = sh.getRange(2, 6, lastRow - 1, 1).getValues();
  data.forEach((r, i) => { r[5] = queueAmounts[i][0]; });
  const historyData = historySheet && historySheet.getLastRow() >= 2
    ? historySheet.getRange(2, 1, historySheet.getLastRow() - 1, 19).getDisplayValues() : [];
  if (historyData.length) {
    const historyAmounts = historySheet.getRange(2, 6, historyData.length, 1).getValues();
    historyData.forEach((r, i) => { r[5] = historyAmounts[i][0]; });
  }
  // Build one chronological, de-duplicated balance context. The same fresh effect
  // may exist in both history and queue; counting it twice would distort balances.
  const contextMap = new Map();
  historyData.concat(data).forEach(r=>{
    const address=String(r[2]||"").trim(),effectId=String(r[14]||"").trim();
    if(address&&effectId)contextMap.set(address+"|"+effectId,r);
  });
  const contextData = Array.from(contextMap.values()).sort((a,b)=>{
    const da=tgParseHistoryDate_(a),db=tgParseHistoryDate_(b);
    const ta=da?da.getTime():0,tb=db?db.getTime():0;
    if(ta!==tb)return ta-tb;
    return tgCompareEffectIds_(a[14],b[14]);
  });
  const contextRowByKey=new Map();
  contextData.forEach((r,i)=>contextRowByKey.set(String(r[2]).trim()+"|"+String(r[14]).trim(),i+2));
  const rowsByWallet = {};
  const specialTx = {};
  data.forEach((r, i) => {
    const address = String(r[2] || "").trim();
    const effectId = String(r[14] || "").trim();
    if (!address || !effectId) return;
    const item = { rowNumber: contextRowByKey.get(address+"|"+effectId)||0, row: r, effectId: effectId, dt: tgParseHistoryDate_(r) };
    if (!rowsByWallet[address]) rowsByWallet[address] = [];
    rowsByWallet[address].push(item);
    const type = String(r[4] || "").trim();
    const hash = String(r[13] || "").trim();
    if (hash && (type === "claimable_balance_created" || type === "claimable_balance_claimed")) {
      const aKey = tgAssetKey_(address, String(r[16] || '').trim(), String(r[17] || '').trim(), String(r[18] || '').trim());
      specialTx[address + "|" + hash + "|" + aKey] = type;
    }
  });
  Object.keys(rowsByWallet).forEach(address => rowsByWallet[address].sort((a,b) =>
    tgCompareEffectIds_(a.effectId,b.effectId)));
  const balanceContext = tgBuildBalanceContext_(ss, contextData);
  const settings = tgReadReportSettings_(ss);
  const notificationSettings=tgReadWalletNotificationSettings_(ss);
  let sent = 0;

  for (const wallet of wallets) {
    if (sent >= TG_MONITOR_CONFIG.MAX_NOTIFICATIONS_PER_RUN) break;
    const list = rowsByWallet[wallet.address] || [];
    if (!list.length) continue;
    const markerKey = TG_PROP.LAST_EFFECT_PREFIX + wallet.address;
    const initKey = TG_PROP.INIT_PREFIX + wallet.address;
    let marker = p.getProperty(markerKey);
    if (p.getProperty(initKey) !== "1" || marker === null) {
      p.setProperty(markerKey, list[list.length - 1].effectId);
      p.setProperty(initKey, "1");
      tgBaselineWalletTokens_(ss, wallet.address);
      continue;
    }
    if (marker === "NO_HISTORY") {
      p.setProperty(markerKey, list[list.length - 1].effectId);
      continue;
    }
    let markerIndex = -1;
    for (let i = list.length - 1; i >= 0; i--) if (list[i].effectId === marker) { markerIndex = i; break; }
    if (markerIndex < 0) {
      // In rolling-window mode the previously notified row may have been trimmed.
      // Horizon effect IDs are stable fixed-format identifiers; numeric IDs and
      // fixed-width composite IDs can both be compared without the trimmed row.
      markerIndex = -1;
      while (markerIndex + 1 < list.length && tgCompareEffectIds_(list[markerIndex + 1].effectId, marker) <= 0) markerIndex++;
    }

    for (let i = markerIndex + 1; i < list.length; i++) {
      if (sent >= TG_MONITOR_CONFIG.MAX_NOTIFICATIONS_PER_RUN) break;
      const item = list[i];
      const r = item.row;
      const effectType = String(r[4] || "").trim();
      const amount = tgParseAmount_(r[5]);
      const hash = String(r[13] || "").trim();
      const aKey = tgAssetKey_(wallet.address, String(r[16] || '').trim(), String(r[17] || '').trim(), String(r[18] || '').trim());
      const relatedSpecial = hash ? specialTx[wallet.address + "|" + hash + "|" + aKey] : "";
      let message = "";
      const walletNotify=notificationSettings[wallet.address]||{pi:true,token:true,lock:true};
      if (effectType === "account_credited" || effectType === "account_debited") {
        // Pi and Token movement switches are independent.
        const isPi=String(r[16]||'').trim()==='native';
        const movementEnabled=isPi?walletNotify.pi:walletNotify.token;
        // Lock/claim has its own semantic message; suppress duplicate balance effect.
        if (movementEnabled && !relatedSpecial && amount !== 0) {
          message = tgBuildTransferMessage_(wallet, item, tokenNames, balanceContext, settings);
        }
      } else if (walletNotify.lock && effectType === "claimable_balance_created") {
        message = tgBuildLockMessage_(wallet, item, tokenNames);
      } else if (walletNotify.lock && effectType === "claimable_balance_claimed") {
        message = tgBuildClaimMessage_(wallet, item, tokenNames);
      } else if (walletNotify.lock && effectType === "claimable_balance_claimant_created") {
        message = tgBuildClaimantMessage_(wallet, item, tokenNames);
      }
      if (message) {
        tgSendMessage_(message, wallet.address);
        sent++;
      }
      // Only advance after the corresponding message has been accepted by Telegram.
      p.setProperty(markerKey, item.effectId);
    }
  }
  const pruned = pruneTelegramQueue_(sh, p);
  if (sent) Logger.log("Telegram Monitor sent " + sent + " event notification(s).");
  if (pruned) Logger.log("Telegram pending queue pruned " + pruned + " processed effect row(s).");
  return sent;
}

function tgCompareEffectIds_(a,b){
  a=String(a||'').trim();b=String(b||'').trim();
  if(a===b)return 0;
  if(/^\d+$/.test(a)&&/^\d+$/.test(b)){
    const aa=a.replace(/^0+(?=\d)/,''),bb=b.replace(/^0+(?=\d)/,'');
    if(aa.length!==bb.length)return aa.length<bb.length?-1:1;
    return aa<bb?-1:1;
  }
  return a<b?-1:1;
}

function tgBuildTransferMessage_(wallet, item, tokenNames, ctx, settings) {
  const r = item.row;
  const effectType = String(r[4] || "").trim();
  const amount = Math.abs(tgParseAmount_(r[5]));
  if (!amount) return "";
  const assetType = String(r[16] || "").trim();
  const assetCode = String(r[17] || "").trim();
  const issuer = String(r[18] || "").trim();
  const assetName = tgAssetName_(assetType, assetCode, issuer, wallet.address, tokenNames);
  const receive = effectType === "account_credited";
  const amountText = (receive ? "+" : "−") + tgFormatTelegramAmount_(amount);
  const largeThreshold = assetType === "native" ? settings.largePiThreshold : tgGetTokenThreshold_(settings, assetType, assetCode, issuer);
  const large = largeThreshold > 0 && amount >= largeThreshold;
  const timeText = tgFormatEventTime_(r[0] || r[1]);
  const txHash = String(r[13] || "").trim();
  const assetLabel = assetType === "native" ? "Pi" : (assetCode || assetName);
  const title = (receive ? "🟢 GIAO DỊCH NHẬN " : "🔴 GIAO DỊCH CHUYỂN ") +
    (assetType === "native" ? "Pi" : "TOKEN");
  const lines = [];
  if (large) lines.push("🚨 <b>GIAO DỊCH CÓ GIÁ TRỊ LỚN</b>");
  lines.push("<b>" + title + "</b>");
  lines.push("Ví: <b>" + tgEscapeHtml_(wallet.name) + "</b>");
  lines.push("Số lượng: <b>" + tgEscapeHtml_(amountText + " " + assetLabel) + "</b>");
  lines.push("Địa chỉ: " + tgEscapeHtml_(wallet.address));
  if (timeText) lines.push("Thời gian: " + tgEscapeHtml_(timeText));
  if (txHash) lines.push(tgTransactionDetailLink_(txHash));
  return lines.join("\n");
}

function tgBuildLockMessage_(wallet, item, tokenNames) {
  const r = item.row;
  const type = String(r[16] || "").trim(), code = String(r[17] || "").trim(), issuer = String(r[18] || "").trim();
  const assetName = type === "native" ? "Pi" : (code || tgAssetName_(type, code, issuer, wallet.address, tokenNames));
  const amount = Math.abs(tgParseAmount_(r[5]));
  const txHash = String(r[13] || "").trim();
  const lines = ["<b>🔒 KHÓA TÀI SẢN / GỬI CỌC</b>", "Ví: <b>" + tgEscapeHtml_(wallet.name) + "</b>",
    "Số lượng: <b>" + tgEscapeHtml_(tgFormatTelegramAmount_(amount) + " " + assetName) + "</b>", "Địa chỉ: " + tgEscapeHtml_(wallet.address)];
  if (r[8]) lines.push("Thông tin: " + tgEscapeHtml_(r[8]));
  if (r[0]) lines.push("Thời gian: " + tgEscapeHtml_(tgFormatEventTime_(r[0])));
  if (txHash) lines.push(tgTransactionDetailLink_(txHash));
  return lines.join("\n");
}

function tgBuildClaimMessage_(wallet, item, tokenNames) {
  const r = item.row;
  const type = String(r[16] || "").trim(), code = String(r[17] || "").trim(), issuer = String(r[18] || "").trim();
  const assetName = type === "native" ? "Pi" : (code || tgAssetName_(type, code, issuer, wallet.address, tokenNames));
  const amount = Math.abs(tgParseAmount_(r[5]));
  const txHash = String(r[13] || "").trim();
  const lines = ["<b>🎁 CLAIM TÀI SẢN</b>", "Ví: <b>" + tgEscapeHtml_(wallet.name) + "</b>",
    "Số lượng: <b>+" + tgEscapeHtml_(tgFormatTelegramAmount_(amount) + " " + assetName) + "</b>", "Địa chỉ: " + tgEscapeHtml_(wallet.address)];
  if (r[8]) lines.push("Thông tin nhận: " + tgEscapeHtml_(r[8]));
  if (r[0]) lines.push("Thời gian: " + tgEscapeHtml_(tgFormatEventTime_(r[0])));
  if (txHash) lines.push(tgTransactionDetailLink_(txHash));
  return lines.join("\n");
}

function tgBuildClaimantMessage_(wallet, item, tokenNames) {
  const r = item.row;
  const type = String(r[16] || "").trim(), code = String(r[17] || "").trim(), issuer = String(r[18] || "").trim();
  const assetName = type === "native" ? "Pi" : (code || tgAssetName_(type, code, issuer, wallet.address, tokenNames));
  const amount = Math.abs(tgParseAmount_(r[5]));
  const recipient = String(r[8] || "").trim();
  const txHash = String(r[13] || "").trim();
  const lines = ["<b>🔑 CẬP NHẬT QUYỀN CLAIM</b>", "Ví: <b>" + tgEscapeHtml_(wallet.name) + "</b>",
    "Trạng thái: Đã cập nhật",
    "Tài sản: " + tgEscapeHtml_(amount > 0 ? tgFormatTelegramAmount_(amount) + " " + assetName : assetName),
    "Địa chỉ: " + tgEscapeHtml_(wallet.address)];
  if (recipient) lines.push("Người được quyền claim: " + tgEscapeHtml_(recipient));
  if (r[0]) lines.push("Thời gian: " + tgEscapeHtml_(tgFormatEventTime_(r[0])));
  if (txHash) lines.push(tgTransactionDetailLink_(txHash));
  return lines.join("\n");
}

// -------------------- Unlock reminders --------------------
function tgProcessUnlockReminders_(ss, p) {
  const sh = ss.getSheetByName(TG_MONITOR_CONFIG.SHEET_LOCK);
  if (!sh || sh.getLastRow() < 2) return 0;
  const wallets = tgReadWallets_(ss);
  const walletNames = {};
  wallets.forEach(w => { walletNames[w.address] = w.name; });
  const tokenNames = tgReadTokenNames_(ss);
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, 13).getValues();
  const now = new Date();
  const milestones = [7, 1, 0];
  let sent = 0;
  for (let i = 0; i < rows.length && sent < TG_MONITOR_CONFIG.MAX_UNLOCK_REMINDERS_PER_RUN; i++) {
    const r = rows[i];
    const walletName = String(r[0] || '').trim() || walletNames[String(r[1] || '').trim()] || 'Ví chưa đặt tên';
    const address = String(r[1] || '').trim();
    const balanceId = String(r[2] || '').trim();
    const amount = Number(r[3] || 0);
    const predicate = String(r[5] || '').trim();
    const unlockDate = tgParseUnlockDate_(r[6]);
    if (!/^G[A-Z2-7]{55}$/.test(address) || !balanceId || !unlockDate) continue;
    if (!/Not\s*\(\s*Absolute before\b/i.test(predicate)) continue;
    const daysLeft = tgCalendarDayDifference_(now, unlockDate);
    if (milestones.indexOf(daysLeft) < 0) continue;
    const type = String(r[10] || '').trim(), code = String(r[11] || '').trim(), issuer = String(r[12] || '').trim();
    const assetName = type === 'native' ? 'Pi' : (code || tgAssetName_(type, code, issuer, address, tokenNames));
    const dayLabel = daysLeft === 0 ? 'HÔM NAY ĐẾN MỐC MỞ KHÓA' : 'CÒN ' + daysLeft + ' NGÀY ĐẾN HẠN CLAIM';
    const dateText = Utilities.formatDate(unlockDate, TG_MONITOR_CONFIG.TIMEZONE, 'dd/MM/yyyy HH:mm');
    const dedupeKey = tgUnlockReminderKey_(address, balanceId, unlockDate, daysLeft);
    if (p.getProperty(dedupeKey) === '1') continue;
    const message = '<b>🔔 NHẮC MỞ KHÓA · ' + tgEscapeHtml_(assetName) + '</b>\n' +
      'Ví: <b>' + tgEscapeHtml_(walletName) + '</b>\n' +
      '<b>' + tgEscapeHtml_(dayLabel) + '</b>\n' +
      'Số lượng: <b>' + tgEscapeHtml_(tgFormatTelegramAmount_(amount) + ' ' + assetName) + '</b>\n' +
      'Địa chỉ: ' + tgEscapeHtml_(address) + '\n' +
      'Thời điểm có thể claim: ' + tgEscapeHtml_(dateText);
    tgSendMessage_(message, address);
    p.setProperty(dedupeKey, '1');
    sent++;
  }
  if (sent) Logger.log('Telegram unlock reminders sent: ' + sent);
  return sent;
}

// -------------------- New-token detection and data checks --------------------
function tgDetectNewTokens_(ss, p) {
  const sh = ss.getSheetByName(TG_MONITOR_CONFIG.SHEET_TOKENS);
  if (!sh || sh.getLastRow() < 2) return 0;
  const wallets = tgReadWallets_(ss);
  const walletNames = {};
  wallets.forEach(w => { walletNames[w.address] = w.name; });
  const data = sh.getRange(2, 1, sh.getLastRow() - 1, 11).getDisplayValues();
  const rawBalances = sh.getRange(2, 7, data.length, 1).getValues();
  data.forEach((r, i) => { r[6] = rawBalances[i][0]; });
  let sent = 0;
  data.forEach(r => {
    const address = String(r[1] || '').trim();
    const display = String(r[2] || '').trim();
    const type = String(r[3] || '').trim();
    const code = String(r[4] || '').trim();
    const issuer = String(r[5] || '').trim();
    if (!/^G[A-Z2-7]{55}$/.test(address) || type === 'native' || !code) return;
    const seenKey = tgTokenSeenKey_(address, type, code, issuer);
    if (p.getProperty(seenKey) === '1') return;
    const name = walletNames[address] || String(r[0] || '').trim() || 'Ví chưa đặt tên';
    const message = '<b>🆕 PHÁT HIỆN TOKEN MỚI</b>\n' +
      'Ví: <b>' + tgEscapeHtml_(name) + '</b>\n' +
      'Token: ' + tgEscapeHtml_(display || code) + '\n' +
      'Mã token: ' + tgEscapeHtml_(code) + '\n' +
      (issuer ? 'Địa chỉ phát hành: <code>' + tgEscapeHtml_(issuer) + '</code>\n' : '') +
      'Số lượng: <b>' + tgEscapeHtml_(tgFormatTelegramAmount_(tgParseAmount_(r[6])) + ' ' + code) + '</b>\n' +
      'Địa chỉ: ' + tgEscapeHtml_(address) + '\n' +
      'Thời gian: ' + Utilities.formatDate(new Date(), TG_MONITOR_CONFIG.TIMEZONE, 'dd/MM/yyyy HH:mm:ss');
    tgSendMessage_(message, address);
    p.setProperty(seenKey, '1');
    sent++;
  });
  return sent;
}

function tgBaselineKnownTokens_(ss) {
  const sh = ss.getSheetByName(TG_MONITOR_CONFIG.SHEET_TOKENS);
  if (!sh || sh.getLastRow() < 2) return;
  const p = PropertiesService.getScriptProperties();
  const data = sh.getRange(2, 1, sh.getLastRow() - 1, 11).getDisplayValues();
  data.forEach(r => {
    const address = String(r[1] || '').trim(), type = String(r[3] || '').trim();
    const code = String(r[4] || '').trim(), issuer = String(r[5] || '').trim();
    if (address && type !== 'native' && code) p.setProperty(tgTokenSeenKey_(address, type, code, issuer), '1');
  });
}

function tgBaselineWalletTokens_(ss, address) {
  const sh = ss.getSheetByName(TG_MONITOR_CONFIG.SHEET_TOKENS);
  if (!sh || sh.getLastRow() < 2) return;
  const p = PropertiesService.getScriptProperties();
  const data = sh.getRange(2, 1, sh.getLastRow() - 1, 6).getDisplayValues();
  data.forEach(r => {
    if (String(r[1] || '').trim() !== address) return;
    const type = String(r[3] || '').trim(), code = String(r[4] || '').trim(), issuer = String(r[5] || '').trim();
    if (type !== 'native' && code) p.setProperty(tgTokenSeenKey_(address, type, code, issuer), '1');
  });
}

function tgTokenSeenKey_(address, type, code, issuer) {
  return TG_PROP.TOKEN_SEEN_PREFIX + tgHash_(address + '|' + type + '|' + code + '|' + issuer);
}

function tgCheckDataAnomalies_(ss, p) {
  const issues = [];
  const walletSheet = ss.getSheetByName(TG_MONITOR_CONFIG.SHEET_WALLETS);
  const infoSheet = ss.getSheetByName(TG_MONITOR_CONFIG.SHEET_INFO);
  const tokenSheet = ss.getSheetByName(TG_MONITOR_CONFIG.SHEET_TOKENS);
  const historySheet = ss.getSheetByName(TG_MONITOR_CONFIG.SHEET_HISTORY);
  const known = {};

  // DanhSachVi: invalid non-empty addresses and duplicate wallet addresses are certain errors.
  if (walletSheet && walletSheet.getLastRow() >= 2) {
    const rows = walletSheet.getRange(2, 1, walletSheet.getLastRow() - 1, 2).getDisplayValues();
    const firstRow = {};
    rows.forEach((r, i) => {
      const name = String(r[0] || '').trim() || 'Ví dòng ' + (i + 2);
      const address = String(r[1] || '').trim();
      if (!address) return;
      if (!/^G[A-Z2-7]{55}$/.test(address)) {
        issues.push({ address: '', title: 'Địa chỉ ví không đúng định dạng', detail: name + ' — dòng ' + (i + 2) + ': ' + address });
        return;
      }
      if (firstRow[address]) {
        issues.push({ address: address, title: 'Địa chỉ ví bị khai báo trùng', detail: 'DanhSachVi dòng ' + firstRow[address] + ' và dòng ' + (i + 2) });
      } else {
        firstRow[address] = i + 2;
        known[address] = name;
      }
    });
  }

  // ThongTinVi: duplicate wallet records, non-numeric balance fields and broken Pi total equation.
  if (infoSheet && infoSheet.getLastRow() >= 2) {
    const rows = infoSheet.getRange(2, 1, infoSheet.getLastRow() - 1, 13).getValues();
    const seen = {};
    rows.forEach((r, i) => {
      const address = String(r[1] || '').trim();
      if (!address) return;
      if (!/^G[A-Z2-7]{55}$/.test(address)) {
        issues.push({ address: '', title: 'Địa chỉ ví sai định dạng trong ThongTinVi', detail: 'Dòng ' + (i + 2) + ': ' + address });
        return;
      }
      if (seen[address]) issues.push({ address: address, title: 'Ví có nhiều dòng trong ThongTinVi', detail: 'Dòng ' + seen[address] + ' và ' + (i + 2) });
      else seen[address] = i + 2;
      const available = r[2], locked = r[3], total = r[5];
      if (![available, locked, total].every(v => typeof v === 'number' && isFinite(v))) {
        issues.push({ address: address, title: 'Số dư Pi không phải dữ liệu số hợp lệ', detail: 'ThongTinVi dòng ' + (i + 2) });
      } else {
        const diff = total - available - locked;
        if (Math.abs(diff) > TG_MONITOR_CONFIG.BALANCE_EPSILON) {
          issues.push({ address: address, title: 'Tổng Pi không khớp phép cộng số dư khả dụng và Pi khóa', detail: 'Tổng ghi nhận ' + tgFormatAmount_(total) + '; khả dụng ' + tgFormatAmount_(available) + '; khóa ' + tgFormatAmount_(locked) });
        }
      }
    });
  }

  // SoDuToken: duplicate asset identities and balance arithmetic must agree with Core's formula.
  if (tokenSheet && tokenSheet.getLastRow() >= 2) {
    const rows = tokenSheet.getRange(2, 1, tokenSheet.getLastRow() - 1, 11).getValues();
    const seenAssets = {};
    rows.forEach((r, i) => {
      const address = String(r[1] || '').trim();
      const type = String(r[3] || '').trim();
      const code = String(r[4] || '').trim();
      const issuer = String(r[5] || '').trim();
      if (!address || !type || (type !== 'native' && !code)) return;
      if (!/^G[A-Z2-7]{55}$/.test(address)) {
        issues.push({ address: '', title: 'Địa chỉ ví sai định dạng trong SoDuToken', detail: 'Dòng ' + (i + 2) + ': ' + address });
        return;
      }
      const assetId = address + '|' + type + '|' + code + '|' + issuer;
      if (seenAssets[assetId]) issues.push({ address: address, title: 'Tài sản bị ghi trùng trong SoDuToken', detail: (code || 'Pi') + ' — dòng ' + seenAssets[assetId] + ' và ' + (i + 2) });
      else seenAssets[assetId] = i + 2;
      const total = r[6], selling = r[7], available = r[8];
      if (![total, selling, available].every(v => typeof v === 'number' && isFinite(v))) {
        issues.push({ address: address, title: 'Số dư token không phải dữ liệu số hợp lệ', detail: 'SoDuToken dòng ' + (i + 2) + ', mã ' + (code || type) });
      } else if (Math.abs((total - selling) - available) > TG_MONITOR_CONFIG.BALANCE_EPSILON) {
        issues.push({ address: address, title: 'Số dư khả dụng token không khớp tổng trừ selling liabilities', detail: (code || type) + ': tổng ' + tgFormatAmount_(total) + ' − selling ' + tgFormatAmount_(selling) + ' ≠ khả dụng ' + tgFormatAmount_(available) });
      }
    });
  }

  // LichSuToanBo: duplicate effect IDs are definite duplicate records.
  if (historySheet && historySheet.getLastRow() >= 2) {
    const rows = historySheet.getRange(2, 3, historySheet.getLastRow() - 1, 13).getDisplayValues();
    const seenEffects = {};
    rows.forEach((r, i) => {
      const address = String(r[0] || '').trim();
      const effectId = String(r[12] || '').trim();
      if (!effectId) return;
      const effectKey = address + '|' + effectId;
      if (seenEffects[effectKey]) issues.push({ address: address, title: 'Effect ID bị ghi trùng trong LichSuToanBo', detail: 'Dòng ' + seenEffects[effectKey] + ' và ' + (i + 2) + ' — ' + effectId });
      else seenEffects[effectKey] = i + 2;
    });
  }

  let sent = 0;
  const day = Utilities.formatDate(new Date(), TG_MONITOR_CONFIG.TIMEZONE, 'yyyy-MM-dd');
  issues.forEach(issue => {
    const key = TG_PROP.ANOMALY_PREFIX + tgHash_(day + '|' + issue.address + '|' + issue.title + '|' + issue.detail);
    if (p.getProperty(key) === '1') return;
    const walletLabel = issue.address ? ('Ví: <b>' + tgEscapeHtml_(known[issue.address] || 'Ví') + '</b>\nĐịa chỉ: ' + tgEscapeHtml_(issue.address) + '\n') : '';
    const message = '<b>🚨 CẢNH BÁO TOÀN VẸN DỮ LIỆU</b>\n' + walletLabel +
      '<b>' + tgEscapeHtml_(issue.title) + '</b>\n' + tgEscapeHtml_(issue.detail);
    tgSendMessage_(message, issue.address);
    p.setProperty(key, '1');
    sent++;
  });
  if (sent) Logger.log('Telegram data-integrity alerts sent: ' + sent);
  return sent;
}

function tgSendMonitorErrorOnce_(message, p) {
  try {
    const key = TG_PROP.ERROR_PREFIX + Utilities.formatDate(new Date(), TG_MONITOR_CONFIG.TIMEZONE, 'yyyyMMddHHmm');
    if (p.getProperty(key) === '1') return;
    tgSendMessage_('<b>🔴 TELEGRAM MONITOR CÓ CẢNH BÁO</b>\n' +
      'Trạng thái: Có lỗi\n' + tgEscapeHtml_(String(message).slice(0, 2500)) + '\n' +
      'Thời gian: ' + Utilities.formatDate(new Date(), TG_MONITOR_CONFIG.TIMEZONE, 'dd/MM/yyyy HH:mm:ss'));
    p.setProperty(TG_PROP.MONITOR_STATUS, 'ERROR');
    p.setProperty(key, '1');
  } catch (e) { Logger.log('Could not send monitor error: ' + e); }
}

/**
 * Called directly by integrated Core v4.0 after every synchronization attempt.
 * Expected stats: {total, success, errors:[], startedAt, finishedAt}.
 * Sends both success and failure results; failure is never suppressed by the success setting.
 */
function telegramNotifyCoreSync_(stats, forceManual) {
  if (stats && stats.skipped) { Logger.log('Core notification suppressed: run was deferred because shared Sheets were busy.'); return false; }
  const p = PropertiesService.getScriptProperties();
  if (!p.getProperty(TG_PROP.TOKEN) || !p.getProperty(TG_PROP.CHAT_ID)) return false;
  // Automatic Core runs respect Telegram's independent off switch. An explicit
  // manual menu action can override it for that one requested notification.
  if (!forceManual && typeof telegramIsAutomaticScheduleEnabled_ === 'function' &&
      !telegramIsAutomaticScheduleEnabled_()) return false;
  const spreadsheetId = p.getProperty(TG_PROP.SPREADSHEET_ID);
  if (!spreadsheetId) return false;
  const data = stats || {};
  const errors = Array.isArray(data.errors) ? data.errors : [];
  const total = Math.max(0, Number(data.total || 0));
  const success = Math.max(0, Number(data.success || 0));
  const failed = Math.max(0, Number(data.failed || 0), Math.max(0, total - success));
  const isFailure = failed > 0 || errors.length > 0 || data.ok === false;
  // Both successful and failed Core runs are always reported (user-selected behavior).
  const started = data.startedAt ? new Date(data.startedAt) : null;
  const finished = data.finishedAt ? new Date(data.finishedAt) : new Date();
  const signature = [started && !isNaN(started.getTime()) ? started.toISOString() : '', finished && !isNaN(finished.getTime()) ? finished.toISOString() : '', total, success, failed, errors.join('|')].join('|');
  const sentKey = TG_PROP.SYNC_PREFIX + tgHash_(signature);
  if (p.getProperty(sentKey) === '1') return false;
  const lines = [isFailure ? '<b>❌ ĐỒNG BỘ THẤT BẠI / CÓ LỖI</b>' : '<b>✅ ĐỒNG BỘ THÀNH CÔNG</b>'];
  lines.push('Số ví thành công: ' + success + '/' + total);
  lines.push('Số ví thất bại: ' + failed);
  if (started && !isNaN(started.getTime())) lines.push('Bắt đầu: ' + Utilities.formatDate(started, TG_MONITOR_CONFIG.TIMEZONE, 'dd/MM/yyyy HH:mm:ss'));
  if (finished && !isNaN(finished.getTime())) lines.push('Kết thúc: ' + Utilities.formatDate(finished, TG_MONITOR_CONFIG.TIMEZONE, 'dd/MM/yyyy HH:mm:ss'));
  if (errors.length) lines.push('Chi tiết lỗi:\n' + errors.slice(0, 15).map(x => '• ' + tgEscapeHtml_(String(x).slice(0, 350))).join('\n'));
  else if (isFailure && data.error) lines.push('Chi tiết lỗi: ' + tgEscapeHtml_(String(data.error).slice(0, 1000)));
  tgSendMessage_(lines.join('\n'));
  p.setProperty(sentKey, '1');
  return true;
}

// Read the persisted Telegram schedule switch without changing any user data.
function telegramIsAutomaticScheduleEnabled_() {
  try {
    const p = PropertiesService.getScriptProperties();
    const id = p.getProperty(TG_PROP.SPREADSHEET_ID);
    if (!id) return true; // Preserve legacy behavior until monitor is installed.
    const ss = SpreadsheetApp.openById(id);
    const sh = ss.getSheetByName(TG_MONITOR_CONFIG.SHEET_REPORT);
    if (!sh) return true;
    const value = String(sh.getRange('P2').getDisplayValue() || '').trim();
    return !value || value !== 'Tắt';
  } catch (e) {
    Logger.log('Could not read Telegram schedule switch: ' + e);
    return true; // Fail open so a temporary config-read issue does not suppress alerts.
  }
}

// -------------------- Periodic report configuration --------------------
function tgEnsureReportConfigSheet_(ss) {
  let sh = ss.getSheetByName(TG_MONITOR_CONFIG.SHEET_REPORT);
  const created = !sh;
  if (!sh) sh = ss.insertSheet(TG_MONITOR_CONFIG.SHEET_REPORT);
  // Snapshot wallet settings before the legacy token-threshold migration can
  // clear columns H:L, which may overlap the old periodic-report switch.
  const oldWalletLastRow=Math.max(3,sh.getLastRow());
  const oldWalletHeader=String(sh.getRange('F2').getDisplayValue()||'').trim();
  const oldWalletRows=oldWalletLastRow>=3
    ? sh.getRange(3,4,oldWalletLastRow-2,Math.max(5,oldWalletHeader==='Biến động Pi'?6:5)).getValues()
    : [];
  const defaults = [
    ['Bật báo cáo định kỳ', true],
    ['Ngày bắt đầu kỳ đầu tiên', tgTodayLocal_()],
    ['Khoảng cách giữa các kỳ (ngày)', 1],
    ['Giờ gửi báo cáo (HH:mm)', '21:00'],
    ['Tính từ', 'Kỳ báo cáo trước'],
    ['Đến', 'Thời điểm gửi báo cáo'],
    ['Luôn gửi báo cáo khi không có giao dịch (bắt buộc)', true],
    ['Ẩn token không biến động', true],
    ['Ngưỡng cảnh báo giao dịch lớn (Pi)', 0],
    ['Luôn gửi thông báo đồng bộ thành công (bắt buộc)', true],
    ['Cảnh báo dữ liệu cũ sau (giờ)', 24]
  ];
  sh.getRange('A1:B1').setValues([['THIẾT LẬP BÁO CÁO', 'GIÁ TRỊ']]);
  defaults.forEach((pair, i) => {
    const row = i + 2;
    if (created || !String(sh.getRange(row, 1).getDisplayValue() || '').trim()) sh.getRange(row, 1).setValue(pair[0]);
    if (created || sh.getRange(row, 2).isBlank()) sh.getRange(row, 2).setValue(pair[1]);
  });
  // Move the legacy token-threshold table from H:L to J:N before H becomes
  // the periodic-report checkbox column. Do this only when the destination is empty.
  const oldThresholdLast=Math.max(3,sh.getLastRow());
  if(oldThresholdLast>=3 && sh.getRange(3,10,oldThresholdLast-2,5).isBlank()) {
    sh.getRange(1,8,oldThresholdLast,5).copyTo(sh.getRange(1,10,oldThresholdLast,5),{contentsOnly:true});
    sh.getRange(1,8,oldThresholdLast,5).clearContent();
  }
  // Wallet notification layout: F=Pi movement, G=Token movement,
  // H=lock/deposit, I=periodic report. Migrate the legacy single movement
  // switch to both new switches, preserving lock and periodic preferences.
  const walletRows=[];
  oldWalletRows.forEach(r=>{
    if(!String(r[1]||'').trim()) { walletRows.push(['','','','','','']); return; }
    if(oldWalletHeader==='Biến động Pi') {
      walletRows.push([r[0],r[1],r[2]===true||String(r[2]).toUpperCase()==='TRUE',r[3]===true||String(r[3]).toUpperCase()==='TRUE',r[4]===true||String(r[4]).toUpperCase()==='TRUE',r[5]===true||String(r[5]).toUpperCase()==='TRUE']);
    } else {
      const movement=r[2]===''||r[2]===null?true:(r[2]===true||String(r[2]).toUpperCase()==='TRUE');
      const lock=r[3]===''||r[3]===null?true:(r[3]===true||String(r[3]).toUpperCase()==='TRUE');
      const periodic=r[4]===''||r[4]===null?movement:(r[4]===true||String(r[4]).toUpperCase()==='TRUE');
      walletRows.push([r[0],r[1],movement,movement,lock,periodic]);
    }
  });
  sh.getRange('D1:I1').setValues([['DANH SÁCH VÍ & THÔNG BÁO', '', '', '', '', '']]);
  sh.getRange('D2:I2').setValues([['Tên tài khoản Pi', 'Địa chỉ ví', 'Biến động Pi', 'Biến động Token', 'Khóa/đặt cọc', 'Báo cáo định kỳ']]);
  if(walletRows.length) sh.getRange(3,4,walletRows.length,6).setValues(walletRows);
  // Create checkboxes ONLY on rows that contain a wallet address.
  // First remove stale validations so empty rows never display checked boxes.
  const checkboxRule = SpreadsheetApp.newDataValidation().requireCheckbox().build();
  const walletAreaRows = Math.max(1, sh.getMaxRows() - 2);
  const notificationArea = sh.getRange(3,6,walletAreaRows,4);
  notificationArea.clearDataValidations();
  walletRows.forEach((row, index) => {
    if (String(row[1] || '').trim()) {
      const switches = sh.getRange(index + 3, 6, 1, 4);
      switches.setDataValidation(checkboxRule);
      switches.setHorizontalAlignment('center').setVerticalAlignment('middle');
    }
  });
  sh.getRange('J1:N1').setValues([['NGƯỠNG GIAO DỊCH TOKEN', '', '', '', '']]);
  sh.getRange('J2:N2').setValues([['Tên token (tùy chọn)', 'Asset Type', 'Asset Code', 'Asset Issuer (để trống = mọi issuer)', 'Ngưỡng cảnh báo']]);
  sh.setFrozenRows(2);
  sh.getRange('B2').setDataValidation(checkboxRule);
  sh.getRange('B8:B9').setDataValidation(checkboxRule);
  sh.getRange('B11').setDataValidation(checkboxRule);
  sh.getRange('B8').setValue(true);sh.getRange('B11').setValue(true);
  sh.getRange('B3').setNumberFormat('dd/MM/yyyy');sh.getRange('B4').setNumberFormat('0');
  sh.getRange('B10').setNumberFormat('#,##0.########');sh.getRange('B12').setNumberFormat('0');
  sh.getRange('N3:N').setNumberFormat('#,##0.########');sh.getRange('B5').setNumberFormat('@');
  sh.getRange('A1:B1').setFontWeight('bold').setBackground('#d9ead3');
  sh.getRange('D1:I2').setFontWeight('bold').setBackground('#cfe2f3');
  sh.setColumnWidth(1,270);sh.setColumnWidth(2,190);sh.setColumnWidth(4,190);sh.setColumnWidth(5,440);
  sh.setColumnWidth(6,115);sh.setColumnWidth(7,125);sh.setColumnWidth(8,120);sh.setColumnWidth(9,125);
  sh.setColumnWidth(9,110);sh.setColumnWidth(10,180);sh.setColumnWidth(11,110);sh.setColumnWidth(12,130);sh.setColumnWidth(13,290);sh.setColumnWidth(14,150);
  sh.getRange('J1:N2').setFontWeight('bold').setBackground('#fce5cd');

  // Independent automatic schedules live in O:P. J:N are already used by the
  // token-threshold table and must never be overwritten.
  const coreSchedules = ['Tắt','1 phút','5 phút','10 phút','15 phút','30 phút',
    '1 giờ','2 giờ','4 giờ','6 giờ','8 giờ','12 giờ','1 ngày'];
  const telegramSchedules = ['Tắt','1 phút','5 phút','10 phút','15 phút','30 phút'];
  sh.getRange('O1:P1').setValues([['LỊCH TRIGGER CORE','LỊCH TRIGGER TELEGRAM']]);
  if (sh.getRange('O2').isBlank()) sh.getRange('O2').setValue('5 phút');
  if (sh.getRange('P2').isBlank()) sh.getRange('P2').setValue('1 phút');
  sh.getRange('O2').setDataValidation(SpreadsheetApp.newDataValidation()
    .requireValueInList(coreSchedules, true).setAllowInvalid(false).build());
  sh.getRange('P2').setDataValidation(SpreadsheetApp.newDataValidation()
    .requireValueInList(telegramSchedules, true).setAllowInvalid(false).build());
  sh.getRange('O1:P1').setFontWeight('bold').setBackground('#d9ead3');
  sh.getRange('O2:P2').setBackground('#f3f3f3');
  sh.setColumnWidth(15,145);sh.setColumnWidth(16,170);
  sh.getRange('A14').setValue('DanhSachVi là nguồn gốc: A=tên ví, B=địa chỉ ví, C=checkbox tải một phần (TRUE=rolling window), D=giới hạn lịch sử (mặc định 400). C=FALSE lưu toàn bộ lịch sử.');
  sh.getRange('A15').setValue('F bật/tắt thông báo biến động Pi; G bật/tắt thông báo biến động Token; H bật/tắt thông báo khóa/đặt cọc; I chọn ví nhận báo cáo định kỳ. Ví mới mặc định bật cả bốn.');
  sh.getRange('A16').setValue('O2 chọn lịch Core; P2 chọn lịch Telegram. Sau khi thay đổi, dùng Telegram Monitor → Cấu hình → Đồng bộ toàn bộ cấu hình để cập nhật Trigger.');
  sh.getRange('A14:A16').setWrap(true).setFontColor('#666666');
  return sh;
}

function tgSyncReportWalletConfig_(ss) {
  const sh=tgEnsureReportConfigSheet_(ss);
  const source=ss.getSheetByName(TG_MONITOR_CONFIG.SHEET_WALLETS);
  if(!source||source.getLastRow()<2){
    const rowsToClear=Math.max(0,sh.getMaxRows()-2);
    if(rowsToClear)sh.getRange(3,4,rowsToClear,6).clearContent();
    return [];
  }
  const existing={};
  if(sh.getLastRow()>=3){
    sh.getRange(3,4,sh.getLastRow()-2,6).getValues().forEach(r=>{
      const address=String(r[1]||'').trim();if(!address)return;
      existing[address]={pi:r[2]===true||String(r[2]).toUpperCase()==='TRUE',
        token:r[3]===true||String(r[3]).toUpperCase()==='TRUE',
        lock:r[4]===true||String(r[4]).toUpperCase()==='TRUE',
        periodic:r[5]===true||String(r[5]).toUpperCase()==='TRUE'};
    });
  }
  const sourceRows=source.getRange(2,1,source.getLastRow()-1,2).getDisplayValues();
  const map=new Map();sourceRows.forEach(r=>{
    const name=String(r[0]||'').trim()||'Ví chưa đặt tên',address=String(r[1]||'').trim();
    if(/^G[A-Z2-7]{55}$/.test(address)&&!map.has(address))map.set(address,name);
  });
  const rows=[],added=[];
  map.forEach((name,address)=>{
    const old=existing[address];
    rows.push([name,address,old?old.pi:true,old?old.token:true,old?old.lock:true,old?old.periodic:true]);
    if(!old)added.push(address);
  });
  const clearRows=Math.max(0,sh.getMaxRows()-2);
  if(clearRows){
    sh.getRange(3,4,clearRows,6).clearContent();
    // Remove checkbox rules left behind by wallets that were deleted.
    sh.getRange(3,6,clearRows,4).clearDataValidations();
  }
  if(rows.length){
    sh.getRange(3,4,rows.length,6).setValues(rows);
    const rule=SpreadsheetApp.newDataValidation().requireCheckbox().build();
    rows.forEach((row,index)=>{
      if(String(row[1]||'').trim()){
        const switches=sh.getRange(index+3,6,1,4);
        switches.setDataValidation(rule);
        switches.setHorizontalAlignment('center').setVerticalAlignment('middle');
      }
    });
  }
  return added;
}

/**
 * Add newly discovered non-native assets from SoDuToken to CauHinhBaoCao!J:N.
 * Identity is Asset Type + Asset Code + Asset Issuer. Existing rows, names,
 * thresholds and historical tokens are deliberately left untouched.
 * Returns the number of newly appended rows.
 */
function tgAutoUpdateTokenThresholds_(ss) {
  ss = ss || SpreadsheetApp.getActiveSpreadsheet();
  const tokenSheet = ss.getSheetByName(CONFIG.SHEET_TOKENS);
  if (!tokenSheet || tokenSheet.getLastRow() < 2) return 0;

  const reportSheet = ss.getSheetByName(TG_MONITOR_CONFIG.SHEET_REPORT) ||
    tgEnsureReportConfigSheet_(ss);
  const tokenLastRow = tokenSheet.getLastRow();
  // SoDuToken columns: A=wallet name, B=wallet address, C=asset name,
  // D=asset type, E=asset code, F=asset issuer.
  const sourceRows = tokenSheet.getRange(2, 1, tokenLastRow - 1, 6).getDisplayValues();
  const discovered = new Map();
  sourceRows.forEach(row => {
    const name = String(row[2] || '').trim();
    const type = String(row[3] || '').trim();
    const code = String(row[4] || '').trim();
    const issuer = String(row[5] || '').trim();
    // Native Pi is handled by the separate large-Pi threshold setting.
    if (!type || !code || type.toLowerCase() === 'native') return;
    const key = type + '|' + code + '|' + issuer;
    if (!discovered.has(key)) {
      discovered.set(key, [name, type, code, issuer, '']);
    }
  });
  if (!discovered.size) return 0;

  const reportLastRow = Math.max(2, reportSheet.getLastRow());
  const existingRows = reportLastRow >= 3
    ? reportSheet.getRange(3, 10, reportLastRow - 2, 5).getDisplayValues()
    : [];
  const existing = new Set();
  let lastTokenRow = 2;
  existingRows.forEach((row, index) => {
    const name = String(row[0] || '').trim();
    const type = String(row[1] || '').trim();
    const code = String(row[2] || '').trim();
    const issuer = String(row[3] || '').trim();
    if (name || type || code || issuer || String(row[4] || '').trim()) {
      lastTokenRow = index + 3;
    }
    if (type && code) existing.add(type + '|' + code + '|' + issuer);
  });

  const additions = [];
  discovered.forEach((row, key) => {
    if (!existing.has(key)) {
      additions.push(row);
      existing.add(key);
    }
  });
  if (!additions.length) return 0;

  const startRow = lastTokenRow + 1;
  const requiredLastRow = startRow + additions.length - 1;
  if (requiredLastRow > reportSheet.getMaxRows()) {
    reportSheet.insertRowsAfter(reportSheet.getMaxRows(),
      requiredLastRow - reportSheet.getMaxRows());
  }
  reportSheet.getRange(startRow, 10, additions.length, 5).setValues(additions);
  reportSheet.getRange(startRow, 14, additions.length, 1)
    .setNumberFormat('#,##0.########');
  return additions.length;
}

function tgReadReportSettings_(ss) {
  const sh = ss.getSheetByName(TG_MONITOR_CONFIG.SHEET_REPORT) || tgEnsureReportConfigSheet_(ss);
  const values = sh.getRange(2, 1, 11, 2).getValues();
  const get = row => values[row - 2][1];
  const startDate = tgParseConfigDate_(get(3)) || tgTodayLocal_();
  const interval = Math.max(1, Math.floor(Number(get(4) || 1)));
  const time = tgNormalizeTime_(get(5) || '21:00');
  const tokenThresholds = [];
  if (sh.getLastRow() >= 3) {
    const thresholdRows = sh.getRange(3, 10, sh.getLastRow() - 2, 5).getDisplayValues();
    const rawThresholds = sh.getRange(3, 14, thresholdRows.length, 1).getValues();
    thresholdRows.forEach((r, i) => {
      r[4] = rawThresholds[i][0];
      const type = String(r[1] || '').trim();
      const code = String(r[2] || '').trim();
      const issuer = String(r[3] || '').trim();
      const threshold = tgParseAmount_(r[4]);
      if (type && code && threshold > 0) tokenThresholds.push({ type: type, code: code, issuer: issuer, threshold: threshold });
    });
  }
  return {
    enabled: get(2) === true || String(get(2)).toUpperCase() === 'TRUE',
    startDate: startDate,
    startDateKey: Utilities.formatDate(startDate, TG_MONITOR_CONFIG.TIMEZONE, 'yyyy-MM-dd'),
    intervalDays: interval,
    sendTime: time,
    fromPrevious: String(get(6) || 'Kỳ báo cáo trước'),
    toSendTime: String(get(7) || 'Thời điểm gửi báo cáo'),
    sendNoTransactions: true,
    hideUnchangedTokens: get(9) === true || String(get(9)).toUpperCase() === 'TRUE',
    largePiThreshold: Math.max(0, Number(get(10) || 0)),
    tokenThresholds: tokenThresholds,
    notifySyncSuccess: get(11) === true || String(get(11)).toUpperCase() === 'TRUE',
    staleHours: Math.max(0, Number(get(12) || 0))
  };
}

function tgGetTokenThreshold_(settings, type, code, issuer) {
  const list = settings && settings.tokenThresholds || [];
  let wildcard = 0;
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (item.type !== type || item.code !== code) continue;
    if (item.issuer && item.issuer === issuer) return item.threshold;
    if (!item.issuer) wildcard = item.threshold;
  }
  return wildcard;
}

function tgReadReportWallets_(ss) {
  const sh = ss.getSheetByName(TG_MONITOR_CONFIG.SHEET_REPORT);
  if (!sh || sh.getLastRow() < 3) return [];
  return sh.getRange(3, 4, sh.getLastRow() - 2, 6).getDisplayValues()
    .map(r => ({ name: String(r[0] || '').trim() || 'Ví chưa đặt tên', address: String(r[1] || '').trim(), enabled: String(r[5] || '').toUpperCase() === 'TRUE' }))
    .filter(w => /^G[A-Z2-7]{55}$/.test(w.address) && w.enabled);
}

function tgReadWalletNotificationSettings_(ss) {
  const out={};const sh=ss.getSheetByName(TG_MONITOR_CONFIG.SHEET_REPORT);
  if(!sh||sh.getLastRow()<3)return out;
  sh.getRange(3,4,sh.getLastRow()-2,6).getDisplayValues().forEach(r=>{
    const address=String(r[1]||'').trim();if(!/^G[A-Z2-7]{55}$/.test(address))return;
    out[address]={pi:String(r[2]||'').toUpperCase()==='TRUE',token:String(r[3]||'').toUpperCase()==='TRUE',lock:String(r[4]||'').toUpperCase()==='TRUE'};
  });
  return out;
}

function tgInitReportSchedule_(ss) {
  const settings = tgReadReportSettings_(ss);
  const p = PropertiesService.getScriptProperties();
  const oldStart = p.getProperty(TG_PROP.REPORT_START_KEY);
  if (!p.getProperty(TG_PROP.REPORT_LAST_END) || oldStart !== settings.startDateKey) {
    p.setProperty(TG_PROP.REPORT_START_KEY, settings.startDateKey);
    p.setProperty(TG_PROP.REPORT_LAST_END, tgSetLocalTime_(settings.startDate, settings.sendTime).toISOString());
    p.deleteProperty(TG_PROP.REPORT_FIRST_DONE);
  }
}

function tgMaybeSendPeriodicReport_(ss, p) {
  const settings = tgReadReportSettings_(ss);
  if (!settings.enabled) return false;
  const wallets = tgReadReportWallets_(ss);
  if (!wallets.length) return false;
  tgInitReportSchedule_(ss);
  const lastEndRaw = p.getProperty(TG_PROP.REPORT_LAST_END);
  const periodStart = lastEndRaw ? new Date(lastEndRaw) : tgStartOfLocalDay_(settings.startDate);
  if (isNaN(periodStart.getTime())) return false;
  const firstPeriod = p.getProperty(TG_PROP.REPORT_FIRST_DONE) !== '1' && tgSameInstant_(periodStart, tgStartOfLocalDay_(settings.startDate));
  let dueAt = firstPeriod ? tgSetLocalTime_(settings.startDate, settings.sendTime) : tgAddLocalDaysAtTime_(periodStart, settings.intervalDays, settings.sendTime);
  const now = new Date();
  if (now.getTime() < dueAt.getTime()) return false;
  // If the trigger was paused for several periods, send one combined catch-up report, not a burst.
  const stepMs = settings.intervalDays * 86400000;
  const extra = Math.floor((now.getTime() - dueAt.getTime()) / stepMs);
  const periodEnd = new Date(dueAt.getTime() + Math.max(0, extra) * stepMs);
  const context = tgBuildBalanceContext_(ss);
  const built = tgBuildPeriodicReport_(ss, wallets, periodStart, periodEnd, context, settings);
  const chunks = tgBuildReportChunks_(built.header, built.blocks);
  const periodKey = tgHash_(periodStart.toISOString() + '|' + periodEnd.toISOString() + '|' + built.header + '|' + built.blocks.map(b => b.text).join('\n'));
  for (let i = 0; i < chunks.length; i++) {
    const sentKey = TG_PROP.REPORT_CHUNK_PREFIX + periodKey + '_' + i;
    if (p.getProperty(sentKey) === '1') continue;
    tgSendReportChunk_(chunks[i]);
    p.setProperty(sentKey, '1');
  }
  p.setProperty(TG_PROP.REPORT_LAST_END, periodEnd.toISOString());
  p.setProperty(TG_PROP.REPORT_FIRST_DONE, '1');
  // Keep Script Properties tidy after successful completion.
  const all = p.getProperties();
  Object.keys(all).filter(k => k.indexOf(TG_PROP.REPORT_CHUNK_PREFIX) === 0 && k.indexOf(periodKey) < 0).forEach(k => p.deleteProperty(k));
  return true;
}

function tgBuildPeriodicReport_(ss, wallets, start, end, ctx, settings) {
  const selected = {};
  wallets.forEach(w => selected[w.address] = true);

  // Count unique transactions across the selected wallets (one transaction can
  // create several effects, so TX Hash is the preferred de-duplication key).
  const txs = {};
  ctx.history.forEach(item => {
    if (!selected[item.address] || !item.dt || item.dt <= start || item.dt > end) return;
    if (item.txHash) txs[item.txHash] = true;
    else if (item.effectId) txs['EFFECT:' + item.address + ':' + item.effectId] = true;
  });
  const transactionCount = Object.keys(txs).length;

  // Aggregate opening/closing Pi balances from the same reconstructed balance
  // context used by the previous report implementation.
  let piStart = 0, piEnd = 0, piWalletsWithBalances = 0;
  wallets.forEach(wallet => {
    const key = tgAssetKey_(wallet.address, 'native', '', '');
    const a = tgBalanceAt_(ctx, wallet.address, key, start);
    const b = tgBalanceAt_(ctx, wallet.address, key, end);
    if (a === null || b === null) return;
    piStart += a;
    piEnd += b;
    piWalletsWithBalances++;
  });

  let piReceived = 0, piSent = 0;
  ctx.history.forEach(item => {
    if (!selected[item.address] || !item.dt || item.dt <= start || item.dt > end) return;
    if (!item.assetKey || item.assetKey !== tgAssetKey_(item.address, 'native', '', '')) return;
    if (item.effectType === 'account_credited' && item.amount > 0) piReceived += item.amount;
    if (item.effectType === 'account_debited' && item.amount < 0) piSent += Math.abs(item.amount);
  });
  const piNet = piEnd - piStart;
  const piComplete = piWalletsWithBalances === wallets.length;

  // Build system-wide token totals keyed by full asset identity, not ticker alone.
  const tokenKeys = {};
  wallets.forEach(wallet => {
    Object.keys(ctx.snapshots).forEach(key => {
      if (key.indexOf(wallet.address + '|') === 0 &&
          key !== tgAssetKey_(wallet.address, 'native', '', '')) tokenKeys[key] = true;
    });
    ctx.history.forEach(item => {
      if (item.address === wallet.address && item.assetKey &&
          item.assetKey !== tgAssetKey_(wallet.address, 'native', '', '')) tokenKeys[item.assetKey] = true;
    });
  });
  const tokenTotals = {};
  Object.keys(tokenKeys).forEach(key => {
    const parts = key.split('|');
    const address = parts[0], code = parts[2] || 'Token';
    const startBal = tgBalanceAt_(ctx, address, key, start);
    const endBal = tgBalanceAt_(ctx, address, key, end);
    if (startBal === null || endBal === null) return;
    const id = parts.slice(1).join('|');
    if (!tokenTotals[id]) tokenTotals[id] = { code: code, start: 0, end: 0, delta: 0, wallets: 0 };
    tokenTotals[id].start += startBal;
    tokenTotals[id].end += endBal;
    tokenTotals[id].delta += endBal - startBal;
    tokenTotals[id].wallets++;
  });
  const tokenRows = Object.keys(tokenTotals).sort().map(id => tokenTotals[id])
    .filter(item => !settings.hideUnchangedTokens || Math.abs(item.delta) > TG_MONITOR_CONFIG.BALANCE_EPSILON)
    .map(item => [item.code, item.start, item.delta, item.end]);

  const periodStartText = Utilities.formatDate(start, TG_MONITOR_CONFIG.TIMEZONE, 'dd/MM/yyyy HH:mm');
  const periodEndText = Utilities.formatDate(end, TG_MONITOR_CONFIG.TIMEZONE, 'dd/MM/yyyy HH:mm');
  const piOpeningText = tgFormatReportAmount_(piStart);
  const piEndingText = tgFormatReportAmount_(piEnd, 7);
  const piDeltaText = tgFormatReportSigned_(piNet);
  const piReceivedText = tgFormatReportSigned_(piReceived);
  const piSentText = tgFormatReportSigned_(-piSent);
  const headerLines = [
    '<b>📊 BÁO CÁO PI NETWORK</b>',
    '',
    '<b>KỲ BÁO CÁO:</b> ' + periodStartText + ' → ' + periodEndText,
    '',
    wallets.length + ' ví theo dõi',
    transactionCount + ' giao dịch',
    '',
    '<b>💠 TỔNG QUAN PI TOÀN BỘ VÍ</b>',
    '',
    '<b>' + piEndingText + ' PI</b>',
    'Tổng số dư cuối kỳ' + (piComplete ? '' : ' (chưa đủ dữ liệu cho tất cả ví)'),
    '',
    'Số dư đầu kỳ',
    '<b>' + piOpeningText + ' PI</b>',
    '',
    'Biến động ròng',
    '<b>' + piDeltaText + ' PI</b>',
    '',
    'Nhận vào',
    '<b>' + piReceivedText + ' Pi</b>',
    '',
    'Chuyển đi',
    '<b>' + piSentText + ' Pi</b>',
    '',
    '<b>🪙 TỔNG HỢP TOKEN</b>'
  ];
  const header = headerLines.join('\n');

  const blocks = [];
  if (tokenRows.length) {
    for (let offset = 0; offset < tokenRows.length; offset += 30) {
      const part = tokenRows.slice(offset, offset + 30);
      const label = offset ? '<b>🪙 TỔNG HỢP TOKEN (TIẾP)</b>\n' : '';
      blocks.push({ text: label + tgBuildReportAssetTable_(part), wallet: null });
    }
  } else {
    blocks.push({ text: 'Không có token biến động trong kỳ.', wallet: null });
  }

  wallets.forEach((wallet, index) => {
    const rows = [];
    const piKey = tgAssetKey_(wallet.address, 'native', '', '');
    const piA = tgBalanceAt_(ctx, wallet.address, piKey, start);
    const piB = tgBalanceAt_(ctx, wallet.address, piKey, end);
    if (piA !== null && piB !== null) rows.push(['PI', piA, piB - piA, piB]);

    const assetKeys = {};
    Object.keys(ctx.snapshots).forEach(key => {
      if (key.indexOf(wallet.address + '|') === 0 && key !== piKey) assetKeys[key] = true;
    });
    ctx.history.forEach(item => {
      if (item.address === wallet.address && item.assetKey && item.assetKey !== piKey) assetKeys[item.assetKey] = true;
    });
    Object.keys(assetKeys).sort().forEach(key => {
      const meta = ctx.assetMeta[key] || {};
      const startBal = tgBalanceAt_(ctx, wallet.address, key, start);
      const endBal = tgBalanceAt_(ctx, wallet.address, key, end);
      if (startBal === null || endBal === null) return;
      rows.push([meta.code || 'Token', startBal, endBal - startBal, endBal]);
    });

    const rowParts = [];
    if (!rows.length) {
      blocks.push({
        text: '<b>VÍ ' + (index + 1) + ' – ' + tgEscapeHtml_(wallet.name) + '</b>\n' +
          tgEscapeHtml_(wallet.address) + '\nChưa có dữ liệu số dư trong kỳ.',
        wallet: wallet
      });
      return;
    }
    for (let offset = 0; offset < rows.length; offset += 35) {
      rowParts.push(rows.slice(offset, offset + 35));
    }
    rowParts.forEach((part, partIndex) => {
      const walletTitle = '<b>VÍ ' + (index + 1) + ' – ' + tgEscapeHtml_(wallet.name) +
        (partIndex ? ' (TIẾP)' : '') + '</b>';
      const lines = [walletTitle, tgEscapeHtml_(wallet.address), tgBuildReportAssetTable_(part)];
      blocks.push({ text: lines.join('\n'), wallet: wallet });
    });
  });
  return { header: header, blocks: blocks, transactionCount: transactionCount };
}

// Telegram has no table primitive. A compact <pre> block preserves the four
// aligned columns on mobile and desktop while keeping normal message text normal.
function tgBuildReportAssetTable_(rows) {
  const headings = ['Tài sản', 'Đầu kỳ', 'Biến động', 'Cuối kỳ'];
  const widths = [10, 14, 14, 14];
  const padRight = (s, n) => {
    s = String(s);
    return s.length >= n ? s.slice(0, n) : s + new Array(n - s.length + 1).join(' ');
  };
  const padLeft = (s, n) => {
    s = String(s);
    return s.length >= n ? s.slice(0, n) : new Array(n - s.length + 1).join(' ') + s;
  };
  const line = headings.map((h, i) => i === 0 ? padRight(h, widths[i]) : padLeft(h, widths[i])).join(' ');
  const body = (rows || []).map(row => {
    const code = padRight(row[0], widths[0]);
    return code + ' ' + padLeft(tgFormatReportAmount_(row[1]), widths[1]) + ' ' +
      padLeft(tgFormatReportSigned_(row[2]), widths[2]) + ' ' +
      padLeft(tgFormatReportAmount_(row[3]), widths[3]);
  });
  return '<pre>' + tgEscapeHtml_([line, ...body].join('\n')) + '</pre>';
}

function tgFormatReportAmount_(value, decimals) {
  const n = Number(value || 0);
  if (!isFinite(n)) return '0';
  let s = typeof decimals === 'number' ? n.toFixed(decimals) : tgFormatAmount_(n);
  const parts = s.split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return parts.join('.');
}

function tgFormatReportSigned_(value) {
  const n = Number(value || 0);
  if (Math.abs(n) <= TG_MONITOR_CONFIG.BALANCE_EPSILON) return '0';
  return (n > 0 ? '+' : '−') + tgFormatReportAmount_(Math.abs(n));
}

function tgBuildReportChunks_(header, blocks) {
  const limit = TG_MONITOR_CONFIG.TELEGRAM_CHUNK_CHARS;
  const chunks = [];
  let current = header, currentWallets = [];
  const push = () => { if (current) chunks.push({ text: current, wallets: currentWallets.slice() }); };
  blocks.forEach(block => {
    const blockText = block.text;
    if (current.length + blockText.length + 2 <= limit) {
      current += '\n\n' + blockText;
      currentWallets.push(block.wallet);
      return;
    }
    if (current !== header) push();
    current = '<b>📊 BÁO CÁO PI NETWORK (TIẾP)</b>';
    currentWallets = [];
    const lines = blockText.split('\n');
    let piece = '';
    lines.forEach(line => {
      if (piece && current.length + piece.length + line.length + 2 > limit) {
        current += '\n\n' + piece;
        currentWallets.push(block.wallet);
        push();
        current = '<b>📊 BÁO CÁO PI NETWORK (TIẾP)</b>';
        currentWallets = [];
        piece = line;
      } else {
        piece += (piece ? '\n' : '') + line;
      }
    });
    if (piece) {
      if (current.length + piece.length + 2 > limit && currentWallets.length) {
        push(); current = '<b>📊 BÁO CÁO PI NETWORK (TIẾP)</b>'; currentWallets = [];
      }
      current += '\n\n' + piece;
      currentWallets.push(block.wallet);
    }
  });
  if (current) push();
  return chunks;
}

function tgSendReportChunk_(chunk) {
  const prepared = tgPrepareWalletCopyText_(chunk.text);
  (chunk.wallets || []).forEach(w => {
    if (w && /^G[A-Z2-7]{55}$/.test(String(w.address || '')) && prepared.addresses.indexOf(w.address) < 0) prepared.addresses.push(w.address);
  });
  const payload = { chat_id: tgGetChatId_(), text: prepared.text, parse_mode: 'HTML', disable_web_page_preview: true };
  const keyboard = tgBuildWalletCopyKeyboard_(prepared.addresses);
  if (keyboard.length) payload.reply_markup = { inline_keyboard: keyboard };
  const result = tgApiCallWithToken_(tgGetToken_(), 'sendMessage', payload);
  if (!result.ok) throw new Error('Gửi báo cáo Telegram thất bại: ' + JSON.stringify(result));
  return result.result;
}


// -------------------- Balance reconstruction --------------------
function tgBuildBalanceContext_(ss, historyDisplay) {
  const info = ss.getSheetByName(TG_MONITOR_CONFIG.SHEET_INFO);
  const tokenSheet = ss.getSheetByName(TG_MONITOR_CONFIG.SHEET_TOKENS);
  const snapshots = {}, walletUpdated = {}, assetMeta = {};
  if (info && info.getLastRow() >= 2) {
    info.getRange(2, 1, info.getLastRow() - 1, 13).getValues().forEach(r => {
      const address = String(r[1] || '').trim();
      if (!address) return;
      const updated = tgParseUnlockDate_(r[11]);
      walletUpdated[address] = updated;
      snapshots[tgAssetKey_(address, 'native', '', '')] = { balance: Number(r[2] || 0), updatedAt: updated };
    });
  }
  if (tokenSheet && tokenSheet.getLastRow() >= 2) {
    tokenSheet.getRange(2, 1, tokenSheet.getLastRow() - 1, 11).getValues().forEach(r => {
      const address = String(r[1] || '').trim();
      const type = String(r[3] || '').trim(), code = String(r[4] || '').trim(), issuer = String(r[5] || '').trim();
      if (!address || !type || type === 'native') return;
      const key = tgAssetKey_(address, type, code, issuer);
      snapshots[key] = { balance: Number(r[6] || 0), updatedAt: tgParseUnlockDate_(r[10]) || walletUpdated[address] || null };
      assetMeta[key] = { type: type, code: code, issuer: issuer, display: String(r[2] || code) };
    });
  }
  let data = historyDisplay;
  if (!data) {
    const historySheet = ss.getSheetByName(TG_MONITOR_CONFIG.SHEET_HISTORY);
    if (historySheet && historySheet.getLastRow() >= 2) {
      data = historySheet.getRange(2, 1, historySheet.getLastRow() - 1, 19).getDisplayValues();
      const rawAmounts = historySheet.getRange(2, 6, data.length, 1).getValues();
      data.forEach((r, i) => { r[5] = rawAmounts[i][0]; });
    } else data = [];
  }
  const history = [], deltasByAsset = {};
  data.forEach((r, i) => {
    const address = String(r[2] || '').trim();
    const type = String(r[4] || '').trim();
    const effectId = String(r[14] || '').trim();
    if (!address || !effectId) return;
    const assetType = String(r[16] || '').trim(), code = String(r[17] || '').trim(), issuer = String(r[18] || '').trim();
    const key = tgAssetKey_(address, assetType, code, issuer);
    const dt = tgParseHistoryDate_(r);
    const item = { address: address, effectType: type, amount: tgParseAmount_(r[5]), assetKey: key, dt: dt,
      txHash: String(r[13] || '').trim(), effectId: effectId, rowNumber: i + 2, row: r };
    history.push(item);
    if (type === 'account_credited' || type === 'account_debited') {
      if (!deltasByAsset[key]) deltasByAsset[key] = [];
      deltasByAsset[key].push(item);
      if (!assetMeta[key]) assetMeta[key] = { type: assetType, code: code, issuer: issuer, display: code };
    }
  });
  return { snapshots: snapshots, walletUpdated: walletUpdated, assetMeta: assetMeta, history: history, deltasByAsset: deltasByAsset };
}

function tgBalanceAt_(ctx, address, assetKey, when) {
  let snapshot = ctx.snapshots[assetKey];
  if (!snapshot && assetKey.indexOf(address + '|') === 0 && assetKey !== tgAssetKey_(address, 'native', '', '')) {
    const walletUpdated = ctx.walletUpdated[address];
    if (walletUpdated) snapshot = { balance: 0, updatedAt: walletUpdated };
  }
  if (!snapshot || !snapshot.updatedAt) return null;
  let balance = snapshot.balance;
  const events = ctx.deltasByAsset[assetKey] || [];
  if (when.getTime() <= snapshot.updatedAt.getTime()) {
    // Rewind from the latest account snapshot to the requested earlier instant.
    events.forEach(e => {
      if (e.dt && e.dt.getTime() > when.getTime() && e.dt.getTime() <= snapshot.updatedAt.getTime()) balance -= e.amount;
    });
  } else {
    // Move forward from the account snapshot using effects already written by Core.
    events.forEach(e => {
      if (e.dt && e.dt.getTime() > snapshot.updatedAt.getTime() && e.dt.getTime() <= when.getTime()) balance += e.amount;
    });
  }
  return balance;
}


function tgAssetKey_(address, type, code, issuer) {
  return [address, type || '', code || '', issuer || ''].join('|');
}
function tgAssetName_(type, code, issuer, address, tokenNames) {
  if (type === 'native') return 'Pi';
  const key = tgAssetKey_(address, type, code, issuer);
  return (tokenNames && tokenNames[key]) || code || 'Token';
}

// -------------------- Wallet and token synchronization --------------------
function tgReadWallets_(ss) {
  const sh = ss.getSheetByName(TG_MONITOR_CONFIG.SHEET_WALLETS);
  if (!sh || sh.getLastRow() < 2) return [];
  const map = new Map();
  sh.getRange(2, 1, sh.getLastRow() - 1, 2).getDisplayValues().forEach(r => {
    const name = String(r[0] || '').trim() || 'Ví chưa đặt tên';
    const address = String(r[1] || '').trim();
    if (/^G[A-Z2-7]{55}$/.test(address) && !map.has(address)) map.set(address, { name: name, address: address });
  });
  return Array.from(map.values());
}

function tgReadTokenNames_(ss) {
  const map = {};
  const sh = ss.getSheetByName(TG_MONITOR_CONFIG.SHEET_TOKENS);
  if (!sh || sh.getLastRow() < 2) return map;
  sh.getRange(2, 1, sh.getLastRow() - 1, 6).getDisplayValues().forEach(r => {
    const address = String(r[1] || '').trim(), display = String(r[2] || '').trim();
    const type = String(r[3] || '').trim(), code = String(r[4] || '').trim(), issuer = String(r[5] || '').trim();
    if (address && display) map[tgAssetKey_(address, type, code, issuer)] = display;
  });
  return map;
}

function tgLatestEffectByWallet_(sh) {
  const latest = {};
  if (!sh || sh.getLastRow() < 2) return latest;
  sh.getRange(2, 3, sh.getLastRow() - 1, 13).getDisplayValues().forEach(r => {
    const address = String(r[0] || '').trim(), effectId = String(r[12] || '').trim();
    if (address && effectId && (!latest[address] || tgCompareEffectIds_(effectId, latest[address]) > 0)) latest[address] = effectId;
  });
  return latest;
}

// -------------------- Date helpers --------------------
function tgTodayLocal_() {
  const key = Utilities.formatDate(new Date(), TG_MONITOR_CONFIG.TIMEZONE, 'yyyy-MM-dd');
  return tgDateFromKey_(key, 0, 0);
}
function tgParseConfigDate_(value) {
  if (value instanceof Date && !isNaN(value.getTime())) {
    return tgDateFromKey_(Utilities.formatDate(value, TG_MONITOR_CONFIG.TIMEZONE, 'yyyy-MM-dd'), 0, 0);
  }
  const s = String(value || '').trim();
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return tgDateFromKey_(m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2), 0, 0);
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? tgDateFromKey_(s, 0, 0) : null;
}
function tgDateFromKey_(key, hour, minute) {
  const p = String(key).split('-').map(Number);
  return new Date(Date.UTC(p[0], p[1] - 1, p[2], Number(hour || 0) - 7, Number(minute || 0), 0));
}
function tgStartOfLocalDay_(date) {
  return tgDateFromKey_(Utilities.formatDate(date, TG_MONITOR_CONFIG.TIMEZONE, 'yyyy-MM-dd'), 0, 0);
}
function tgSetLocalTime_(date, time) {
  const p = tgNormalizeTime_(time).split(':').map(Number);
  return tgDateFromKey_(Utilities.formatDate(date, TG_MONITOR_CONFIG.TIMEZONE, 'yyyy-MM-dd'), p[0], p[1]);
}
function tgAddLocalDaysAtTime_(date, days, time) {
  const key = Utilities.formatDate(date, TG_MONITOR_CONFIG.TIMEZONE, 'yyyy-MM-dd');
  const p = key.split('-').map(Number);
  const next = new Date(Date.UTC(p[0], p[1] - 1, p[2] + Number(days), 12));
  const nextKey = Utilities.formatDate(next, 'UTC', 'yyyy-MM-dd');
  const t = tgNormalizeTime_(time).split(':').map(Number);
  return tgDateFromKey_(nextKey, t[0], t[1]);
}
function tgNormalizeTime_(value) {
  if (value instanceof Date && !isNaN(value.getTime())) return Utilities.formatDate(value, TG_MONITOR_CONFIG.TIMEZONE, 'HH:mm');
  const s = String(value || '').trim();
  const m = s.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return '21:00';
  return ('0' + Math.min(23, Number(m[1]))).slice(-2) + ':' + ('0' + Math.min(59, Number(m[2]))).slice(-2);
}
function tgSameInstant_(a, b) { return Math.abs(a.getTime() - b.getTime()) < 1000; }
function tgParseHistoryDate_(r) {
  const utc = String(r[1] || '').trim();
  if (utc) { const d = new Date(utc); if (!isNaN(d.getTime())) return d; }
  return tgParseUnlockDate_(r[0]);
}
function tgParseUnlockDate_(value) {
  if (value instanceof Date && !isNaN(value.getTime())) return value;
  const s = String(value == null ? '' : value).trim();
  if (!s) return null;
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (m) return tgDateFromKey_(m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2), Number(m[4] || 0), Number(m[5] || 0));
  const parsed = new Date(s);
  return isNaN(parsed.getTime()) ? null : parsed;
}
function tgFormatEventTime_(value) {
  const d = tgParseUnlockDate_(value);
  return d ? Utilities.formatDate(d, TG_MONITOR_CONFIG.TIMEZONE, 'dd/MM/yyyy HH:mm:ss') : String(value || '');
}
function tgCalendarDayDifference_(fromDate, toDate) {
  const a = Utilities.formatDate(fromDate, TG_MONITOR_CONFIG.TIMEZONE, 'yyyy-MM-dd').split('-').map(Number);
  const b = Utilities.formatDate(toDate, TG_MONITOR_CONFIG.TIMEZONE, 'yyyy-MM-dd').split('-').map(Number);
  return Math.round((Date.UTC(b[0], b[1] - 1, b[2]) - Date.UTC(a[0], a[1] - 1, a[2])) / 86400000);
}

// -------------------- Common Telegram helpers --------------------
function tgUnlockReminderKey_(address, balanceId, unlockDate, daysLeft) {
  const dateKey = Utilities.formatDate(unlockDate, TG_MONITOR_CONFIG.TIMEZONE, 'yyyy-MM-dd');
  return TG_PROP.UNLOCK_SENT_PREFIX + tgHash_(address + '|' + balanceId + '|' + dateKey + '|' + daysLeft);
}
function tgHash_(raw) {
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(raw), Utilities.Charset.UTF_8);
  return digest.map(b => ('0' + (b & 255).toString(16)).slice(-2)).join('');
}
function tgGetToken_() {
  const token = PropertiesService.getScriptProperties().getProperty(TG_PROP.TOKEN);
  if (!token) throw new Error('Chưa lưu Bot Token. Hãy mở Telegram Monitor → Nhập Bot Token + Chat ID.');
  return token;
}
function tgGetChatId_() {
  const chatId = PropertiesService.getScriptProperties().getProperty(TG_PROP.CHAT_ID);
  if (!chatId) throw new Error('Chưa lưu Chat ID. Hãy mở Telegram Monitor → Nhập Bot Token + Chat ID.');
  return chatId;
}
// Display a compact public address; the inline button carrying this exact label
// uses Telegram Bot API copy_text so one tap copies the complete original address.
function tgShortWalletAddress_(address) {
  const value = String(address || '').trim();
  return /^G[A-Z2-7]{55}$/.test(value) ? value.slice(0, 4) + '...' + value.slice(-4) : value;
}

function tgPrepareWalletCopyText_(text) {
  const addresses = [];
  const prepared = String(text == null ? '' : text).replace(/G[A-Z2-7]{55}/g, function(address) {
    if (addresses.indexOf(address) < 0) addresses.push(address);
    return tgEscapeHtml_(tgShortWalletAddress_(address));
  });
  return { text: prepared, addresses: addresses };
}

function tgBuildWalletCopyKeyboard_(addresses) {
  const rows = [];
  (addresses || []).forEach(function(address) {
    if (!/^G[A-Z2-7]{55}$/.test(String(address || ''))) return;
    rows.push([{ text: tgShortWalletAddress_(address), copy_text: { text: address } }]);
  });
  return rows;
}

function tgTransactionDetailLink_(txHash) {
  const hash = String(txHash || '').trim();
  if (!hash) return '';
  // Pi Block Explorer's mainnet transaction route opens this exact TX Hash.
  const url = 'https://blockexplorer.minepi.com/mainnet/tx/' + encodeURIComponent(hash);
  return '🔗 <a href="' + tgEscapeHtml_(url) + '">Xem giao dịch</a>';
}

function tgSendMessage_(text, walletAddress) {
  const prepared = tgPrepareWalletCopyText_(text);
  if (walletAddress && /^G[A-Z2-7]{55}$/.test(String(walletAddress)) && prepared.addresses.indexOf(walletAddress) < 0) {
    prepared.addresses.push(walletAddress);
  }
  const payload = { chat_id: tgGetChatId_(), text: prepared.text, parse_mode: 'HTML', disable_web_page_preview: true };
  const keyboard = tgBuildWalletCopyKeyboard_(prepared.addresses);
  if (keyboard.length) payload.reply_markup = { inline_keyboard: keyboard };
  const result = tgApiCallWithToken_(tgGetToken_(), 'sendMessage', payload);
  if (!result.ok) throw new Error('Telegram sendMessage thất bại: ' + JSON.stringify(result));
  return result.result;
}
function tgApiCallWithToken_(token, method, payload) {
  token = String(token || '').trim();
  if (!/^\d{6,}:[A-Za-z0-9_-]{20,}$/.test(token)) throw new Error('Telegram Bot Token không hợp lệ hoặc chưa được cấu hình.');
  const allowedMethods = ['getMe','getChat','getUpdates','sendMessage'];
  if (allowedMethods.indexOf(String(method)) < 0) throw new Error('Telegram API method không được phép.');
  const url = 'https://api.telegram.org/bot' + token + '/' + method;
  const response = UrlFetchApp.fetch(url, { method: 'post', contentType: 'application/json', payload: JSON.stringify(payload || {}), muteHttpExceptions: true });
  const code = response.getResponseCode();
  let result;
  try { result = JSON.parse(response.getContentText()); }
  catch (e) { throw new Error('Telegram API trả về nội dung không phải JSON (HTTP ' + code + ').'); }
  if (code < 200 || code >= 300 || !result.ok) {
    const retryAfter = result && result.parameters && Number(result.parameters.retry_after || 0);
    if (retryAfter > 0 && retryAfter <= 10) {
      Utilities.sleep(retryAfter * 1000);
      const retry = UrlFetchApp.fetch(url, { method: 'post', contentType: 'application/json', payload: JSON.stringify(payload || {}), muteHttpExceptions: true });
      try { return JSON.parse(retry.getContentText()); } catch (e) {}
    }
    return result || { ok: false, http_code: code, description: response.getContentText().slice(0, 500) };
  }
  return result;
}
function tgParseAmount_(value) {
  if (typeof value === 'number') return isFinite(value) ? value : 0;
  let s = String(value == null ? '' : value).trim();
  if (!s) return 0;
  // Fallback for locale-formatted decimal strings (e.g. Vietnamese 0,0003140).
  // When both separators exist, the last one is treated as the decimal mark.
  if (s.indexOf(',') >= 0 && s.indexOf('.') >= 0) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (s.indexOf(',') >= 0) {
    s = s.replace(',', '.');
  }
  const n = Number(s);
  return isFinite(n) ? n : 0;
}
function tgFormatAmount_(value) {
  return Number(value || 0).toFixed(7).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
}
function tgFormatTelegramAmount_(value) {
  const parts = tgFormatAmount_(value).split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return parts.length > 1 ? parts[0] + ',' + parts[1] : parts[0];
}
function tgEscapeHtml_(value) {
  return String(value == null ? '' : value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function uiAlertSafe_(message) {
  try { SpreadsheetApp.getUi().alert(message); } catch (e) { Logger.log(message); }
}


/** Safe recovery entry point. Failed wallets are retried on the next Core sync;
 * full-history cursors are checkpointed after each committed page. */
function piTrackerRetryFailedWallets(){
  const ss=SpreadsheetApp.getActiveSpreadsheet();
  setupQuiet_(ss);
  const log=ss.getSheetByName(CONFIG.SHEET_SYNC_LOG);
  const walletSheet=ss.getSheetByName(CONFIG.SHEET_VI);
  if(!log||log.getLastRow()<2||!walletSheet||walletSheet.getLastRow()<2){
    uiAlertSafe_("Chưa có nhật ký hoặc danh sách ví để phục hồi.");return {retried:0,failed:0};
  }
  const latestStatus={};
  log.getRange(2,1,log.getLastRow()-1,9).getDisplayValues().forEach(r=>{
    if(r[3]&&r[6]!=="TỔNG KẾT")latestStatus[String(r[3]).trim()]={status:r[6],mode:r[4],limit:r[5]};
  });
  const failedAddresses=new Set(Object.keys(latestStatus).filter(a=>latestStatus[a].status==="THẤT BẠI"));
  const input=walletSheet.getRange(2,1,walletSheet.getLastRow()-1,4).getValues();
  const targets=[];
  input.forEach(r=>{
    const address=String(r[1]||"").trim();
    if(!failedAddresses.has(address))return;
    const partial=r[2]===true||String(r[2]||"").toUpperCase()==="TRUE";
    const raw=Number(r[3]||CONFIG.DEFAULT_WALLET_HISTORY_LIMIT);
    const limit=Math.max(1,Math.min(CONFIG.MAX_WALLET_HISTORY_LIMIT,Number.isFinite(raw)&&raw>0?Math.floor(raw):CONFIG.DEFAULT_WALLET_HISTORY_LIMIT));
    targets.push({name:String(r[0]||"Ví chưa đặt tên").trim(),address:address,settings:{mode:partial?"partial":"full",limit:limit}});
  });
  if(!targets.length){uiAlertSafe_("Không có ví nào đang ở trạng thái thất bại cần thử lại.");return {retried:0,failed:0};}
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(10000)){uiAlertSafe_("Một tiến trình Core/Telegram khác đang chạy. Hãy thử lại sau.");return {retried:0,failed:targets.length};}
  const runId=Utilities.getUuid();let success=0;const errors=[];
  try{
    const shI=ss.getSheetByName(CONFIG.SHEET_INFO),shL=ss.getSheetByName(CONFIG.SHEET_LOCK),shH=ss.getSheetByName(CONFIG.SHEET_HISTORY),shT=ss.getSheetByName(CONFIG.SHEET_TOKENS);
    targets.forEach(item=>{
      const started=new Date();
      try{
        syncOneWallet_(item.name,item.address,shI,shL,shH,shT,item.settings);
        appendSyncLog_(ss,runId,item.name,item.address,item.settings,"THÀNH CÔNG",started,"Thử phục hồi thành công");success++;
      }catch(e){
        const detail=String(e&&e.stack||e&&e.message||e);
        appendSyncLog_(ss,runId,item.name,item.address,item.settings,"THẤT BẠI",started,detail);
        errors.push(item.name+" ("+item.address+"): "+String(e&&e.message||e));
      }
    });
  }finally{lock.releaseLock();}
  uiAlertSafe_("Đã thử phục hồi "+targets.length+" ví. Thành công: "+success+"; thất bại: "+(targets.length-success)+(errors.length?"\n"+errors.join("\n"):""));
  return {retried:targets.length,success:success,failed:targets.length-success,errors:errors};
}