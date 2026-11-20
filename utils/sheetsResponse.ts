// Thuần — không import React / React Native / Expo.
// Phân loại và diễn giải phản hồi từ Google Apps Script Web App.
// Script mới luôn trả JSON; script cũ hoặc chưa cấp quyền có thể trả HTML (trang đăng nhập).

export type SheetsResponseKind = 'ok-json' | 'html' | 'empty' | 'bad-json';

export interface SheetsClassification {
  kind: SheetsResponseKind;
  payload?: unknown;
  snippet?: string;
  status: number;
}

export interface SheetsInterpretation {
  ok: boolean;
  message: string;
}

export interface PingInterpretation extends SheetsInterpretation {
  lastBackupAt?: string;
  lastBackupSeries?: number;
}

export function classifySheetsResponse(status: number, text: string): SheetsClassification {
  const cleaned = text.replace(/^[\s\uFEFF]*/, '');
  if (cleaned.length === 0) {
    return { kind: 'empty', status };
  }
  if (cleaned.startsWith('<') || cleaned.toLowerCase().includes('<html')) {
    return { kind: 'html', status, snippet: redactSnippet(text) };
  }
  try {
    const parsed = JSON.parse(cleaned);
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { kind: 'ok-json', status, payload: parsed };
    }
  } catch {
    // không phải JSON hợp lệ -> bad-json
  }
  return { kind: 'bad-json', status, snippet: redactSnippet(text) };
}

export function redactSnippet(text: string, max = 200): string {
  let out = text.replace(/\s+/g, ' ').trim();
  out = out.replace(/<[^>]*>/g, ' ');
  out = out.replace(/https?:\/\/\S+/gi, '[liên kết]');
  out = out.replace(/[A-Za-z0-9_-]{20,}/g, '***');
  out = out.replace(/\s+/g, ' ').trim();
  if (out.length > max) out = out.slice(0, max);
  return out;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function httpTag(status: number): string {
  return status >= 400 ? ` (HTTP ${status})` : '';
}

function payloadError(payload: unknown): string | null {
  if (isRecord(payload) && typeof payload.error === 'string' && payload.error.length > 0) {
    return payload.error;
  }
  return null;
}

function genericFailure(classification: SheetsClassification): string {
  const tag = httpTag(classification.status);
  switch (classification.kind) {
    case 'html':
      return (
        'Google Apps Script trả về trang HTML thay vì JSON (thường là trang đăng nhập). ' +
        'Hãy triển khai Web App với quyền "Bất kỳ ai" (Anyone), chọn "Triển khai Phiên bản mới", ' +
        'và dùng URL kết thúc bằng /exec.' + tag
      );
    case 'empty':
      return 'Phản hồi rỗng từ Google Sheets. Hãy kiểm tra script đã được triển khai đúng và dùng URL kết thúc bằng /exec.' + tag;
    case 'bad-json':
      return 'Phản hồi từ Google Sheets không phải JSON hợp lệ. Hãy cập nhật script mới hoặc kiểm tra lại URL triển khai.' + tag;
    default:
      return 'Phản hồi không hợp lệ từ Google Sheets.' + tag;
  }
}

export function interpretBackupResponse(
  classification: SheetsClassification,
  sentCount: number,
): SheetsInterpretation {
  if (classification.kind !== 'ok-json') {
    return { ok: false, message: genericFailure(classification) };
  }
  const payload = classification.payload;
  if (isRecord(payload)) {
    if (payload.ok === false) {
      const err = payloadError(payload);
      const message = err
        ? `Google Sheets báo lỗi: ${err}${httpTag(classification.status)}`
        : `Google Sheets báo lỗi không xác định.${httpTag(classification.status)}`;
      return { ok: false, message };
    }
    if (payload.ok === true) {
      if (typeof payload.received !== 'number') {
        return {
          ok: false,
          message: 'Script chưa xác nhận số bộ đã ghi (có thể là bản script cũ, hãy cập nhật script).',
        };
      }
      if (payload.received !== sentCount) {
        return {
          ok: false,
          message: `Số bộ ghi lệch: gửi ${sentCount} bộ nhưng Script xác nhận ghi ${payload.received} bộ.`,
        };
      }
      return { ok: true, message: 'Đã sao lưu Google Sheets' };
    }
  }
  return { ok: false, message: 'Phản hồi từ Google Sheets thiếu trạng thái ok. Hãy cập nhật script mới.' };
}

export function interpretPingResponse(classification: SheetsClassification): PingInterpretation {
  if (classification.kind !== 'ok-json') {
    return { ok: false, message: genericFailure(classification) };
  }
  const payload = classification.payload;
  if (isRecord(payload)) {
    if (payload.ok === false) {
      const err = payloadError(payload);
      const message = err
        ? `Google Sheets báo lỗi: ${err}${httpTag(classification.status)}`
        : `Google Sheets báo lỗi không xác định.${httpTag(classification.status)}`;
      return { ok: false, message };
    }
    if (payload.ok === true) {
      const result: PingInterpretation = { ok: true, message: 'Kết nối Google Sheets thành công.' };
      if (typeof payload.lastBackupAt === 'string' && payload.lastBackupAt.length > 0) {
        result.lastBackupAt = payload.lastBackupAt;
      }
      if (typeof payload.lastBackupSeries === 'number') {
        result.lastBackupSeries = payload.lastBackupSeries;
      }
      return result;
    }
  }
  return { ok: false, message: 'Phản hồi từ Google Sheets thiếu trạng thái ok.' };
}

export function interpretSimpleOk(classification: SheetsClassification): SheetsInterpretation {
  if (classification.kind !== 'ok-json') {
    return { ok: false, message: genericFailure(classification) };
  }
  const payload = classification.payload;
  if (isRecord(payload) && payload.ok === true) {
    return { ok: true, message: 'Thành công.' };
  }
  if (isRecord(payload) && payload.ok === false) {
    const err = payloadError(payload);
    return { ok: false, message: err ?? 'Google Sheets báo lỗi không xác định.' };
  }
  return { ok: false, message: 'Phản hồi không hợp lệ từ Google Sheets.' };
}

export function isRestorePayloadOk(payload: unknown): payload is Record<string, unknown> {
  return isRecord(payload) && payload.ok === true;
}
