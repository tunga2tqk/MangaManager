import type { Chapter, MangaSeries } from '@/types';

/**
 * Đọc tổng số tập thường từ ô nhập liệu.
 * Rỗng / chỉ khoảng trắng / không phải số / NaN / âm / 0 / không hữu hạn => 0;
 * số dương => phần nguyên (parseInt cơ số 10). KHÔNG đặt trần mới (giữ hành vi cũ).
 */
export function parseTotalInput(text: string): number {
  if (typeof text !== 'string') return 0;
  const trimmed = text.trim();
  if (trimmed === '') return 0;
  const value = parseInt(trimmed, 10);
  if (!Number.isFinite(value) || value <= 0) return 0;
  return value;
}

/**
 * Dựng danh sách tập thường number 1..total, chuyển NGUYÊN hành vi inline cũ:
 * - Tập cũ cùng number giữ `status` và `tags` như code cũ (KHÔNG giữ `count` — giống code cũ).
 * - Tập mới có giá trị mặc định đúng code cũ: `status: 'missing'`, `tags: []`.
 * - total <= 0 (hoặc không hữu hạn) => [].
 * Không đột biến mảng/đối tượng đầu vào.
 */
export function buildChaptersForTotal(existing: Chapter[] | undefined, total: number): Chapter[] {
  if (!Number.isFinite(total) || total <= 0) return [];
  const list = existing ?? [];
  return Array.from({ length: total }, (_, i) => {
    const number = i + 1;
    const existingChapter = list.find((c) => c.number === number);
    return {
      number,
      status: existingChapter?.status ?? 'missing',
      tags: existingChapter?.tags ?? [],
    };
  });
}

/**
 * Số tập thường đang ở trạng thái "đã có" (owned) mà number > newTotal.
 * existing rỗng/undefined => 0; newTotal âm/NaN coi như 0.
 */
export function countOwnedChaptersDropped(existing: Chapter[] | undefined, newTotal: number): number {
  const list = existing ?? [];
  const limit = Number.isFinite(newTotal) && newTotal > 0 ? newTotal : 0;
  return list.reduce((sum, c) => (c.status === 'owned' && c.number > limit ? sum + 1 : sum), 0);
}

/**
 * Chuỗi "x/y tập" dùng cho header/thống kê; trackedTotal <= 0 => "Chưa có tập".
 */
export function formatOwnedOfTotal(owned: number, trackedTotal: number): string {
  if (!Number.isFinite(trackedTotal) || trackedTotal <= 0) return 'Chưa có tập';
  return `${owned}/${trackedTotal} tập`;
}

export interface SeriesChapterCounts {
  all: number;
  owned: number;
  missing: number;
}

/**
 * Đếm tập của một bộ theo TRẠNG THÁI, tính theo SỐ TẬP (mỗi tập = 1, kể cả bản trùng count > 1).
 * - all = tổng theo dõi = totalChapters + số tập đặc biệt (khớp getTrackedCount).
 * - owned = số tập (thường + đặc biệt) đang "đã có".
 * - missing = all - owned (luôn thỏa owned + missing = all).
 */
export function countSeriesChapterStatus(series: MangaSeries): SeriesChapterCounts {
  const specialChapters = series.specialChapters || [];
  const all = series.totalChapters + specialChapters.length;
  const owned =
    series.chapters.filter((chapter) => chapter.status === 'owned').length +
    specialChapters.filter((chapter) => chapter.status === 'owned').length;
  return { all, owned, missing: all - owned };
}
