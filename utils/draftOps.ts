import type { Chapter, ChapterStatus, GroupTag, MangaSeries, SpecialChapter } from '@/types';
import { DEFAULT_GROUP_TAG, getGroupTag, parseGroupTag } from '@/utils/groupTagOps';
import {
  applyInverseChanges,
  changedChapterNumbers,
  changedSpecialChapterIds,
  diffSeriesLists,
  netChanges,
  type PendingOp,
  type SeriesChange,
  type TouchedByDeferred,
  type TouchedChapters,
} from '@/utils/opLog';

/**
 * Logic THUẦN cho chế độ nháp + chia nhóm nháp.
 * Không import React/RN/expo, chạy được bằng tsx. Mọi hàm đều thuần: không sửa đối số đầu vào.
 *
 * Mô hình (A): seriesList ĐÃ chứa thay đổi nháp (record() áp dụng ngay). "Nháp" = các
 * PendingOp có historyMode === 'deferred' chưa được chốt. Op 'now'/'none' KHÔNG thuộc nháp.
 * Ảnh (historyMode 'none') không bao giờ là mục nháp.
 *
 * Khóa tập thật: tập thường dùng `number`, tập đặc biệt dùng `id` (string). "Bản trùng"
 * của một tập chỉ là trường `count` (> 1) chứ KHÔNG phải khóa riêng.
 *
 * Trường "dính" của bộ (historyMode 'none', không bao giờ là mục nháp): coverImageUri,
 * galleryImageUris, groupTag (chỉ ở MangaSeries). Khi revert phải GIỮ giá trị hiện tại
 * của các trường này (giống ảnh).
 * Thông tin cấp bộ (không phải trường dính, không phải danh sách tập): name, tags,
 * totalChapters, parentId, isGroup.
 */

export const MAX_DRAFT_GROUPS = 5;
/** Key đại diện cho phần "chưa xếp nhóm" trong kết quả countDraftByGroup. */
export const DRAFT_UNASSIGNED_GROUP_ID = '';

export interface DraftGroup {
  id: string;
}

export interface DraftGroupsState {
  mode: 'none' | 'groups'; // none = không chia nhóm
  groups: DraftGroup[]; // id cố định g1..g5 ≙ nhãn 1..5 (I..V), sắp theo nhãn tăng dần; KHÔNG lưu seriesIds ở đây
  seriesToGroup: Record<string, string>; // NGUỒN CHÂN LÝ DUY NHẤT: seriesId -> groupId
}

export type DraftItem =
  | { kind: 'series-created'; seriesId: string }
  | { kind: 'series-deleted'; seriesId: string }
  | { kind: 'series-info'; seriesId: string }
  | { kind: 'chapter'; seriesId: string; key: number }
  | { kind: 'special-chapter'; seriesId: string; key: string };

export interface GroupViolation {
  component: string[];
  groups: string[];
}

export const EMPTY_DRAFT_GROUPS: DraftGroupsState = {
  mode: 'none',
  groups: [],
  seriesToGroup: {},
};

/**
 * Trạng thái "không chia nhóm" (mode 'none') để thoát chế độ chia mà không đụng
 * mục nháp (op deferred) hay nhãn thật. Luôn trả về hằng EMPTY_DRAFT_GROUPS.
 */
export function clearDraftGroupsState(): DraftGroupsState {
  return EMPTY_DRAFT_GROUPS;
}

// ---------- Tiện ích nội bộ ----------

const ROMAN = ['I', 'II', 'III', 'IV', 'V'];

function draftOps(ops: PendingOp[]): PendingOp[] {
  return ops.filter((op) => op.historyMode === 'deferred');
}

/** Giữ trường "dính" (ảnh + nhãn nhóm) của source lên bản sao của s (không mutate). */
function withImages(s: MangaSeries, src: MangaSeries): MangaSeries {
  const next: MangaSeries = { ...s };
  if (src.coverImageUri !== undefined) next.coverImageUri = src.coverImageUri;
  else delete next.coverImageUri;
  if (src.galleryImageUris !== undefined) next.galleryImageUris = src.galleryImageUris;
  else delete next.galleryImageUris;
  if (parseGroupTag(src.groupTag) !== undefined) next.groupTag = src.groupTag;
  else delete next.groupTag;
  return next;
}

/** Giữ ảnh + nhãn nhóm hiện tại của source cho mọi bộ trong target. */
function preserveImages(target: MangaSeries[], source: MangaSeries[]): MangaSeries[] {
  const byId = new Map(source.map((s) => [s.id, s] as const));
  return target.map((s) => {
    const src = byId.get(s.id);
    return src ? withImages(s, src) : s;
  });
}

/** Thông tin cấp bộ có đổi ròng giữa before/after không. */
function infoChanged(before: MangaSeries, after: MangaSeries): boolean {
  return (
    before.name !== after.name ||
    before.totalChapters !== after.totalChapters ||
    JSON.stringify(before.tags ?? null) !== JSON.stringify(after.tags ?? null) ||
    (before.parentId ?? null) !== (after.parentId ?? null) ||
    (before.isGroup === true) !== (after.isGroup === true)
  );
}

type RevertSpec =
  | { kind: 'series'; seriesId: string }
  | { kind: 'info'; seriesId: string }
  | { kind: 'chapter'; seriesId: string; key: number }
  | { kind: 'special'; seriesId: string; key: string };

/** Đưa riêng một tập thường về trước nháp (thêm mới => xóa; sửa => thay; bị xóa => chèn lại đúng chỗ). */
function revertChapterList(current: Chapter[], before: Chapter[], key: number): Chapter[] {
  const beforeCh = before.find((x) => x.number === key);
  const curIdx = current.findIndex((x) => x.number === key);
  if (beforeCh === undefined) {
    return current.filter((x) => x.number !== key);
  }
  if (curIdx >= 0) {
    return current.map((x) => (x.number === key ? beforeCh : x));
  }
  const beforeIdx = before.findIndex((x) => x.number === key);
  let pos = 0;
  for (let i = 0; i < beforeIdx; i++) {
    if (current.some((x) => x.number === before[i].number)) pos++;
  }
  return [...current.slice(0, pos), beforeCh, ...current.slice(pos)];
}

/** Đưa riêng một tập đặc biệt về trước nháp. */
function revertSpecialList(current: SpecialChapter[], before: SpecialChapter[], key: string): SpecialChapter[] {
  const beforeCh = before.find((x) => x.id === key);
  const curIdx = current.findIndex((x) => x.id === key);
  if (beforeCh === undefined) {
    return current.filter((x) => x.id !== key);
  }
  if (curIdx >= 0) {
    return current.map((x) => (x.id === key ? beforeCh : x));
  }
  const beforeIdx = before.findIndex((x) => x.id === key);
  let pos = 0;
  for (let i = 0; i < beforeIdx; i++) {
    if (current.some((x) => x.id === before[i].id)) pos++;
  }
  return [...current.slice(0, pos), beforeCh, ...current.slice(pos)];
}

// ---------- 1. Đếm mục nháp ----------

export function getDraftOps(ops: PendingOp[]): PendingOp[] {
  return ops.filter((op) => op.historyMode === 'deferred');
}

/**
 * Loại các op deferred có hiệu ứng ròng bằng 0 so với bản gốc (ví dụ chỉnh +1 rồi −1,
 * đổi rồi hoàn lại, tạo rồi xóa, xóa rồi thêm lại giống hệt). Mô hình A: dữ liệu thật
 * đã đổi ngay nên khi ròng = 0 thì bỏ các op này là an toàn và KHÔNG ghi mục lịch sử.
 * Giữ nguyên op 'now'/'none' (không thuộc nháp); nháp còn lại được gộp mỗi bộ thành
 * một op (before = trước nháp, after = hiện tại, giữ at/label sớm nhất). Idempotent,
 * không mutate input.
 */
