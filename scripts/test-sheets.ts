import {
  classifySheetsResponse,
  interpretBackupResponse,
  interpretPingResponse,
  interpretSimpleOk,
  isRestorePayloadOk,
  redactSnippet,
} from '../utils/sheetsResponse';
import { syncUserToGoogleSheets } from '../services/authService';

let passed = 0;
let failed = 0;

function assert(condition: boolean, label: string): void {
  if (condition) {
    passed += 1;
    console.log(`✓ ${label}`);
  } else {
    failed += 1;
    console.log(`✗ ${label}`);
  }
}

const json = (value: unknown): string => JSON.stringify(value);
const payloadOf = (c: ReturnType<typeof classifySheetsResponse>): Record<string, unknown> =>
  (c.payload ?? {}) as Record<string, unknown>;

// ---- classifySheetsResponse: ok-json ----
const okBackup = { ok: true, action: 'backup', received: 5, parts: 1, chars: 1234, backupId: 'bk-1' };
const cOk = classifySheetsResponse(200, json(okBackup));
assert(cOk.kind === 'ok-json', 'classify: JSON object hợp lệ là ok-json');
assert(payloadOf(cOk).received === 5, 'classify: payload parse đúng received');

// ---- interpretBackupResponse: thành công đủ trường ----
assert(interpretBackupResponse(cOk, 5).ok === true, 'backup: ok:true + received đủ = thành công');

// ---- interpretBackupResponse: ok:false có error ----
const cErr = classifySheetsResponse(200, json({ ok: false, error: 'Dung lượng vượt giới hạn' }));
const rErr = interpretBackupResponse(cErr, 5);
assert(rErr.ok === false, 'backup: ok:false là thất bại');
assert(rErr.message.includes('Dung lượng vượt giới hạn'), 'backup: ok:false kèm nội dung error');

// ---- interpretBackupResponse: thiếu received ----
const rMiss = interpretBackupResponse(classifySheetsResponse(200, json({ ok: true, action: 'backup' })), 5);
assert(rMiss.ok === false, 'backup: thiếu received là thất bại');
assert(rMiss.message.includes('Script chưa xác nhận số bộ đã ghi'), 'backup: thiếu received báo script cũ');

// ---- interpretBackupResponse: received lệch ----
const rMismatch = interpretBackupResponse(classifySheetsResponse(200, json({ ok: true, received: 3 })), 5);
assert(rMismatch.ok === false, 'backup: received lệch là thất bại');
assert(rMismatch.message.includes('5') && rMismatch.message.includes('3'), 'backup: received lệch nêu gửi/nhận');

// ---- HTML đăng nhập ----
const cHtmlLogin = classifySheetsResponse(200, '<!DOCTYPE html><html><body>Sign in to continue</body></html>');
assert(cHtmlLogin.kind === 'html', 'classify: trang HTML đăng nhập là html');
const rHtml = interpretBackupResponse(cHtmlLogin, 5);
assert(rHtml.ok === false, 'backup: html là thất bại');
assert(rHtml.message.includes('Bất kỳ ai'), 'backup: html gợi ý quyền "Bất kỳ ai"');
assert(rHtml.message.includes('/exec'), 'backup: html nhắc URL /exec');

// ---- HTML lỗi ----
assert(classifySheetsResponse(500, '<html><body>Internal Server Error</body></html>').kind === 'html', 'classify: HTML lỗi 500 là html');

// ---- HTML có BOM ----
assert(classifySheetsResponse(200, '\uFEFF<html><body>login</body></html>').kind === 'html', 'classify: HTML có BOM vẫn là html');

// ---- HTML bắt đầu bằng khoảng trắng ----
assert(classifySheetsResponse(200, '   <html><body>x</body></html>').kind === 'html', 'classify: HTML bắt đầu bằng khoảng trắng là html');

// ---- chứa <html không phân biệt hoa thường ----
assert(classifySheetsResponse(200, 'some text <HTML> more').kind === 'html', 'classify: chứa <html (không phân biệt hoa thường) là html');

