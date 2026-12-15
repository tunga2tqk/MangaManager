// Thuần — không import React / React Native / Expo. Chỉ import type từ types.
// Hàm lọc tập theo TRẠNG THÁI cho ba nút "Chưa có" / "Đã có" / "Tất cả" ở trang chi tiết.
// - Tiêu chí thật (khớp lưới tập thường ở app/(tabs)/index.tsx): chỉ so sánh `status`
//   với 'owned' (Đã có) / 'missing' (Chưa có); KHÔNG xét `count`, KHÔNG xét `tags`.
// - 'all' và 'trial' không lọc theo status (trả nguyên danh sách); 'trial' lọc theo
//   tập đang chờ chốt được xử lý riêng ở component bằng highlighted ids.

import type { ChapterStatus, MangaSeries } from '@/types';

export type ChapterFilter = 'all' | 'owned' | 'missing' | 'trial';

/** True khi status thỏa filter; 'all'/'trial' luôn true. */
export function matchesChapterFilter(status: ChapterStatus, filter: ChapterFilter): boolean {
  if (filter === 'owned') return status === 'owned';
  if (filter === 'missing') return status === 'missing';
  return true;
}

/**
 * Lọc danh sách tập (thường hoặc đặc biệt) theo status.
 * 'all'/'trial' trả CHÍNH list; 'owned'/'missing' lọc không đổi thứ tự, không mutate.
 */
export function filterByChapterFilter<T extends { status: ChapterStatus }>(
  list: readonly T[],
  filter: ChapterFilter,
): T[] {
  if (filter !== 'owned' && filter !== 'missing') return list as T[];
  return list.filter((item) => matchesChapterFilter(item.status, filter));
}

/**
 * Số tập (thường + đặc biệt) thỏa filter — khớp đúng danh sách hiển thị:
 * - all = chapters.length + specialChapters.length.
 * - owned/missing = số tập (thường + đặc biệt) có status tương ứng.
 */
export function countByChapterFilter(series: MangaSeries, filter: ChapterFilter): number {
  const specials = series.specialChapters || [];
  if (filter === 'owned') {
    return (
      series.chapters.filter((c) => c.status === 'owned').length +
      specials.filter((c) => c.status === 'owned').length
    );
  }
  if (filter === 'missing') {
    return (
      series.chapters.filter((c) => c.status === 'missing').length +
      specials.filter((c) => c.status === 'missing').length
    );
  }
  return series.chapters.length + specials.length;
}
