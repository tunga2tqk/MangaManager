import type { MangaSeries } from '@/types';
import { normalizeSearch } from '@/utils/text';
import { sanitizeGroupTagField } from '@/utils/groupTagOps';

export type GroupErrorCode =
  | 'not-found'
  | 'self'
  | 'cycle'
  | 'already-in-group'
  | 'empty-name'
  | 'duplicate-name';

export interface CreateGroupResult {
  ok: boolean;
  code?: GroupErrorCode;
  error?: string;
  group?: MangaSeries;
  seriesList: MangaSeries[];
}

export interface MoveResult {
  ok: boolean;
  code?: GroupErrorCode;
  error?: string;
  moved?: MangaSeries;
  previousParentId?: string | null;
  currentGroupId?: string;
  currentGroupName?: string;
  seriesList: MangaSeries[];
}

export interface DetachResult {
  ok: boolean;
  code?: GroupErrorCode;
  error?: string;
  detached?: MangaSeries;
  seriesList: MangaSeries[];
}

export interface DeleteSeriesResult {
  ok: boolean;
  code?: GroupErrorCode;
  error?: string;
  deletedSeriesId?: string;
  deletedChildrenCount?: number;
  promotedChildrenCount?: number;
  seriesList: MangaSeries[];
}

export interface DeleteSummary {
  found: boolean;
  name: string;
  directChildren: number;
  descendants: number;
  newParentId: string | null;
  newParentName: string | null;
}

/** Danh sách các bộ chứa thuần (isGroup). */
export function getGroups(list: MangaSeries[]): MangaSeries[] {
  return list.filter((s) => s.isGroup === true);
}

/** Các bộ con trực tiếp của một bộ (bất kỳ loại nào). */
export function getChildren(parentId: string, list: MangaSeries[]): MangaSeries[] {
  return list.filter((s) => s.parentId === parentId);
}

/** Toàn bộ con cháu (nhiều cấp). */
export function getDescendants(parentId: string, list: MangaSeries[]): MangaSeries[] {
  const result: MangaSeries[] = [];
  const stack = getChildren(parentId, list);
  while (stack.length > 0) {
    const node = stack.pop()!;
    result.push(node);
    stack.push(...getChildren(node.id, list));
  }
  return result;
}

/** Các bộ ở cấp gốc (không có cha). */
export function getRootSeries(list: MangaSeries[]): MangaSeries[] {
  return list.filter((s) => !s.parentId);
}

/** Chuỗi tổ tiên từ cha trực tiếp lên tới gốc (thứ tự cha → gốc). */
export function getAncestors(seriesId: string, list: MangaSeries[]): MangaSeries[] {
  const byId = new Map(list.map((s) => [s.id, s]));
  const ancestors: MangaSeries[] = [];
  const seen = new Set<string>([seriesId]);
  let current = byId.get(seriesId)?.parentId ?? null;
  while (current) {
    if (seen.has(current)) break; // phòng dữ liệu hỏng (chu trình)
    seen.add(current);
    const node = byId.get(current);
    if (!node) break;
    ancestors.push(node);
    current = node.parentId ?? null;
  }
  return ancestors;
}

/** Đường dẫn từ gốc → ... → cha → chính bộ đó (dùng cho breadcrumb). */
export function getPath(seriesId: string, list: MangaSeries[]): MangaSeries[] {
  const path = getAncestors(seriesId, list).reverse();
  const self = list.find((s) => s.id === seriesId);
  if (self) path.push(self);
  return path;
}

/**
 * Các id cần viền vàng khi hiển thị lưới: bộ bị thao tác chờ chạm tới cùng mọi
 * tổ tiên của nó (để bộ gốc cũng sáng khi chỉ có hậu duệ bị chạm). Dùng quan hệ
 * cha-con có sẵn; getAncestors đã chặn chu trình và cha không tồn tại nên không
 * gây lặp vô hạn.
 */
