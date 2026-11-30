import type { MangaSeries } from '@/types';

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
