import { clampLevel, DEFAULT_LEVEL } from './sizeOps';
import type { SortDirection, SortMode } from './sortOps';

// Cấu hình ứng dụng lưu trong file settings (mangamanager-settings.json).
// Không import react-native để chạy được an toàn bằng tsx (Node).
export interface AppSettings {
  seriesSize: number;
  chapterSize: number;
  searchShowSpecial: boolean;
  searchShowSeries: boolean;
  homeSortMode: SortMode;
  detailSortMode: SortMode;
  homeSortDirection: SortDirection;
  detailSortDirection: SortDirection;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  seriesSize: DEFAULT_LEVEL,
  chapterSize: DEFAULT_LEVEL,
  searchShowSpecial: true,
  searchShowSeries: true,
  homeSortMode: 'abc',
  detailSortMode: 'abc',
  homeSortDirection: 'asc',
  detailSortDirection: 'asc',
};

// Giá trị boolean mặc định là true khi thiếu hoặc sai kiểu.
function toBoolean(value: unknown): boolean {
  return typeof value === 'boolean' ? value : true;
}

// SortMode mặc định là 'abc' khi thiếu hoặc sai giá trị.
function toSortMode(value: unknown): SortMode {
  return value === 'abc' ? value : 'abc';
}

// SortDirection mặc định là 'asc' khi thiếu hoặc sai giá trị.
function toSortDirection(value: unknown): SortDirection {
  return value === 'desc' ? value : 'asc';
}

/**
 * Đọc cấu hình từ dữ liệu thô (kết quả JSON.parse của file settings).
 * Chịu được null, file cũ chỉ có seriesSize/chapterSize, và sai kiểu:
 * - cỡ (seriesSize/chapterSize) qua clampLevel; không phải số → mức mặc định.
 * - bool (searchShowSpecial/searchShowSeries) mặc định true khi thiếu/sai kiểu.
 * - sort (homeSortMode/detailSortMode) mặc định 'abc'; chiều (homeSortDirection/detailSortDirection) mặc định 'asc' khi thiếu/sai giá trị.
 */
export function parseAppSettings(raw: unknown): AppSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_APP_SETTINGS };
  const obj = raw as Record<string, unknown>;
  return {
    seriesSize: clampLevel(
      typeof obj.seriesSize === 'number' ? obj.seriesSize : DEFAULT_LEVEL,
    ),
    chapterSize: clampLevel(
      typeof obj.chapterSize === 'number' ? obj.chapterSize : DEFAULT_LEVEL,
    ),
    searchShowSpecial: toBoolean(obj.searchShowSpecial),
    searchShowSeries: toBoolean(obj.searchShowSeries),
    homeSortMode: toSortMode(obj.homeSortMode),
    detailSortMode: toSortMode(obj.detailSortMode),
    homeSortDirection: toSortDirection(obj.homeSortDirection),
    detailSortDirection: toSortDirection(obj.detailSortDirection),
  };
}

/** Xuất cấu hình thành object phẳng để JSON.stringify ghi ra file. */
export function serializeAppSettings(settings: AppSettings): AppSettings {
  return {
    seriesSize: settings.seriesSize,
    chapterSize: settings.chapterSize,
    searchShowSpecial: settings.searchShowSpecial,
    searchShowSeries: settings.searchShowSeries,
    homeSortMode: settings.homeSortMode,
    detailSortMode: settings.detailSortMode,
    homeSortDirection: settings.homeSortDirection,
    detailSortDirection: settings.detailSortDirection,
  };
}
