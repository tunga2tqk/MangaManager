import { Dimensions } from 'react-native';

import { getFontSizeForLevel, getSeriesColumns } from '@/utils/sizeOps';

export { getFontSizeForLevel };

export const SCREEN_WIDTH = Dimensions.get('window').width;
export const GRID_GAP = 10;
export const GRID_PADDING = 16;

const DEFAULT_GRID_COLUMNS = 3;

/** Chiều rộng một ô khi lưới có `columns` cột. */
export const getCellWidth = (columns: number) =>
  Math.floor((SCREEN_WIDTH - GRID_PADDING * 2 - GRID_GAP * (columns - 1)) / columns);

export const CELL_SIZE = getCellWidth(DEFAULT_GRID_COLUMNS);

// Ảnh bìa mặc định = 1.5 lần icon ứng dụng (48dp) = 72dp
export const SERIES_COVER_SIZE = 48 * 1.5;
// Giới hạn tối đa để ảnh luôn nằm gọn trong ô (padding 10*2 + border 1*2)
export const SERIES_COVER_MAX_SIZE = Math.max(32, CELL_SIZE - 22);

export type SeriesInfoLevel = 'minimal' | 'medium' | 'full';

/** Số cột hiển thị trên lưới theo mức kích thước icon (1-10). */
export function getGridColumns(level: number): number {
  return getSeriesColumns(level);
}

/** Mức hiển thị thông tin trên thẻ truyện. */
export function getInfoLevel(level: number): SeriesInfoLevel {
  if (level <= 3) return 'minimal';
  if (level <= 6) return 'medium';
  return 'full';
}