// ---- empty ----
assert(classifySheetsResponse(200, '').kind === 'empty', 'classify: chuỗi rỗng là empty');
assert(classifySheetsResponse(200, '   ').kind === 'empty', 'classify: chỉ khoảng trắng là empty');
assert(classifySheetsResponse(200, '\uFEFF').kind === 'empty', 'classify: chỉ BOM là empty');

// ---- bad-json ----
assert(classifySheetsResponse(200, '{ this is not json').kind === 'bad-json', 'classify: JSON hỏng là bad-json');
assert(classifySheetsResponse(200, '[1,2,3]').kind === 'bad-json', 'classify: JSON mảng là bad-json');
assert(classifySheetsResponse(200, '42').kind === 'bad-json', 'classify: JSON số là bad-json');
assert(classifySheetsResponse(200, 'null').kind === 'bad-json', 'classify: JSON null là bad-json');
assert(classifySheetsResponse(200, '"hello"').kind === 'bad-json', 'classify: JSON chuỗi là bad-json');

// ---- empty/bad-json -> thất bại trong backup ----
assert(interpretBackupResponse(classifySheetsResponse(200, ''), 5).ok === false, 'backup: empty là thất bại');
assert(interpretBackupResponse(classifySheetsResponse(200, '{bad'), 5).ok === false, 'backup: bad-json là thất bại');

// ---- received là chuỗi không tính ----
const rStr = interpretBackupResponse(classifySheetsResponse(200, json({ ok: true, received: '5' })), 5);
assert(rStr.ok === false, 'backup: received là chuỗi không tính (cần number)');

// ---- ok không phải true/false ----
const rTruthy = interpretBackupResponse(classifySheetsResponse(200, json({ ok: 1, received: 5 })), 5);
assert(rTruthy.ok === false, 'backup: ok không phải true/false là thất bại');

// ---- html kèm mã HTTP ----
assert(interpretBackupResponse(classifySheetsResponse(403, '<html>Forbidden</html>'), 5).message.includes('HTTP 403'), 'backup: html kèm mã HTTP 403');

// ---- snippet đã che trong classify ----
const cSnipHtml = classifySheetsResponse(200, '<html>some <b>secret</b> https://x.y/z token12345678901234567890</html>');
assert(typeof cSnipHtml.snippet === 'string' && cSnipHtml.snippet.includes('[liên kết]'), 'classify: html kèm snippet đã che URL');
const cSnipBad = classifySheetsResponse(200, '{bad json with https://example.com/path and FAKE_TOKEN_FOR_TESTS_FAKE_TOKEN_FOR_TESTS_FAKE_TOKEN_FOR_TESTS}');
assert(typeof cSnipBad.snippet === 'string' && cSnipBad.snippet.includes('***'), 'classify: bad-json kèm snippet đã che token');

// ---- redactSnippet ----
const snUrl = redactSnippet('Xem tại https://script.google.com/macros/s/ABC123/exec nhé');
assert(!snUrl.includes('script.google.com'), 'redact: che URL');
assert(snUrl.includes('[liên kết]'), 'redact: URL thành [liên kết]');
const token = 'FAKE_TOKEN_FOR_TESTS_FAKE_TOKEN_FOR_TESTS_FAKE_TOKEN_FOR_TESTS';
const snToken = redactSnippet(`token ${token} end`);
assert(!snToken.includes(token), 'redact: che token dài');
assert(snToken.includes('***'), 'redact: token thành ***');
assert(redactSnippet('word '.repeat(100)).length === 200, 'redact: cắt đúng 200 ký tự');
assert(redactSnippet('short text').length < 200, 'redact: chuỗi ngắn giữ nguyên');
assert(!redactSnippet('<b>bold</b> text').includes('<b>'), 'redact: bỏ thẻ HTML thô');

