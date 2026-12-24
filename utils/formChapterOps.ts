import type { Chapter, MangaSeries, SpecialChapter } from '@/types';

/**
 * Logic thuần cho lưới tập của form sửa bộ — không import React/RN/expo.
 * Thay đổi của form được lưu dưới dạng "overrides" (không lưu bản sao danh sách tập):
 * - regular: theo Chapter.number -> số bản mới.
 * - special: theo SpecialChapter.id -> số bản mới.
 * Mọi hàm đều thuần: không sửa đối số đầu vào.
 */

export interface FormOverrides {
  regular: Record<number, number>;
  special: Record<string, number>;
}

export function createEmptyOverrides(): FormOverrides {
  return { regular: {}, special: {} };
}

/** Số bản hiển thị của một tập thường: missing = 0; owned = count, thiếu count thì 1. */
export function chapterCount(chapter: Chapter): number {
  return chapter.status === 'missing' ? 0 : chapter.count ?? 1;
}

/** Số bản hiển thị của một tập đặc biệt: missing = 0; owned = count, thiếu count thì 1. */
export function specialChapterCount(chapter: SpecialChapter): number {
  return chapter.status === 'missing' ? 0 : chapter.count ?? 1;
}

/**
 * Đặt số bản mới cho một tập thường. Bằng số ban đầu (baseline lúc mở form) thì XÓA override;
 * ngược lại ghi override. Ô mới do tăng total có baseline 0.
 */
export function setRegularOverride(
  overrides: FormOverrides,
  number: number,
  count: number,
  baselineCount: number,
): FormOverrides {
  if (count === baselineCount) {
    if (!(number in overrides.regular)) return overrides;
    const regular = { ...overrides.regular };
    delete regular[number];
    return { ...overrides, regular };
  }
  return { ...overrides, regular: { ...overrides.regular, [number]: count } };
}

/** Như setRegularOverride nhưng cho tập đặc biệt, khóa theo SpecialChapter.id. */
export function setSpecialOverride(
  overrides: FormOverrides,
  id: string,
  count: number,
  baselineCount: number,
): FormOverrides {
  if (count === baselineCount) {
    if (!(id in overrides.special)) return overrides;
    const special = { ...overrides.special };
    delete special[id];
    return { ...overrides, special };
  }
  return { ...overrides, special: { ...overrides.special, [id]: count } };
}

/**
 * Chạm một ô tập thường: số hiện tại >= 1 thành 0; 0 thành 1.
 * Ví dụ 3 bản: chạm thành 0, chạm nữa thành 1 (không quay về 3).
 */
export function toggleRegularOverride(
  overrides: FormOverrides,
  number: number,
  baselineCount: number,
): FormOverrides {
  const current = number in overrides.regular ? overrides.regular[number] : baselineCount;
  const next = current >= 1 ? 0 : 1;
  return setRegularOverride(overrides, number, next, baselineCount);
}

/** Chạm một ô tập đặc biệt, cùng quy tắc 0↔1. */
export function toggleSpecialOverride(
  overrides: FormOverrides,
  id: string,
  baselineCount: number,
): FormOverrides {
  const current = id in overrides.special ? overrides.special[id] : baselineCount;
  const next = current >= 1 ? 0 : 1;
  return setSpecialOverride(overrides, id, next, baselineCount);
}

/** Số ô tối thiểu luôn được dựng khi hiển thị lưới form (tránh total nhỏ che mất ô đã có). */
export const FORM_DISPLAY_MIN_CELLS = 200;

/**
 * Số ô tối đa nên dựng khi hiển thị lưới form: giới hạn = max(200, số tập lớn nhất trong baseline).
 * Chỉ dùng cho giao diện; KHÔNG đổi hành vi buildRegularCells/applyOverrides.
 */
export function getDisplayTotal(baseline: Chapter[], total: number): number {
  const safeTotal = Number.isFinite(total) && total > 0 ? total : 0;
  let maxBaseline = 0;
  for (const c of baseline) {
    if (Number.isFinite(c.number) && c.number > maxBaseline) maxBaseline = c.number;
  }
  return Math.min(safeTotal, Math.max(FORM_DISPLAY_MIN_CELLS, maxBaseline));
}

/** Một ô của lưới tập thường. */
export interface RegularCell {
  number: number;
  /** Số bản hiển thị. */
  count: number;
  /** Khác số ban đầu => viền vàng. */
  changed: boolean;
  /** number > total nhưng vẫn còn trong baseline. */
  cut: boolean;
}

