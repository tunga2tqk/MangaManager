import type { Chapter, MangaSeries, SpecialChapter } from '@/types';
import { generateId } from '@/utils/groupOps';

/**
 * Nhật ký thao tác chờ (op log) — logic thuần, không import React/RN/expo,
 * chạy được bằng tsx. Mọi hàm đều thuần: không sửa đối số đầu vào.
 */

// ---------- Kiểu dữ liệu ----------

/** Một thay đổi của một bộ truyện giữa hai danh sách before/after. */
export interface SeriesChange {
  id: string;
  /** Trạng thái trước; null = mới tạo. */
  before: MangaSeries | null;
  /** Trạng thái sau; null = bị xóa. */
  after: MangaSeries | null;
  /** Vị trí của bộ trong danh sách "before"; null = mới tạo. */
  indexBefore: number | null;
}

/** Chế độ ghi vào lịch sử chính của một thao tác chờ. */
export type HistoryMode = 'now' | 'deferred' | 'none';

/** Một thao tác đang chờ (chưa áp dụng / chưa chốt vào lịch sử). */
export interface PendingOp {
  id: string;
  label: string;
  detail?: string;
  at: number;
  historyMode: HistoryMode;
  changes: SeriesChange[];
}

/** Tóm tắt số lượng thêm/xóa/sửa. */
export interface ChangeSummary {
  added: number;
  removed: number;
  modified: number;
}

/** Trạng thái nhật ký thao tác chờ. */
export interface JournalState {
  ops: PendingOp[];
  truncated: boolean;
}

// ---------- Tiện ích nội bộ ----------

function equalSeries(a: MangaSeries, b: MangaSeries): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function clampIndex(index: number, length: number): number {
  if (index < 0) return 0;
  if (index > length) return length;
  return index;
}

// ---------- Hàm chính ----------

/** So sánh hai danh sách, trả về các thay đổi theo thứ tự xác định. */
export function diffSeriesLists(before: MangaSeries[], after: MangaSeries[]): SeriesChange[] {
  if (before === after) return [];
  if (JSON.stringify(before) === JSON.stringify(after)) return [];

  const afterMap = new Map(after.map((s) => [s.id, s]));
  const beforeIds = new Set(before.map((s) => s.id));

  const changes: SeriesChange[] = [];

  // Duyệt theo thứ tự "before": xóa và sửa (kèm indexBefore).
  for (let i = 0; i < before.length; i++) {
    const s = before[i];
    const a = afterMap.get(s.id);
    if (a === undefined) {
      changes.push({ id: s.id, before: s, after: null, indexBefore: i });
    } else if (!equalSeries(s, a)) {
      changes.push({ id: s.id, before: s, after: a, indexBefore: i });
    }
  }

  // Duyệt theo thứ tự "after": tạo mới (indexBefore = null).
  for (const a of after) {
    if (!beforeIds.has(a.id)) {
      changes.push({ id: a.id, before: null, after: a, indexBefore: null });
    }
  }

  return changes;
}

/** Áp ngược các thay đổi lên danh sách hiện tại để khôi phục trạng thái "before". */
export function applyInverseChanges(changes: SeriesChange[], current: MangaSeries[]): MangaSeries[] {
  const removeIds = new Set<string>();
  const restore = new Map<string, MangaSeries>();
  const reinsert: SeriesChange[] = [];

  for (const c of changes) {
    if (c.before === null && c.after !== null) {
      // Mới tạo => loại bỏ.
      removeIds.add(c.id);
    } else if (c.before !== null && c.after !== null) {
      // Sửa => khôi phục bằng before.
      restore.set(c.id, c.before);
    } else if (c.before !== null && c.after === null) {
      // Xóa => chèn lại.
      reinsert.push(c);
    }
  }

  // 1. Loại bỏ các bộ mới tạo.
  let working = current.filter((s) => !removeIds.has(s.id));

  // 2. Khôi phục các bộ bị sửa.
  working = working.map((s) => {
    const before = restore.get(s.id);
    return before !== undefined ? before : s;
  });

  // 3. Chèn lại các bộ bị xóa theo indexBefore tăng dần.
  const sorted = reinsert.slice().sort((a, b) => (a.indexBefore ?? 0) - (b.indexBefore ?? 0));
  for (const c of sorted) {
    const s = c.before!;
    if (working.some((x) => x.id === s.id)) continue;
    const index = clampIndex(c.indexBefore ?? 0, working.length);
    working = [...working.slice(0, index), s, ...working.slice(index)];
  }

  return working;
}