export function getHighlightedSeriesIds(
  touchedIds: ReadonlySet<string>,
  list: MangaSeries[],
): Set<string> {
  const ids = new Set<string>();
  for (const id of touchedIds) {
    ids.add(id);
    for (const ancestor of getAncestors(id, list)) {
      ids.add(ancestor.id);
    }
  }
  return ids;
}

export interface CompactPathOptions {
  /** true: có bản thân ở cuối; false: chỉ tổ tiên. */
  includeSelf?: boolean;
  /** Độ dài tối đa, đếm ký tự theo Array.from (không tính `leading`). */
  maxLength?: number;
  /** Dấu phân cách giữa các đoạn. */
  separator?: string;
  /** Chuỗi nối vào đầu khi kết quả khác null (vd 'thuộc '). */
  leading?: string;
  /** false: không lược tiền tố (chỉ áp giới hạn độ dài). */
  elide?: boolean;
}

const COMPACT_BOUNDARY = new Set([' ', '-', ':', ',', '(', '[', '/']);

/** Tên cha (đã chuẩn hóa) có phải tiền tố hợp lệ của tên con kế tiếp không. */
function isCompactPrefix(parentNormalized: string, childNormalized: string): boolean {
  if (!parentNormalized) return false;
  if (!childNormalized.startsWith(parentNormalized)) return false;
  if (childNormalized.length === parentNormalized.length) return true; // trùng hoàn toàn
  const next = childNormalized[parentNormalized.length];
  return COMPACT_BOUNDARY.has(next);
}

/**
 * Bản rút gọn đường dẫn (chỉ để HIỂN THỊ): lược các đoạn tổ tiên trùng tiền tố
 * và giới hạn độ dài. Thuần: không đọc file, không sửa `list`.
 */
export function getCompactPath(
  seriesId: string,
  list: MangaSeries[],
  opts?: CompactPathOptions,
): string | null {
  const includeSelf = opts?.includeSelf ?? false;
  const maxLength = opts?.maxLength ?? 32;
  const separator = opts?.separator ?? ' › ';
  const leading = opts?.leading ?? '';
  const elide = opts?.elide !== false;

  const path = getPath(seriesId, list);
  const display = includeSelf ? path : path.slice(0, -1);

  // Bỏ đoạn tên rỗng sau trim.
  const names = display.map((s) => s.name.trim()).filter((name) => name.length > 0);
  if (names.length === 0) return null;

  let segments = names.slice();

  // Lược tiền tố: bỏ đoạn cha khi tên cha (chuẩn hóa) là tiền tố của đoạn con kế tiếp.
  if (elide) {
    const kept: string[] = [];
    for (const name of segments) {
      const childNorm = normalizeSearch(name);
      while (kept.length > 0 && isCompactPrefix(normalizeSearch(kept[kept.length - 1]), childNorm)) {
        kept.pop();
      }
      kept.push(name);
    }
    segments = kept;
  }

  // Độ dài giới hạn được đếm theo ký tự của các tên (Array.from), không tính
  // separator và leading. Ký tự "…" khi đã lược đoạn được tính là 1 ký tự.
  const nameLength = (items: string[]): number =>
    items.reduce((sum, name) => sum + Array.from(name).length, 0);

  let result: string;
  const joined = segments.join(separator);

  if (nameLength(segments) <= maxLength) {
    result = joined;
  } else {
    // Bỏ dần từ bên trái, luôn giữ đoạn cuối.
    let candidate: string | null = null;
    while (segments.length > 1) {
      segments = segments.slice(1);
      if (segments.length === 1) break;
      candidate = `…${separator}${segments.join(separator)}`;
      if (nameLength(segments) + 1 <= maxLength) {
        break;
      }
    }

    if (candidate !== null && segments.length > 1) {
      result = candidate;
    } else {
      const only = segments[0];
      if (Array.from(only).length > maxLength) {
        const keep = Math.max(0, maxLength - 1);
        result = Array.from(only).slice(0, keep).join('') + '…';
      } else {
        result = only;
      }
    }
  }

  return leading ? leading + result : result;
}

