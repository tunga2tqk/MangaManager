// Thuần — không import React / React Native / Expo.
// Giới hạn và cắt gọn lịch sử thay đổi (changeHistory).

/** Số mục lịch sử tối đa được giữ (chỉ giữ các mục mới nhất). */
export const HISTORY_MAX = 500;

/**
 * Cắt gọn danh sách về tối đa `max` mục MỚI NHẤT, giữ nguyên thứ tự mảng.
 * - `newestFirst = true`: mục mới nhất nằm ở ĐẦU mảng => giữ `max` phần tử đầu.
 * - `newestFirst = false`: mục mới nhất nằm ở CUỐI mảng => giữ `max` phần tử cuối.
 * - Không sửa mảng đầu vào. Nếu số mục <= max thì trả về CHÍNH mảng đó (cùng tham chiếu).
 * - Đầu vào không phải mảng thì trả về [].
 */
export function trimHistory<T>(entries: T[], max = HISTORY_MAX, newestFirst: boolean): T[] {
  if (!Array.isArray(entries)) return [];
  if (entries.length <= max) return entries;
  return newestFirst ? entries.slice(0, max) : entries.slice(-max);
}