/** Tóm tắt một danh sách thay đổi. */
export function summarizeChanges(changes: SeriesChange[]): ChangeSummary {
  let added = 0;
  let removed = 0;
  let modified = 0;
  for (const c of changes) {
    if (c.before === null) added += 1;
    else if (c.after === null) removed += 1;
    else modified += 1;
  }
  return { added, removed, modified };
}

/** Gộp tác dụng ròng của nhiều thao tác theo id. */
export function netChanges(ops: PendingOp[]): SeriesChange[] {
  interface Acc {
    firstBefore: MangaSeries | null;
    lastAfter: MangaSeries | null;
    indexBefore: number | null;
  }
  const byId = new Map<string, Acc>();

  for (const op of ops) {
    for (const c of op.changes) {
      const acc = byId.get(c.id);
      if (!acc) {
        byId.set(c.id, { firstBefore: c.before, lastAfter: c.after, indexBefore: c.indexBefore });
      } else {
        acc.lastAfter = c.after;
      }
    }
  }

  const result: SeriesChange[] = [];
  for (const [id, acc] of byId) {
    // Tạo rồi xóa: ròng không còn gì.
    if (acc.firstBefore === null && acc.lastAfter === null) continue;
    // Sửa rồi sửa lại như cũ (hoặc xóa rồi tạo lại giống hệt): ròng bằng nhau.
    if (acc.firstBefore !== null && acc.lastAfter !== null && equalSeries(acc.firstBefore, acc.lastAfter)) {
      continue;
    }
    result.push({ id, before: acc.firstBefore, after: acc.lastAfter, indexBefore: acc.indexBefore });
  }
  return result;
}

/** Tóm tắt tác dụng ròng của nhiều thao tác. */
export function summarizePendingOps(ops: PendingOp[]): ChangeSummary {
  return summarizeChanges(netChanges(ops));
}

/** Giải quyết chế độ ghi lịch sử cuối cùng của một thao tác. */
export function resolveHistoryMode(requested: HistoryMode, ops: PendingOp[]): HistoryMode {
  if (requested === 'now' && ops.some((op) => op.historyMode === 'deferred')) {
    return 'deferred';
  }
  return requested;
}

/** Tác dụng ròng chỉ của các thao tác thuộc một chế độ lịch sử. */
export function netChangesOfMode(ops: PendingOp[], mode: HistoryMode): SeriesChange[] {
  return netChanges(ops.filter((op) => op.historyMode === mode));
}

/** Các số tập thường bị đổi giữa before/after của một change. */
export function changedChapterNumbers(change: SeriesChange): Set<number> {
  const beforeMap = new Map<number, Chapter>();
  for (const ch of change.before?.chapters ?? []) beforeMap.set(ch.number, ch);
  const afterMap = new Map<number, Chapter>();
  for (const ch of change.after?.chapters ?? []) afterMap.set(ch.number, ch);

  const numbers = new Set<number>();
  const all = new Set<number>([...beforeMap.keys(), ...afterMap.keys()]);
  for (const n of all) {
    const b = beforeMap.get(n);
    const a = afterMap.get(n);
    if (b === undefined || a === undefined || JSON.stringify(b) !== JSON.stringify(a)) {
      numbers.add(n);
    }
  }
  return numbers;
}

/** Các id tập đặc biệt bị đổi giữa before/after của một change. */
export function changedSpecialChapterIds(change: SeriesChange): Set<string> {
  const beforeMap = new Map<string, SpecialChapter>();
  for (const ch of change.before?.specialChapters ?? []) beforeMap.set(ch.id, ch);
  const afterMap = new Map<string, SpecialChapter>();
  for (const ch of change.after?.specialChapters ?? []) afterMap.set(ch.id, ch);

  const ids = new Set<string>();
  const all = new Set<string>([...beforeMap.keys(), ...afterMap.keys()]);
  for (const id of all) {
    const b = beforeMap.get(id);
    const a = afterMap.get(id);
    if (b === undefined || a === undefined || JSON.stringify(b) !== JSON.stringify(a)) {
      ids.add(id);
    }
  }
  return ids;
}