/** Kiểm tra việc đặt seriesId làm con của newParentId có tạo vòng lặp không. */
export function isCyclic(seriesId: string, newParentId: string, list: MangaSeries[]): boolean {
  if (seriesId === newParentId) return true;
  const byId = new Map(list.map((s) => [s.id, s]));
  let current = newParentId;
  const visited = new Set<string>();
  while (current) {
    if (current === seriesId) return true;
    if (visited.has(current)) return true;
    visited.add(current);
    const node = byId.get(current);
    if (!node || !node.parentId) return false;
    current = node.parentId;
  }
  return false;
}

/**
 * Chuẩn hóa danh sách: isGroup thành boolean; parentId hợp lệ khi là string,
 * khác chính nó, trỏ tới một bộ tồn tại (bất kỳ loại nào) và không tạo vòng lặp.
 * Vòng lặp trong dữ liệu hỏng được phá xác định theo thứ tự danh sách (DFS tô
 * màu; đặt parentId = null cho node đóng vòng).
 */
export function normalizeSeriesList(list: MangaSeries[]): MangaSeries[] {
  const ids = new Set(list.map((s) => s.id));

  // Pass 1: chuẩn hóa isGroup, parentId và nhãn nhóm cơ bản.
  const result = list.map((s) => {
    const isGroup = s.isGroup === true;
    const rawParent = typeof s.parentId === 'string' ? s.parentId : null;
    const parentId = rawParent && rawParent !== s.id && ids.has(rawParent) ? rawParent : null;
    return sanitizeGroupTagField({ ...s, isGroup, parentId });
  });

  // Pass 2: phá vòng bằng DFS tô màu (trắng/xám/đen) theo thứ tự danh sách.
  const byId = new Map(result.map((s) => [s.id, s]));
  const state = new Map<string, 'gray' | 'black'>();

  const visit = (id: string): void => {
    const color = state.get(id);
    if (color === 'black') return;
    if (color === 'gray') {
      const node = byId.get(id);
      if (node) node.parentId = null;
      return;
    }
    state.set(id, 'gray');
    const node = byId.get(id);
    if (node && node.parentId) visit(node.parentId);
    state.set(id, 'black');
  };

  for (const s of result) {
    if (state.get(s.id) !== 'black') visit(s.id);
  }

  return result;
}