/**
 * Dựng danh sách ô tập thường từ (baseline, total, overrides).
 * Ô 1..total: hiển thị override nếu có, ngược lại baseline (ô mới mặc định 0).
 * Ô cut (number > total có trong baseline): hiển thị theo baseline, changed=false.
 */
export function buildRegularCells(
  baseline: Chapter[],
  total: number,
  overrides: FormOverrides,
): RegularCell[] {
  const safeTotal = Number.isFinite(total) && total > 0 ? total : 0;
  const byNumber = new Map<number, Chapter>();
  for (const c of baseline) byNumber.set(c.number, c);

  const cells: RegularCell[] = [];
  for (let number = 1; number <= safeTotal; number++) {
    const base = byNumber.get(number);
    const baseCount = base ? chapterCount(base) : 0;
    const override = number in overrides.regular ? overrides.regular[number] : undefined;
    const count = override !== undefined ? override : baseCount;
    const changed = override !== undefined && override !== baseCount;
    cells.push({ number, count, changed, cut: false });
  }

  const cutCells = baseline
    .filter((c) => c.number > safeTotal)
    .sort((a, b) => a.number - b.number)
    .map((c) => ({ number: c.number, count: chapterCount(c), changed: false, cut: true }));

  return cells.concat(cutCells);
}

/** Một ô của lưới tập đặc biệt. */
export interface SpecialCell {
  id: string;
  count: number;
  changed: boolean;
}

/** Dựng danh sách ô tập đặc biệt (không có cut). */
export function buildSpecialCells(baseline: SpecialChapter[], overrides: FormOverrides): SpecialCell[] {
  return baseline.map((sp) => {
    const baseCount = specialChapterCount(sp);
    const override = sp.id in overrides.special ? overrides.special[sp.id] : undefined;
    const count = override !== undefined ? override : baseCount;
    const changed = override !== undefined && override !== baseCount;
    return { id: sp.id, count, changed };
  });
}

/** Kết quả áp overrides: chapters (thường) và specialChapters (nếu bộ có). */
export interface AppliedChapters {
  chapters: Chapter[];
  specialChapters?: SpecialChapter[];
}

function applyRegularOverride(base: Chapter | undefined, number: number, count: number): Chapter {
  const template: Chapter = base ?? { number, status: 'missing', tags: [] };
  if (count <= 0) return { ...template, status: 'missing', count: undefined };
  return { ...template, status: 'owned', count };
}

function applySpecialOverride(base: SpecialChapter, count: number): SpecialChapter {
  if (count <= 0) return { ...base, status: 'missing', count: undefined };
  return { ...base, status: 'owned', count };
}

/**
 * Áp overrides lên một MangaSeries + total, trả chapters và specialChapters để doSave dùng.
 * - Tập không có override giữ NGUYÊN tham chiếu object.
 * - Override của tập đã bị cắt (number > total) hoặc không còn tồn tại thì bỏ qua,
 *   nhưng KHÔNG xóa khỏi overrides (tăng total lại trước khi Lưu thì vẫn còn).
 * - Không thêm trường specialChapters nếu bộ vốn không có.
 */
export function applyOverrides(
  series: MangaSeries,
  total: number,
  overrides: FormOverrides,
): AppliedChapters {
  const safeTotal = Number.isFinite(total) && total > 0 ? total : 0;
  const byNumber = new Map<number, Chapter>();
  for (const c of series.chapters) byNumber.set(c.number, c);

  const chapters: Chapter[] = [];
  for (let number = 1; number <= safeTotal; number++) {
    const base = byNumber.get(number);
    const override = number in overrides.regular ? overrides.regular[number] : undefined;
    if (override !== undefined) {
      chapters.push(applyRegularOverride(base, number, override));
    } else if (base) {
      chapters.push(base);
    } else {
      chapters.push({ number, status: 'missing', tags: [] });
    }
  }

  const specials = series.specialChapters;
  if (specials === undefined) return { chapters };
  const specialChapters = specials.map((sp) => {
    const override = sp.id in overrides.special ? overrides.special[sp.id] : undefined;
    return override !== undefined ? applySpecialOverride(sp, override) : sp;
  });
  return { chapters, specialChapters };
}

/** Đếm số ô đã thay đổi (thường và đặc biệt riêng). Không tính ô cut và ô mới chưa chạm. */
export function countChangedCells(
  baseline: Chapter[],
  specials: SpecialChapter[] | undefined,
  total: number,
  overrides: FormOverrides,
): { regular: number; special: number } {
  const regular = buildRegularCells(baseline, total, overrides).filter((c) => c.changed).length;
  const special = buildSpecialCells(specials ?? [], overrides).filter((c) => c.changed).length;
  return { regular, special };
}