export function normalizeDeferredOps(ops: PendingOp[]): PendingOp[] {
  const deferred = draftOps(ops);
  const nonDeferred = ops.filter((op) => op.historyMode !== 'deferred');
  if (deferred.length === 0) return ops;

  const earliestAt = new Map<string, number>();
  const earliestLabel = new Map<string, string>();
  for (const op of deferred) {
    for (const c of op.changes) {
      const prev = earliestAt.get(c.id);
      if (prev === undefined || op.at < prev) {
        earliestAt.set(c.id, op.at);
        earliestLabel.set(c.id, op.label);
      }
    }
  }

  const rebuilt = netChanges(deferred).map((c) => ({
    id: 'draft-' + c.id,
    label: earliestLabel.get(c.id) ?? 'Nháp',
    at: earliestAt.get(c.id) ?? 0,
    historyMode: 'deferred' as const,
    changes: [c],
  }));

  return [...nonDeferred, ...rebuilt];
}

/**
 * Tập hợp những bộ/tập đang THẬT SỰ có mục nháp, suy trực tiếp từ listDraftItems
 * (cùng nguồn với "Nháp (n)" và trang nháp). Dùng để vẽ viền vàng thay cho việc
 * hợp thô các op deferred (touchedByDeferred), tránh viền vàng ma khi thay đổi
 * triệt tiêu nhau (net-zero).
 */
export function touchedDraftItems(list: MangaSeries[], ops: PendingOp[]): TouchedByDeferred {
  const items = listDraftItems(list, ops);
  const seriesIds = new Set<string>();
  const chapters = new Map<string, TouchedChapters>();
  for (const item of items) {
    seriesIds.add(item.seriesId);
    let entry = chapters.get(item.seriesId);
    if (!entry) {
      entry = { numbers: new Set<number>(), specialIds: new Set<string>() };
      chapters.set(item.seriesId, entry);
    }
    if (item.kind === 'chapter') entry.numbers.add(item.key);
    else if (item.kind === 'special-chapter') entry.specialIds.add(item.key);
  }
  return { seriesIds, chapters };
}

export function listDraftItems(list: MangaSeries[], ops: PendingOp[]): DraftItem[] {
  const net = netChanges(draftOps(ops));
  const byId = new Map(net.map((c) => [c.id, c] as const));

  // Thứ tự: theo thứ tự bộ trong list hiện tại, rồi bộ đã bị xóa theo indexBefore.
  const orderedIds: string[] = [];
  const seen = new Set<string>();
  for (const s of list) {
    if (byId.has(s.id) && !seen.has(s.id)) {
      seen.add(s.id);
      orderedIds.push(s.id);
    }
  }
  const deleted = net
    .filter((c) => c.after === null && !seen.has(c.id))
    .sort((a, b) => (a.indexBefore ?? 0) - (b.indexBefore ?? 0));
  for (const c of deleted) {
    seen.add(c.id);
    orderedIds.push(c.id);
  }

  const items: DraftItem[] = [];
  for (const id of orderedIds) {
    const c = byId.get(id)!;
    if (c.before === null) {
      items.push({ kind: 'series-created', seriesId: id });
      continue;
    }
    if (c.after === null) {
      items.push({ kind: 'series-deleted', seriesId: id });
      continue;
    }
    if (infoChanged(c.before, c.after)) {
      items.push({ kind: 'series-info', seriesId: id });
    }
    const numbers = Array.from(changedChapterNumbers(c)).sort((a, b) => a - b);
    for (const n of numbers) items.push({ kind: 'chapter', seriesId: id, key: n });
    const specialIds = Array.from(changedSpecialChapterIds(c)).sort();
    for (const sid of specialIds) items.push({ kind: 'special-chapter', seriesId: id, key: sid });
  }
  return items;
}

export function countDraft(list: MangaSeries[], ops: PendingOp[]): number {
  return listDraftItems(list, ops).length;
}

export function countDraftByGroup(
  list: MangaSeries[],
  ops: PendingOp[],
  g: DraftGroupsState,
): Record<string, number> {
  const items = listDraftItems(list, ops);
  const counts: Record<string, number> = {};
  for (const item of items) {
    const gid = g.seriesToGroup[item.seriesId] ?? DRAFT_UNASSIGNED_GROUP_ID;
    counts[gid] = (counts[gid] ?? 0) + 1;
  }
  return counts;
}

/** Danh sách id bộ (không trùng) đang có mục nháp trong một nhóm, theo listDraftItems. */
export function listDraftGroupSeriesIds(
  list: MangaSeries[],
  ops: PendingOp[],
  g: DraftGroupsState,
  groupId: string,
): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const item of listDraftItems(list, ops)) {
    if (g.seriesToGroup[item.seriesId] === groupId && !seen.has(item.seriesId)) {
      seen.add(item.seriesId);
      ids.push(item.seriesId);
    }
  }
  return ids;
}

// ---------- 1b. Mô tả mục nháp & nhóm theo bộ ----------

const STATUS_LABEL: Record<ChapterStatus, string> = {
  missing: 'Chưa có',
  owned: 'Đã có',
};

/** Mô tả ngắn (tiếng Việt) cho một mục nháp, dùng ở trang xem nháp. */
export interface DraftItemDescription {
  title: string;
  detail?: string;
}

function findSeriesById(list: MangaSeries[], id: string): MangaSeries | undefined {
  return list.find((s) => s.id === id);
}

/** Tên (tiếng Việt) các trường thông tin cấp bộ có thay đổi giữa before/after. */
function changedInfoFieldLabels(before: MangaSeries | undefined, after: MangaSeries | undefined): string[] {
  if (!before || !after) return [];
  const fields: string[] = [];
  if (before.name !== after.name) fields.push('tên');
  if (before.totalChapters !== after.totalChapters) fields.push('số tập');
  if (JSON.stringify(before.tags ?? null) !== JSON.stringify(after.tags ?? null)) fields.push('thẻ');
  if ((before.parentId ?? null) !== (after.parentId ?? null)) fields.push('bộ cha');
  if ((before.isGroup === true) !== (after.isGroup === true)) fields.push('loại bộ');
  return fields;
}

/** Số bản hiển thị của một tập (mặc định 1 cho tập đã có). */
function chapterCount(ch: Chapter | SpecialChapter): number {
  return ch.count ?? 1;
}

/**
 * Mô tả ngắn cho một mục nháp theo dạng "trước → sau".
 * KHÔNG ném lỗi khi dữ liệu thiếu; trả mô tả an toàn.
 */
export function describeDraftItem(
  baseList: MangaSeries[],
  list: MangaSeries[],
  item: DraftItem,
): DraftItemDescription {
  switch (item.kind) {
    case 'series-created':
      return { title: 'Tạo bộ mới' };
    case 'series-deleted':
      return { title: 'Đã xóa bộ' };
    case 'series-info': {
      const before = findSeriesById(baseList, item.seriesId);
      const after = findSeriesById(list, item.seriesId);
      const fields = changedInfoFieldLabels(before, after);
      return { title: 'Sửa thông tin', detail: fields.length > 0 ? fields.join(', ') : 'thông tin' };
    }
    case 'chapter': {
      const before = findSeriesById(baseList, item.seriesId);
      const after = findSeriesById(list, item.seriesId);
      const beforeCh = before?.chapters.find((c) => c.number === item.key);
      const afterCh = after?.chapters.find((c) => c.number === item.key);
      const title = `Tập ${item.key}`;
      if (!beforeCh && afterCh) return { title, detail: 'Thêm mới' };
      if (beforeCh && !afterCh) return { title, detail: 'Đã xóa' };
      if (beforeCh && afterCh) {
        if (beforeCh.status !== afterCh.status) {
          return { title, detail: `${STATUS_LABEL[beforeCh.status]} → ${STATUS_LABEL[afterCh.status]}` };
        }
        if (chapterCount(beforeCh) !== chapterCount(afterCh)) {
          return { title, detail: `Số bản ${chapterCount(beforeCh)} → ${chapterCount(afterCh)}` };
        }
        return { title, detail: 'Thay đổi' };
      }
      return { title };
    }
    case 'special-chapter': {
      const before = findSeriesById(baseList, item.seriesId);
      const after = findSeriesById(list, item.seriesId);
      const beforeCh = before?.specialChapters?.find((c) => c.id === item.key);
      const afterCh = after?.specialChapters?.find((c) => c.id === item.key);
      const title = afterCh?.name ?? beforeCh?.name ?? 'Tập đặc biệt';
      if (!beforeCh && afterCh) return { title, detail: 'Thêm mới' };
      if (beforeCh && !afterCh) return { title, detail: 'Đã xóa' };
      if (beforeCh && afterCh) {
        if (beforeCh.status !== afterCh.status) {
          return { title, detail: `${STATUS_LABEL[beforeCh.status]} → ${STATUS_LABEL[afterCh.status]}` };
        }
        if (chapterCount(beforeCh) !== chapterCount(afterCh)) {
          return { title, detail: `Số bản ${chapterCount(beforeCh)} → ${chapterCount(afterCh)}` };
        }
        return { title, detail: 'Thay đổi' };
      }
      return { title };
    }
    default:
      return { title: 'Thay đổi' };
  }
}

