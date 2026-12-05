// Hàm thuần hỗ trợ tính kích thước bộ truyện / tập truyện (seriesSize / chapterSize).
// Không import react-native để chạy được an toàn bằng tsx (Node).

export const MIN_LEVEL = 1;
export const MAX_LEVEL = 10;
export const DEFAULT_LEVEL = 5;
export const DIGIT_WIDTH_RATIO = 0.6;
export const MIN_CHAPTER_FONT = 8;
// Tổng bề dày viền thật của ChapterCell: borderWidth = 1 mỗi bên → 1 + 1 = 2.
export const CELL_BORDER = 2;

/**
 * Kẹp mức 1-10. Không phải số hữu hạn → 5; còn lại làm tròn rồi kẹp vào [1, 10].
 */
export function clampLevel(v: number): number {
  if (!Number.isFinite(v)) return DEFAULT_LEVEL;
  return Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, Math.round(v)));
}

// Số cột Trang chủ theo mức 1 → 10.
const SERIES_COLUMNS = [5, 4, 4, 3, 3, 3, 2, 2, 2, 1] as const;

/** Số cột hiển thị bộ truyện trên Trang chủ theo mức (1-10). */
export function getSeriesColumns(level: number): number {
  return SERIES_COLUMNS[clampLevel(level) - 1];
}

/**
 * Cỡ chữ theo mức 1-10. Đúng công thức hiện tại ở constants/layout.ts:40-43.
 * Kết quả mong đợi mức 1..10 = 6,7,8,9,10,12,13,14,15,16.
 */
export function getFontSizeForLevel(level: number): number {
  const clamped = Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, level));
  return Math.round(6 + (clamped - 1) * 1.11);
}

/** Số cột cơ sở của lưới tập theo mức: 15 − mức (mức 5 = 10 cột). */
export function getChapterBaseColumns(level: number): number {
  return 15 - clampLevel(level);
}

/**
 * Bề rộng một ô tập khi lưới có `columns` cột.
 * - columns < 1 coi là 1; available âm/NaN → 0.
 */
export function getChapterCellWidth(available: number, columns: number, gap: number): number {
  if (!Number.isFinite(available) || available < 0) return 0;
  const cols = Number.isFinite(columns) && columns >= 1 ? Math.floor(columns) : 1;
  const safeGap = Number.isFinite(gap) && gap >= 0 ? gap : 0;
  return Math.floor((available - safeGap * (cols - 1)) / cols);
}

/** Bề rộng tối thiểu để ô chứa vừa nhãn `labelLen` chữ số với cỡ chữ `fontSize` (không có đệm ngang). */
export function getMinCellWidth(labelLen: number, fontSize: number): number {
  const len = Number.isFinite(labelLen) && labelLen > 0 ? labelLen : 1;
  const fs = Number.isFinite(fontSize) && fontSize > 0 ? fontSize : MIN_CHAPTER_FONT;
  return Math.ceil(len * DIGIT_WIDTH_RATIO * fs) + CELL_BORDER;
}

/**
 * Số cột lớn nhất (từ 14 xuống 1) sao cho ô vẫn đủ rộng cho nhãn `labelLen` ở `minFont`.
 * Không có cột nào thì trả 1.
 */
export function getMaxColumnsForLabel(
  available: number,
  gap: number,
  labelLen: number,
  minFont: number = MIN_CHAPTER_FONT,
): number {
  for (let c = 14; c >= 1; c -= 1) {
    if (getChapterCellWidth(available, c, gap) >= getMinCellWidth(labelLen, minFont)) return c;
  }
  return 1;
}

/**
 * Số cột thực tế của lưới tập: không quá số cột cơ sở, và không quá số cột vừa với nhãn dài nhất.
 */
export function getChapterColumns(level: number, available: number, gap: number, labelLen: number): number {
  const base = getChapterBaseColumns(level);
  const maxForLabel = getMaxColumnsForLabel(available, gap, labelLen, MIN_CHAPTER_FONT);
  return Math.max(1, Math.min(base, maxForLabel));
}

/**
 * Cỡ chữ tập: kẹp trong [MIN_CHAPTER_FONT, getFontSizeForLevel(level)], đồng thời không vượt
 * cỡ vừa với bề rộng ô cho nhãn `labelLen` chữ số. Kết quả không bao giờ < 8.
 */