export function generateId(prefix = 'series'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function computeCreateGroup(name: string, list: MangaSeries[]): CreateGroupResult {
  const trimmed = name.trim();
  if (!trimmed) {
    return { ok: false, code: 'empty-name', error: 'Tên bộ lớn không được để trống.', seriesList: list };
  }
  const duplicate = list.find(
    (s) => s.isGroup === true && s.name.trim().toLowerCase() === trimmed.toLowerCase(),
  );
  if (duplicate) {
    return { ok: false, code: 'duplicate-name', error: 'Đã có bộ lớn cùng tên.', seriesList: list };
  }
  const group: MangaSeries = {
    id: generateId('biggroup'),
    name: trimmed,
    totalChapters: 0,
    chapters: [],
    isGroup: true,
    parentId: null,
  };
  return { ok: true, group, seriesList: [...list, group] };
}

export type CreateParentRelation = 'child' | 'sibling' | 'root';

export type CreateParentResult =
  | { ok: true; parentId: string | null; relation: CreateParentRelation }
  | { ok: false; code: 'not-found'; error: string };

/**
 * Tính parentId đích khi tạo bộ mới từ một bộ đang mở (nút "+" ở màn chi tiết):
 * - sourceId rỗng -> tạo ở gốc (relation 'root').
 * - bộ đang mở là BỘ CHỨA (isGroup === true, HOẶC có ít nhất một bộ trong list có
 *   parentId === source.id) -> tạo bộ con của chính nó (relation 'child').
 * - ngược lại (bộ lá) -> tạo cùng cấp: parentId = parentId của nó;
 *   không có cha -> gốc (relation 'root'); có cha nhưng cha không có trong list ->
 *   not-found; còn lại -> sibling.
 * Hàm thuần, không sửa list đầu vào.
 */
export function computeCreateParentId(sourceId: string | null, list: MangaSeries[]): CreateParentResult {
  if (!sourceId) return { ok: true, parentId: null, relation: 'root' };

  const source = list.find((s) => s.id === sourceId);
  if (!source) return { ok: false, code: 'not-found', error: 'Không tìm thấy bộ đang mở.' };

  const isContainer = source.isGroup === true || getChildren(source.id, list).length > 0;
  if (isContainer) {
    return { ok: true, parentId: source.id, relation: 'child' };
  }

  if (!source.parentId) {
    return { ok: true, parentId: null, relation: 'root' };
  }

  if (!list.some((s) => s.id === source.parentId)) {
    return { ok: false, code: 'not-found', error: 'Không tìm thấy bộ cha.' };
  }

  return { ok: true, parentId: source.parentId, relation: 'sibling' };
}

export function computeMoveIntoGroup(
  seriesId: string,
  groupId: string,
  list: MangaSeries[],
  options?: { force?: boolean },
): MoveResult {
  const series = list.find((s) => s.id === seriesId);
  const group = list.find((s) => s.id === groupId);

  if (!series) return { ok: false, code: 'not-found', error: 'Không tìm thấy bộ truyện.', seriesList: list };
  if (!group) return { ok: false, code: 'not-found', error: 'Không tìm thấy bộ đích.', seriesList: list };
  if (seriesId === groupId) return { ok: false, code: 'self', error: 'Không thể đưa bộ vào chính nó.', seriesList: list };
  if (series.parentId === groupId) {
    return { ok: true, moved: series, previousParentId: series.parentId ?? null, seriesList: list };
  }
  if (!options?.force && series.parentId) {
    const currentGroupId = series.parentId;
    const currentGroup = list.find((s) => s.id === currentGroupId);
    return {
      ok: false,
      code: 'already-in-group',
      error: 'Bộ này đã thuộc một bộ khác.',
      currentGroupId,
      currentGroupName: currentGroup?.name,
      seriesList: list,
    };
  }
  if (isCyclic(seriesId, groupId, list)) {
    return { ok: false, code: 'cycle', error: 'Thao tác tạo vòng lặp.', seriesList: list };
  }

  const previousParentId = series.parentId ?? null;
  const moved: MangaSeries = { ...series, parentId: groupId };
  const seriesList = list.map((s) => (s.id === seriesId ? moved : s));
  return { ok: true, moved, previousParentId, seriesList };
}

export function computeDetachFromGroup(seriesId: string, list: MangaSeries[]): DetachResult {
  const series = list.find((s) => s.id === seriesId);
  if (!series) return { ok: false, code: 'not-found', error: 'Không tìm thấy bộ truyện.', seriesList: list };
  if (!series.parentId) return { ok: true, detached: series, seriesList: list };

  const detached: MangaSeries = { ...series, parentId: null };
  const seriesList = list.map((s) => (s.id === seriesId ? detached : s));
  return { ok: true, detached, seriesList };
}

export function computeDeleteSeries(
  seriesId: string,
  list: MangaSeries[],
  options: { deleteChildren: boolean },
): DeleteSeriesResult {
  const series = list.find((s) => s.id === seriesId);
  if (!series) return { ok: false, code: 'not-found', error: 'Không tìm thấy bộ truyện.', seriesList: list };

  const children = getChildren(seriesId, list);
  const descendants = getDescendants(seriesId, list);

  if (options.deleteChildren) {
    const removeIds = new Set([seriesId, ...descendants.map((d) => d.id)]);
    const seriesList = list.filter((s) => !removeIds.has(s.id));
    return {
      ok: true,
      deletedSeriesId: seriesId,
      deletedChildrenCount: descendants.length,
      promotedChildrenCount: 0,
      seriesList,
    };
  }

  // Giữ con: các con trực tiếp lên một cấp (về cha của node bị xóa; node gốc thì thành null).
  const childIds = new Set(children.map((c) => c.id));
  const newParentId = series.parentId ?? null;
  const seriesList = list
    .filter((s) => s.id !== seriesId)
    .map((s) => (childIds.has(s.id) ? { ...s, parentId: newParentId } : s));
  return {
    ok: true,
    deletedSeriesId: seriesId,
    deletedChildrenCount: 0,
    promotedChildrenCount: children.length,
    seriesList,
  };
}

/**
 * Tóm tắt thông tin cần thiết để hiển thị xác nhận trước khi xóa một bộ:
 * có tồn tại không, tên, số con trực tiếp, tổng con cháu và cha mới (nếu giữ con).
 */
export function getDeleteSummary(id: string, list: MangaSeries[]): DeleteSummary {
  const series = list.find((s) => s.id === id);
  if (!series) {
    return { found: false, name: '', directChildren: 0, descendants: 0, newParentId: null, newParentName: null };
  }
  const children = getChildren(id, list);
  const descendants = getDescendants(id, list);
  const newParentId = series.parentId ?? null;
  const newParentName = newParentId ? (list.find((s) => s.id === newParentId)?.name ?? null) : null;
  return {
    found: true,
    name: series.name,
    directChildren: children.length,
    descendants: descendants.length,
    newParentId,
    newParentName,
  };
}

/** Chuyển mã lỗi từ các compute* thành thông báo tiếng Việt hiển thị cho người dùng. */
export function groupErrorToMessage(code: GroupErrorCode): string {
  switch (code) {
    case 'not-found':
      return 'Không tìm thấy bộ truyện.';
    case 'self':
      return 'Không thể đưa bộ vào chính nó.';
    case 'cycle':
      return 'Thao tác tạo vòng lặp.';
    case 'already-in-group':
      return 'Bộ này đã thuộc một bộ khác.';
    case 'empty-name':
      return 'Tên bộ lớn không được để trống.';
    case 'duplicate-name':
      return 'Tên bộ lớn đã tồn tại.';
  }
}

export interface ApplyGroupDraftInput {
  seriesId: string;
  list: MangaSeries[];
  newGroupName?: string;
  parentId?: string | null;
  addedChildIds: string[];
  removedChildIds: string[];
}

export interface ApplyGroupDraftResult {
  ok: boolean;
  code?: GroupErrorCode;
  error?: string;
  seriesList: MangaSeries[];
  createdGroupId?: string;
  createdGroupName?: string;
  parentChanged: boolean;
  parentDescription?: string;
  removedCount: number;
  addedCount: number;
}

function collectDescendantIds(rootIds: string[], list: MangaSeries[]): Set<string> {
  const result = new Set<string>();
  const stack = [...rootIds];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (result.has(id)) continue;
    result.add(id);
    for (const child of getChildren(id, list)) stack.push(child.id);
  }
  return result;
}

