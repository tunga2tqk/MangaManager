import type { ChapterStatus, MangaSeries } from '@/types';
import { normalizeSearch } from '@/utils/text';

/**
 * Logic tìm tập thường theo số trong ô tìm kiếm Home.
 * Thuần (không import React/RN): chạy được bằng tsx.
 */

/** Số tập chênh lệch tối đa cho phép trong một khoảng (quá rộng => không hợp lệ). */
export const MAX_RANGE_WIDTH = 500;

/** Số dòng tối đa hiển thị của khối "Tập thường". */
export const REGULAR_SEARCH_CAP = 50;

/**
 * Chuẩn hóa văn bản tìm kiếm: trim, bỏ dấu tiếng Việt, hạ thường, gộp khoảng trắng.
 * Tái dùng normalizeSearch (không viết lại logic bỏ dấu).
 */
export function normalizeQueryText(text: string): string {
  return normalizeSearch(text.trim()).replace(/\s+/g, ' ').trim();
}

/** Kết quả parse một truy vấn tìm tập thường theo số. */
export interface SearchQuery {
  /** Phần tên bộ (đã chuẩn hóa); rỗng = mọi bộ. */
  namePart: string;
  /** Số tập nhỏ nhất trong khoảng. */
  from: number;
  /** Số tập lớn nhất trong khoảng. */
  to: number;
}

/** Một tập thường khớp truy vấn. */
export interface ChapterMatch {
  seriesId: string;
  chapterNumber: number;
  status: ChapterStatus;
}

function parsePositiveNumber(text: string): number | null {
  if (!text) return null;
  const value = Number(text);
  if (!Number.isFinite(value) || value <= 0) return null;
  return value;
}

/** Parse một token là "số" hoặc "khoảng" (có thể "3 - 6"). */
function parseNumberOrRange(token: string): { from: number; to: number } | null {
  const trimmed = token.trim();
  if (!trimmed) return null;

  const range = /^(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)$/.exec(trimmed);
  if (range) {
    const a = parsePositiveNumber(range[1]);
    const b = parsePositiveNumber(range[2]);
    if (a === null || b === null) return null;
    // Khoảng ngược (6-3) thì đảo về (3-6).
    const from = Math.min(a, b);
    const to = Math.max(a, b);
    if (to - from > MAX_RANGE_WIDTH) return null;
    return { from, to };
  }

  const single = /^(\d+(?:\.\d+)?)$/.exec(trimmed);
  if (single) {
    const value = parsePositiveNumber(single[1]);
    if (value === null) return null;
    return { from: value, to: value };
  }

  return null;
}

/** Tách "số/khoảng" ở CUỐI chuỗi; trả về phần tên phía trước + khoảng. */
function extractTrailingNumberOrRange(norm: string): { namePart: string; from: number; to: number } | null {
  const range = /(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)$/.exec(norm);
  if (range) {
    const start = range.index;
    if (start > 0 && norm[start - 1] !== ' ') return null;
    const r = parseNumberOrRange(range[0]);
    const namePart = norm.slice(0, start).trim();
    if (!r || !namePart) return null;
    return { namePart, from: r.from, to: r.to };
  }

  const single = /(\d+(?:\.\d+)?)$/.exec(norm);
  if (single) {
    const start = single.index;
    if (start > 0 && norm[start - 1] !== ' ') return null;
    const r = parseNumberOrRange(single[0]);
    const namePart = norm.slice(0, start).trim();
    if (!r || !namePart) return null;
    return { namePart, from: r.from, to: r.to };
  }

  return null;
}

/**
 * Parse truy vấn tìm tập thường theo số.
 * Nhận dạng: "5", "tập 5", "tap 5", "t5", "#5", "<tên> 5",
 * "3-6", "tập 3-6", "<tên> 3-6", "3 - 6" (cũng hỗ trợ số thập phân "5.5").
 * Trả null nếu không phải truy vấn số tập.
 */
export function parseSearchQuery(query: string): SearchQuery | null {
  const norm = normalizeQueryText(query);
  if (!norm) return null;

  // 1) Toàn bộ là số hoặc khoảng.
  const whole = parseNumberOrRange(norm);
  if (whole) return { namePart: '', from: whole.from, to: whole.to };

  // 2) Tiền tố "tập"/"tap" (sau chuẩn hóa "tập" -> "tap").
  const tapSpace = /^tap\s+(.+)$/.exec(norm);
  if (tapSpace) {
    const r = parseNumberOrRange(tapSpace[1]);
    if (r) return { namePart: '', from: r.from, to: r.to };
  }
  const tapTight = /^tap(\S.*)$/.exec(norm);
  if (tapTight) {
    const r = parseNumberOrRange(tapTight[1]);
    if (r) return { namePart: '', from: r.from, to: r.to };
  }

  // 3) Tiền tố "t"/"#" dính liền số: "t5", "t3-6", "#5".
  const tHash = /^[t#](\d+(?:\.\d+)?(?:\s*-\s*\d+(?:\.\d+)?)?)$/.exec(norm);
  if (tHash) {
    const r = parseNumberOrRange(tHash[1]);
    if (r) return { namePart: '', from: r.from, to: r.to };
  }

  // 4) "<tên> <số/khoảng>" — số/khoảng ở cuối sau tên.
  const trailing = extractTrailingNumberOrRange(norm);
  if (trailing) return trailing;

  return null;
}

/**
 * Tìm các tập thường khớp truy vấn số trong các bộ.
 * - Chỉ trả tập TỒN TẠI trong bộ (nằm trong [from, to]).
 * - namePart rỗng => xét mọi bộ; ngược lại lọc qua opts.nameMatches (tái dùng hàm so khớp tên).
 * - Thứ tự ổn định: theo bộ (thứ tự seriesList) rồi theo số tập tăng dần.
 */
export function findChapterMatches(
  seriesList: MangaSeries[],
  parsed: SearchQuery,
  opts: { nameMatches: (series: MangaSeries) => boolean },
): ChapterMatch[] {
  const result: ChapterMatch[] = [];
  for (const series of seriesList) {
    if (parsed.namePart && !opts.nameMatches(series)) continue;
    const chapters = (series.chapters || [])
      .filter((ch) => ch.number >= parsed.from && ch.number <= parsed.to)
      .slice()
      .sort((a, b) => a.number - b.number);
    for (const chapter of chapters) {
      result.push({ seriesId: series.id, chapterNumber: chapter.number, status: chapter.status });
    }
  }
  return result;
}

/** Giới hạn số dòng hiển thị, giữ thứ tự ổn định. */
export function capMatches(
  matches: ChapterMatch[],
  cap: number,
): { shown: ChapterMatch[]; hiddenCount: number } {
  if (matches.length <= cap) return { shown: matches, hiddenCount: 0 };
  return { shown: matches.slice(0, cap), hiddenCount: matches.length - cap };
}