// ---- ping ----
const prOk = interpretPingResponse(
  classifySheetsResponse(200, json({ ok: true, action: 'ping', time: '2026-11-14T00:00:00Z', lastBackupAt: '2026-11-13', lastBackupSeries: 40 })),
);
assert(prOk.ok === true, 'ping: ok:true là thành công');
assert(prOk.lastBackupAt === '2026-11-13', 'ping: lấy lastBackupAt');
assert(prOk.lastBackupSeries === 40, 'ping: lấy lastBackupSeries');
const prNoAt = interpretPingResponse(classifySheetsResponse(200, json({ ok: true, action: 'ping', time: 'x' })));
assert(prNoAt.ok === true && prNoAt.lastBackupAt === undefined, 'ping: không có lastBackupAt vẫn thành công');
const prErr = interpretPingResponse(classifySheetsResponse(200, json({ ok: false, error: 'không được phép' })));
assert(prErr.ok === false && prErr.message.includes('không được phép'), 'ping: ok:false kèm error');
assert(interpretPingResponse(classifySheetsResponse(200, '<html></html>')).ok === false, 'ping: html là thất bại');

// ---- user_login (interpretSimpleOk) ----
assert(interpretSimpleOk(classifySheetsResponse(200, json({ ok: true, action: 'user_login' }))).ok === true, 'user_login: ok:true thành công');
const ulErr = interpretSimpleOk(classifySheetsResponse(200, json({ ok: false, error: 'tài khoản bị chặn' })));
assert(ulErr.ok === false && ulErr.message.includes('tài khoản bị chặn'), 'user_login: ok:false kèm error');
assert(interpretSimpleOk(classifySheetsResponse(200, '<html>login</html>')).ok === false, 'user_login: html là thất bại');
assert(interpretSimpleOk(classifySheetsResponse(200, '')).ok === false, 'user_login: empty là thất bại');

// ---- isRestorePayloadOk: kiểm payload.ok chặt ----
assert(isRestorePayloadOk({ ok: true }) === true, 'isRestorePayloadOk: ok:true => đạt');
assert(isRestorePayloadOk({ ok: false }) === false, 'isRestorePayloadOk: ok:false => không đạt');
assert(isRestorePayloadOk({}) === false, 'isRestorePayloadOk: thiếu ok => không đạt');
assert(isRestorePayloadOk({ ok: 'true' }) === false, 'isRestorePayloadOk: ok là chuỗi "true" => không đạt');
assert(isRestorePayloadOk({ ok: 1 }) === false, 'isRestorePayloadOk: ok là 1 => không đạt');
assert(isRestorePayloadOk({ ok: null }) === false, 'isRestorePayloadOk: ok là null => không đạt');
assert(isRestorePayloadOk(null) === false, 'isRestorePayloadOk: payload null => không đạt');
assert(isRestorePayloadOk([1, 2]) === false, 'isRestorePayloadOk: payload mảng => không đạt');
assert(isRestorePayloadOk('x') === false, 'isRestorePayloadOk: payload chuỗi => không đạt');

// ---- syncUserToGoogleSheets: endpoint rỗng/khoảng trắng được bỏ qua êm ----
const syncUserTests = async (): Promise<void> => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    return {
      status: 200,
      text: async () => JSON.stringify({ ok: true, action: 'user_login' }),
    };
  }) as unknown as typeof fetch;

  try {
    const profile = { id: 'u1', email: 'test@example.com', displayName: 'Test', photoURL: null };

    const skippedEmpty = await syncUserToGoogleSheets(profile);
    assert(skippedEmpty.skipped === true && skippedEmpty.success === true && skippedEmpty.message === '', 'sync user: endpoint rỗng -> bỏ qua (skipped)');
    assert(fetchCalls === 0, 'sync user: endpoint rỗng không gọi fetch');

    const skippedBlank = await syncUserToGoogleSheets(profile, '   ');
    assert(skippedBlank.skipped === true && skippedBlank.success === true && skippedBlank.message === '', 'sync user: endpoint khoảng trắng -> bỏ qua (skipped)');
    assert(fetchCalls === 0, 'sync user: endpoint khoảng trắng không gọi fetch');

    const ok = await syncUserToGoogleSheets(profile, 'https://example.invalid/exec');
    assert(fetchCalls === 1, 'sync user: endpoint hợp lệ gọi fetch đúng 1 lần');
    assert(ok.success === true, 'sync user: endpoint hợp lệ trả về thành công');
  } finally {
    globalThis.fetch = originalFetch;
  }
};

syncUserTests().then(() => {
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
});