/** Các tập bị chạm của một bộ trong một thay đổi. */
export interface TouchedChapters {
  numbers: Set<number>;
  specialIds: Set<string>;
}

/** Tổng hợp những gì các thao tác chờ (deferred) đã chạm tới. */
export interface TouchedByDeferred {
  seriesIds: Set<string>;
  chapters: Map<string, TouchedChapters>;
}

/** Hợp (không phải tác dụng ròng) các thay đổi của mọi op deferred. */
export function touchedByDeferred(ops: PendingOp[]): TouchedByDeferred {
  const seriesIds = new Set<string>();
  const chapters = new Map<string, TouchedChapters>();
  for (const op of ops) {
    if (op.historyMode !== 'deferred') continue;
    for (const change of op.changes) {
      seriesIds.add(change.id);
      let entry = chapters.get(change.id);
      if (!entry) {
        entry = { numbers: new Set<number>(), specialIds: new Set<string>() };
        chapters.set(change.id, entry);
      }
      for (const n of changedChapterNumbers(change)) entry.numbers.add(n);
      for (const id of changedSpecialChapterIds(change)) entry.specialIds.add(id);
    }
  }
  return { seriesIds, chapters };
}

/** Tạo một thao tác chờ với các giá trị mặc định. */
export function createPendingOp(
  label: string,
  changes: SeriesChange[],
  opts?: { detail?: string; historyMode?: HistoryMode; now?: number; id?: string },
): PendingOp {
  return {
    id: opts?.id ?? generateId('op'),
    label,
    detail: opts?.detail,
    at: opts?.now ?? Date.now(),
    historyMode: opts?.historyMode ?? 'now',
    changes,
  };
}

// ---------- Định dạng danh sách thay đổi ----------

/** Lấy tên hiển thị của một bộ; rỗng/undefined thì dùng "(không tên)". */
function displaySeriesName(series: MangaSeries | null): string {
  const name = series?.name;
  return name ? name : '(không tên)';
}

/** Định dạng một thay đổi thành một dòng văn bản. */
export function formatOneChange(change: SeriesChange): string {
  if (change.before === null) {
    return '+ ' + displaySeriesName(change.after);
  }
  if (change.after === null) {
    return '− ' + displaySeriesName(change.before);
  }
  const beforeName = displaySeriesName(change.before);
  const afterName = displaySeriesName(change.after);
  if (beforeName === afterName) {
    return '~ ' + beforeName;
  }
  return `~ ${beforeName} → ${afterName}`;
}

/** Định dạng danh sách thay đổi thành các dòng, giới hạn maxLines. */
export function formatChangeList(changes: SeriesChange[], maxLines = 10): string[] {
  if (changes.length === 0) return [];
  if (maxLines <= 1) {
    return [`… và ${changes.length} thay đổi khác`];
  }
  if (changes.length <= maxLines) {
    return changes.map(formatOneChange);
  }
  const shown = maxLines - 1;
  const lines = changes.slice(0, shown).map(formatOneChange);
  const rest = changes.length - shown;
  lines.push(`… và ${rest} thay đổi khác`);
  return lines;
}

// ---------- Reducer nhật ký ----------

export const INITIAL_JOURNAL: JournalState = { ops: [], truncated: false };

/** Đẩy một op vào nhật ký; vượt cap thì bỏ op cũ nhất và đánh dấu truncated. */
export function journalPush(state: JournalState, op: PendingOp, cap = 200): JournalState {
  const ops = [...state.ops, op];
  let truncated = state.truncated;
  if (ops.length > cap) {
    ops.splice(0, ops.length - cap);
    truncated = true;
  }
  return { ops, truncated };
}

/** Lấy op mới nhất ra khỏi nhật ký (LIFO); rỗng thì undoneOp = null. */
export function journalUndo(state: JournalState): { state: JournalState; undoneOp: PendingOp | null } {
  if (state.ops.length === 0) {
    return { state, undoneOp: null };
  }
  const undoneOp = state.ops[state.ops.length - 1];
  const ops = state.ops.slice(0, -1);
  return { state: { ops, truncated: state.truncated }, undoneOp };
}

/** Xóa trắng nhật ký. */
export function journalClear(_state: JournalState): JournalState {
  return { ops: [], truncated: false };
}