export function getChapterFontSize(level: number, cellWidth: number, labelLen: number): number {
  const upper = getFontSizeForLevel(level);
  if (!Number.isFinite(cellWidth) || cellWidth <= 0) return MIN_CHAPTER_FONT;
  const len = Number.isFinite(labelLen) && labelLen > 0 ? labelLen : 1;
  const fit = Math.floor((cellWidth - CELL_BORDER) / (len * DIGIT_WIDTH_RATIO));
  // Kẹp trong [MIN_CHAPTER_FONT, getFontSizeForLevel(level)]: sàn 8 luôn thắng khi mức 1-2.
  return Math.max(MIN_CHAPTER_FONT, Math.min(upper, fit));
}

/**
 * Tổng hợp số cột, bề rộng ô và cỡ chữ của lưới tập từ các hàm gốc.
 * Không import react-native; đúng thứ tự tính toán như trang chi tiết:
 *   columns  = getChapterColumns(level, available, gap, labelLen)
 *   cellWidth = getChapterCellWidth(available, columns, gap)
 *   fontSize  = getChapterFontSize(level, cellWidth, labelLen)
 */
export function getChapterGridMetrics(
  level: number,
  available: number,
  gap: number,
  labelLen: number,
): { columns: number; cellWidth: number; fontSize: number } {
  const columns = getChapterColumns(level, available, gap, labelLen);
  const cellWidth = getChapterCellWidth(available, columns, gap);
  const fontSize = getChapterFontSize(level, cellWidth, labelLen);
  return { columns, cellWidth, fontSize };
}

/**
 * Độ dài chuỗi dài nhất của các số hữu hạn (xử lý được số thập phân 5.5 → 3 và số âm).
 * Mảng rỗng → 1.
 */
export function getLongestLabelLen(numbers: number[]): number {
  if (!numbers || numbers.length === 0) return 1;
  let max = 1;
  for (const n of numbers) {
    if (Number.isFinite(n)) {
      const len = String(n).length;
      if (len > max) max = len;
    }
  }
  return max;
}

/** Hệ số co giãn tập đặc biệt theo mức (mức 5 = 1.0). */
export function getSpecialChapterScale(level: number): number {
  return 0.6 + 0.08 * clampLevel(level);
}

/**
 * Tổng hợp kích thước thẻ bộ truyện, dùng chung cho lưới chính và thẻ kết quả tìm kiếm.
 * Không import react-native. Các trường cardWidth/cardPadding/coverSize/nameFontSize
 * trùng đúng công thức cũ ở app/(tabs)/index.tsx; phần còn lại là các trường co giãn
 * cho thẻ tìm kiếm.
 */
export function getSeriesCardMetrics(
  level: number,
  screenWidth: number,
  gridPadding: number,
  gridGap: number,
): {
  columns: number;
  cardWidth: number;
  cardPadding: number;
  coverSize: number;
  nameFontSize: number;
  nameLineHeight: number;
  metaFontSize: number;
  pathFontSize: number;
  barHeight: number;
} {
  const lvl = clampLevel(level);
  const columns = getSeriesColumns(lvl);
  // Đầu vào NaN/âm → coi là 0 để cardWidth không bao giờ NaN/âm.
  const width = Number.isFinite(screenWidth) && screenWidth > 0 ? screenWidth : 0;
  const padding = Number.isFinite(gridPadding) && gridPadding > 0 ? gridPadding : 0;
  const gap = Number.isFinite(gridGap) && gridGap > 0 ? gridGap : 0;
  const cardWidth = Math.max(0, Math.floor((width - padding * 2 - gap * (columns - 1)) / columns));
  const cardPadding = Math.max(6, Math.round(cardWidth * 0.1));
  const coverSize = Math.max(24, cardWidth - cardPadding * 2 - 2);
  const nameFontSize = getFontSizeForLevel(lvl) + 5;
  const nameLineHeight = Math.round(nameFontSize * 1.25);
  const metaFontSize = Math.max(8, Math.round((nameFontSize * 11) / 15));
  const pathFontSize = Math.max(8, metaFontSize - 1);
  const barHeight = Math.max(3, Math.round((6 * lvl) / 5));
  return {
    columns,
    cardWidth,
    cardPadding,
    coverSize,
    nameFontSize,
    nameLineHeight,
    metaFontSize,
    pathFontSize,
    barHeight,
  };
}