/** Bộ đủ điều kiện làm cha: mọi bộ trừ chính nó và mọi con cháu (kể cả con đang thêm trong nháp). */
export function getEligibleParents(
  seriesId: string,
  list: MangaSeries[],
  addedChildIds: string[] = [],
): MangaSeries[] {
  const forbidden = collectDescendantIds([seriesId, ...addedChildIds], list);
  return list.filter((s) => !forbidden.has(s.id));
}

/** Bộ đủ điều kiện làm con: mọi bộ trừ chính nó, tổ tiên (kể cả cha đang chọn trong nháp) và con hiện có trong nháp. */
export function getEligibleChildren(
  seriesId: string,
  list: MangaSeries[],
  opts: { draftParentId?: string | null; removedChildIds?: string[]; addedChildIds?: string[] },
): MangaSeries[] {
  const removedSet = new Set(opts.removedChildIds ?? []);
  const addedSet = new Set(opts.addedChildIds ?? []);

  const currentChildIds = new Set<string>();
  for (const c of getChildren(seriesId, list)) {
    if (!removedSet.has(c.id)) currentChildIds.add(c.id);
  }
  for (const id of addedSet) currentChildIds.add(id);

  const forbidden = new Set<string>([seriesId]);
  for (const a of getAncestors(seriesId, list)) forbidden.add(a.id);
  if (opts.draftParentId) {
    forbidden.add(opts.draftParentId);
    for (const a of getAncestors(opts.draftParentId, list)) forbidden.add(a.id);
  }

  return list.filter((s) => !forbidden.has(s.id) && !currentChildIds.has(s.id));
}

