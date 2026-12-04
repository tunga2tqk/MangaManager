// Thuần — không import React / React Native / Expo. Chỉ import từ groupTagOps.
// Hàm lọc theo Nhóm (1–5) bằng MẶT NẠ BIT cho giao diện Bộ lọc (chọn nhiều).
// - Bit (tag - 1) ứng với nhãn tag (1..5), nên selectedGroupMask là số nguyên 0..31.
// - 0 = không lọc nhóm; nhiều nhóm chọn cùng lúc là OR.
// - Chỉ xét nhãn của CHÍNH bộ đó (qua getGroupTag), KHÔNG kế thừa từ cha/con.

import { getGroupTag } from '@/utils/groupTagOps';

/**
 * Mask hợp lệ = số nguyên 0..31. Mọi thứ khác (âm, > 31, NaN, không nguyên) coi như 0.
 */
function sanitizeMask(mask: number): number {
  if (!Number.isInteger(mask) || mask < 0 || mask > 31) return 0;
  return mask;
}

/** Bật/tắt bit (tag - 1). Tag không hợp lệ (không nguyên hoặc ngoài 1..5) ⇒ trả mask nguyên vẹn. */
export function toggleGroupBit(mask: number, tag: number): number {
  const m = sanitizeMask(mask);
  if (!Number.isInteger(tag) || tag < 1 || tag > 5) return m;
  return m ^ (1 << (tag - 1));
}

/** True khi mask hợp lệ và khác 0 (tức đang lọc nhóm). */
export function hasGroupFilter(mask: number): boolean {
  return sanitizeMask(mask) !== 0;
}

/** Mảng nhãn (1..5) tăng dần từ mask. Mask rác ⇒ []. */
export function maskToTags(mask: number): number[] {
  const m = sanitizeMask(mask);
  const tags: number[] = [];
  for (let tag = 1; tag <= 5; tag += 1) {
    if ((m & (1 << (tag - 1))) !== 0) tags.push(tag);
  }
  return tags;
}

/** Mask = 0 ⇒ true; ngược lại true khi nhãn đọc được của CHÍNH bộ nằm trong mask. */
export function matchesGroupMask(series: { groupTag?: unknown }, mask: number): boolean {
  const m = sanitizeMask(mask);
  if (m === 0) return true;
  return (m & (1 << (getGroupTag(series) - 1))) !== 0;
}

/** Lọc theo matchesGroupMask; không đổi thứ tự, không mutate. Mask rác (⇒0) trả CHÍNH list. */
export function filterByGroupMask<T extends { groupTag?: unknown }>(
  list: readonly T[],
  mask: number,
): T[] {
  const m = sanitizeMask(mask);
  if (m === 0) return list as T[];
  return list.filter((s) => (m & (1 << (getGroupTag(s) - 1))) !== 0);
}