/** Nhóm mục nháp theo bộ để vẽ trang xem nháp. */
export interface DraftSeriesGroup {
  seriesId: string;
  name: string;
  kind: 'created' | 'deleted' | 'modified';
  items: DraftItem[];
}

/**
 * Gom các mục nháp theo bộ, giữ thứ tự hiển thị: theo thứ tự bộ trong list hiện tại,
 * rồi bộ đã bị xóa theo vị trí cũ. Tên bộ đã xóa lấy từ danh sách "trước nháp".
 */
export function groupDraftItemsBySeries(
  baseList: MangaSeries[],
  list: MangaSeries[],
  items: DraftItem[],
): DraftSeriesGroup[] {
  const groups: DraftSeriesGroup[] = [];
  const byId = new Map<string, DraftSeriesGroup>();
  for (const item of items) {
    let group = byId.get(item.seriesId);
    if (!group) {
      let kind: DraftSeriesGroup['kind'] = 'modified';
      if (item.kind === 'series-created') kind = 'created';
      else if (item.kind === 'series-deleted') kind = 'deleted';
      const current = findSeriesById(list, item.seriesId);
      const base = findSeriesById(baseList, item.seriesId);
      const name =
        kind === 'deleted'
          ? base?.name ?? '(không tên)'
          : current?.name ?? base?.name ?? '(không tên)';
      group = { seriesId: item.seriesId, name, kind, items: [] };
      byId.set(item.seriesId, group);
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
}

// ---------- 2. Nhóm ----------

/** id nhóm cố định ≙ nhãn: 'g' + tag (tag 1..5 → g1..g5). */
export function groupIdForTag(tag: number): string {
  return 'g' + tag;
}

/** Khớp CHÍNH XÁC /^g[1-5]$/ thì trả nhãn (1..5), ngược lại null. */
export function groupTagOfId(id: string): GroupTag | null {
  const m = /^g([1-5])$/.exec(id);
  if (!m) return null;
  return Number(m[1]) as GroupTag;
}

/** Sắp nhóm theo nhãn tăng dần (id không hợp lệ coi như 0, đứng trước). */
function sortGroupsByTag(groups: DraftGroup[]): DraftGroup[] {
  return groups.slice().sort((a, b) => (groupTagOfId(a.id) ?? 0) - (groupTagOfId(b.id) ?? 0));
}

/**
 * Nhãn La Mã suy từ id (g1→I … g5→V), KHÔNG suy từ vị trí.
 * Chỉ trả nhãn khi groupId hợp lệ (groupTagOfId) VÀ có trong g.groups; ngược lại null.
 */
export function getGroupLabel(g: DraftGroupsState, groupId: string): string | null {
  const tag = groupTagOfId(groupId);
  if (tag === null) return null;
  if (!g.groups.some((x) => x.id === groupId)) return null;
  return ROMAN[tag - 1];
}

/** Sinh id nhóm mới: id nhỏ nhất trong g1..g5 chưa có; đã đủ 5 thì trả 'g6' (không dùng thật). */
export function nextGroupId(g: DraftGroupsState): string {
  const existing = new Set(g.groups.map((x) => x.id));
  for (let n = 1; n <= MAX_DRAFT_GROUPS; n += 1) {
    if (!existing.has('g' + n)) return 'g' + n;
  }
  return 'g6';
}

export function addGroup(g: DraftGroupsState, newId: string): DraftGroupsState {
  if (g.mode === 'none') {
    // Thêm nhóm đầu tiên từ 'none': tạo 2 nhóm (newId + nhóm hợp lệ nhỏ nhất khác newId),
    // dồn mọi seriesToGroup hiện có vào newId. newId không hợp lệ thì dùng 'g1'.
    const primaryId = groupTagOfId(newId) !== null ? newId : 'g1';
    const primaryTag = groupTagOfId(primaryId) as GroupTag;
    const secondTag: GroupTag = primaryTag === 1 ? 2 : 1;
    const seriesToGroup: Record<string, string> = {};
    for (const key of Object.keys(g.seriesToGroup)) seriesToGroup[key] = primaryId;
    return {
      mode: 'groups',
      groups: sortGroupsByTag([{ id: primaryId }, { id: groupIdForTag(secondTag) }]),
      seriesToGroup,
    };
  }
  // mode 'groups': id không hợp lệ / đã tồn tại / đã đủ 5 nhóm thì giữ nguyên.
  const tag = groupTagOfId(newId);
  if (tag === null) return g;
  if (g.groups.some((x) => x.id === newId)) return g;
  if (g.groups.length >= MAX_DRAFT_GROUPS) return g;
  return {
    ...g,
    groups: sortGroupsByTag([...g.groups, { id: newId }]),
    seriesToGroup: { ...g.seriesToGroup },
  };
}

export function removeGroupState(g: DraftGroupsState, groupId: string): DraftGroupsState {
  if (!g.groups.some((x) => x.id === groupId)) return g;
  const groups = g.groups.filter((x) => x.id !== groupId);
  const seriesToGroup: Record<string, string> = {};
  for (const [sid, gid] of Object.entries(g.seriesToGroup)) {
    if (gid !== groupId) seriesToGroup[sid] = gid;
  }
  if (groups.length === 0) {
    return { mode: 'none', groups: [], seriesToGroup: {} };
  }
  const sorted = sortGroupsByTag(groups);
  return {
    ...g,
    groups: sorted,
    seriesToGroup,
  };
}

export function mergeGroupsState(g: DraftGroupsState, fromId: string, toId: string): DraftGroupsState {
  if (fromId === toId) return g;
  if (!g.groups.some((x) => x.id === fromId) || !g.groups.some((x) => x.id === toId)) return g;
  const seriesToGroup: Record<string, string> = {};
  for (const [sid, gid] of Object.entries(g.seriesToGroup)) {
    seriesToGroup[sid] = gid === fromId ? toId : gid;
  }
  const groups = g.groups.filter((x) => x.id !== fromId);
  if (groups.length === 0) {
    return { mode: 'none', groups: [], seriesToGroup: {} };
  }
  const sorted = sortGroupsByTag(groups);
  return {
    ...g,
    groups: sorted,
    seriesToGroup,
  };
}

export function relabelGroups(g: DraftGroupsState): DraftGroupsState {
  if (g.mode === 'none') return g;
  // Chỉ giữ nhóm có id hợp lệ (g1..g5), loại trùng id.
  const seen = new Set<string>();
  const groups: DraftGroup[] = [];
  for (const x of g.groups) {
    if (groupTagOfId(x.id) === null) continue;
    if (seen.has(x.id)) continue;
    seen.add(x.id);
    groups.push({ id: x.id });
  }
  const validIds = new Set(groups.map((x) => x.id));
  const seriesToGroup: Record<string, string> = {};
  for (const [sid, gid] of Object.entries(g.seriesToGroup)) {
    if (validIds.has(gid)) seriesToGroup[sid] = gid;
  }
  if (groups.length === 0) {
    return { mode: 'none', groups: [], seriesToGroup: {} };
  }
  const sorted = sortGroupsByTag(groups);
  return { ...g, groups: sorted, seriesToGroup };
}

// ---------- 3. Cụm cha-con ----------

export function seriesComponent(list: MangaSeries[], ops: PendingOp[], seriesId: string): string[] {
  const draftIds = new Set(netChanges(draftOps(ops)).map((c) => c.id));
  if (!draftIds.has(seriesId)) return [];

  const base = baseListOf(list, ops);
  const adj = new Map<string, Set<string>>();
  const addEdge = (parentId: string, childId: string) => {
    if (!draftIds.has(parentId) || !draftIds.has(childId)) return;
    if (!adj.has(parentId)) adj.set(parentId, new Set());
    if (!adj.has(childId)) adj.set(childId, new Set());
    adj.get(parentId)!.add(childId);
    adj.get(childId)!.add(parentId);
  };
  // Xét quan hệ cha-con ở CẢ trước nháp lẫn hiện tại (chuyển cha, tạo cha mới, cha xóa kéo con lên).
  for (const s of base) if (s.parentId) addEdge(s.parentId, s.id);
  for (const s of list) if (s.parentId) addEdge(s.parentId, s.id);

  const result: string[] = [];
  const seen = new Set<string>();
  const stack = [seriesId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    result.push(id);
    for (const n of adj.get(id) ?? []) stack.push(n);
  }
  return result.sort();
}

export function assignSeriesToGroup(
  list: MangaSeries[],
  ops: PendingOp[],
  g: DraftGroupsState,
  seriesId: string,
): DraftGroupsState {
  if (g.mode !== 'groups') return g;
  const comp = seriesComponent(list, ops, seriesId);
  const ids = comp.length > 0 ? comp : [seriesId];

  // Nếu một bộ trong cụm đã có nhóm thì cả cụm theo nhóm đó (như cũ).
  let targetGroup: string | null = null;
  for (const id of ids) {
    const gid = g.seriesToGroup[id];
    if (gid) {
      targetGroup = gid;
      break;
    }
  }
  let groups = g.groups;
  if (!targetGroup) {
    // Bộ mới: nhóm theo nhãn của seriesId (thiếu nhãn ≡ 1), tạo nhóm nếu chưa có.
    const base = baseListOf(list, ops);
    const tag = tagOfSeries(list, base, seriesId);
    const newId = groupIdForTag(tag);
    if (!groups.some((x) => x.id === newId)) {
      if (groups.length >= MAX_DRAFT_GROUPS) return g;
      groups = sortGroupsByTag([...groups, { id: newId }]);
    }
    targetGroup = newId;
  }
  const seriesToGroup = { ...g.seriesToGroup };
  for (const id of ids) seriesToGroup[id] = targetGroup;
  return { ...g, groups, seriesToGroup };
}

export function moveSeriesToGroup(
  list: MangaSeries[],
  ops: PendingOp[],
  g: DraftGroupsState,
  seriesId: string,
  toGroupId: string,
): DraftGroupsState {
  if (g.mode !== 'groups') return g;
  if (!g.groups.some((x) => x.id === toGroupId)) return g;
  const comp = seriesComponent(list, ops, seriesId);
  const ids = comp.length > 0 ? comp : [seriesId];
  const seriesToGroup = { ...g.seriesToGroup };
  for (const id of ids) seriesToGroup[id] = toGroupId;
  return { ...g, seriesToGroup };
}

/** Đọc nhãn của một bộ: ưu tiên list hiện tại; bộ bị xóa thì lấy từ base; thiếu ≡ 1. */
function tagOfSeries(list: MangaSeries[], base: MangaSeries[], seriesId: string): GroupTag {
  const cur = list.find((s) => s.id === seriesId);
  if (cur) return getGroupTag(cur);
  const b = base.find((s) => s.id === seriesId);
  if (b) return getGroupTag(b);
  return DEFAULT_GROUP_TAG;
}

interface ClusterWithTag {
  members: string[];
  tag: GroupTag;
}

/**
 * Chia các bộ có nháp thành các cụm cha-con (seriesComponent). Nhãn của cụm = nhãn của
 * bộ VÀO NHÁP ĐẦU TIÊN trong cụm, theo thứ tự listDraftItems (bộ đang có trong list
 * trước, rồi bộ bị xóa theo vị trí cũ).
 */
function draftClustersWithTags(list: MangaSeries[], ops: PendingOp[]): ClusterWithTag[] {
  const base = baseListOf(list, ops);
  const orderedIds: string[] = [];
  const seenOrder = new Set<string>();
  for (const item of listDraftItems(list, ops)) {
    if (!seenOrder.has(item.seriesId)) {
      seenOrder.add(item.seriesId);
      orderedIds.push(item.seriesId);
    }
  }
  const clusters: ClusterWithTag[] = [];
  const assigned = new Set<string>();
  for (const id of orderedIds) {
    if (assigned.has(id)) continue;
    const comp = seriesComponent(list, ops, id);
    const members = comp.length > 0 ? comp : [id];
    for (const m of members) assigned.add(m);
    clusters.push({ members, tag: tagOfSeries(list, base, id) });
  }
  return clusters;
}

/**
 * Chia nháp theo nhãn (nút "chia nhóm"). Chỉ chạy khi mode 'none'.
 * - Có ≥ 2 nhãn khác nhau: tạo nhóm đúng các nhãn đó, gán seriesToGroup theo cụm,
 * - Chỉ 1 nhãn n (hoặc nháp rỗng, n = 1): vẫn tạo 2 nhóm (n và nhãn kế n+1, n = 5 thì 4),
 *   nhóm thứ hai rỗng; mọi cụm vào nhóm n.
 */
export function splitDraftByTags(
  list: MangaSeries[],
  ops: PendingOp[],
  g: DraftGroupsState,
): DraftGroupsState {
  if (g.mode !== 'none') return g;
  const clusters = draftClustersWithTags(list, ops);
  const tags = Array.from(new Set(clusters.map((c) => c.tag))).sort((a, b) => a - b);
  const seriesToGroup: Record<string, string> = {};
  if (tags.length >= 2) {
    const groups = tags.map((tag) => ({ id: groupIdForTag(tag) }));
    for (const c of clusters) {
      const gid = groupIdForTag(c.tag);
      for (const m of c.members) seriesToGroup[m] = gid;
    }
    return { mode: 'groups', groups, seriesToGroup };
  }
  const n: GroupTag = tags[0] ?? DEFAULT_GROUP_TAG;
  const secondTag: GroupTag = n === 5 ? 4 : ((n + 1) as GroupTag);
  const groups = sortGroupsByTag([{ id: groupIdForTag(n) }, { id: groupIdForTag(secondTag) }]);
  for (const c of clusters) {
    for (const m of c.members) seriesToGroup[m] = groupIdForTag(n);
  }
  return { mode: 'groups', groups, seriesToGroup };
}

/**
 * Đổi nhóm (theo nhãn) cho CẢ CỤM của seriesId trong mode 'groups'. Nhóm cũ bị bỏ trống
 * vẫn giữ (không tự về 'none'); KHÔNG đổi nhãn thật của các thành viên khác trong cụm.
 */
export function retagClusterInGroups(
  list: MangaSeries[],
  ops: PendingOp[],
  g: DraftGroupsState,
  seriesId: string,
  tag: GroupTag,
): DraftGroupsState {
  if (g.mode !== 'groups') return g;
  if (!(seriesId in g.seriesToGroup)) return g;
  const comp = seriesComponent(list, ops, seriesId);
  const ids = comp.length > 0 ? comp : [seriesId];
  const targetId = groupIdForTag(tag);
  let groups = g.groups;
  if (!groups.some((x) => x.id === targetId)) {
    if (groups.length >= MAX_DRAFT_GROUPS) return g;
    groups = sortGroupsByTag([...groups, { id: targetId }]);
  }
  const seriesToGroup = { ...g.seriesToGroup };
  for (const id of ids) seriesToGroup[id] = targetId;
  return { ...g, groups, seriesToGroup };
}

/**
 * Danh sách thay đổi nhãn thật cần làm khi chuyển CẢ CỤM của seriesId sang toGroupId:
 * mỗi bộ trong cụm còn trong list hiện tại mà nhãn hiện tại (thiếu ≡ 1) khác n = nhãn
 * của toGroupId thì trả { seriesId, tag: n }. Không đổi state.
 */
export function getTagMovesForGroupMove(
  list: MangaSeries[],
  ops: PendingOp[],
  g: DraftGroupsState,
  seriesId: string,
  toGroupId: string,
): Array<{ seriesId: string; tag: GroupTag }> {
  if (g.mode !== 'groups') return [];
  const n = groupTagOfId(toGroupId);
  if (n === null) return [];
  if (!g.groups.some((x) => x.id === toGroupId)) return [];
  const comp = seriesComponent(list, ops, seriesId);
  const ids = comp.length > 0 ? comp : [seriesId];
  const result: Array<{ seriesId: string; tag: GroupTag }> = [];
  for (const id of ids) {
    const cur = list.find((s) => s.id === id);
    if (!cur) continue;
    if (getGroupTag(cur) === n) continue;
    result.push({ seriesId: id, tag: n });
  }
  return result;
}

/**
 * Danh sách thay đổi nhãn thật cần làm khi GỘP nhóm fromId vào intoId: mỗi bộ đang
 * thuộc fromId (theo seriesToGroup) còn trong list hiện tại mà nhãn hiện tại (thiếu
 * ≡ 1) khác n = nhãn của intoId thì trả { seriesId, tag: n }. Không đổi state,
 * không trùng seriesId. Chỉ chạy khi mode 'groups', cả hai id hợp lệ + có trong
 * g.groups + khác nhau; ngược lại mảng rỗng.
 */
export function getTagMovesForGroupMerge(
  list: MangaSeries[],
  _ops: PendingOp[],
  g: DraftGroupsState,
  fromId: string,
  intoId: string,
): Array<{ seriesId: string; tag: GroupTag }> {
  if (g.mode !== 'groups') return [];
  if (fromId === intoId) return [];
  const n = groupTagOfId(intoId);
  if (n === null) return [];
  if (!g.groups.some((x) => x.id === fromId)) return [];
  if (!g.groups.some((x) => x.id === intoId)) return [];
  const result: Array<{ seriesId: string; tag: GroupTag }> = [];
  const seen = new Set<string>();
  for (const [seriesId, gid] of Object.entries(g.seriesToGroup)) {
    if (gid !== fromId) continue;
    if (seen.has(seriesId)) continue;
    seen.add(seriesId);
    const cur = list.find((s) => s.id === seriesId);
    if (!cur) continue;
    if (getGroupTag(cur) === n) continue;
    result.push({ seriesId, tag: n });
  }
  return result;
}

export function validateGroups(
  list: MangaSeries[],
  ops: PendingOp[],
  g: DraftGroupsState,
): GroupViolation[] {
  if (g.mode !== 'groups') return [];
  const violations: GroupViolation[] = [];
  const seen = new Set<string>();
  for (const c of netChanges(draftOps(ops))) {
    const comp = seriesComponent(list, ops, c.id);
    if (comp.length === 0) continue;
    const key = comp.join('\u0000');
    if (seen.has(key)) continue;
    seen.add(key);
    const groups = new Set<string>();
    for (const id of comp) {
      const gid = g.seriesToGroup[id];
      if (gid) groups.add(gid);
    }
    if (groups.size > 1) {
      violations.push({ component: comp, groups: Array.from(groups) });
    }
  }
  return violations;
}

/**
 * Vệ sinh nhóm nháp khi khôi phục từ file: bỏ seriesToGroup của bộ không còn tồn tại
 * (không trong list hiện tại, không nằm trong nháp xóa).
 *
 * Định dạng mới (MỌI id nhóm hợp lệ g1..g5, không trùng): giữ như logic cũ — relabel,
 * và nếu cụm cha-con bị tách nhóm (validateGroups báo lỗi) thì về "không chia".
 *
 * Định dạng cũ (còn id kiểu 'g1-2', 'A'...): di cư — bỏ bộ không tồn tại, dựng lại nhóm
 * theo nhãn: mỗi cụm (seriesComponent) vào nhóm nhãn của bộ vào nháp đầu tiên trong cụm.
 * Kết quả 0 nhóm → EMPTY_DRAFT_GROUPS ('none'); đúng 1 nhóm → giữ 'groups'. Nháp lưu bền cũ
 * chỉ tồn tại tạm thời nên chấp nhận mất nhóm thủ công khi di cư. Không mutate input.
 */
export function sanitizeDraftGroups(
  list: MangaSeries[],
  ops: PendingOp[],
  g: DraftGroupsState,
): DraftGroupsState {
  if (g.mode !== 'groups') return g;
  const listIds = new Set(list.map((s) => s.id));
  const draftIds = new Set(netChanges(draftOps(ops)).map((c) => c.id));
  const seriesToGroup: Record<string, string> = {};
  for (const [sid, gid] of Object.entries(g.seriesToGroup)) {
    if (listIds.has(sid) || draftIds.has(sid)) seriesToGroup[sid] = gid;
  }
  const filtered = { ...g, seriesToGroup };

  const allValidIds = filtered.groups.every((x) => groupTagOfId(x.id) !== null);
  const noDupIds = new Set(filtered.groups.map((x) => x.id)).size === filtered.groups.length;

  if (allValidIds && noDupIds) {
    const relabeled = relabelGroups(filtered);
    if (relabeled.mode !== 'groups') return relabeled;
    if (validateGroups(list, ops, relabeled).length > 0) return EMPTY_DRAFT_GROUPS;
    return relabeled;
  }

  // Di cư từ định dạng cũ.
  const clusters = draftClustersWithTags(list, ops);
  const tags = Array.from(new Set(clusters.map((c) => c.tag))).sort((a, b) => a - b);
  if (tags.length === 0) return EMPTY_DRAFT_GROUPS;
  const groups = tags.map((tag) => ({ id: groupIdForTag(tag) }));
  const migratedSeriesToGroup: Record<string, string> = {};
  for (const c of clusters) {
    const gid = groupIdForTag(c.tag);
    for (const m of c.members) migratedSeriesToGroup[m] = gid;
  }
  return { mode: 'groups', groups, seriesToGroup: migratedSeriesToGroup };
}


// ---------- 3b. Dịch bản gốc khi tạm tắt nháp (rebase) ----------

/** Giá trị "số bản" của một tập: owned → count (mặc định 1), missing → 0. */
function ownedValueOf(item: { status: ChapterStatus; count?: number }): number {
  return item.status === 'owned' ? (item.count ?? 1) : 0;
}

/** Chép nguyên status/count của một tập (giữ count undefined khác count 1). */
function statusCountCopy(item: { status: ChapterStatus; count?: number }): {
  status: ChapterStatus;
  count?: number;
} {
  if (item.status === 'missing') return { status: 'missing' };
  const out: { status: ChapterStatus; count?: number } = { status: 'owned' };
  if (item.count !== undefined) out.count = item.count;
  return out;
}

/** vB' = vA khác vC ? max(0, vB + vA - vC) : vB. */
function rebaseStatusCount(
  b: { status: ChapterStatus; count?: number },
  c: { status: ChapterStatus; count?: number },
  a: { status: ChapterStatus; count?: number },
): { status: ChapterStatus; count?: number } {
  const vB = ownedValueOf(b);
  const vC = ownedValueOf(c);
  const vA = ownedValueOf(a);
  const vBprime = vA !== vC ? Math.max(0, vB + vA - vC) : vB;
  if (vBprime === vA) return statusCountCopy(a);
  if (vBprime === 0) return { status: 'missing' };
  return { status: 'owned', count: vBprime };
}

function tagsDiffer(a: string[] | undefined, b: string[] | undefined): boolean {
  return JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);
}

function rebaseTags(
  b: { tags?: string[] },
  c: { tags?: string[] },
  a: { tags?: string[] },
): string[] | undefined {
  return tagsDiffer(a.tags, c.tags) ? a.tags : b.tags;
}

function cloneChapter(x: Chapter): Chapter {
  return { ...x };
}

function cloneSpecial(x: SpecialChapter): SpecialChapter {
  return { ...x };
}

function missingChapter(number: number): Chapter {
  return { number, status: 'missing' };
}

function rebaseChapter(b: Chapter, c: Chapter, a: Chapter): Chapter {
  const out: Chapter = { ...a, ...rebaseStatusCount(b, c, a) };
  if (out.status === 'missing') delete out.count;
  const tags = rebaseTags(b, c, a);
  if (tags !== undefined) out.tags = tags;
  else delete out.tags;
  return out;
}

function rebaseSpecial(b: SpecialChapter, c: SpecialChapter, a: SpecialChapter): SpecialChapter {
  const out: SpecialChapter = {
    ...a,
    name: a.name !== c.name ? a.name : b.name,
    ...rebaseStatusCount(b, c, a),
  };
  if (out.status === 'missing') delete out.count;
  const tags = rebaseTags(b, c, a);
  if (tags !== undefined) out.tags = tags;
  else delete out.tags;
  return out;
}

function rebaseChapters(
  bChapters: Chapter[],
  cChapters: Chapter[],
  aChapters: Chapter[],
  totalChanged: boolean,
  newTotal: number,
): Chapter[] {
  const bMap = new Map(bChapters.map((x) => [x.number, x] as const));
  const cMap = new Map(cChapters.map((x) => [x.number, x] as const));

  const result: Chapter[] = [];
  const seen = new Set<number>();
  for (const aItem of aChapters) {
    const key = aItem.number;
    seen.add(key);
    const bItem = bMap.get(key);
    const cItem = cMap.get(key);
    if (cItem !== undefined) {
      if (bItem !== undefined) {
        result.push(rebaseChapter(bItem, cItem, aItem));
      } else if (totalChanged) {
        result.push(rebaseChapter(missingChapter(key), cItem, aItem));
      }
    } else {
      result.push(cloneChapter(aItem));
    }
  }
  for (const bItem of bChapters) {
    if (seen.has(bItem.number)) continue;
    if (cMap.has(bItem.number)) continue;
    if (totalChanged && bItem.number > newTotal) continue;
    result.push(cloneChapter(bItem));
  }
  return result;
}

function rebaseSpecialChapters(
  bSpecials: SpecialChapter[],
  cSpecials: SpecialChapter[],
  aSpecials: SpecialChapter[],
): SpecialChapter[] {
  const bMap = new Map(bSpecials.map((x) => [x.id, x] as const));
  const cMap = new Map(cSpecials.map((x) => [x.id, x] as const));

  const result: SpecialChapter[] = [];
  const seen = new Set<string>();
  for (const aItem of aSpecials) {
    const key = aItem.id;
    seen.add(key);
    const bItem = bMap.get(key);
    const cItem = cMap.get(key);
    if (cItem !== undefined) {
      if (bItem !== undefined) {
        result.push(rebaseSpecial(bItem, cItem, aItem));
      }
    } else {
      result.push(cloneSpecial(aItem));
    }
  }
  for (const bItem of bSpecials) {
    if (seen.has(bItem.id)) continue;
    if (cMap.has(bItem.id)) continue;
    result.push(cloneSpecial(bItem));
  }
  return result;
}

function hasDraftItems(before: MangaSeries, after: MangaSeries): boolean {
  if (infoChanged(before, after)) return true;
  const change: SeriesChange = { id: before.id, before, after, indexBefore: null };
  if (changedChapterNumbers(change).size > 0) return true;
  if (changedSpecialChapterIds(change).size > 0) return true;
  return false;
}
/** Đặt parentId về null nếu trỏ tới bộ không còn trong danh sách. Không mutate. */
function fixDanglingParentIds(list: MangaSeries[]): MangaSeries[] {
  const ids = new Set(list.map((s) => s.id));
  let changed = false;
  const next = list.map((s) => {
    if (s.parentId && !ids.has(s.parentId)) {
      changed = true;
      return { ...s, parentId: null } as MangaSeries;
    }
    return s;
  });
  return changed ? next : list;
}

/** Dịch bản gốc của một change nháp khi sửa thẳng. Trả null nếu bỏ hẳn nháp của bộ. */
function rebaseSeriesChange(
  c: SeriesChange,
  prevById: Map<string, MangaSeries>,
  nextById: Map<string, MangaSeries>,
  directlyDeleted: Set<string>,
): SeriesChange | null {
  const B = c.before;
  const C = prevById.get(c.id);
  const A = nextById.get(c.id);

  // a) bộ tạo trong nháp
  if (B === null) {
    if (A === undefined) return null; // xóa thẳng → bỏ nháp
    return { id: c.id, before: null, after: A, indexBefore: null };
  }

  // A không còn (sửa thẳng làm bộ biến mất)
  if (A === undefined) {
    if (C === undefined) return c; // c) đã bị xóa trong nháp: giữ nguyên
    return null; // b) bị xóa thẳng: bỏ nháp
  }

  // nháp đã xóa rồi thêm lại thẳng (C không, A có): giữ before = B, after = A
  if (C === undefined) {
    return { id: c.id, before: B, after: A, indexBefore: c.indexBefore };
  }

  // C có, A có: tính B'
  const Bprime = rebaseSeriesBefore(B, C, A, directlyDeleted);
  // h) hết mục nháp (không phải created/deleted) → bỏ change
  if (!hasDraftItems(Bprime, A)) return null;
  return { id: c.id, before: Bprime, after: A, indexBefore: c.indexBefore };
}

/** Dịch bản gốc (before) của một bộ khi sửa thẳng trong lúc tạm tắt nháp. */
function rebaseSeriesBefore(
  B: MangaSeries,
  C: MangaSeries,
  A: MangaSeries,
  directlyDeleted: Set<string>,
): MangaSeries {
  const base: MangaSeries = {
    ...B,
    name: A.name !== C.name ? A.name : B.name,
    tags: tagsDiffer(A.tags, C.tags) ? A.tags : B.tags,
    totalChapters: A.totalChapters !== C.totalChapters ? A.totalChapters : B.totalChapters,
    parentId: (A.parentId ?? null) !== (C.parentId ?? null) ? A.parentId : B.parentId,
    isGroup: (A.isGroup === true) !== (C.isGroup === true) ? A.isGroup : B.isGroup,
  };

  const totalChanged = A.totalChapters !== C.totalChapters;
  base.chapters = rebaseChapters(B.chapters ?? [], C.chapters ?? [], A.chapters ?? [], totalChanged, A.totalChapters);
  base.specialChapters = rebaseSpecialChapters(
    B.specialChapters ?? [],
    C.specialChapters ?? [],
    A.specialChapters ?? [],
  );

  // e) parentId trỏ tới bộ bị xóa thẳng trong thao tác này → null
  if (base.parentId != null && directlyDeleted.has(base.parentId)) base.parentId = null;

  // Ảnh + groupTag lấy theo A.
  return withImages(base, A);
}

/**
 * Dịch bản gốc của mọi nháp đang có để một thao tác sửa thẳng (khi tạm tắt nháp) không bị
 * "Xóa nháp" cuốn mất. Hàm thuần: không mutate prevList/nextList/ops.
 */
export function rebaseDraftOps(
  prevList: MangaSeries[],
  nextList: MangaSeries[],
  ops: PendingOp[],
): PendingOp[] {
  const deferred = ops.filter((op) => op.historyMode === 'deferred');
  if (deferred.length === 0) return ops;

  const prevById = new Map(prevList.map((s) => [s.id, s] as const));
  const nextById = new Map(nextList.map((s) => [s.id, s] as const));
  const directlyDeleted = new Set<string>();
  for (const s of prevList) if (!nextById.has(s.id)) directlyDeleted.add(s.id);

  const result: PendingOp[] = [];
  for (const op of ops) {
    if (op.historyMode !== 'deferred') {
      result.push(op);
      continue;
    }
    const changes: SeriesChange[] = [];
    for (const c of op.changes) {
      const rebased = rebaseSeriesChange(c, prevById, nextById, directlyDeleted);
      if (rebased) changes.push(rebased);
    }
    if (changes.length > 0) result.push({ ...op, changes });
  }
  return result;
}

// ---------- 4. Hoàn nguyên ----------

/** Danh sách "trước nháp": áp ngược toàn bộ nháp rồi GIỮ ảnh hiện tại. */
export function baseListOf(list: MangaSeries[], ops: PendingOp[]): MangaSeries[] {
  const net = netChanges(draftOps(ops));
  return preserveImages(applyInverseChanges(net, list), list);
}

function revertSeriesSet(
  list: MangaSeries[],
  ops: PendingOp[],
  seriesIds: Set<string>,
): { list: MangaSeries[]; ops: PendingOp[] } {
  const revertedChanges: SeriesChange[] = [];
  const resultOps: PendingOp[] = [];
  for (const op of ops) {
    if (op.historyMode !== 'deferred') {
      resultOps.push(op);
      continue;
    }
    const remaining: SeriesChange[] = [];
    for (const c of op.changes) {
      if (seriesIds.has(c.id)) revertedChanges.push(c);
      else remaining.push(c);
    }
    if (remaining.length > 0) resultOps.push({ ...op, changes: remaining });
  }
  const revertedNet = netChanges([
    { id: 'draft-revert', label: '', at: 0, historyMode: 'deferred', changes: revertedChanges },
  ]);
  const nextList = fixDanglingParentIds(preserveImages(applyInverseChanges(revertedNet, list), list));
  return { list: nextList, ops: resultOps };
}

export function revertSeries(
  list: MangaSeries[],
  ops: PendingOp[],
  seriesId: string,
): { list: MangaSeries[]; ops: PendingOp[] } {
  const comp = seriesComponent(list, ops, seriesId);
  const ids = comp.length > 0 ? comp : [seriesId];
  return revertSeriesSet(list, ops, new Set(ids));
}

export function revertGroup(
  list: MangaSeries[],
  ops: PendingOp[],
  g: DraftGroupsState,
  groupId: string,
): { list: MangaSeries[]; ops: PendingOp[]; draggedSeriesIds: string[] } {
  const seedIds = Object.entries(g.seriesToGroup)
    .filter(([, gid]) => gid === groupId)
    .map(([sid]) => sid);
  const toRevert = new Set<string>();
  const dragged = new Set<string>();
  for (const sid of seedIds) {
    toRevert.add(sid);
    for (const cid of seriesComponent(list, ops, sid)) {
      if (g.seriesToGroup[cid] !== groupId) dragged.add(cid);
      toRevert.add(cid);
    }
  }
  const { list: nextList, ops: nextOps } = revertSeriesSet(list, ops, toRevert);
  return { list: nextList, ops: nextOps, draggedSeriesIds: Array.from(dragged) };
}

/** Hoàn nguyên TOÀN BỘ nháp: đưa list về trước nháp, GIỮ ảnh hiện tại, bỏ mọi op deferred. */
export function revertAll(
  list: MangaSeries[],
  ops: PendingOp[],
): { list: MangaSeries[]; ops: PendingOp[] } {
  return {
    list: fixDanglingParentIds(baseListOf(list, ops)),
    ops: ops.filter((op) => op.historyMode !== 'deferred'),
  };
}


function revertPart(
  list: MangaSeries[],
  ops: PendingOp[],
  spec: RevertSpec,
): { list: MangaSeries[]; ops: PendingOp[] } {
  const net = netChanges(draftOps(ops));
  const netChange = net.find((c) => c.id === spec.seriesId);
  if (!netChange || netChange.before === null || netChange.after === null) {
    return { list, ops };
  }
  const cur = list.find((s) => s.id === spec.seriesId);
  if (!cur) return { list, ops };

  let target: MangaSeries;
  if (spec.kind === 'info') {
    target = {
      ...cur,
      name: netChange.before.name,
      tags: netChange.before.tags,
      totalChapters: netChange.before.totalChapters,
      parentId: netChange.before.parentId,
      isGroup: netChange.before.isGroup,
    };
  } else if (spec.kind === 'chapter') {
    target = { ...cur, chapters: revertChapterList(cur.chapters, netChange.before.chapters, spec.key) };
  } else if (spec.kind === 'special') {
    target = {
      ...cur,
      specialChapters: revertSpecialList(
        cur.specialChapters ?? [],
        netChange.before.specialChapters ?? [],
        spec.key,
      ),
    };
  } else {
    // revertPart chỉ được gọi với info/chapter/special; 'series' dùng revertSeriesSet.
    return { list, ops };
  }

  const nextList = list.map((s) => (s.id === spec.seriesId ? target : s));

  // Dựng lại nháp còn lại của bộ bị ảnh hưởng từ diff(base, list') để "trước nháp" không đổi.
  const base = baseListOf(list, ops);
  const affectedChange = diffSeriesLists(base, nextList).find((c) => c.id === spec.seriesId) ?? null;

  const resultOps: PendingOp[] = [];
  for (const op of ops) {
    if (op.historyMode !== 'deferred') {
      resultOps.push(op);
      continue;
    }
    const kept = op.changes.filter((c) => c.id !== spec.seriesId);
    if (kept.length > 0) resultOps.push({ ...op, changes: kept });
  }
  if (affectedChange) {
    resultOps.push({
      id: 'draft-remaining-' + spec.seriesId,
      label: 'Nháp còn lại',
      at: 0,
      historyMode: 'deferred',
      changes: [affectedChange],
    });
  }
  return { list: fixDanglingParentIds(nextList), ops: resultOps };
}

export function revertChapter(
  list: MangaSeries[],
  ops: PendingOp[],
  seriesId: string,
  key: number,
): { list: MangaSeries[]; ops: PendingOp[] } {
  return revertPart(list, ops, { kind: 'chapter', seriesId, key });
}

export function revertSpecialChapter(
  list: MangaSeries[],
  ops: PendingOp[],
  seriesId: string,
  key: string,
): { list: MangaSeries[]; ops: PendingOp[] } {
  return revertPart(list, ops, { kind: 'special', seriesId, key });
}

export function revertSeriesInfo(
  list: MangaSeries[],
  ops: PendingOp[],
  seriesId: string,
): { list: MangaSeries[]; ops: PendingOp[] } {
  return revertPart(list, ops, { kind: 'info', seriesId });
}

export function removeGroupAndRevert(
  list: MangaSeries[],
  ops: PendingOp[],
  g: DraftGroupsState,
  groupId: string,
): { list: MangaSeries[]; ops: PendingOp[]; groups: DraftGroupsState } {
  const r = revertGroup(list, ops, g, groupId);
  const groups = removeGroupState(g, groupId);
  return { list: r.list, ops: r.ops, groups };
}

export function mergeGroups(g: DraftGroupsState, fromId: string, toId: string): DraftGroupsState {
  return mergeGroupsState(g, fromId, toId);
}


// ---------- 5. Áp dụng ----------

export function applyGroup(
  list: MangaSeries[],
  ops: PendingOp[],
  g: DraftGroupsState,
  groupId: string,
): { ops: PendingOp[]; applied: PendingOp[]; groups: DraftGroupsState } {
  const seedIds = Object.entries(g.seriesToGroup)
    .filter(([, gid]) => gid === groupId)
    .map(([sid]) => sid);
  const toApply = new Set<string>();
  for (const sid of seedIds) {
    toApply.add(sid);
    for (const cid of seriesComponent(list, ops, sid)) toApply.add(cid);
  }

  const appliedOps: PendingOp[] = [];
  const resultOps: PendingOp[] = [];
  for (const op of ops) {
    if (op.historyMode !== 'deferred') {
      resultOps.push(op);
      continue;
    }
    const appliedChanges: SeriesChange[] = [];
    const remainingChanges: SeriesChange[] = [];
    for (const c of op.changes) {
      if (toApply.has(c.id)) appliedChanges.push(c);
      else remainingChanges.push(c);
    }
    if (appliedChanges.length > 0) appliedOps.push({ ...op, changes: appliedChanges });
    if (remainingChanges.length > 0) resultOps.push({ ...op, changes: remainingChanges });
  }

  const seriesToGroup = { ...g.seriesToGroup };
  for (const id of toApply) delete seriesToGroup[id];
  return { ops: resultOps, applied: appliedOps, groups: { ...g, seriesToGroup } };
}

export function applyAll(
  _list: MangaSeries[],
  ops: PendingOp[],
  g: DraftGroupsState,
): { ops: PendingOp[]; applied: PendingOp[]; groups: DraftGroupsState } {
  const deferred = ops.filter((op) => op.historyMode === 'deferred');
  const nonDeferred = ops.filter((op) => op.historyMode !== 'deferred');
  return {
    ops: nonDeferred,
    applied: deferred.map((op) => ({ ...op })),
    groups: { ...g, seriesToGroup: {} },
  };
}


// ---------- 6. Lưu bền nháp ----------

/** Dữ liệu nháp để lưu/đọc cùng payload autosave. */
export interface DraftPersistence {
  draftMode: boolean;
  /** Tạm tắt nháp: giữ nguyên nháp nhưng thao tác mới ghi thẳng. Chỉ lưu khi true. */
  draftPaused?: boolean;
  /** Nháp đã gộp mỗi bộ thành một op (before = trước nháp, after = hiện tại). */
  ops: PendingOp[];
  groups: DraftGroupsState;
}

/** Kết quả đọc nháp từ file. droppedCount = số mục hỏng đã bỏ. */
export interface ParsedDraft {
  draftMode: boolean;
  draftPaused: boolean;
  ops: PendingOp[];
  groups: DraftGroupsState;
  droppedCount: number;
}

/**
 * Nén nháp để lưu gọn: gộp mọi thay đổi của một bộ thành một op duy nhất
 * (before = trước nháp, after = hiện tại; historyMode 'deferred'; giữ `at` sớm nhất).
 * Không mutate input.
 */
export function serializeDraft(state: DraftPersistence): DraftPersistence {
  const deferred = draftOps(state.ops);
  const net = netChanges(deferred);
  const earliestAt = new Map<string, number>();
  const earliestLabel = new Map<string, string>();
  for (const op of deferred) {
    for (const c of op.changes) {
      const prev = earliestAt.get(c.id);
      if (prev === undefined || op.at < prev) {
        earliestAt.set(c.id, op.at);
        earliestLabel.set(c.id, op.label);
      }
    }
  }
  const ops: PendingOp[] = net.map((c) => ({
    id: 'draft-' + c.id,
    label: earliestLabel.get(c.id) ?? 'Nháp',
    at: earliestAt.get(c.id) ?? 0,
    historyMode: 'deferred',
    changes: [c],
  }));
  const result: DraftPersistence = { draftMode: state.draftMode, ops, groups: state.groups };
  // Chỉ ghi trường draftPaused khi true: file cũ và file khi không tạm tắt giữ nguyên định dạng.
  if (state.draftPaused === true) result.draftPaused = true;
  return result;
}

function isValidSeriesRef(v: unknown): v is MangaSeries | null {
  if (v === null) return true;
  if (typeof v !== 'object') return false;
  return typeof (v as { id?: unknown }).id === 'string';
}

function isValidChange(c: unknown): c is SeriesChange {
  if (typeof c !== 'object' || c === null) return false;
  const x = c as { id?: unknown; before?: unknown; after?: unknown; indexBefore?: unknown };
  if (typeof x.id !== 'string') return false;
  if (!isValidSeriesRef(x.before)) return false;
  if (!isValidSeriesRef(x.after)) return false;
  if (x.indexBefore !== null && x.indexBefore !== undefined && typeof x.indexBefore !== 'number') {
    return false;
  }
  return true;
}

function parseGroupsState(raw: unknown): DraftGroupsState {
  if (typeof raw !== 'object' || raw === null) return EMPTY_DRAFT_GROUPS;
  const g = raw as Partial<DraftGroupsState>;
  if (g.mode !== 'none' && g.mode !== 'groups') return EMPTY_DRAFT_GROUPS;
  if (!Array.isArray(g.groups)) return EMPTY_DRAFT_GROUPS;
  if (!g.groups.every((x) => typeof x === 'object' && x !== null && typeof (x as DraftGroup).id === 'string')) {
    return EMPTY_DRAFT_GROUPS;
  }
  const seriesToGroup: Record<string, string> = {};
  if (g.seriesToGroup && typeof g.seriesToGroup === 'object' && !Array.isArray(g.seriesToGroup)) {
    for (const [k, v] of Object.entries(g.seriesToGroup)) {
      if (typeof v === 'string') seriesToGroup[k] = v;
    }
  }
  return { mode: g.mode, groups: g.groups as DraftGroup[], seriesToGroup };
}

/**
 * Đọc nháp từ file: chịu được thiếu trường (file cũ), sai kiểu, rác.
 * Bỏ từng thay đổi hỏng và đếm vào droppedCount. Không mutate input.
 */
export function parseDraft(raw: unknown): ParsedDraft {
  if (typeof raw !== 'object' || raw === null) {
    return { draftMode: false, draftPaused: false, ops: [], groups: EMPTY_DRAFT_GROUPS, droppedCount: 0 };
  }
  const obj = raw as { draftMode?: unknown; draftPaused?: unknown; ops?: unknown; groups?: unknown };
  const draftMode = obj.draftMode === true;
  const groups = parseGroupsState(obj.groups);
  const ops: PendingOp[] = [];
  let droppedCount = 0;
  if (Array.isArray(obj.ops)) {
    for (const opRaw of obj.ops) {
      if (typeof opRaw !== 'object' || opRaw === null) {
        droppedCount += 1;
        continue;
      }
      const op = opRaw as Partial<PendingOp>;
      if (op.historyMode !== 'deferred') {
        droppedCount += 1;
        continue;
      }
      if (!Array.isArray(op.changes)) {
        droppedCount += 1;
        continue;
      }
      const changes: SeriesChange[] = [];
      for (const c of op.changes) {
        if (isValidChange(c)) changes.push(c);
        else droppedCount += 1;
      }
      if (changes.length === 0) continue;
      ops.push({
        id: typeof op.id === 'string' ? op.id : 'draft-op',
        label: typeof op.label === 'string' ? op.label : 'Nháp',
        at: typeof op.at === 'number' ? op.at : 0,
        historyMode: 'deferred',
        changes,
      });
    }
  }
  // Bất biến: draftPaused = true chỉ khi raw.draftPaused === true, draftMode không true
  // và còn ít nhất 1 op hợp lệ.
  const draftPaused = obj.draftPaused === true && !draftMode && ops.length > 0;
  return { draftMode, draftPaused, ops, groups, droppedCount };
}