/**
 * Áp dụng nháp cha/con (đổi cha, gỡ con, thêm con, tạo bộ lớn mới) lên danh sách.
 * Thứ tự: gỡ con TRƯỚC, rồi tạo bộ lớn mới (nếu có), rồi đổi cha, rồi thêm con —
 * để trường hợp "gỡ con X rồi đổi cha sang X" không bị chặn oan do vòng lặp.
 * Nếu bất kỳ bước nào lỗi thì trả về danh sách gốc (không đổi).
 */
export function applyGroupDraft(input: ApplyGroupDraftInput): ApplyGroupDraftResult {
  const { seriesId, list, newGroupName, parentId = null, addedChildIds, removedChildIds } = input;

  const fail = (code?: GroupErrorCode, error?: string): ApplyGroupDraftResult => ({
    ok: false,
    code,
    error,
    seriesList: list,
    parentChanged: false,
    removedCount: 0,
    addedCount: 0,
  });

  let working = list;
  let removedCount = 0;
  let addedCount = 0;
  let createdGroupId: string | undefined;
  let createdGroupName: string | undefined;
  let parentChanged = false;
  let parentDescription: string | undefined;

  // 1. Gỡ con trước.
  for (const childId of removedChildIds) {
    const det = computeDetachFromGroup(childId, working);
    if (!det.ok) return fail(det.code, det.error);
    working = det.seriesList;
    removedCount += 1;
  }

  // 2. Tạo bộ lớn mới (nếu có).
  if (newGroupName) {
    const created = computeCreateGroup(newGroupName, working);
    if (!created.ok || !created.group) return fail(created.code, created.error);
    working = created.seriesList;
    createdGroupId = created.group.id;
    createdGroupName = created.group.name;
  }

  const series = working.find((s) => s.id === seriesId);
  if (!series) return fail('not-found', 'Không tìm thấy bộ truyện.');

  // 3. Đổi cha.
  if (createdGroupId) {
    const moved = computeMoveIntoGroup(seriesId, createdGroupId, working, { force: true });
    if (!moved.ok) return fail(moved.code, moved.error);
    working = moved.seriesList;
    parentChanged = true;
    parentDescription = `Đưa vào bộ lớn "${createdGroupName}"`;
  } else if (parentId) {
    if (series.parentId !== parentId) {
      const moved = computeMoveIntoGroup(seriesId, parentId, working, { force: true });
      if (!moved.ok) return fail(moved.code, moved.error);
      working = moved.seriesList;
      parentChanged = true;
      const targetName = working.find((s) => s.id === parentId)?.name ?? '';
      parentDescription = `Chuyển sang bộ lớn "${targetName}"`;
    }
  } else {
    if (series.parentId) {
      const det = computeDetachFromGroup(seriesId, working);
      if (!det.ok) return fail(det.code, det.error);
      working = det.seriesList;
      parentChanged = true;
      parentDescription = 'Tách khỏi bộ lớn';
    }
  }

  // 4. Thêm con.
  for (const childId of addedChildIds) {
    const moved = computeMoveIntoGroup(childId, seriesId, working, { force: true });
    if (!moved.ok) return fail(moved.code, moved.error);
    working = moved.seriesList;
    addedCount += 1;
  }

  return {
    ok: true,
    seriesList: working,
    createdGroupId,
    createdGroupName,
    parentChanged,
    parentDescription,
    removedCount,
    addedCount,
  };
}
