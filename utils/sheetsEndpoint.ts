// Thuần — không import React / React Native / Expo.
// Quyết định "đã cấu hình URL Google Apps Script hay chưa": endpoint sau trim() không rỗng.
// Dùng chung cho Đồng bộ Sheet / Sao lưu / Khôi phục (URL trống = chưa cấu hình).

export function isSheetEndpointConfigured(endpoint?: string): boolean {
  return typeof endpoint === 'string' && endpoint.trim().length > 0;
}
