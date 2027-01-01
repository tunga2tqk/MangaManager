import type { Chapter, MangaSeries, SpecialChapter } from '@/types';

/**
 * Đổi trạng thái tập đặc biệt (owned <-> missing) tại chỗ.
 * Trả về bộ mới nếu đổi được; trả null nếu không tìm thấy tập (no-op).
 * Không làm đổi các tập khác (thường lẫn đặc biệt).
 */
export function toggleSpecialChapterStatus(
  series: MangaSeries,
  specialChapterId: string,
): MangaSeries | null {
  const list = series.specialChapters || [];
  const chapter = list.find((ch) => ch.id === specialChapterId);
  if (!chapter) return null;
  const nextStatus = chapter.status === 'owned' ? 'missing' : 'owned';
  return {
    ...series,
    specialChapters: list.map((ch) =>
      ch.id === specialChapterId
        ? { ...ch, status: nextStatus, count: nextStatus === 'owned' ? 1 : undefined }
        : ch,
    ),
  };
}

/**
 * Đổi trạng thái tập thường (owned <-> missing) tại chỗ.
 * Trả về bộ mới nếu đổi được; trả null nếu không tìm thấy tập (no-op).
 * Không làm đổi các tập khác (thường lẫn đặc biệt).
 */
/**
 * Xóa đúng một tập đặc biệt khỏi bộ (khóa theo SpecialChapter.id), không đột biến.
 * Trả bản sao mới của bộ nếu xóa được (các bộ khác / tập đặc biệt khác giữ tham chiếu);
 * trả CHÍNH series nếu không tìm thấy id (no-op). Không làm rơi groupTag/ảnh và mọi trường khác.
 */
export function removeSpecialChapter(
  series: MangaSeries,
  specialChapterId: string,
): MangaSeries {
  const list = series.specialChapters || [];
  if (!list.some((ch) => ch.id === specialChapterId)) return series;
  return {
    ...series,
    specialChapters: list.filter((ch) => ch.id !== specialChapterId),
  };
}

export function toggleChapterStatus(
  series: MangaSeries,
  chapterNumber: number,
): MangaSeries | null {
  const chapter = series.chapters.find((ch) => ch.number === chapterNumber);
  if (!chapter) return null;
  const nextStatus = chapter.status === 'owned' ? 'missing' : 'owned';
  return {
    ...series,
    chapters: series.chapters.map((ch) =>
      ch.number === chapterNumber
        ? { ...ch, status: nextStatus, count: nextStatus === 'owned' ? 1 : undefined }
        : ch,
    ),
  };
}

/**
 * Đặt số bản của một tập thường. Không đột biến.
 * - count > 0 → status 'owned' + count = count.
 * - count = 0 → status 'missing' + count undefined.
 * Trả về bộ mới nếu tìm thấy tập; trả null nếu không thấy tập (no-op).
 * Các tập khác giữ nguyên tham chiếu.
 */
export function setChapterCount(
  series: MangaSeries,
  chapterNumber: number,
  count: number,
): MangaSeries | null {
  const chapter = series.chapters.find((ch) => ch.number === chapterNumber);
  if (!chapter) return null;
  const next: Chapter =
    count > 0
      ? { ...chapter, status: 'owned', count }
      : { ...chapter, status: 'missing', count: undefined };
  return {
    ...series,
    chapters: series.chapters.map((ch) => (ch.number === chapterNumber ? next : ch)),
  };
}

/**
 * Đặt số bản của một tập đặc biệt. Không đột biến.
 * - count > 0 → status 'owned' + count = count.
 * - count = 0 → status 'missing' + count undefined.
 * Trả về bộ mới nếu tìm thấy tập; trả null nếu không thấy tập (no-op).
 * Các tập khác (thường lẫn đặc biệt) giữ nguyên tham chiếu.
 */
export function setSpecialChapterCount(
  series: MangaSeries,
  specialChapterId: string,
  count: number,
): MangaSeries | null {
  const list = series.specialChapters || [];
  const chapter = list.find((ch) => ch.id === specialChapterId);
  if (!chapter) return null;
  const next: SpecialChapter =
    count > 0
      ? { ...chapter, status: 'owned', count }
      : { ...chapter, status: 'missing', count: undefined };
  return {
    ...series,
    specialChapters: list.map((ch) => (ch.id === specialChapterId ? next : ch)),
  };
}
