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

/**
 * Sinh key duy nhất và ỔN ĐỊNH cho từng mục lịch sử (timestamp có thể trùng).
 * Key có dạng `${timestamp}#${n}`, với `n` là thứ tự xuất hiện của timestamp đó
 * tính từ ĐẦU CŨ (cuối mảng, giả định mảng newest-first) của toàn bộ mảng lịch sử.
 * Nhờ đếm từ đầu cũ nên khi chèn mục mới lên đầu, key của các mục cũ không đổi;
 * key không phụ thuộc bộ lọc/tìm kiếm hay phân trang (luôn tính trên toàn bộ mảng).
 * Trả về mảng key cùng độ dài và cùng thứ tự với `entries`.
 */
export function buildHistoryEntryKeys<T extends { timestamp?: string }>(entries: T[]): string[] {
  if (!Array.isArray(entries)) return [];
  const counts = new Map<string, number>();
  const keys: string[] = new Array(entries.length);
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const ts = entries[i]?.timestamp ?? '';
    const n = (counts.get(ts) ?? 0) + 1;
    counts.set(ts, n);
    keys[i] = `${ts}#${n}`;
  }
  return keys;
}
