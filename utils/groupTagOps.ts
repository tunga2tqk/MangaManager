// Thuần — không import React / React Native / Expo. Chỉ import type từ types.
// Các hàm về nhãn nhóm (groupTag) của một bộ truyện.

import type { GroupTag, MangaSeries } from '@/types';

export const GROUP_TAGS = [1, 2, 3, 4, 5] as const;

export const DEFAULT_GROUP_TAG: GroupTag = 1;

/**
 * Giá trị hợp lệ = kiểu number, số nguyên, trong 1..5.
 * Mọi thứ khác (0, 6, -1, 1.5, NaN, Infinity, '3', null, boolean, object, mảng)
 * đều KHÔNG hợp lệ và coi như thiếu (trả undefined).
 */
export function parseGroupTag(v: unknown): GroupTag | undefined {
  if (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 5) {
    return v as GroupTag;
  }
  return undefined;
}

/** parseGroupTag(v) ?? mặc định 1. */
export function normalizeGroupTag(v: unknown): GroupTag {
  return parseGroupTag(v) ?? DEFAULT_GROUP_TAG;
}

/** Đọc nhãn của một bộ: thiếu/không hợp lệ ⇒ 1. */
export function getGroupTag(series: { groupTag?: unknown }): GroupTag {
  return normalizeGroupTag(series.groupTag);
}

/** selected rỗng ⇒ true; ngược lại kiểm selected có chứa nhãn đọc được hay không. */
export function matchesGroupTags(series: { groupTag?: unknown }, selected: readonly number[]): boolean {
  if (selected.length === 0) return true;
  return selected.includes(getGroupTag(series));
}

/** selected rỗng ⇒ trả CHÍNH list (cùng tham chiếu); ngược lại lọc giữ thứ tự, không đột biến. */
export function filterByGroupTags<T extends { groupTag?: unknown }>(
  list: readonly T[],
  selected: readonly number[],
): T[] {
  if (selected.length === 0) return list as T[];
  return list.filter((s) => selected.includes(getGroupTag(s)));
}

/** Luôn đủ 5 khóa (kể cả 0); thiếu/không hợp lệ tính vào nhãn 1. */
export function countByGroupTag(list: readonly { groupTag?: unknown }[]): Record<GroupTag, number> {
  const result: Record<GroupTag, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const s of list) {
    result[getGroupTag(s)] += 1;
  }
  return result;
}

/**
 * Không có khóa groupTag hoặc có nhưng hợp lệ ⇒ trả chính s.
 * Có khóa nhưng KHÔNG hợp lệ ⇒ trả bản sao đã bỏ khóa (s gốc không đổi).
 * KHÔNG BAO GIỜ thêm khóa groupTag.
 */
export function sanitizeGroupTagField<T extends { groupTag?: unknown }>(s: T): T {
  if (!('groupTag' in s)) return s;
  if (parseGroupTag(s.groupTag) !== undefined) return s;
  const { groupTag: _removed, ...rest } = s;
  return rest as T;
}

/** Bộ có được mang nhãn nhóm không: KHÔNG phải bộ container (isGroup !== true). */
export function canHaveGroupTag(series: { isGroup?: unknown }): boolean {
  return series.isGroup !== true;
}

/**
 * Đặt nhãn cho đúng một bộ trong danh sách (không đột biến, giữ tham chiếu các bộ khác).
 * Trả CHÍNH list (cùng tham chiếu) khi không cần/không thể đổi:
 * - tag không hợp lệ (parseGroupTag === undefined).
 * - không tìm thấy seriesId, hoặc bộ là container (isGroup === true).
 * - bộ đang THIẾU nhãn mà chọn 1 (getGroupTag === tag) ⇒ no-op, không ghi gì.
 * Ngược lại: trả danh sách MỚI chỉ đổi đúng bộ đó bằng {...bộ, groupTag: tag}; không đổi thứ tự.
 */
export function setGroupTagInList(list: MangaSeries[], seriesId: string, tag: unknown): MangaSeries[] {
  const parsed = parseGroupTag(tag);
  if (parsed === undefined) return list;
  const idx = list.findIndex((s) => s.id === seriesId);
  if (idx === -1) return list;
  const series = list[idx];
  if (series.isGroup === true) return list;
  if (getGroupTag(series) === parsed) return list;
  const next = list.slice();
  next[idx] = { ...series, groupTag: parsed };
  return next;
}

/** So sánh hai bộ, bỏ qua khóa groupTag (dùng để nhận biết "có thay đổi khác ngoài nhãn"). */
export function sameSeriesIgnoringGroupTag(a: MangaSeries, b: MangaSeries): boolean {
  if (a === b) return true;
  const { groupTag: _a, ...restA } = a;
  const { groupTag: _b, ...restB } = b;
  return JSON.stringify(restA) === JSON.stringify(restB);
}

/** So sánh hai danh sách theo id, bỏ qua khóa groupTag (không phụ thuộc thứ tự). */
export function sameSeriesListIgnoringGroupTag(a: MangaSeries[], b: MangaSeries[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  const byId = new Map(b.map((s) => [s.id, s] as const));
  for (const sa of a) {
    const sb = byId.get(sa.id);
    if (!sb || !sameSeriesIgnoringGroupTag(sa, sb)) return false;
  }
  return true;
}
