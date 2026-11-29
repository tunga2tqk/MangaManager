// Thuần — không import React / React Native / Expo. Chỉ import type từ types.
// Các hàm về nhãn nhóm (groupTag) của một bộ truyện.

import type { GroupTag } from '@/types';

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
