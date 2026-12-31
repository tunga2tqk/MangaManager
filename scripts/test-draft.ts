import type { Chapter, ChapterStatus, MangaSeries, SpecialChapter } from '../types';
import {
  diffSeriesLists,
  netChanges,
  type HistoryMode,
  type PendingOp,
  type SeriesChange,
} from '../utils/opLog';
import { computeDeleteSeries } from '../utils/groupOps';
import { removeSpecialChapter, toggleChapterStatus, toggleSpecialChapterStatus } from '../utils/chapterOps';
import {
  applyAll,
  applyGroup,
  addGroup,
  assignSeriesToGroup,
  baseListOf,
  clearDraftGroupsState,
  countDraft,
  countDraftByGroup,
  describeDraftItem,
  DRAFT_UNASSIGNED_GROUP_ID,
  EMPTY_DRAFT_GROUPS,
  getDraftOps,
  getGroupLabel,
  getTagMovesForGroupMerge,
  getTagMovesForGroupMove,
  groupDraftItemsBySeries,
  groupIdForTag,
  groupTagOfId,
  listDraftGroupSeriesIds,
  listDraftItems,
  MAX_DRAFT_GROUPS,
  mergeGroups,
  mergeGroupsState,
  moveSeriesToGroup,
  nextGroupId,
  normalizeDeferredOps,
  parseDraft,
  rebaseDraftOps,
  relabelGroups,
  removeGroupAndRevert,
  removeGroupState,
  retagClusterInGroups,
  revertAll,
  revertChapter,
  revertGroup,
  revertSeries,
  revertSeriesInfo,
  revertSpecialChapter,
  sanitizeDraftGroups,
  serializeDraft,
  seriesComponent,
  splitDraftByTags,
  touchedDraftItems,
  validateGroups,
  type DraftGroupsState,
  type DraftItem,
} from '../utils/draftOps';

let passed = 0;
let failed = 0;

function assert(condition: boolean, label: string): void {
  if (condition) {
    passed += 1;
    console.log(`✓ ${label}`);
  } else {
    failed += 1;
    console.log(`✗ ${label}`);
  }
}

function makeSeries(partial: Partial<MangaSeries> & { id: string }): MangaSeries {
  return { name: partial.id, totalChapters: 0, chapters: [], ...partial } as MangaSeries;
}

function ch(number: number, status: ChapterStatus = 'missing'): Chapter {
  return { number, status };
}

function spc(id: string, name: string = id, status: ChapterStatus = 'missing'): SpecialChapter {
  return { id, name, status };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.freeze(value);
    for (const key of Object.keys(value as object)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

function sameList(a: MangaSeries[], b: MangaSeries[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function contentOf(s: MangaSeries): string {
  const { coverImageUri, galleryImageUris, ...rest } = s;
  return JSON.stringify(rest);
}

function sameContent(a: MangaSeries[], b: MangaSeries[]): boolean {
  return JSON.stringify(a.map(contentOf)) === JSON.stringify(b.map(contentOf));
}

function noDanglingParent(list: MangaSeries[]): boolean {
  const ids = new Set(list.map((s) => s.id));
  return list.every((s) => !s.parentId || ids.has(s.parentId));
}

function mkOp(
  id: string,
  label: string,
  changes: SeriesChange[],
  mode: HistoryMode = 'deferred',
): PendingOp {
  return { id, label, at: 0, historyMode: mode, changes };
}

function opBetween(
  id: string,
  label: string,
  before: MangaSeries[],
  after: MangaSeries[],
  mode: HistoryMode = 'deferred',
): PendingOp {
  return mkOp(id, label, diffSeriesLists(before, after), mode);
}

function mulberry32(seed: number): () => number {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function toggleIn(list: MangaSeries[], seriesId: string, chapterNumber: number): MangaSeries[] {
  return list.map((s) =>
    s.id === seriesId ? (toggleChapterStatus(s, chapterNumber) ?? s) : s,
  );
}

function toggleSpecialIn(list: MangaSeries[], seriesId: string, specialId: string): MangaSeries[] {
  return list.map((s) =>
    s.id === seriesId ? (toggleSpecialChapterStatus(s, specialId) ?? s) : s,
  );
}

// ---------- Đếm mục nháp ----------

const emptyList: MangaSeries[] = [];
assert(getDraftOps([]).length === 0, 'đếm: getDraftOps rỗng => []');
assert(listDraftItems(emptyList, []).length === 0, 'đếm: listDraftItems rỗng => []');
assert(countDraft(emptyList, []) === 0, 'đếm: countDraft rỗng => 0');

const sBase = makeSeries({
  id: 's1',
  totalChapters: 3,
  chapters: [ch(1), ch(2), ch(3)],
  specialChapters: [spc('sp1', 'ĐB1')],
});
const sOn1 = toggleIn([sBase], 's1', 1)[0];
const sOn1Off1 = toggleIn([sOn1], 's1', 1)[0];
const toggleOnOp = opBetween('op-on', 'bật 1', [sBase], [sOn1]);
const toggleOffOp = opBetween('op-off', 'tắt 1', [sOn1], [sOn1Off1]);
assert(
  listDraftItems([sOn1Off1], [toggleOnOp, toggleOffOp]).length === 0,
  'đếm: bật rồi tắt cùng tập => 0',
);

const createdSeries = makeSeries({ id: 'new1', name: 'Mới', totalChapters: 1, chapters: [ch(1)] });
const withCreated = [...[sBase], createdSeries];
const createOp = opBetween('op-create', 'tạo', [sBase], withCreated);
const deleteOp = opBetween('op-delete', 'xóa', withCreated, [sBase]);
assert(
  listDraftItems([sBase], [createOp, deleteOp]).length === 0,
  'đếm: tạo rồi xóa bộ => 0',
);

assert(
  listDraftItems(withCreated, [createOp]).length === 1 &&
    listDraftItems(withCreated, [createOp])[0].kind === 'series-created',
  'đếm: bộ tạo mới => đúng 1 mục series-created (không liệt kê tập)',
);

const baseWithTwo = [sBase, makeSeries({ id: 's2', totalChapters: 1, chapters: [ch(1)] })];
const delOp = opBetween('op-del-s2', 'xóa s2', baseWithTwo, [sBase]);
const delItems = listDraftItems([sBase], [delOp]);
assert(
  delItems.length === 1 && delItems[0].kind === 'series-deleted' && delItems[0].seriesId === 's2',
  'đếm: bộ bị xóa => đúng 1 mục series-deleted',
);

const sRenamed = makeSeries({ id: 's1', name: 'Đổi tên', totalChapters: 3, chapters: [ch(1), ch(2), ch(3)], specialChapters: [spc('sp1', 'ĐB1')] });
const renameOp = opBetween('op-rename', 'sửa tên', [sBase], [sRenamed]);
const renameItems = listDraftItems([sRenamed], [renameOp]);
assert(
  renameItems.length === 1 && renameItems[0].kind === 'series-info',
  'đếm: đổi tên => đúng 1 mục series-info',
);

const sChOwned = makeSeries({
  id: 's1',
  totalChapters: 3,
  chapters: [ch(1, 'owned'), ch(2), ch(3)],
  specialChapters: [spc('sp1', 'ĐB1')],
});
const chOp = opBetween('op-ch', 'bật 1', [sBase], [sChOwned]);
const chItems = listDraftItems([sChOwned], [chOp]);
assert(
  chItems.length === 1 && chItems[0].kind === 'chapter' && (chItems[0] as { key: number }).key === 1,
  'đếm: đổi tập thường => 1 mục chapter key = số tập',
);

const sSpOwned = makeSeries({
  id: 's1',
  totalChapters: 3,
  chapters: [ch(1), ch(2), ch(3)],
  specialChapters: [spc('sp1', 'ĐB1', 'owned')],
});
const spOp = opBetween('op-sp', 'bật sp1', [sBase], [sSpOwned]);
const spItems = listDraftItems([sSpOwned], [spOp]);
assert(
  spItems.length === 1 && spItems[0].kind === 'special-chapter' && (spItems[0] as { key: string }).key === 'sp1',
  'đếm: đổi tập đặc biệt => 1 mục special-chapter key = id',
);

assert(countDraft([sChOwned], [chOp]) === listDraftItems([sChOwned], [chOp]).length, 'đếm: countDraft == listDraftItems.length');

const nowOp = mkOp('op-now', 'ngay', diffSeriesLists([sBase], [sChOwned]), 'now');
assert(listDraftItems([sChOwned], [nowOp]).length === 0, 'đếm: op now không tính là nháp');

const noneOp = mkOp('op-none', 'ảnh', diffSeriesLists([sBase], [{ ...sBase, coverImageUri: 'x.jpg' }]), 'none');
assert(listDraftItems([{ ...sBase, coverImageUri: 'x.jpg' }], [noneOp]).length === 0, 'đếm: op none (ảnh) không tính là nháp');

const groupsForCount: DraftGroupsState = {
  mode: 'groups',
  groups: [{ id: 'g1' }, { id: 'g2' }],
  seriesToGroup: { s1: 'g1' },
};
const countByGroup = countDraftByGroup([sChOwned], [chOp], groupsForCount);
assert(countByGroup['g1'] === 1 && (countByGroup['g2'] ?? 0) === 0, 'đếm: countDraftByGroup gán đúng nhóm');
const unassigned = countDraftByGroup([sChOwned], [chOp], { ...EMPTY_DRAFT_GROUPS });
assert(unassigned[DRAFT_UNASSIGNED_GROUP_ID] === 1, 'đếm: chưa xếp nhóm tính vào key unassigned');

// ---------- Nhóm ----------

const g0 = clone(EMPTY_DRAFT_GROUPS);
const gA = addGroup(g0, 'g1');
assert(gA.mode === 'groups' && gA.groups.length === 2 && gA.groups[0].id === 'g1' && gA.groups[1].id === 'g2', 'nhóm: thêm nhóm đầu từ none => 2 nhóm g1, g2 (I, II)');

const gB = addGroup(gA, 'g3');
const gC = addGroup(gB, 'g4');
const gD = addGroup(gC, 'g5');
assert(
  gD.groups.length === 5 && gD.groups.map((x) => x.id).join(',') === 'g1,g2,g3,g4,g5',
  'nhóm: thêm tới tối đa 5 nhóm (sắp theo nhãn)',
);
const gE = addGroup(gD, 'g6');
assert(gE.groups.length === 5 && !gE.groups.some((x) => x.id === 'g6'), 'nhóm: thêm nhóm thứ 6 là no-op');

const removedMiddle = removeGroupState(gD, 'g2');
assert(
  removedMiddle.groups.length === 4 && removedMiddle.groups.map((x) => x.id).join(',') === 'g1,g3,g4,g5',
  'nhóm: xóa nhóm giữa => còn lại sắp theo nhãn',
);
assert(getGroupLabel(removedMiddle, 'g3') === 'III', 'nhóm: getGroupLabel theo id cố định sau khi xóa giữa');

const removedLast = removeGroupState(gD, 'g5');
assert(removedLast.groups.length === 4 && removedLast.groups[removedLast.groups.length - 1].id === 'g4', 'nhóm: xóa nhóm cuối');

const twoOnly = removeGroupState(gA, 'g1');
assert(
  twoOnly.mode === 'groups' && twoOnly.groups.length === 1 && twoOnly.groups[0].id === 'g2' && Object.keys(twoOnly.seriesToGroup).length === 0,
  'nhóm: xóa 1 trong 2 nhóm => còn 1 nhóm giữ mode groups',
);

const gEmptyKept: DraftGroupsState = { mode: 'groups', groups: [{ id: 'g1' }, { id: 'g3' }, { id: 'g2' }], seriesToGroup: { a: 'g1' } };
const gRemoveY = removeGroupState(gEmptyKept, 'g3');
assert(
  gRemoveY.groups.length === 2 && gRemoveY.groups.map((x) => x.id).join(',') === 'g1,g2' && gRemoveY.seriesToGroup['a'] === 'g1',
  'nhóm: nhóm rỗng được giữ, xóa nhóm giữa rỗng không đụng seriesToGroup khác, còn lại sắp theo nhãn',
);

const gNoopRemove = removeGroupState(gD, 'NOPE');
assert(gNoopRemove === gD, 'nhóm: xóa nhóm không tồn tại là no-op');

const gNoopMerge = mergeGroupsState(gD, 'NOPE', 'g1');
assert(gNoopMerge === gD, 'nhóm: gộp nhóm không tồn tại là no-op');

const merged = mergeGroups(gA, 'g1', 'g2');
assert(
  merged.mode === 'groups' && merged.groups.length === 1 && merged.groups[0].id === 'g2',
  'nhóm: gộp 2 nhóm còn 1 => giữ mode groups',
);
assert(!('activeGroupId' in twoOnly) && !('activeGroupId' in merged), 'nhóm: xóa/gộp không còn khóa activeGroupId');

// Xóa nhóm cuối cùng → 0 nhóm → về 'none'.
const oneGroupOnly: DraftGroupsState = { mode: 'groups', groups: [{ id: 'g2' }], seriesToGroup: { a: 'g2' } };
const removedLastOnly = removeGroupState(oneGroupOnly, 'g2');
assert(removedLastOnly.mode === 'none' && removedLastOnly.groups.length === 0 && Object.keys(removedLastOnly.seriesToGroup).length === 0, 'nhóm: xóa nhóm cuối cùng => về none');

// "Không chia" (clearDraftGroupsState) → 'none', seriesToGroup rỗng.
const cleared = clearDraftGroupsState();
assert(cleared.mode === 'none' && cleared.groups.length === 0 && Object.keys(cleared.seriesToGroup).length === 0, 'nhóm: clearDraftGroupsState (Không chia) => none, seriesToGroup rỗng');

const labels = [getGroupLabel(gD, 'g1'), getGroupLabel(gD, 'g2'), getGroupLabel(gD, 'g3'), getGroupLabel(gD, 'g4'), getGroupLabel(gD, 'g5')];
assert(labels.join(',') === 'I,II,III,IV,V', 'nhóm: nhãn I..V theo id g1..g5');
assert(getGroupLabel(gD, 'NOPE') === null, 'nhóm: nhãn nhóm không tồn tại => null');

const relabeled = relabelGroups({ mode: 'groups', groups: [{ id: 'g2' }, { id: 'g1' }, { id: 'g1' }, { id: 'NOPE' }], seriesToGroup: { a: 'g1', b: 'NOPE' } });
assert(
  relabeled.groups.map((x) => x.id).join(',') === 'g1,g2' &&
    relabeled.seriesToGroup['a'] === 'g1' &&
    relabeled.seriesToGroup['b'] === undefined,
  'nhóm: relabel bỏ id không hợp lệ/trùng, sắp theo nhãn, dọn seriesToGroup trỏ nhóm không tồn tại',
);


// ---------- Cụm cha-con ----------

const parentBase = makeSeries({ id: 'p', name: 'P', totalChapters: 0, chapters: [] });
const parentRenamed = makeSeries({ id: 'p', name: 'P-đổi', totalChapters: 0, chapters: [] });
const childNew = makeSeries({ id: 'c-new', name: 'Con mới', parentId: 'p', totalChapters: 1, chapters: [ch(1)] });
const pcList = [parentRenamed, childNew];
const pcOp = opBetween('op-pc', 'tạo con dưới cha nháp', [parentBase], pcList);
const compChild = seriesComponent(pcList, [pcOp], 'c-new');
assert(compChild.includes('p') && compChild.includes('c-new'), 'cụm: con tạo mới dưới cha nháp => cùng cụm');

const oldChild = makeSeries({ id: 'old-child', name: 'Con cũ', totalChapters: 0, chapters: [] });
const newParent = makeSeries({ id: 'new-parent', name: 'Cha mới', totalChapters: 0, chapters: [], isGroup: true });
const oldChildMoved = { ...oldChild, parentId: 'new-parent' };
const moveToNewOp = opBetween('op-move', 'chuyển con cũ vào cha mới', [oldChild], [oldChildMoved, newParent]);
const compOld = seriesComponent([oldChildMoved, newParent], [moveToNewOp], 'old-child');
assert(compOld.includes('new-parent') && compOld.includes('old-child'), 'cụm: bộ cũ chuyển vào cha tạo mới => cùng cụm');

const gParent = makeSeries({ id: 'g', name: 'G', isGroup: true, totalChapters: 0, chapters: [] });
const midParent = makeSeries({ id: 'mid', name: 'Mid', parentId: 'g', totalChapters: 0, chapters: [] });
const leaf = makeSeries({ id: 'leaf', name: 'Lá', parentId: 'mid', totalChapters: 0, chapters: [] });
const treeBase = [gParent, midParent, leaf];
const deleteMid = computeDeleteSeries('mid', treeBase, { deleteChildren: false }).seriesList;
const delMidOp = opBetween('op-del-mid', 'xóa cha kéo con lên', treeBase, deleteMid);
const compLeaf = seriesComponent(deleteMid, [delMidOp], 'leaf');
assert(compLeaf.includes('mid') && compLeaf.includes('leaf') && !compLeaf.includes('g'), 'cụm: cha bị xóa kéo con lên => cùng cụm (không gồm ông)');

// moveSeriesToGroup chuyển cả cụm
const clusterGroups: DraftGroupsState = { mode: 'groups', groups: [{ id: 'G1' }, { id: 'G2' }], seriesToGroup: { p: 'G1', 'c-new': 'G1' } };
const movedCluster = moveSeriesToGroup(pcList, [pcOp], clusterGroups, 'p', 'G2');
assert(movedCluster.seriesToGroup['p'] === 'G2' && movedCluster.seriesToGroup['c-new'] === 'G2', 'cụm: chuyển cha thì cả cụm đi theo');

// validateGroups bắt vi phạm cố tình dựng
const violating: DraftGroupsState = { mode: 'groups', groups: [{ id: 'G1' }, { id: 'G2' }], seriesToGroup: { p: 'G1', 'c-new': 'G2' } };
const violations = validateGroups(pcList, [pcOp], violating);
assert(violations.length === 1 && violations[0].groups.length === 2, 'cụm: validateGroups bắt vi phạm cố tình dựng');

// assign: bộ đã có nhóm giữ nguyên nhóm khi sửa tiếp
const assigned = assignSeriesToGroup(pcList, [pcOp], clusterGroups, 'p');
assert(assigned.seriesToGroup['p'] === 'G1', 'cụm: bộ đã có nhóm giữ nguyên nhóm');

// assign: bộ mới theo nhãn của bộ (thiếu nhãn => nhóm 1)
const noGroupState: DraftGroupsState = { mode: 'groups', groups: [{ id: 'g1' }, { id: 'g2' }], seriesToGroup: {} };
const assignedNew = assignSeriesToGroup([sChOwned], [chOp], noGroupState, 's1');
assert(assignedNew.seriesToGroup['s1'] === 'g1', 'cụm: bộ mới vào nhóm theo nhãn (thiếu => nhóm 1)');

// ---------- Hoàn nguyên tập ----------

const sTwoOwned = makeSeries({
  id: 's1',
  totalChapters: 3,
  chapters: [ch(1, 'owned'), ch(2, 'owned'), ch(3)],
  specialChapters: [spc('sp1', 'ĐB1')],
});
const sBothOp1 = opBetween('op-b1', 'bật 1', [sBase], [sChOwned]);
const sBothOp2 = opBetween('op-b2', 'bật 2', [sChOwned], [sTwoOwned]);
const revertCh1 = revertChapter([sTwoOwned], [sBothOp1, sBothOp2], 's1', 1);
assert(
  revertCh1.list.find((s) => s.id === 's1')?.chapters.find((c) => c.number === 1)?.status === 'missing' &&
    revertCh1.list.find((s) => s.id === 's1')?.chapters.find((c) => c.number === 2)?.status === 'owned',
  'revert tập: revert một tập không đụng tập khác',
);

const sCh1OwnedSp1Owned = makeSeries({
  id: 's1',
  totalChapters: 3,
  chapters: [ch(1, 'owned'), ch(2), ch(3)],
  specialChapters: [spc('sp1', 'ĐB1', 'owned')],
});
const sChOp = opBetween('op-c1', 'bật tập 1', [sBase], [sChOwned]);
const sSpOp = opBetween('op-s1', 'bật sp1', [sChOwned], [sCh1OwnedSp1Owned]);
const revertSp = revertSpecialChapter([sCh1OwnedSp1Owned], [sChOp, sSpOp], 's1', 'sp1');
const revertSpSeries = revertSp.list.find((s) => s.id === 's1')!;
assert(
  revertSpSeries.specialChapters?.find((c) => c.id === 'sp1')?.status === 'missing' &&
    revertSpSeries.chapters.find((c) => c.number === 1)?.status === 'owned',
  'revert tập: revert tập đặc biệt không đụng tập thường',
);

const sAddedCh = makeSeries({ id: 's1', totalChapters: 3, chapters: [ch(1), ch(2), ch(3), ch(4)] });
const addChOp = opBetween('op-add', 'thêm tập 4', [sBase], [sAddedCh]);
const revertAdd = revertChapter([sAddedCh], [addChOp], 's1', 4);
assert(
  !revertAdd.list.find((s) => s.id === 's1')?.chapters.some((c) => c.number === 4),
  'revert tập: tập mới thêm bị bỏ',
);

const sRemovedCh = makeSeries({ id: 's1', totalChapters: 3, chapters: [ch(1), ch(3)] });
const removeChOp = opBetween('op-rm', 'xóa tập 2', [sBase], [sRemovedCh]);
const revertRemove = revertChapter([sRemovedCh], [removeChOp], 's1', 2);
const revertRemoveSeries = revertRemove.list.find((s) => s.id === 's1')!;
assert(
  revertRemoveSeries.chapters.map((c) => c.number).join(',') === '1,2,3',
  'revert tập: tập bị xóa được thêm lại đúng vị trí',
);

const sAllOwned = makeSeries({
  id: 's1',
  totalChapters: 3,
  chapters: [ch(1, 'owned'), ch(2, 'owned'), ch(3)],
  specialChapters: [spc('sp1', 'ĐB1')],
});
const allOps = [opBetween('op-a1', 'bật 1', [sBase], [sChOwned]), opBetween('op-a2', 'bật 2', [sChOwned], [sAllOwned])];
let revertAllList = [sAllOwned];
let revertAllOps = allOps;
revertAllList = revertChapter(revertAllList, revertAllOps, 's1', 1).list;
revertAllOps = revertChapter(revertAllList, revertAllOps, 's1', 1).ops;
revertAllList = revertChapter(revertAllList, revertAllOps, 's1', 2).list;
revertAllOps = revertChapter(revertAllList, revertAllOps, 's1', 2).ops;
assert(listDraftItems(revertAllList, revertAllOps).length === 0, 'revert tập: revert hết tập thì mục biến mất');

// ---------- Hoàn nguyên bộ/nhóm ----------

const s1Base = makeSeries({ id: 's1', totalChapters: 1, chapters: [ch(1)] });
const s2Base = makeSeries({ id: 's2', totalChapters: 1, chapters: [ch(1)] });
const s1On = makeSeries({ id: 's1', totalChapters: 1, chapters: [ch(1, 'owned')] });
const s2On = makeSeries({ id: 's2', totalChapters: 1, chapters: [ch(1, 'owned')] });
const twoList = [s1Base, s2Base];
const twoOn = [s1On, s2On];
const twoOp = opBetween('op-two', 'bật cả hai', twoList, twoOn);
const revS1 = revertSeries(twoOn, [twoOp], 's1');
assert(
  revS1.list.find((s) => s.id === 's1')?.chapters[0].status === 'missing' &&
    revS1.list.find((s) => s.id === 's2')?.chapters[0].status === 'owned',
  'revert bộ: revertSeries chỉ đúng một bộ',
);

const createdNew2 = makeSeries({ id: 'new2', name: 'Mới 2', totalChapters: 1, chapters: [ch(1)] });
const createNew2Op = opBetween('op-new2', 'tạo', [s1Base], [s1Base, createdNew2]);
const revCreate = revertSeries([s1Base, createdNew2], [createNew2Op], 'new2');
assert(!revCreate.list.some((s) => s.id === 'new2'), 'revert bộ: bộ tạo mới bị xóa');

const threeList = [s1Base, s2Base, makeSeries({ id: 's3', totalChapters: 1, chapters: [ch(1)] })];
const twoOfThree = [s1Base, makeSeries({ id: 's3', totalChapters: 1, chapters: [ch(1)] })];
const delS2Op = opBetween('op-del2', 'xóa s2', threeList, twoOfThree);
const revDel = revertSeries(twoOfThree, [delS2Op], 's2');
assert(revDel.list.map((s) => s.id).join(',') === 's1,s2,s3', 'revert bộ: bộ bị xóa trở lại đúng indexBefore');

const revDelMid = revertSeries(deleteMid, [delMidOp], 'mid');
assert(
  revDelMid.list.find((s) => s.id === 'leaf')?.parentId === 'mid' &&
    revDelMid.list.find((s) => s.id === 'mid') !== undefined,
  'revert bộ: xóa cha có con kéo lên => revert khôi phục cả parentId của con',
);


// ---------- Hoàn nguyên nhóm ----------

const twoGroupState: DraftGroupsState = { mode: 'groups', groups: [{ id: 'g1' }, { id: 'g2' }], seriesToGroup: { s1: 'g1', s2: 'g2' } };
const revG1 = revertGroup(twoOn, [twoOp], twoGroupState, 'g1');
assert(
  revG1.list.find((s) => s.id === 's1')?.chapters[0].status === 'missing' &&
    revG1.list.find((s) => s.id === 's2')?.chapters[0].status === 'owned',
  'revert nhóm: revertGroup không đụng bộ ngoài nhóm',
);

const baseOldChild = makeSeries({ id: 'oc', name: 'Con cũ', totalChapters: 0, chapters: [] });
const createdParent = makeSeries({ id: 'np', name: 'Cha mới', isGroup: true, totalChapters: 0, chapters: [] });
const movedChild = { ...baseOldChild, parentId: 'np' };
const parentChildList = [movedChild, createdParent];
const parentChildOp = opBetween('op-np', 'tạo cha mới + con', [baseOldChild], parentChildList);
const parentChildGroups: DraftGroupsState = { mode: 'groups', groups: [{ id: 'g1' }, { id: 'g2' }], seriesToGroup: { np: 'g1', oc: 'g1' } };
const revParentChild = revertGroup(parentChildList, [parentChildOp], parentChildGroups, 'g1');
assert(
  !revParentChild.list.some((s) => s.id === 'np') &&
    revParentChild.list.find((s) => s.id === 'oc')?.parentId === undefined,
  'revert nhóm: nhóm có cha tạo mới + con => hoàn nguyên cả hai',
);

const emptyGroupState: DraftGroupsState = { mode: 'groups', groups: [{ id: 'g1' }, { id: 'g2' }], seriesToGroup: { s1: 'g1' } };
const revEmpty = revertGroup(twoOn, [twoOp], emptyGroupState, 'g2');
assert(sameList(revEmpty.list, twoOn) && revEmpty.ops.length === 1, 'revert nhóm: nhóm rỗng là no-op');

const removeRevert = removeGroupAndRevert(twoOn, [twoOp], twoGroupState, 'g1');
assert(
  removeRevert.groups.mode === 'groups' && removeRevert.groups.groups.length === 1 && removeRevert.groups.groups[0].id === 'g2' &&
    removeRevert.list.find((s) => s.id === 's1')?.chapters[0].status === 'missing',
  'revert nhóm: removeGroupAndRevert hoàn nguyên + xóa nhóm, còn 1 nhóm giữ mode groups',
);

// ---------- ẢNH ----------

const sWithOldImage = makeSeries({ id: 'img1', totalChapters: 1, chapters: [ch(1)], coverImageUri: 'old.jpg' });
const sWithNewImage = makeSeries({ id: 'img1', totalChapters: 1, chapters: [ch(1, 'owned')], coverImageUri: 'new.jpg' });
const sNewImageOnly = makeSeries({ id: 'img1', totalChapters: 1, chapters: [ch(1)], coverImageUri: 'new.jpg' });
const imageToggleOp = opBetween('op-img-toggle', 'bật 1', [sWithOldImage], [sWithNewImage]);
const imageNoneOp = mkOp('op-img', 'đổi ảnh', diffSeriesLists([{ ...sWithOldImage, chapters: [ch(1, 'owned')] }], [sWithNewImage]), 'none');

const revImg = revertSeries([sWithNewImage], [imageToggleOp, imageNoneOp], 'img1');
assert(
  revImg.list.find((s) => s.id === 'img1')?.coverImageUri === 'new.jpg' &&
    revImg.list.find((s) => s.id === 'img1')?.chapters[0].status === 'missing',
  'ảnh: revertSeries giữ ảnh hiện tại, không kéo về cũ',
);

const sRenamedImg = makeSeries({ id: 'img1', name: 'Đổi', totalChapters: 1, chapters: [ch(1)], coverImageUri: 'new.jpg' });
const renameImgOp = opBetween('op-img-rename', 'sửa tên', [sNewImageOnly], [sRenamedImg]);
const revImgInfo = revertSeriesInfo([sRenamedImg], [renameImgOp], 'img1');
assert(
  revImgInfo.list.find((s) => s.id === 'img1')?.coverImageUri === 'new.jpg' &&
    revImgInfo.list.find((s) => s.id === 'img1')?.name === 'img1',
  'ảnh: revertSeriesInfo giữ ảnh hiện tại',
);

const revImgChapter = revertChapter([sWithNewImage], [imageToggleOp, imageNoneOp], 'img1', 1);
assert(
  revImgChapter.list.find((s) => s.id === 'img1')?.coverImageUri === 'new.jpg',
  'ảnh: revertChapter giữ ảnh hiện tại',
);

const imgGroupState: DraftGroupsState = { mode: 'groups', groups: [{ id: 'g1' }, { id: 'g2' }], seriesToGroup: { img1: 'g1' } };
const revImgGroup = revertGroup([sWithNewImage], [imageToggleOp, imageNoneOp], imgGroupState, 'g1');
assert(
  revImgGroup.list.find((s) => s.id === 'img1')?.coverImageUri === 'new.jpg' &&
    revImgGroup.list.find((s) => s.id === 'img1')?.chapters[0].status === 'missing',
  'ảnh: revertGroup giữ ảnh hiện tại',
);

const imgItems = listDraftItems([sWithNewImage], [imageToggleOp, imageNoneOp]);
assert(imgItems.length === 1 && imgItems[0].kind === 'chapter', 'ảnh: ảnh không xuất hiện trong listDraftItems');

// ---------- Nhãn nhóm (groupTag) đối xứng với ảnh ----------

// (a) đổi nhãn một mình (history 'none') không sinh mục nháp / không viền vàng.
const tagOnlyBefore = makeSeries({ id: 'tag-only', name: 'A', totalChapters: 1, chapters: [ch(1)] });
const tagOnlyAfter = makeSeries({ id: 'tag-only', name: 'A', totalChapters: 1, chapters: [ch(1)], groupTag: 3 });
const tagOnlyNoneOp = mkOp('op-tag-only', 'đổi nhãn', diffSeriesLists([tagOnlyBefore], [tagOnlyAfter]), 'none');
assert(listDraftItems([tagOnlyAfter], [tagOnlyNoneOp]).length === 0, 'nhãn: đổi nhãn một mình (none) không sinh mục nháp');
assert(touchedDraftItems([tagOnlyAfter], [tagOnlyNoneOp]).seriesIds.size === 0, 'nhãn: đổi nhãn một mình không bị chạm');

// (b) op nháp thật (đổi tên) + đổi nhãn: vẫn bị chạm vì đổi tên thật, mục nháp không tính nhãn.
const tagBothBase = makeSeries({ id: 'tag-both', name: 'A', totalChapters: 1, chapters: [ch(1)] });
const tagBothRenamed = makeSeries({ id: 'tag-both', name: 'Đổi', totalChapters: 1, chapters: [ch(1)] });
const tagBothAfter = makeSeries({ id: 'tag-both', name: 'Đổi', totalChapters: 1, chapters: [ch(1)], groupTag: 3 });
const tagBothOps = [
  opBetween('op-tag-both', 'sửa tên', [tagBothBase], [tagBothRenamed], 'deferred'),
  mkOp('op-tag-both-none', 'đổi nhãn', diffSeriesLists([tagBothRenamed], [tagBothAfter]), 'none'),
];
const tagBothItems = listDraftItems([tagBothAfter], tagBothOps);
assert(tagBothItems.length === 1 && tagBothItems[0].kind === 'series-info' && tagBothItems[0].seriesId === 'tag-both', 'nhãn: op thật + đổi nhãn vẫn 1 mục series-info');
assert(touchedDraftItems([tagBothAfter], tagBothOps).seriesIds.has('tag-both'), 'nhãn: op thật + đổi nhãn vẫn bị chạm');

// (c) normalizeDeferredOps: op 'none' đổi nhãn không thành deferred; op deferred thật vẫn giữ.
const tagNorm = normalizeDeferredOps(tagBothOps);
assert(tagNorm.filter((o) => o.historyMode === 'deferred').length === 1, 'nhãn: normalize giữ 1 op deferred thật, nhãn không thành deferred');
assert(tagNorm.some((o) => o.historyMode === 'none'), 'nhãn: normalize giữ op none (nhãn dính)');

// (d) revert giữ nhãn hiện tại (before nhãn 1, hiện tại 3 => vẫn 3).
const tagRevBase = makeSeries({ id: 'tag-rev', name: 'A', totalChapters: 1, chapters: [ch(1)], groupTag: 1 });
const tagRevAfter = makeSeries({ id: 'tag-rev', name: 'Đổi', totalChapters: 1, chapters: [ch(1)], groupTag: 3 });
const tagRevOp = opBetween('op-tag-rev', 'sửa tên', [tagRevBase], [tagRevAfter], 'deferred');

const revTagInfo = revertSeriesInfo([tagRevAfter], [tagRevOp], 'tag-rev');
assert(
  revTagInfo.list.find((s) => s.id === 'tag-rev')?.groupTag === 3 && revTagInfo.list.find((s) => s.id === 'tag-rev')?.name === 'A',
  'nhãn: revertSeriesInfo giữ nhãn hiện tại 3',
);
const revTagSeries = revertSeries([tagRevAfter], [tagRevOp], 'tag-rev');
assert(revTagSeries.list.find((s) => s.id === 'tag-rev')?.groupTag === 3, 'nhãn: revertSeries giữ nhãn hiện tại 3');
const revTagAll = revertAll([tagRevAfter], [tagRevOp]);
assert(
  revTagAll.list.find((s) => s.id === 'tag-rev')?.groupTag === 3 && revTagAll.list.find((s) => s.id === 'tag-rev')?.name === 'A',
  'nhãn: revertAll giữ nhãn hiện tại 3',
);
const tagGroupState: DraftGroupsState = { mode: 'groups', groups: [{ id: 'g1' }], seriesToGroup: { 'tag-rev': 'g1' } };
const revTagGroup = revertGroup([tagRevAfter], [tagRevOp], tagGroupState, 'g1');
assert(revTagGroup.list.find((s) => s.id === 'tag-rev')?.groupTag === 3, 'nhãn: revertGroup giữ nhãn hiện tại 3');
const revTagRemove = removeGroupAndRevert([tagRevAfter], [tagRevOp], tagGroupState, 'g1');
assert(revTagRemove.list.find((s) => s.id === 'tag-rev')?.groupTag === 3, 'nhãn: removeGroupAndRevert giữ nhãn hiện tại 3');

// (e) nhãn hiện tại thiếu khóa => kết quả vẫn thiếu khóa (không groupTag undefined).
const tagMissBase = makeSeries({ id: 'tag-miss', name: 'A', totalChapters: 1, chapters: [ch(1)], groupTag: 1 });
const tagMissAfter = makeSeries({ id: 'tag-miss', name: 'Đổi', totalChapters: 1, chapters: [ch(1)] });
const tagMissOp = opBetween('op-tag-miss', 'sửa tên', [tagMissBase], [tagMissAfter], 'deferred');
const revTagMiss = revertAll([tagMissAfter], [tagMissOp]);
assert(!('groupTag' in revTagMiss.list[0]), 'nhãn: revertAll giữ thiếu khóa (không có khóa groupTag)');
assert(!('groupTag' in revertSeriesInfo([tagMissAfter], [tagMissOp], 'tag-miss').list.find((s) => s.id === 'tag-miss')!), 'nhãn: revertSeriesInfo giữ thiếu khóa (không groupTag undefined)');


// ---------- Xóa tập đặc biệt (hàm thuần + nháp) ----------

// (c) removeSpecialChapter: xóa đúng một tập, tập khác giữ tham chiếu, id không tồn tại, giữ groupTag + ảnh.
const rmBase = makeSeries({
  id: 'rm-s',
  name: 'RM',
  totalChapters: 0,
  chapters: [],
  specialChapters: [spc('rm-sp1', 'SP1', 'owned'), spc('rm-sp2', 'SP2')],
  groupTag: 3,
  coverImageUri: 'cover://rm',
});
const rmRes = removeSpecialChapter(rmBase, 'rm-sp1');
assert(rmRes !== rmBase, 'removeSpecialChapter: xóa tạo bản sao mới');
assert(rmRes.specialChapters?.length === 1 && rmRes.specialChapters[0].id === 'rm-sp2', 'removeSpecialChapter: chỉ còn tập sp2');
assert(rmRes.specialChapters?.[0] === rmBase.specialChapters?.[1], 'removeSpecialChapter: tập khác giữ tham chiếu');
assert(rmRes.groupTag === 3 && rmRes.coverImageUri === 'cover://rm', 'removeSpecialChapter: giữ groupTag và ảnh');
assert(removeSpecialChapter(rmBase, 'khong-co') === rmBase, 'removeSpecialChapter: id không tồn tại => cùng tham chiếu');

const rmNoTag = makeSeries({ id: 'rm-s2', specialChapters: [spc('x', 'X')] });
assert(!('groupTag' in removeSpecialChapter(rmNoTag, 'x')), 'removeSpecialChapter: bộ không có groupTag vẫn không có khóa');

// (d) Xóa tập đặc biệt trong nháp rồi revert => tập trở lại đúng count và vị trí; applyAll chốt đúng 1 op.
const delSpBase = makeSeries({
  id: 'del-sp',
  totalChapters: 1,
  chapters: [ch(1)],
  specialChapters: [{ id: 'dsp-1', name: 'ĐB1', status: 'owned' as const, count: 2 }, spc('dsp-2', 'ĐB2')],
});
const delSpAfter = makeSeries({
  id: 'del-sp',
  totalChapters: 1,
  chapters: [ch(1)],
  specialChapters: [spc('dsp-2', 'ĐB2')],
});
const delSpOp = opBetween('op-del-sp', 'xóa tập đặc biệt', [delSpBase], [delSpAfter]);
const revDelSp = revertSpecialChapter([delSpAfter], [delSpOp], 'del-sp', 'dsp-1');
const revDelSpSeries = revDelSp.list.find((s) => s.id === 'del-sp')!;
assert(
  revDelSpSeries.specialChapters?.length === 2 &&
    revDelSpSeries.specialChapters[0].id === 'dsp-1' &&
    revDelSpSeries.specialChapters[0].count === 2 &&
    revDelSpSeries.specialChapters[1].id === 'dsp-2',
  'xóa sp nháp: revert khôi phục tập đúng count và vị trí',
);
const delSpApply = applyAll([delSpAfter], [delSpOp], EMPTY_DRAFT_GROUPS);
assert(delSpApply.applied.length === 1, 'xóa sp nháp: applyAll chốt đúng 1 op');

// ---------- Áp dụng ----------

const applyTwoState: DraftGroupsState = { mode: 'groups', groups: [{ id: 'g1' }, { id: 'g2' }], seriesToGroup: { s1: 'g1', s2: 'g2' } };
const applyG1 = applyGroup(twoOn, [twoOp], applyTwoState, 'g1');
assert(
  applyG1.applied.length === 1 && applyG1.applied[0].changes.length === 1 && applyG1.applied[0].changes[0].id === 's1',
  'áp dụng: applyGroup chỉ chốt nhóm đó (applied chỉ chứa s1)',
);
assert(
  applyG1.ops.length === 1 && applyG1.ops[0].changes.length === 1 && applyG1.ops[0].changes[0].id === 's2',
  'áp dụng: nhóm khác nguyên vẹn sau applyGroup',
);
assert(applyG1.groups.seriesToGroup['s1'] === undefined && applyG1.groups.seriesToGroup['s2'] === 'g2', 'áp dụng: bộ đã chốt bị bỏ khỏi seriesToGroup');
assert(countDraft(twoOn, applyG1.ops) === 1, 'áp dụng: countDraft giảm đúng sau applyGroup');

const applyAllRes = applyAll(twoOn, [twoOp], applyTwoState);
assert(applyAllRes.applied.length === 1 && applyAllRes.applied[0].changes.length === 2, 'áp dụng: applyAll chốt hết');
assert(applyAllRes.ops.length === 0, 'áp dụng: applyAll bỏ hết deferred');
assert(Object.keys(applyAllRes.groups.seriesToGroup).length === 0 && applyAllRes.groups.groups.length === 2, 'áp dụng: applyAll giữ nhóm rỗng, bỏ seriesToGroup');
assert(countDraft(twoOn, applyAllRes.ops) === 0, 'áp dụng: countDraft == 0 sau applyAll');

// ---------- Không mutate ----------

const frozenList = deepFreeze(clone(twoOn));
const frozenOps = deepFreeze(clone([twoOp]));
const frozenGroups = deepFreeze(clone(twoGroupState));
revertGroup(frozenList, frozenOps, frozenGroups, 'g1');
assert(sameList(frozenList, twoOn) && JSON.stringify(frozenOps) === JSON.stringify([twoOp]), 'không mutate: revertGroup không sửa đầu vào đã đóng băng');

const frozenList2 = deepFreeze(clone([sTwoOwned]));
const frozenOps2 = deepFreeze(clone([sBothOp1, sBothOp2]));
revertChapter(frozenList2, frozenOps2, 's1', 1);
assert(sameList(frozenList2, [sTwoOwned]), 'không mutate: revertChapter không sửa đầu vào đã đóng băng');

// ---------- Tính chất ngẫu nhiên ----------

function runRandomRevertAll(seed: number, rounds: number): boolean {
  const rnd = mulberry32(seed);
  const base: MangaSeries[] = [
    makeSeries({ id: 'r-root', name: 'Gốc', isGroup: true, totalChapters: 0, chapters: [] }),
    makeSeries({ id: 'r-p', name: 'Cha', parentId: 'r-root', totalChapters: 2, chapters: [ch(1), ch(2)], specialChapters: [spc('r-sp1', 'SP1')] }),
    makeSeries({ id: 'r-c', name: 'Con', parentId: 'r-p', totalChapters: 2, chapters: [ch(1), ch(2)] }),
  ];
  let list = clone(base);
  let ops: PendingOp[] = [];
  let counter = 0;
  for (let r = 0; r < rounds; r++) {
    const action = Math.floor(rnd() * 7);
    const before = list;
    let after = list;
    let mode: HistoryMode = 'deferred';
    if (action === 0) {
      const candidates = list.filter((s) => s.chapters.length > 0);
      if (candidates.length === 0) continue;
      const s = candidates[Math.floor(rnd() * candidates.length)];
      const n = s.chapters[Math.floor(rnd() * s.chapters.length)].number;
      after = toggleIn(list, s.id, n);
      if (sameList(before, after)) continue;
    } else if (action === 1) {
      const candidates = list.filter((s) => (s.specialChapters ?? []).length > 0);
      if (candidates.length === 0) continue;
      const s = candidates[Math.floor(rnd() * candidates.length)];
      const id = s.specialChapters![Math.floor(rnd() * s.specialChapters!.length)].id;
      after = toggleSpecialIn(list, s.id, id);
      if (sameList(before, after)) continue;
    } else if (action === 2) {
      const id = 'r-new-' + counter;
      const nch = 1 + Math.floor(rnd() * 3);
      const ns = makeSeries({ id, name: 'Mới', totalChapters: nch, chapters: Array.from({ length: nch }, (_, i) => ch(i + 1)) });
      after = [...list, ns];
    } else if (action === 3) {
      if (list.length === 0) continue;
      const parent = list[Math.floor(rnd() * list.length)];
      const id = 'r-child-' + counter;
      const ns = makeSeries({ id, name: 'Con mới', parentId: parent.id, totalChapters: 1, chapters: [ch(1)] });
      after = [...list, ns];
    } else if (action === 4) {
      const withChildren = list.filter((s) => list.some((c) => c.parentId === s.id));
      if (withChildren.length === 0) continue;
      const s = withChildren[Math.floor(rnd() * withChildren.length)];
      after = computeDeleteSeries(s.id, list, { deleteChildren: false }).seriesList;
      if (sameList(before, after)) continue;
    } else if (action === 5) {
      if (list.length === 0) continue;
      const s = list[Math.floor(rnd() * list.length)];
      after = list.map((x) => (x.id === s.id ? { ...x, name: x.name + '-x' } : x));
    } else {
      if (list.length === 0) continue;
      const s = list[Math.floor(rnd() * list.length)];
      after = list.map((x) => (x.id === s.id ? { ...x, coverImageUri: 'img-' + counter } : x));
      mode = 'none';
    }
    ops.push(mkOp('r-op-' + counter, 'op', diffSeriesLists(before, after), mode));
    counter += 1;
    list = after;
  }

  const draftIds = netChanges(ops.filter((o) => o.historyMode === 'deferred')).map((c) => c.id);
  let cur = list;
  let curOps = ops;
  for (const id of draftIds) {
    const res = revertSeries(cur, curOps, id);
    cur = res.list;
    curOps = res.ops;
  }
  return (
    sameContent(cur, base) &&
    noDanglingParent(cur) &&
    netChanges(curOps.filter((o) => o.historyMode === 'deferred')).length === 0
  );
}

assert(runRandomRevertAll(12345, 200), 'ngẫu nhiên: hoàn nguyên tất cả => list == trước nháp (trừ ảnh), không parentId treo');


function runRandomGroupRevert(seed: number, rounds: number): boolean {
  const rnd = mulberry32(seed);
  const base: MangaSeries[] = [
    makeSeries({ id: 'gr-a', name: 'A', totalChapters: 2, chapters: [ch(1), ch(2)] }),
    makeSeries({ id: 'gr-b', name: 'B', totalChapters: 2, chapters: [ch(1), ch(2)] }),
    makeSeries({ id: 'gr-c', name: 'C', parentId: 'gr-b', totalChapters: 2, chapters: [ch(1), ch(2)] }),
  ];
  let list = clone(base);
  let ops: PendingOp[] = [];
  let counter = 0;
  for (let r = 0; r < rounds; r++) {
    const action = Math.floor(rnd() * 5);
    const before = list;
    let after = list;
    let mode: HistoryMode = 'deferred';
    if (action === 0) {
      const candidates = list.filter((s) => s.chapters.length > 0);
      if (candidates.length === 0) continue;
      const s = candidates[Math.floor(rnd() * candidates.length)];
      const n = s.chapters[Math.floor(rnd() * s.chapters.length)].number;
      after = toggleIn(list, s.id, n);
      if (sameList(before, after)) continue;
    } else if (action === 1) {
      if (list.length === 0) continue;
      const s = list[Math.floor(rnd() * list.length)];
      after = list.map((x) => (x.id === s.id ? { ...x, name: x.name + '-y' } : x));
    } else if (action === 2) {
      const id = 'gr-new-' + counter;
      after = [...list, makeSeries({ id, name: 'Mới', totalChapters: 1, chapters: [ch(1)] })];
    } else if (action === 3) {
      if (list.length === 0) continue;
      const parent = list[Math.floor(rnd() * list.length)];
      const id = 'gr-child-' + counter;
      after = [...list, makeSeries({ id, name: 'Con', parentId: parent.id, totalChapters: 1, chapters: [ch(1)] })];
    } else {
      if (list.length === 0) continue;
      const s = list[Math.floor(rnd() * list.length)];
      after = list.map((x) => (x.id === s.id ? { ...x, coverImageUri: 'img-' + counter } : x));
      mode = 'none';
    }
    ops.push(mkOp('gr-op-' + counter, 'op', diffSeriesLists(before, after), mode));
    counter += 1;
    list = after;
  }

  let g = addGroup(EMPTY_DRAFT_GROUPS, 'GG1');
  const draftIds = netChanges(ops.filter((o) => o.historyMode === 'deferred')).map((c) => c.id);
  for (const id of draftIds) {
    const targets = g.groups.map((x) => x.id);
    const target = targets[Math.floor(rnd() * targets.length)];
    g = moveSeriesToGroup(list, ops, g, id, target);
  }
  const groupIds = g.groups.map((x) => x.id);
  for (let i = groupIds.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [groupIds[i], groupIds[j]] = [groupIds[j], groupIds[i]];
  }
  let cur = list;
  let curOps = ops;
  for (const gid of groupIds) {
    const r = revertGroup(cur, curOps, g, gid);
    cur = r.list;
    curOps = r.ops;
  }
  const ok = sameContent(cur, base) && noDanglingParent(cur);
  return ok;
}

assert(runRandomGroupRevert(999, 80), 'ngẫu nhiên: hoàn nguyên từng nhóm theo thứ tự ngẫu nhiên => list == trước nháp');


// ---------- 7. revertAll + lưu bền nháp (serializeDraft/parseDraft) ----------

// revertAll giữ ảnh hiện tại (không kéo ảnh về cũ).
const imgBase = makeSeries({ id: 'img-a', name: 'A', totalChapters: 1, chapters: [ch(1)] });
const imgAfterName = makeSeries({
  id: 'img-a',
  name: 'A đổi',
  totalChapters: 1,
  chapters: [ch(1)],
  coverImageUri: 'img-new',
  galleryImageUris: ['g1'],
});
const imgOps = [opBetween('op-img', 'đổi tên', [imgBase], [imgAfterName], 'deferred')];
const imgReverted = revertAll([imgAfterName], imgOps);
assert(
  imgReverted.list[0].name === 'A' &&
    imgReverted.list[0].coverImageUri === 'img-new' &&
    (imgReverted.list[0].galleryImageUris ?? []).length === 1,
  'revertAll: giữ ảnh hiện tại (không kéo ảnh về cũ)',
);
assert(imgReverted.ops.length === 0, 'revertAll: bỏ mọi op deferred sau hoàn nguyên');

// revertAll đưa list về trước nháp (tạo mới + sửa + xóa + cha-con).
const raBase: MangaSeries[] = [
  makeSeries({ id: 'ra-p', name: 'P', totalChapters: 1, chapters: [ch(1)] }),
  makeSeries({ id: 'ra-c', name: 'C', parentId: 'ra-p', totalChapters: 1, chapters: [ch(1)] }),
  makeSeries({ id: 'ra-del', name: 'D', totalChapters: 1, chapters: [ch(1)] }),
];
const raAfter: MangaSeries[] = [
  makeSeries({ id: 'ra-p', name: 'P đổi', totalChapters: 1, chapters: [ch(1)] }),
  makeSeries({ id: 'ra-c', name: 'C', parentId: 'ra-p', totalChapters: 1, chapters: [ch(1)] }),
  makeSeries({ id: 'ra-new', name: 'Mới', parentId: 'ra-p', totalChapters: 1, chapters: [ch(1)] }),
];
const raOps = [opBetween('ra-op', 'nhiều thay đổi', raBase, raAfter, 'deferred')];
const raReverted = revertAll(raAfter, raOps);
assert(sameContent(raReverted.list, raBase), 'revertAll: đưa list về trước nháp (tạo/sửa/xóa, cha-con)');
assert(raReverted.ops.length === 0, 'revertAll: nháp rỗng sau hoàn nguyên toàn bộ');

// revertAll khi nháp rỗng là no-op.
const noDraftList = [makeSeries({ id: 'nd', name: 'N', totalChapters: 0, chapters: [] })];
const noDraftReverted = revertAll(noDraftList, []);
assert(sameList(noDraftReverted.list, noDraftList), 'revertAll: nháp rỗng là no-op');
assert(noDraftReverted.ops.length === 0, 'revertAll: nháp rỗng trả ops []');

// serializeDraft gộp nhiều op cùng bộ thành 1 op, giữ at sớm nhất.
const scBase = makeSeries({ id: 'sc-a', name: 'A', totalChapters: 2, chapters: [ch(1), ch(2)] });
const scMid = makeSeries({ id: 'sc-a', name: 'A2', totalChapters: 2, chapters: [ch(1), ch(2)] });
const scAfter = makeSeries({ id: 'sc-a', name: 'A2', totalChapters: 2, chapters: [ch(1, 'owned'), ch(2)] });
const scOps = [
  mkOp('sc-1', 'đổi tên', diffSeriesLists([scBase], [scMid]), 'deferred'),
  mkOp('sc-2', 'đổi tập', diffSeriesLists([scMid], [scAfter]), 'deferred'),
];
scOps[0].at = 1000;
scOps[1].at = 2000;
const scSerialized = serializeDraft({ draftMode: true, ops: scOps, groups: EMPTY_DRAFT_GROUPS });
assert(scSerialized.ops.length === 1, 'serializeDraft: gộp nhiều op cùng bộ thành 1 op');
assert(scSerialized.ops[0].at === 1000, 'serializeDraft: giữ at sớm nhất');
assert(scSerialized.ops[0].changes.length === 1, 'serializeDraft: 1 change duy nhất cho bộ');

// serialize→parse khứ hồi giữ nguyên net.
const spParsed = parseDraft(scSerialized);
assert(spParsed.draftMode === true, 'serialize→parse: giữ draftMode');
assert(spParsed.droppedCount === 0, 'serialize→parse: không mục hỏng');
assert(
  JSON.stringify(netChanges(scOps.filter((o) => o.historyMode === 'deferred'))) ===
    JSON.stringify(netChanges(spParsed.ops)),
  'serialize→parse: khứ hồi giữ nguyên net',
);

// file cũ không có trường nháp → tắt, rỗng.
const oldParsed = parseDraft(undefined);
assert(oldParsed.draftMode === false && oldParsed.ops.length === 0, 'parseDraft: file cũ không có trường nháp → tắt, rỗng');
const nullParsed = parseDraft(null);
assert(nullParsed.draftMode === false && nullParsed.ops.length === 0, 'parseDraft: null → tắt, rỗng');

// rác / sai kiểu → trạng thái rỗng an toàn.
const garbageParsed = parseDraft('rác');
assert(garbageParsed.draftMode === false && garbageParsed.ops.length === 0, 'parseDraft: rác (string) → rỗng an toàn');
const wrongTypeParsed = parseDraft({ draftMode: 'yes', ops: 'nope', groups: 42 });
assert(wrongTypeParsed.draftMode === false && wrongTypeParsed.ops.length === 0, 'parseDraft: sai kiểu → rỗng an toàn');

// thay đổi hỏng bị bỏ riêng, đếm droppedCount.
const brokenOps = [
  {
    id: 'b1',
    label: 'ok',
    at: 1,
    historyMode: 'deferred',
    changes: [
      {
        id: 'ok-1',
        before: makeSeries({ id: 'ok-1', name: 'O' }),
        after: makeSeries({ id: 'ok-1', name: 'O2' }),
        indexBefore: 0,
      },
      { id: 'bad-1', before: 'x', after: null, indexBefore: null },
      { id: 123, before: null, after: null, indexBefore: null },
    ],
  },
  { id: 'b2', label: 'bad-mode', at: 2, historyMode: 'now', changes: [] },
  { id: 'b3', label: 'no-changes', at: 3, historyMode: 'deferred' },
];
const brokenParsed = parseDraft({ draftMode: true, ops: brokenOps, groups: undefined });
assert(brokenParsed.draftMode === true, 'parseDraft: giữ draftMode khi có op hợp lệ');
assert(brokenParsed.ops.length === 1, 'parseDraft: giữ đúng op hợp lệ');
assert(brokenParsed.ops[0].changes.length === 1 && brokenParsed.ops[0].changes[0].id === 'ok-1', 'parseDraft: giữ đúng change hợp lệ');
assert(brokenParsed.droppedCount === 4, 'parseDraft: đếm đúng số mục hỏng bị bỏ');

// File cũ còn trường activeGroupId thừa → parse bỏ field, phần còn lại nguyên vẹn.
const oldFileDraft = parseDraft({
  draftMode: true,
  ops: [],
  groups: { mode: 'groups', groups: [{ id: 'g1' }, { id: 'g2' }], seriesToGroup: { a: 'g1' }, activeGroupId: 'g1' },
});
assert(
  !('activeGroupId' in oldFileDraft.groups) &&
    JSON.stringify(oldFileDraft.groups.groups.map((x) => x.id)) === JSON.stringify(['g1', 'g2']) &&
    JSON.stringify(oldFileDraft.groups.seriesToGroup) === JSON.stringify({ a: 'g1' }) &&
    oldFileDraft.groups.mode === 'groups',
  'parseDraft: file cũ có activeGroupId thừa → bỏ field, phần còn lại nguyên vẹn',
);

// serialize / parse draftPaused
const scOpsForPaused = [
  mkOp('dp-1', 'đổi tên', diffSeriesLists([makeSeries({ id: 'dp-a', name: 'A' })], [makeSeries({ id: 'dp-a', name: 'B' })]), 'deferred'),
];
const pausedSerialized = serializeDraft({ draftMode: false, draftPaused: true, ops: scOpsForPaused, groups: EMPTY_DRAFT_GROUPS });
assert(pausedSerialized.draftPaused === true, 'serializeDraft: paused true ghi draftPaused true');
assert(JSON.stringify(pausedSerialized).includes('"draftPaused":true'), 'serializeDraft: paused true có trong JSON');

const unpausedSerialized = serializeDraft({ draftMode: true, draftPaused: false, ops: scOpsForPaused, groups: EMPTY_DRAFT_GROUPS });
assert(!('draftPaused' in unpausedSerialized), 'serializeDraft: draftPaused false không ghi trường');
assert(!JSON.stringify(unpausedSerialized).includes('draftPaused'), 'serializeDraft: draftPaused false không có trong JSON');

const oldDraftNoPaused = parseDraft({ draftMode: true, ops: scOpsForPaused, groups: EMPTY_DRAFT_GROUPS });
assert(oldDraftNoPaused.draftPaused === false, 'parseDraft: file cũ không có draftPaused => false');

const validPausedParsed = parseDraft({ draftMode: false, draftPaused: true, ops: scOpsForPaused, groups: EMPTY_DRAFT_GROUPS });
assert(validPausedParsed.draftPaused === true && validPausedParsed.draftMode === false, 'parseDraft: draftPaused true hợp lệ (mode false, có op)');

const invalidPausedMode = parseDraft({ draftMode: true, draftPaused: true, ops: scOpsForPaused, groups: EMPTY_DRAFT_GROUPS });
assert(invalidPausedMode.draftPaused === false, 'parseDraft: draftPaused true nhưng draftMode true => false');

const invalidPausedNoOps = parseDraft({ draftMode: false, draftPaused: true, ops: [], groups: EMPTY_DRAFT_GROUPS });
assert(invalidPausedNoOps.draftPaused === false, 'parseDraft: draftPaused true nhưng không op => false');

// deepFreeze mọi tham số → không mutate (nếu mutate sẽ throw TypeError trong strict mode).
const frzListAfter = deepFreeze([
  makeSeries({ id: 'frz', name: 'F2', totalChapters: 1, chapters: [ch(1)] }),
]);
const frzOps = deepFreeze([
  opBetween('frz-op', 'đổi tên', [makeSeries({ id: 'frz', name: 'F', totalChapters: 1, chapters: [ch(1)] })], frzListAfter, 'deferred'),
]);
const frzState = deepFreeze({ draftMode: true, ops: frzOps, groups: EMPTY_DRAFT_GROUPS });
let frzThrew = false;
try {
  revertAll(frzListAfter, frzOps);
  serializeDraft(frzState);
  parseDraft(frzState);
} catch {
  frzThrew = true;
}
assert(!frzThrew, 'deepFreeze: revertAll/serializeDraft/parseDraft không mutate input');

// ---------- describeDraftItem + groupDraftItemsBySeries ----------

// Mô tả tập thường: đổi trạng thái missing → owned.
const d1Base = [makeSeries({ id: 's1', name: 'S', totalChapters: 1, chapters: [ch(1, 'missing')] })];
const d1List = [makeSeries({ id: 's1', name: 'S', totalChapters: 1, chapters: [ch(1, 'owned')] })];
const d1Items = listDraftItems(d1List, [opBetween('d1', 'đổi', d1Base, d1List)]);
const d1Item = d1Items.find((i) => i.kind === 'chapter')!;
const d1Desc = describeDraftItem(d1Base, d1List, d1Item);
assert(d1Desc.title === 'Tập 1', 'describe: tập thường title là "Tập 1"');
assert(d1Desc.detail === 'Chưa có → Đã có', 'describe: tập thường đổi trạng thái Chưa có → Đã có');

// Mô tả tập thường: owned → missing.
const d2Base = [makeSeries({ id: 's1', name: 'S', totalChapters: 1, chapters: [ch(1, 'owned')] })];
const d2List = [makeSeries({ id: 's1', name: 'S', totalChapters: 1, chapters: [ch(1, 'missing')] })];
const d2Item = listDraftItems(d2List, [opBetween('d2', 'đổi', d2Base, d2List)]).find((i) => i.kind === 'chapter')!;
const d2Desc = describeDraftItem(d2Base, d2List, d2Item);
assert(d2Desc.detail === 'Đã có → Chưa có', 'describe: tập thường đổi trạng thái Đã có → Chưa có');

// Mô tả tập đặc biệt: tên + trạng thái.
const d3Base = [makeSeries({ id: 's1', name: 'S', totalChapters: 0, chapters: [], specialChapters: [spc('sp1', 'Ngoại truyện', 'missing')] })];
const d3List = [makeSeries({ id: 's1', name: 'S', totalChapters: 0, chapters: [], specialChapters: [spc('sp1', 'Ngoại truyện', 'owned')] })];
const d3Item = listDraftItems(d3List, [opBetween('d3', 'đổi', d3Base, d3List)]).find((i) => i.kind === 'special-chapter')!;
const d3Desc = describeDraftItem(d3Base, d3List, d3Item);
assert(d3Desc.title === 'Ngoại truyện', 'describe: tập đặc biệt lấy tên');
assert(d3Desc.detail === 'Chưa có → Đã có', 'describe: tập đặc biệt đổi trạng thái');

// Mô tả sửa thông tin: tên trường.
const d4Base = [makeSeries({ id: 's1', name: 'A', totalChapters: 0, chapters: [] })];
const d4List = [makeSeries({ id: 's1', name: 'B', totalChapters: 0, chapters: [] })];
const d4Item = listDraftItems(d4List, [opBetween('d4', 'đổi tên', d4Base, d4List)]).find((i) => i.kind === 'series-info')!;
const d4Desc = describeDraftItem(d4Base, d4List, d4Item);
assert(d4Desc.title === 'Sửa thông tin', 'describe: sửa thông tin title');
assert(d4Desc.detail === 'tên', 'describe: sửa thông tin nêu tên trường');

// Sửa nhiều trường: liệt kê theo thứ tự cố định.
const d5Base = [makeSeries({ id: 's1', name: 'A', totalChapters: 1, chapters: [], tags: ['x'] })];
const d5List = [makeSeries({ id: 's1', name: 'B', totalChapters: 3, chapters: [], tags: ['x'] })];
const d5Item = listDraftItems(d5List, [opBetween('d5', 'sửa', d5Base, d5List)]).find((i) => i.kind === 'series-info')!;
const d5Desc = describeDraftItem(d5Base, d5List, d5Item);
assert(d5Desc.detail === 'tên, số tập', 'describe: liệt kê nhiều trường đổi');

// Tạo mới / đã xóa.
const d6Base: MangaSeries[] = [];
const d6List = [makeSeries({ id: 'new', name: 'Mới', totalChapters: 0, chapters: [] })];
const d6Items = listDraftItems(d6List, [opBetween('d6', 'tạo', d6Base, d6List)]);
assert(d6Items.length === 1 && d6Items[0].kind === 'series-created', 'describe: bộ tạo mới chỉ 1 mục series-created');
assert(describeDraftItem(d6Base, d6List, d6Items[0]).title === 'Tạo bộ mới', 'describe: bộ tạo mới title');

const d7Base = [makeSeries({ id: 'gone', name: 'Xóa', totalChapters: 0, chapters: [] })];
const d7List: MangaSeries[] = [];
const d7Items = listDraftItems(d7List, [opBetween('d7', 'xóa', d7Base, d7List)]);
assert(d7Items.length === 1 && d7Items[0].kind === 'series-deleted', 'describe: bộ đã xóa chỉ 1 mục series-deleted');
assert(describeDraftItem(d7Base, d7List, d7Items[0]).title === 'Đã xóa bộ', 'describe: bộ đã xóa title');

// Tập không còn tồn tại (đã xóa tập).
const d8Base = [makeSeries({ id: 's1', name: 'S', totalChapters: 2, chapters: [ch(1, 'missing'), ch(2, 'owned')] })];
const d8List = [makeSeries({ id: 's1', name: 'S', totalChapters: 1, chapters: [ch(1, 'missing')] })];
const d8Item = listDraftItems(d8List, [opBetween('d8', 'bỏ tập', d8Base, d8List)]).find((i) => i.kind === 'chapter' && i.key === 2)!;
const d8Desc = describeDraftItem(d8Base, d8List, d8Item);
assert(d8Desc.title === 'Tập 2', 'describe: tập đã xóa vẫn ghi số tập');
assert(d8Desc.detail === 'Đã xóa', 'describe: tập đã xóa detail');

// Tập đặc biệt đã xóa giữ tên từ base.
const d9Base = [makeSeries({ id: 's1', name: 'S', totalChapters: 0, chapters: [], specialChapters: [spc('sp1', 'Ngoại', 'missing')] })];
const d9List = [makeSeries({ id: 's1', name: 'S', totalChapters: 0, chapters: [] })];
const d9Item = listDraftItems(d9List, [opBetween('d9', 'xóa', d9Base, d9List)]).find((i) => i.kind === 'special-chapter')!;
const d9Desc = describeDraftItem(d9Base, d9List, d9Item);
assert(d9Desc.title === 'Ngoại', 'describe: tập đặc biệt đã xóa giữ tên từ base');
assert(d9Desc.detail === 'Đã xóa', 'describe: tập đặc biệt đã xóa detail');

// Đổi số bản trùng (cùng trạng thái).
const d10Base = [makeSeries({ id: 's1', name: 'S', totalChapters: 1, chapters: [{ ...ch(1, 'owned'), count: 1 }] })];
const d10List = [makeSeries({ id: 's1', name: 'S', totalChapters: 1, chapters: [{ ...ch(1, 'owned'), count: 2 }] })];
const d10Item = listDraftItems(d10List, [opBetween('d10', 'trùng', d10Base, d10List)]).find((i) => i.kind === 'chapter')!;
const d10Desc = describeDraftItem(d10Base, d10List, d10Item);
assert(d10Desc.detail === 'Số bản 1 → 2', 'describe: đổi số bản trùng');

// An toàn khi dữ liệu thiếu (bộ không tồn tại).
const missingDesc = describeDraftItem([], [], { kind: 'chapter', seriesId: 'x', key: 9 });
assert(missingDesc.title === 'Tập 9', 'describe: an toàn khi bộ không tồn tại (title)');
assert(missingDesc.detail === undefined, 'describe: an toàn khi bộ không tồn tại (không detail)');

// groupDraftItemsBySeries: thứ tự bộ, loại, tên bộ đã xóa lấy từ base, tổng số mục = countDraft.
const gBase = [
  makeSeries({ id: 'mod', name: 'Sửa', totalChapters: 1, chapters: [ch(1, 'missing')] }),
  makeSeries({ id: 'del', name: 'Đã Xóa', totalChapters: 0, chapters: [] }),
];
const gList = [
  makeSeries({ id: 'mod', name: 'Sửa 2', totalChapters: 1, chapters: [ch(1, 'owned')] }),
  makeSeries({ id: 'new', name: 'Mới', totalChapters: 0, chapters: [] }),
];
const gOps = [opBetween('g1', 'gộp', gBase, gList)];
const gItems = listDraftItems(gList, gOps);
const gBaseComputed = baseListOf(gList, gOps);
const gGroups = groupDraftItemsBySeries(gBaseComputed, gList, gItems);
assert(gGroups.length === 3, 'group: 3 bộ (sửa, mới, đã xóa)');
assert(gGroups[0].seriesId === 'mod' && gGroups[0].kind === 'modified', 'group: bộ sửa đứng đầu');
assert(gGroups[1].seriesId === 'new' && gGroups[1].kind === 'created' && gGroups[1].items.length === 1, 'group: bộ tạo mới 1 mục');
assert(gGroups[2].seriesId === 'del' && gGroups[2].kind === 'deleted' && gGroups[2].items.length === 1, 'group: bộ đã xóa 1 mục');
assert(gGroups[2].name === 'Đã Xóa', 'group: tên bộ đã xóa lấy từ base');
assert(gGroups[0].items.length === 2, 'group: bộ sửa gồm series-info + tập');
assert(gGroups.reduce((n, gr) => n + gr.items.length, 0) === countDraft(gList, gOps), 'group: tổng số mục = countDraft');

// deepFreeze mọi tham số → describe/group không mutate.
const fzBase = deepFreeze([makeSeries({ id: 's1', name: 'A', totalChapters: 1, chapters: [ch(1, 'missing')] })]);
const fzList = deepFreeze([makeSeries({ id: 's1', name: 'B', totalChapters: 1, chapters: [ch(1, 'owned')] })]);
const fzItems = deepFreeze(listDraftItems(fzList, [opBetween('fz', 'x', fzBase, fzList)]));
let fzDescThrew = false;
try {
  for (const it of fzItems) describeDraftItem(fzBase, fzList, it);
  groupDraftItemsBySeries(fzBase, fzList, fzItems);
} catch {
  fzDescThrew = true;
}
assert(!fzDescThrew, 'deepFreeze: describe/group không mutate input');

// ---------- 8. Chuẩn hóa net-zero + touchedDraftItems (viền vàng suy từ mục nháp) ----------

const nzBase = makeSeries({ id: 'nz', totalChapters: 2, chapters: [ch(1), ch(2)] });
const nzOn = toggleIn([nzBase], 'nz', 1)[0];
const nzBack = toggleIn([nzOn], 'nz', 1)[0];
const nzOps = [opBetween('nz-on', 'bật 1', [nzBase], [nzOn]), opBetween('nz-off', 'tắt 1', [nzOn], [nzBack])];
assert(listDraftItems([nzBack], nzOps).length === 0, 'normalize: chỉnh tập +1 rồi −1 => listDraftItems rỗng');
assert(normalizeDeferredOps(nzOps).filter((o) => o.historyMode === 'deferred').length === 0, 'normalize: +1 rồi −1 => loại sạch op deferred');
assert(touchedDraftItems([nzBack], nzOps).seriesIds.size === 0, 'touchedDraftItems: +1 rồi −1 => không còn viền vàng');

const nzPlus2 = toggleIn([nzBack], 'nz', 2)[0];
const nzOps3 = [...nzOps, opBetween('nz-plus2', 'bật 2', [nzBack], [nzPlus2])];
const nzItems3 = listDraftItems([nzPlus2], nzOps3);
assert(
  nzItems3.length === 1 && nzItems3[0].kind === 'chapter' && (nzItems3[0] as { key: number }).key === 2,
  'normalize: +1, −1, rồi +2 => còn đúng 1 mục nháp tập 2',
);
const nzNorm3 = normalizeDeferredOps(nzOps3);
const nzDesc3 = describeDraftItem(baseListOf([nzPlus2], nzNorm3), [nzPlus2], nzItems3[0]);
assert(nzDesc3.detail === 'Chưa có → Đã có', 'normalize: +1, −1, rồi +2 => mô tả "trước → sau" đúng');

const spzBase = makeSeries({ id: 'spz', totalChapters: 0, chapters: [], specialChapters: [spc('spz1', 'ĐB', 'owned')] });
const spzAfter = makeSeries({ id: 'spz', totalChapters: 0, chapters: [], specialChapters: [{ ...spc('spz1', 'ĐB', 'owned'), count: 2 }] });
const spzBack = clone(spzBase);
const spzOps = [opBetween('spz-1', 'đổi count', [spzBase], [spzAfter]), opBetween('spz-2', 'hoàn count', [spzAfter], [spzBack])];
assert(listDraftItems([spzBack], spzOps).length === 0, 'normalize: đổi count tập đặc biệt rồi hoàn lại => rỗng');
assert(normalizeDeferredOps(spzOps).filter((o) => o.historyMode === 'deferred').length === 0, 'normalize: tập đặc biệt net-zero => loại sạch deferred');

const tzBase = makeSeries({ id: 'tz', name: 'T', totalChapters: 5, chapters: [ch(1)] });
const tzAfter = makeSeries({ id: 'tz', name: 'T', totalChapters: 6, chapters: [ch(1)] });
const tzBack = clone(tzBase);
const tzOps = [opBetween('tz-1', 'tăng tổng', [tzBase], [tzAfter]), opBetween('tz-2', 'giảm tổng', [tzAfter], [tzBack])];
assert(listDraftItems([tzBack], tzOps).length === 0, 'normalize: totalChapters đổi rồi hoàn lại => rỗng');
assert(normalizeDeferredOps(tzOps).filter((o) => o.historyMode === 'deferred').length === 0, 'normalize: totalChapters net-zero => loại sạch deferred');

const czBase: MangaSeries[] = [];
const czCreated = makeSeries({ id: 'cz-new', name: 'Mới', totalChapters: 0, chapters: [] });
const czWith = [...czBase, czCreated];
const czOps = [opBetween('cz-1', 'tạo bộ', czBase, czWith), opBetween('cz-2', 'xóa bộ', czWith, czBase)];
assert(listDraftItems(czBase, czOps).length === 0, 'normalize: tạo bộ rồi xóa ngay trong nháp => rỗng');
assert(normalizeDeferredOps(czOps).filter((o) => o.historyMode === 'deferred').length === 0, 'normalize: tạo rồi xóa => loại sạch deferred');

const rzBase = makeSeries({ id: 'rz', totalChapters: 3, chapters: [ch(1), ch(2), ch(3)] });
const rzRemoved = makeSeries({ id: 'rz', totalChapters: 3, chapters: [ch(1), ch(3)] });
const rzRestored = clone(rzBase);
const rzOps = [opBetween('rz-1', 'xóa tập 2', [rzBase], [rzRemoved]), opBetween('rz-2', 'thêm lại tập 2', [rzRemoved], [rzRestored])];
assert(listDraftItems([rzRestored], rzOps).length === 0, 'normalize: xóa tập rồi thêm lại đúng như cũ => rỗng');
assert(normalizeDeferredOps(rzOps).filter((o) => o.historyMode === 'deferred').length === 0, 'normalize: xóa rồi thêm lại => loại sạch deferred');

const twoNzBase = [makeSeries({ id: 'a', totalChapters: 1, chapters: [ch(1)] }), makeSeries({ id: 'b', totalChapters: 1, chapters: [ch(1)] })];
const aOn = toggleIn(twoNzBase, 'a', 1);
const aBack = toggleIn(aOn, 'a', 1);
const bOn = toggleIn(aBack, 'b', 1);
const twoNzOps = [opBetween('ta-1', 'a bật', twoNzBase, aOn), opBetween('ta-2', 'a tắt', aOn, aBack), opBetween('tb', 'b bật', aBack, bOn)];
const twoNzItems = listDraftItems(bOn, twoNzOps);
assert(
  twoNzItems.length === 1 && twoNzItems[0].seriesId === 'b' && twoNzItems[0].kind === 'chapter',
  'normalize: hai bộ, chỉ a net-zero => b vẫn giữ mục nháp',
);
const twoNzNorm = normalizeDeferredOps(twoNzOps);
const twoNzDeferred = twoNzNorm.filter((o) => o.historyMode === 'deferred');
assert(
  twoNzDeferred.length === 1 && twoNzDeferred[0].changes[0].id === 'b',
  'normalize: hai bộ => chỉ còn op deferred của b',
);

assert(
  JSON.stringify(normalizeDeferredOps(twoNzOps)) === JSON.stringify(normalizeDeferredOps(normalizeDeferredOps(twoNzOps))),
  'normalize: idempotent (gọi hai lần cùng kết quả)',
);

const ttiBase = makeSeries({ id: 'tti', totalChapters: 2, chapters: [ch(1), ch(2)] });
const ttiList = makeSeries({ id: 'tti', totalChapters: 2, chapters: [ch(1, 'owned'), ch(2)] });
const ttiOp = opBetween('tti-op', 'bật 1', [ttiBase], [ttiList]);
const ttiTouched = touchedDraftItems([ttiList], [ttiOp]);
assert(
  ttiTouched.seriesIds.has('tti') && ttiTouched.chapters.get('tti')?.numbers.has(1) === true,
  'touchedDraftItems: mục nháp thật => bộ + tập 1 sáng',
);
assert(
  ttiTouched.chapters.get('tti')?.numbers.has(2) === false,
  'touchedDraftItems: tập không đổi không sáng',
);

// ---------- nextGroupId / listDraftGroupSeriesIds / sanitizeDraftGroups ----------

assert(nextGroupId(EMPTY_DRAFT_GROUPS) === 'g1', 'nextGroupId: từ rỗng → g1');

const ngMany: DraftGroupsState = {
  mode: 'groups',
  groups: [{ id: 'g1' }, { id: 'g2' }, { id: 'g3' }],
  seriesToGroup: {},
};
assert(nextGroupId(ngMany) === 'g4', 'nextGroupId: bỏ qua g1..g3 → g4');

const ngFromSplit = addGroup(EMPTY_DRAFT_GROUPS, 'g1');
assert(nextGroupId(ngFromSplit) === 'g3', 'nextGroupId: không trùng id nhóm hiện có (g1,g2) → g3');

const lgBase = [
  makeSeries({ id: 'a', totalChapters: 1, chapters: [ch(1)] }),
  makeSeries({ id: 'b', totalChapters: 1, chapters: [ch(1)] }),
];
const lgList = [
  makeSeries({ id: 'a', totalChapters: 1, chapters: [ch(1, 'owned')] }),
  makeSeries({ id: 'b', totalChapters: 1, chapters: [ch(1)] }),
];
const lgOp = opBetween('lg', 'đổi a', lgBase, lgList, 'deferred');
const lgGroups: DraftGroupsState = {
  mode: 'groups',
  groups: [{ id: 'g1' }, { id: 'g2' }],
  seriesToGroup: { a: 'g1', b: 'g1' },
};
const lgIds = listDraftGroupSeriesIds(lgList, [lgOp], lgGroups, 'g1');
assert(JSON.stringify(lgIds) === JSON.stringify(['a']), 'listDraftGroupSeriesIds: bộ net-zero bị loại khỏi nhóm');

// Bộ có nhiều mục nháp chỉ đếm một lần.
const lmBase = [makeSeries({ id: 'm', totalChapters: 1, chapters: [ch(1)] })];
const lmList = [makeSeries({ id: 'm', name: 'M2', totalChapters: 1, chapters: [ch(1, 'owned')] })];
const lmOp = opBetween('lm', 'sửa tên + tập', lmBase, lmList, 'deferred');
const lmGroups: DraftGroupsState = {
  mode: 'groups',
  groups: [{ id: 'g1' }, { id: 'g2' }],
  seriesToGroup: { m: 'g1' },
};
assert(listDraftGroupSeriesIds(lmList, [lmOp], lmGroups, 'g1').length === 1, 'listDraftGroupSeriesIds: nhiều mục một bộ chỉ đếm một bộ');

// sanitize: mode none giữ nguyên.
assert(
  sanitizeDraftGroups([makeSeries({ id: 'x' })], [], EMPTY_DRAFT_GROUPS).mode === 'none',
  'sanitize: mode none giữ nguyên',
);

// sanitize: seriesToGroup rỗng vẫn giữ mode 'groups'.
const svList = [makeSeries({ id: 's1' }), makeSeries({ id: 's2' })];
const svGroups: DraftGroupsState = {
  mode: 'groups',
  groups: [{ id: 'g1' }, { id: 'g2' }],
  seriesToGroup: {},
};
const svSan = sanitizeDraftGroups(svList, [], svGroups);
assert(svSan.mode === 'groups', 'sanitize: seriesToGroup rỗng vẫn giữ mode groups');

// sanitize: 1 nhóm hợp lệ → giữ mode 'groups' (không tự về 'none').
const sOneList = [makeSeries({ id: 's1' }), makeSeries({ id: 's2' })];
const sOneGroups: DraftGroupsState = {
  mode: 'groups',
  groups: [{ id: 'g1' }],
  seriesToGroup: { s1: 'g1' },
};
const sOneSan = sanitizeDraftGroups(sOneList, [], sOneGroups);
assert(sOneSan.mode === 'groups' && sOneSan.groups.length === 1 && sOneSan.groups[0].id === 'g1', 'sanitize: 1 nhóm hợp lệ → giữ mode groups');

// sanitize: bỏ bộ không còn tồn tại (không trong list, không trong nháp).
const ssList = [makeSeries({ id: 'keep' })];
const ssGroups: DraftGroupsState = {
  mode: 'groups',
  groups: [{ id: 'g1' }, { id: 'g2' }],
  seriesToGroup: { gone: 'g1', keep: 'g2' },
};
const ssSan = sanitizeDraftGroups(ssList, [], ssGroups);
assert(
  ssSan.seriesToGroup.gone === undefined && ssSan.seriesToGroup.keep === 'g2',
  'sanitize: bỏ bộ không còn tồn tại',
);

// sanitize: bộ bị xóa (còn nháp xóa) vẫn giữ nhóm.
const sdBase = [makeSeries({ id: 'gone' })];
const sdList: MangaSeries[] = [];
const sdOp = opBetween('sd', 'xóa', sdBase, sdList, 'deferred');
const sdGroups: DraftGroupsState = {
  mode: 'groups',
  groups: [{ id: 'g1' }, { id: 'g2' }],
  seriesToGroup: { gone: 'g1' },
};
assert(
  sanitizeDraftGroups(sdList, [sdOp], sdGroups).seriesToGroup.gone === 'g1',
  'sanitize: bộ bị xóa (còn nháp) vẫn giữ nhóm',
);

// sanitize: cụm cha-con bị tách nhóm → về không chia.
const sbBase = [
  makeSeries({ id: 'p', totalChapters: 1, chapters: [ch(1)] }),
  makeSeries({ id: 'c', parentId: 'p', totalChapters: 1, chapters: [ch(1)] }),
];
const sbList = [
  makeSeries({ id: 'p', totalChapters: 1, chapters: [ch(1, 'owned')] }),
  makeSeries({ id: 'c', parentId: 'p', totalChapters: 1, chapters: [ch(1, 'owned')] }),
];
const sbOp = opBetween('sb', 'đổi cả hai', sbBase, sbList, 'deferred');
const sbGroups: DraftGroupsState = {
  mode: 'groups',
  groups: [{ id: 'g1' }, { id: 'g2' }],
  seriesToGroup: { p: 'g1', c: 'g2' },
};
const sbSan = sanitizeDraftGroups(sbList, [sbOp], sbGroups);
assert(sbSan.mode === 'none' && sbSan.groups.length === 0, 'sanitize: cụm cha-con tách nhóm → về không chia');

// Mô phỏng startSplitGroups ở mức hàm thuần: addGroup từ none + gán mọi bộ có nháp vào nhóm I.
const splitBase = [makeSeries({ id: 's1' }), makeSeries({ id: 's2' })];
const splitList = [makeSeries({ id: 's1', name: 'S1b' }), makeSeries({ id: 's2', name: 'S2b' })];
const splitOp = opBetween('split', 'sửa', splitBase, splitList, 'deferred');
let splitGroups = addGroup(EMPTY_DRAFT_GROUPS, 'g1');
const splitSeriesToGroup = { ...splitGroups.seriesToGroup };
for (const item of listDraftItems(splitList, [splitOp])) splitSeriesToGroup[item.seriesId] = 'g1';
splitGroups = { ...splitGroups, seriesToGroup: splitSeriesToGroup };
assert(splitGroups.mode === 'groups' && splitGroups.groups.length === 2, 'chia nhóm: addGroup từ none tạo 2 nhóm');
assert(
  splitGroups.seriesToGroup.s1 === 'g1' && splitGroups.seriesToGroup.s2 === 'g1',
  'chia nhóm: mọi bộ có nháp vào nhóm I',
);
assert(
  getGroupLabel(splitGroups, 'g1') === 'I' && getGroupLabel(splitGroups, 'g2') === 'II',
  'chia nhóm: nhãn I, II theo id g1, g2',
);

// ---------- 9. Khóa hành vi nháp: giảm total về 0 rồi hoàn nguyên phần thông tin cấp bộ ----------

const ztBase = makeSeries({
  id: 'zt',
  name: 'Bộ 5 tập',
  totalChapters: 5,
  chapters: [ch(1, 'owned'), ch(2, 'owned'), ch(3, 'owned'), ch(4, 'missing'), ch(5, 'missing')],
});
const ztAfter = makeSeries({ id: 'zt', name: 'Bộ 5 tập', totalChapters: 0, chapters: [] });
const ztOp = opBetween('zt-op', 'giảm tổng về 0', [ztBase], [ztAfter], 'deferred');
const ztInfo = revertSeriesInfo([ztAfter], [ztOp], 'zt');
const ztReverted = ztInfo.list.find((s) => s.id === 'zt');
assert(ztReverted?.totalChapters === 5, 'nháp 0 tập: hoàn nguyên info => totalChapters về 5');
assert(
  (ztReverted?.chapters ?? []).length === 0,
  'nháp 0 tập: hoàn nguyên info => không đụng chapters',
);
const ztFull = revertSeries([ztAfter], [ztOp], 'zt');
const ztFullReverted = ztFull.list.find((s) => s.id === 'zt');
assert(
  (ztFullReverted?.chapters ?? []).length === 5 &&
    (ztFullReverted?.chapters ?? []).filter((c) => c.status === 'owned').length === 3,
  'nháp 0 tập: hoàn nguyên cả bộ => chapters khôi phục 5 tập (3 tập đã có)',
);

// ---------- 10. Nhóm theo nhãn (id g1..g5) ----------

assert(groupIdForTag(1) === 'g1' && groupIdForTag(5) === 'g5', 'groupIdForTag: tag → g+tag');
assert(groupTagOfId('g1') === 1 && groupTagOfId('g5') === 5, 'groupTagOfId: g1..g5 hợp lệ');
assert(
  groupTagOfId('g6') === null &&
    groupTagOfId('g0') === null &&
    groupTagOfId('g1-2') === null &&
    groupTagOfId('A') === null &&
    groupTagOfId('') === null,
  'groupTagOfId: id ngoài g1..g5 → null',
);

const glMid: DraftGroupsState = { mode: 'groups', groups: [{ id: 'g1' }, { id: 'g3' }], seriesToGroup: {} };
assert(
  getGroupLabel(glMid, 'g1') === 'I' && getGroupLabel(glMid, 'g3') === 'III',
  'getGroupLabel: theo id (thiếu giữa g2 → vẫn III)',
);
assert(getGroupLabel(glMid, 'g2') === null, 'getGroupLabel: id không có trong groups → null');

assert(
  nextGroupId({ mode: 'groups', groups: [{ id: 'g1' }, { id: 'g3' }], seriesToGroup: {} }) === 'g2',
  'nextGroupId: thiếu giữa → g2',
);
assert(
  nextGroupId({
    mode: 'groups',
    groups: [{ id: 'g1' }, { id: 'g2' }, { id: 'g3' }, { id: 'g4' }, { id: 'g5' }],
    seriesToGroup: {},
  }) === 'g6',
  'nextGroupId: đủ 5 → g6',
);

const agNoneInv = addGroup(EMPTY_DRAFT_GROUPS, 'X');
assert(
  agNoneInv.mode === 'groups' && agNoneInv.groups.map((x) => x.id).join(',') === 'g1,g2',
  'addGroup: none + id không hợp lệ → g1, g2',
);
const agInv = addGroup({ mode: 'groups', groups: [{ id: 'g1' }, { id: 'g2' }], seriesToGroup: {} }, 'A');
assert(agInv.groups.length === 2, 'addGroup: id không hợp lệ bị bỏ qua');
const agDup = addGroup({ mode: 'groups', groups: [{ id: 'g1' }, { id: 'g2' }], seriesToGroup: {} }, 'g2');
assert(agDup.groups.length === 2, 'addGroup: id đã tồn tại bị bỏ qua');

const spBase = [
  makeSeries({ id: 'sp-a', totalChapters: 1, chapters: [ch(1)], groupTag: 1 }),
  makeSeries({ id: 'sp-b', totalChapters: 1, chapters: [ch(1)], groupTag: 3 }),
];
const spList = [
  makeSeries({ id: 'sp-a', totalChapters: 1, chapters: [ch(1, 'owned')], groupTag: 1 }),
  makeSeries({ id: 'sp-b', totalChapters: 1, chapters: [ch(1, 'owned')], groupTag: 3 }),
];
const spTagOp = opBetween('sp-op', 'đổi hai', spBase, spList, 'deferred');
const spSplit = splitDraftByTags(spList, [spTagOp], EMPTY_DRAFT_GROUPS);
assert(
  spSplit.mode === 'groups' && spSplit.groups.map((x) => x.id).join(',') === 'g1,g3',
  'splitDraftByTags: nhiều nhãn → g1,g3',
);
assert(
  spSplit.seriesToGroup['sp-a'] === 'g1' && spSplit.seriesToGroup['sp-b'] === 'g3',
  'splitDraftByTags: gán theo nhãn',
);
assert(!('activeGroupId' in spSplit), 'splitDraftByTags: kết quả không còn khóa activeGroupId');

const sp1Base = [makeSeries({ id: 'sp-c', totalChapters: 1, chapters: [ch(1)], groupTag: 2 })];
const sp1List = [makeSeries({ id: 'sp-c', totalChapters: 1, chapters: [ch(1, 'owned')], groupTag: 2 })];
const sp1Op = opBetween('sp1-op', 'đổi', sp1Base, sp1List, 'deferred');
const sp1Split = splitDraftByTags(sp1List, [sp1Op], EMPTY_DRAFT_GROUPS);
assert(
  sp1Split.groups.map((x) => x.id).join(',') === 'g2,g3' && sp1Split.seriesToGroup['sp-c'] === 'g2',
  'splitDraftByTags: 1 nhãn → 2 nhóm (nhãn kế rỗng)',
);
assert(sp1Split.groups.length >= 2, 'splitDraftByTags: 1 nhãn vẫn tạo ≥2 nhóm (không đổi hành vi)');

const sp5Base = [makeSeries({ id: 'sp-d', totalChapters: 1, chapters: [ch(1)], groupTag: 5 })];
const sp5List = [makeSeries({ id: 'sp-d', totalChapters: 1, chapters: [ch(1, 'owned')], groupTag: 5 })];
const sp5Op = opBetween('sp5-op', 'đổi', sp5Base, sp5List, 'deferred');
const sp5Split = splitDraftByTags(sp5List, [sp5Op], EMPTY_DRAFT_GROUPS);
assert(
  sp5Split.groups.map((x) => x.id).join(',') === 'g4,g5' && sp5Split.seriesToGroup['sp-d'] === 'g5',
  'splitDraftByTags: nhãn 5 → nhãn kế là 4',
);

const spEmpty = splitDraftByTags([], [], EMPTY_DRAFT_GROUPS);
assert(
  spEmpty.mode === 'groups' && spEmpty.groups.map((x) => x.id).join(',') === 'g1,g2' && Object.keys(spEmpty.seriesToGroup).length === 0,
  'splitDraftByTags: nháp rỗng → g1,g2 rỗng',
);

const clBase = [
  makeSeries({ id: 'cl-p', totalChapters: 1, chapters: [ch(1)], groupTag: 4 }),
  makeSeries({ id: 'cl-c', parentId: 'cl-p', totalChapters: 1, chapters: [ch(1)], groupTag: 1 }),
];
const clList = [
  makeSeries({ id: 'cl-p', totalChapters: 1, chapters: [ch(1, 'owned')], groupTag: 4 }),
  makeSeries({ id: 'cl-c', parentId: 'cl-p', totalChapters: 1, chapters: [ch(1, 'owned')], groupTag: 1 }),
];
const clOp = opBetween('cl-op', 'đổi cụm', clBase, clList, 'deferred');
const clSplit = splitDraftByTags(clList, [clOp], EMPTY_DRAFT_GROUPS);
assert(
  clSplit.seriesToGroup['cl-p'] === 'g4' && clSplit.seriesToGroup['cl-c'] === 'g4',
  'splitDraftByTags: cụm cha-con lấy nhãn bộ vào nháp đầu tiên',
);

const delBase = [makeSeries({ id: 'del-d', totalChapters: 1, chapters: [ch(1)], groupTag: 3 })];
const delTagOp = opBetween('del-op', 'xóa', delBase, [], 'deferred');
const delSplit = splitDraftByTags([], [delTagOp], EMPTY_DRAFT_GROUPS);
assert(delSplit.seriesToGroup['del-d'] === 'g3', 'splitDraftByTags: bộ bị xóa lấy nhãn từ base');

const spAlready: DraftGroupsState = { mode: 'groups', groups: [{ id: 'g1' }, { id: 'g2' }], seriesToGroup: {} };
assert(splitDraftByTags(spList, [spTagOp], spAlready) === spAlready, 'splitDraftByTags: mode groups → trả nguyên');

const asTagBase = [makeSeries({ id: 'as-t4', totalChapters: 1, chapters: [ch(1)], groupTag: 4 })];
const asTagList = [makeSeries({ id: 'as-t4', totalChapters: 1, chapters: [ch(1, 'owned')], groupTag: 4 })];
const asTagOp = opBetween('as-tag', 'đổi', asTagBase, asTagList, 'deferred');
const asTagG: DraftGroupsState = { mode: 'groups', groups: [{ id: 'g1' }, { id: 'g2' }], seriesToGroup: {} };
const asTagRes = assignSeriesToGroup(asTagList, [asTagOp], asTagG, 'as-t4');
assert(
  asTagRes.seriesToGroup['as-t4'] === 'g4' && asTagRes.groups.map((x) => x.id).join(',') === 'g1,g2,g4',
  'assignSeriesToGroup: bộ mới theo nhãn, tạo nhóm thiếu, sắp theo nhãn',
);
assert(assignSeriesToGroup(asTagList, [asTagOp], EMPTY_DRAFT_GROUPS, 'as-t4') === EMPTY_DRAFT_GROUPS, 'assignSeriesToGroup: mode none → trả nguyên');

const rtBase = [
  makeSeries({ id: 'rt-p', totalChapters: 1, chapters: [ch(1)], groupTag: 1 }),
  makeSeries({ id: 'rt-c', parentId: 'rt-p', totalChapters: 1, chapters: [ch(1)], groupTag: 1 }),
];
const rtList = [
  makeSeries({ id: 'rt-p', totalChapters: 1, chapters: [ch(1, 'owned')], groupTag: 1 }),
  makeSeries({ id: 'rt-c', parentId: 'rt-p', totalChapters: 1, chapters: [ch(1, 'owned')], groupTag: 1 }),
];
const rtOp = opBetween('rt-op', 'đổi cụm', rtBase, rtList, 'deferred');
const rtG: DraftGroupsState = { mode: 'groups', groups: [{ id: 'g1' }, { id: 'g2' }], seriesToGroup: { 'rt-p': 'g1', 'rt-c': 'g1' } };
const rtRes = retagClusterInGroups(rtList, [rtOp], rtG, 'rt-p', 3);
assert(rtRes.seriesToGroup['rt-p'] === 'g3' && rtRes.seriesToGroup['rt-c'] === 'g3', 'retagClusterInGroups: dời cả cụm sang g3');
assert(rtRes.groups.map((x) => x.id).join(',') === 'g1,g2,g3', 'retagClusterInGroups: tạo nhóm thiếu, sắp theo nhãn');
assert(rtRes.mode === 'groups' && rtRes.groups.some((x) => x.id === 'g1'), 'retagClusterInGroups: nhóm cũ rỗng vẫn giữ, không về none');
assert(rtList[1].groupTag === 1, 'retagClusterInGroups: không đổi nhãn thật của thành viên khác');

const rtNoEntry: DraftGroupsState = { mode: 'groups', groups: [{ id: 'g1' }, { id: 'g2' }], seriesToGroup: {} };
assert(retagClusterInGroups(rtList, [rtOp], rtNoEntry, 'rt-p', 3) === rtNoEntry, 'retagClusterInGroups: bộ không có trong seriesToGroup → trả nguyên');
assert(retagClusterInGroups(rtList, [rtOp], EMPTY_DRAFT_GROUPS, 'rt-p', 3) === EMPTY_DRAFT_GROUPS, 'retagClusterInGroups: mode none → trả nguyên');

const mvBase = [
  makeSeries({ id: 'mv-1', totalChapters: 1, chapters: [ch(1)], groupTag: 2 }),
  makeSeries({ id: 'mv-2', parentId: 'mv-1', totalChapters: 1, chapters: [ch(1)], groupTag: 3 }),
];
const mvList = [
  makeSeries({ id: 'mv-1', totalChapters: 1, chapters: [ch(1, 'owned')], groupTag: 2 }),
  makeSeries({ id: 'mv-2', parentId: 'mv-1', totalChapters: 1, chapters: [ch(1, 'owned')], groupTag: 3 }),
];
const mvOp = opBetween('mv-op', 'đổi cụm', mvBase, mvList, 'deferred');
const mvG: DraftGroupsState = { mode: 'groups', groups: [{ id: 'g2' }, { id: 'g3' }], seriesToGroup: { 'mv-1': 'g2', 'mv-2': 'g2' } };
const mvRes = getTagMovesForGroupMove(mvList, [mvOp], mvG, 'mv-1', 'g2');
assert(mvRes.length === 1 && mvRes[0].seriesId === 'mv-2' && mvRes[0].tag === 2, 'getTagMovesForGroupMove: bộ đã đúng nhãn bị bỏ, còn lại đổi về n');
assert(getTagMovesForGroupMove(mvList, [mvOp], mvG, 'mv-1', 'g6').length === 0, 'getTagMovesForGroupMove: nhóm đích không hợp lệ → []');
assert(getTagMovesForGroupMove(mvList, [mvOp], EMPTY_DRAFT_GROUPS, 'mv-1', 'g2').length === 0, 'getTagMovesForGroupMove: mode none → []');

const mgBase = [
  makeSeries({ id: 'mg-a', totalChapters: 1, chapters: [ch(1)], groupTag: 1 }),
  makeSeries({ id: 'mg-b', totalChapters: 1, chapters: [ch(1)], groupTag: 2 }),
  makeSeries({ id: 'mg-c', totalChapters: 1, chapters: [ch(1)], groupTag: 5 }),
  makeSeries({ id: 'mg-d', totalChapters: 1, chapters: [ch(1)], groupTag: 2 }),
];
const mgList = [
  makeSeries({ id: 'mg-a', totalChapters: 1, chapters: [ch(1, 'owned')], groupTag: 1 }),
  makeSeries({ id: 'mg-b', totalChapters: 1, chapters: [ch(1, 'owned')], groupTag: 2 }),
  makeSeries({ id: 'mg-c', totalChapters: 1, chapters: [ch(1, 'owned')], groupTag: 5 }),
  makeSeries({ id: 'mg-d', totalChapters: 1, chapters: [ch(1, 'owned')], groupTag: 2 }),
];
const mgOp = opBetween('mg-op', 'đổi', mgBase, mgList, 'deferred');
const mgG: DraftGroupsState = {
  mode: 'groups',
  groups: [{ id: 'g1' }, { id: 'g2' }, { id: 'g5' }],
  seriesToGroup: { 'mg-a': 'g1', 'mg-b': 'g1', 'mg-c': 'g1', 'mg-d': 'g2' },
};
const mgRes = getTagMovesForGroupMerge(mgList, [mgOp], mgG, 'g1', 'g2');
assert(
  mgRes.length === 2 && mgRes[0].seriesId === 'mg-a' && mgRes[0].tag === 2 && mgRes[1].seriesId === 'mg-c' && mgRes[1].tag === 2,
  'getTagMovesForGroupMerge: gộp bình thường, bộ nhãn khác vào fromId đổi về nhãn intoId',
);
assert(
  !mgRes.some((m) => m.seriesId === 'mg-b') && !mgRes.some((m) => m.seriesId === 'mg-d'),
  'getTagMovesForGroupMerge: bộ đã đúng nhãn / không thuộc fromId bị bỏ',
);
assert(getTagMovesForGroupMerge(mgList, [mgOp], mgG, 'gX', 'g2').length === 0, 'getTagMovesForGroupMerge: id không hợp lệ → []');
assert(getTagMovesForGroupMerge(mgList, [mgOp], mgG, 'g1', 'g1').length === 0, 'getTagMovesForGroupMerge: fromId = intoId → []');
assert(getTagMovesForGroupMerge(mgList, [mgOp], EMPTY_DRAFT_GROUPS, 'g1', 'g2').length === 0, 'getTagMovesForGroupMerge: mode none → []');

const rlSort = relabelGroups({ mode: 'groups', groups: [{ id: 'g3' }, { id: 'g1' }, { id: 'NOPE' }], seriesToGroup: { x: 'g3', y: 'NOPE' } });
assert(
  rlSort.groups.map((x) => x.id).join(',') === 'g1,g3' && rlSort.seriesToGroup.x === 'g3' && rlSort.seriesToGroup.y === undefined,
  'relabelGroups: bỏ id không hợp lệ, sắp theo nhãn, dọn seriesToGroup trỏ nhóm lỗi',
);
const rlOne = relabelGroups({ mode: 'groups', groups: [{ id: 'g1' }, { id: 'NOPE' }], seriesToGroup: { x: 'g1' } });
assert(
  rlOne.mode === 'groups' && rlOne.groups.length === 1 && rlOne.groups[0].id === 'g1' && rlOne.seriesToGroup.x === 'g1',
  'relabelGroups: sau lọc còn 1 nhóm → giữ mode groups',
);

const migBase = [
  makeSeries({ id: 'mig-a', totalChapters: 1, chapters: [ch(1)], groupTag: 1 }),
  makeSeries({ id: 'mig-b', totalChapters: 1, chapters: [ch(1)], groupTag: 2 }),
];
const migList = [
  makeSeries({ id: 'mig-a', totalChapters: 1, chapters: [ch(1, 'owned')], groupTag: 1 }),
  makeSeries({ id: 'mig-b', totalChapters: 1, chapters: [ch(1, 'owned')], groupTag: 2 }),
];
const migOp = opBetween('mig-op', 'đổi hai', migBase, migList, 'deferred');
const migOld: DraftGroupsState = { mode: 'groups', groups: [{ id: 'g1-2' }, { id: 'A' }], seriesToGroup: { 'mig-a': 'g1-2', 'mig-b': 'A', gone: 'A' } };
const migSan = sanitizeDraftGroups(migList, [migOp], migOld);
assert(
  migSan.mode === 'groups' && migSan.groups.map((x) => x.id).join(',') === 'g1,g2',
  'sanitize: định dạng cũ di cư theo nhãn',
);
assert(
  migSan.seriesToGroup['mig-a'] === 'g1' && migSan.seriesToGroup['mig-b'] === 'g2' && migSan.seriesToGroup.gone === undefined,
  'sanitize: di cư gán theo nhãn, bỏ bộ không tồn tại',
);

const migOneBase = [makeSeries({ id: 'mig-c', totalChapters: 1, chapters: [ch(1)], groupTag: 1 })];
const migOneList = [makeSeries({ id: 'mig-c', totalChapters: 1, chapters: [ch(1, 'owned')], groupTag: 1 })];
const migOneOp = opBetween('mig-one', 'đổi', migOneBase, migOneList, 'deferred');
const migOneOld: DraftGroupsState = { mode: 'groups', groups: [{ id: 'A' }, { id: 'B' }], seriesToGroup: { 'mig-c': 'A' } };
const migOneSan = sanitizeDraftGroups(migOneList, [migOneOp], migOneOld);
assert(
  migOneSan.mode === 'groups' && migOneSan.groups.map((x) => x.id).join(',') === 'g1' && migOneSan.seriesToGroup['mig-c'] === 'g1',
  'sanitize: di cư ra đúng 1 nhóm → giữ mode groups',
);

// Ràng buộc bất biến: dữ liệu toàn nhãn thiếu/1 + mode none ⇒ các hàm trả g nguyên.
const invBase = [makeSeries({ id: 'inv-1', totalChapters: 1, chapters: [ch(1)] })];
const invList = [makeSeries({ id: 'inv-1', totalChapters: 1, chapters: [ch(1, 'owned')] })];
const invOp = opBetween('inv-op', 'đổi', invBase, invList, 'deferred');
assert(assignSeriesToGroup(invList, [invOp], EMPTY_DRAFT_GROUPS, 'inv-1') === EMPTY_DRAFT_GROUPS, 'bất biến: assignSeriesToGroup mode none trả nguyên');
assert(retagClusterInGroups(invList, [invOp], EMPTY_DRAFT_GROUPS, 'inv-1', 1) === EMPTY_DRAFT_GROUPS, 'bất biến: retagClusterInGroups mode none trả nguyên');
assert(moveSeriesToGroup(invList, [invOp], EMPTY_DRAFT_GROUPS, 'inv-1', 'g1') === EMPTY_DRAFT_GROUPS, 'bất biến: moveSeriesToGroup mode none trả nguyên');

// ---------- 11. rebaseDraftOps (dịch bản gốc khi tạm tắt nháp) ----------

function ownedCount(n: number, count: number): Chapter {
  return { number: n, status: 'owned', count };
}

function deferredNet(ops: PendingOp[]): SeriesChange[] {
  return netChanges(ops.filter((o) => o.historyMode === 'deferred'));
}

// ca 1: gốc 0, nháp 1, sửa thẳng 3 → gốc 2; Xóa nháp = 2, Áp dụng = 3.
{
  const B = makeSeries({ id: 'rb1', totalChapters: 1, chapters: [ch(1)] });
  const C = makeSeries({ id: 'rb1', totalChapters: 1, chapters: [ownedCount(1, 1)] });
  const A = makeSeries({ id: 'rb1', totalChapters: 1, chapters: [ownedCount(1, 3)] });
  const ops = [opBetween('rb1-op', 'nháp', [B], [C], 'deferred')];
  const rebased = rebaseDraftOps([C], [A], ops);
  const before = deferredNet(rebased)[0]!.before!;
  assert(before.chapters[0].status === 'owned' && before.chapters[0].count === 2, 'rebase: gốc 0, nháp 1, sửa 3 → gốc 2');
  const reverted = revertAll([A], rebased);
  assert(reverted.list[0].chapters[0].count === 2, 'rebase: Xóa nháp = 2');
  assert(applyAll([A], rebased, EMPTY_DRAFT_GROUPS).applied.length === 1, 'rebase: Áp dụng = 3 (giữ 1 op chốt)');
}

// ca 2: gốc 0, nháp hiện 2, sửa 1 → gốc 0, vẫn nháp, hiện 1.
{
  const B = makeSeries({ id: 'rb2', totalChapters: 1, chapters: [ch(1)] });
  const C = makeSeries({ id: 'rb2', totalChapters: 1, chapters: [ownedCount(1, 2)] });
  const A = makeSeries({ id: 'rb2', totalChapters: 1, chapters: [ownedCount(1, 1)] });
  const ops = [opBetween('rb2-op', 'nháp', [B], [C], 'deferred')];
  const rebased = rebaseDraftOps([C], [A], ops);
  const before = deferredNet(rebased)[0]!.before!;
  assert(before.chapters[0].status === 'missing', 'rebase: gốc 0, nháp 2, sửa 1 → gốc 0 (vẫn nháp)');
  assert(deferredNet(rebased).length === 1, 'rebase: ca 2 vẫn còn mục nháp');
}

// ca 3: gốc 0, nháp hiện 1, sửa 0 → hết nháp.
{
  const B = makeSeries({ id: 'rb3', totalChapters: 1, chapters: [ch(1)] });
  const C = makeSeries({ id: 'rb3', totalChapters: 1, chapters: [ownedCount(1, 1)] });
  const A = makeSeries({ id: 'rb3', totalChapters: 1, chapters: [ch(1)] });
  const ops = [opBetween('rb3-op', 'nháp', [B], [C], 'deferred')];
  const rebased = rebaseDraftOps([C], [A], ops);
  assert(deferredNet(rebased).length === 0, 'rebase: gốc 0, nháp 1, sửa 0 → hết nháp');
}

// ca 4: gốc 3, nháp hiện 1, sửa 5 → gốc 7.
{
  const B = makeSeries({ id: 'rb4', totalChapters: 1, chapters: [ownedCount(1, 3)] });
  const C = makeSeries({ id: 'rb4', totalChapters: 1, chapters: [ownedCount(1, 1)] });
  const A = makeSeries({ id: 'rb4', totalChapters: 1, chapters: [ownedCount(1, 5)] });
  const ops = [opBetween('rb4-op', 'nháp', [B], [C], 'deferred')];
  const rebased = rebaseDraftOps([C], [A], ops);
  const before = deferredNet(rebased)[0]!.before!;
  assert(before.chapters[0].status === 'owned' && before.chapters[0].count === 7, 'rebase: gốc 3, nháp 1, sửa 5 → gốc 7');
}

// ca 5: gốc total 10, nháp total 12 (tập 11 nháp +1), sửa thẳng total 13 → tập 11-13 thành thật, tập 11 còn nháp +1.
{
  const mk = (n: number) => ch(n);
  const B = makeSeries({ id: 'rb5', totalChapters: 10, chapters: Array.from({ length: 10 }, (_, i) => mk(i + 1)) });
  const C = makeSeries({
    id: 'rb5',
    totalChapters: 12,
    chapters: [...Array.from({ length: 10 }, (_, i) => mk(i + 1)), ownedCount(11, 1), ch(12)],
  });
  const A = makeSeries({
    id: 'rb5',
    totalChapters: 13,
    chapters: [...Array.from({ length: 10 }, (_, i) => mk(i + 1)), ownedCount(11, 1), ch(12), ch(13)],
  });
  const ops = [opBetween('rb5-op', 'nháp', [B], [C], 'deferred')];
  const rebased = rebaseDraftOps([C], [A], ops);
  const before = deferredNet(rebased)[0]!.before!;
  assert(before.totalChapters === 13, 'rebase: total đổi → bản gốc theo tổng mới 13');
  assert(before.chapters.length === 13 && before.chapters.every((x) => x.status === 'missing'), 'rebase: tập 11-13 thành thật (missing)');
  const items = listDraftItems([A], rebased);
  assert(items.length === 1 && items[0].kind === 'chapter' && items[0].key === 11, 'rebase: tập 11 còn nháp +1');
}
// Tái hiện lỗi thứ tự khóa: bộ 8 tập, gốc tập 1-3 owned, nháp thêm tập 4, sửa thẳng thêm tập 5.
// Đúng ra chỉ tập 4 còn nháp; lỗi làm tập 1,2,3,5 bị coi là thay đổi.
{
  const o = (n: number): Chapter => ({ number: n, status: 'owned', tags: [], count: 1 });
  const m = (n: number): Chapter => ({ number: n, status: 'missing', tags: [] });
  const mkChapters = (ownedUpTo: number): Chapter[] =>
    Array.from({ length: 8 }, (_, i) => (i + 1 <= ownedUpTo ? o(i + 1) : m(i + 1)));
  const B = makeSeries({ id: 'rb-key', totalChapters: 8, chapters: mkChapters(3) });
  const C = makeSeries({ id: 'rb-key', totalChapters: 8, chapters: mkChapters(4) });
  const A = makeSeries({ id: 'rb-key', totalChapters: 8, chapters: mkChapters(5) });
  const ops = [opBetween('rb-key-op', 'nháp thêm tập 4', [B], [C], 'deferred')];
  const rebased = rebaseDraftOps([C], [A], ops);
  const items = listDraftItems([A], rebased);
  assert(
    items.length === 1 && items[0].kind === 'chapter' && items[0].key === 4,
    'rebase: nháp thêm tập 4 + sửa thẳng thêm 5 → chỉ tập 4 có nháp',
  );
}

// (a) sửa thẳng tăng số bản của một tập đã có khác → tập đó không có nháp.
{
  const o = (n: number, count: number): Chapter => ({ number: n, status: 'owned', tags: [], count });
  const B = makeSeries({ id: 'rb-a', totalChapters: 2, chapters: [o(1, 1), o(2, 1)] });
  const C = makeSeries({ id: 'rb-a', totalChapters: 2, chapters: [o(1, 2), o(2, 1)] });
  const A = makeSeries({ id: 'rb-a', totalChapters: 2, chapters: [o(1, 2), o(2, 2)] });
  const ops = [opBetween('rb-a-op', 'nháp tăng tập 1', [B], [C], 'deferred')];
  const rebased = rebaseDraftOps([C], [A], ops);
  const items = listDraftItems([A], rebased);
  assert(
    items.length === 1 && items[0].kind === 'chapter' && items[0].key === 1,
    'rebase: sửa thẳng tăng số bản tập khác → chỉ tập nháp còn lại (tập 2 không nháp)',
  );
}

// (b) tương tự với tập đặc biệt.
{
  const sp = (id: string, count: number): SpecialChapter => ({ id, name: id, status: 'owned', tags: [], count });
  const B = makeSeries({ id: 'rb-b', totalChapters: 0, chapters: [], specialChapters: [sp('sa', 1), sp('sb', 1)] });
  const C = makeSeries({ id: 'rb-b', totalChapters: 0, chapters: [], specialChapters: [sp('sa', 2), sp('sb', 1)] });
  const A = makeSeries({ id: 'rb-b', totalChapters: 0, chapters: [], specialChapters: [sp('sa', 2), sp('sb', 2)] });
  const ops = [opBetween('rb-b-op', 'nháp tăng sp sa', [B], [C], 'deferred')];
  const rebased = rebaseDraftOps([C], [A], ops);
  const items = listDraftItems([A], rebased);
  assert(
    items.length === 1 && items[0].kind === 'special-chapter' && items[0].key === 'sa',
    'rebase: sửa thẳng tăng số bản tập đặc biệt khác → chỉ tập đặc biệt nháp còn lại',
  );
}

// (c) nháp đã lưu có gốc lệch thứ tự khóa → không bị coi là thay đổi.
{
  const chB: Chapter = { number: 1, status: 'owned', count: 1, tags: [] };
  const chA: Chapter = { number: 1, status: 'owned', tags: [], count: 1 };
  const spB: SpecialChapter = { id: 'x', name: 'X', status: 'owned', count: 1, tags: [] };
  const spA: SpecialChapter = { id: 'x', name: 'X', status: 'owned', tags: [], count: 1 };
  const B = makeSeries({ id: 'rb-c', totalChapters: 1, chapters: [chB], specialChapters: [spB] });
  const A = makeSeries({ id: 'rb-c', totalChapters: 1, chapters: [chA], specialChapters: [spA] });
  const change: SeriesChange = { id: 'rb-c', before: B, after: A, indexBefore: 0 };
  const op = mkOp('rb-c-op', 'nháp lưu', [change], 'deferred');
  assert(
    listDraftItems([A], [op]).length === 0,
    'rebase: nháp lưu gốc lệch thứ tự khóa → không còn bị coi là thay đổi',
  );
}

// (d) Xóa nháp: tập nháp về cũ, tập sửa thẳng giữ số mới.
{
  const o = (n: number): Chapter => ({ number: n, status: 'owned', tags: [], count: 1 });
  const m = (n: number): Chapter => ({ number: n, status: 'missing', tags: [] });
  const mkChapters = (ownedUpTo: number): Chapter[] =>
    Array.from({ length: 8 }, (_, i) => (i + 1 <= ownedUpTo ? o(i + 1) : m(i + 1)));
  const B = makeSeries({ id: 'rb-d', totalChapters: 8, chapters: mkChapters(3) });
  const C = makeSeries({ id: 'rb-d', totalChapters: 8, chapters: mkChapters(4) });
  const A = makeSeries({ id: 'rb-d', totalChapters: 8, chapters: mkChapters(5) });
  const ops = [opBetween('rb-d-op', 'nháp thêm tập 4', [B], [C], 'deferred')];
  const rebased = rebaseDraftOps([C], [A], ops);
  const reverted = revertAll([A], rebased);
  const ch4 = reverted.list[0].chapters.find((c) => c.number === 4);
  const ch5 = reverted.list[0].chapters.find((c) => c.number === 5);
  assert(ch4?.status === 'missing', 'rebase: Xóa nháp → tập 4 về cũ (missing)');
  assert(ch5?.status === 'owned' && ch5?.count === 1, 'rebase: Xóa nháp → tập 5 giữ số mới (owned, count 1)');
}

// bộ tạo trong nháp: giữ before=null, after=A; xóa thẳng thì bỏ nháp.
{
  const G = makeSeries({ id: 'rb-new', name: 'Nhóm', totalChapters: 0, chapters: [] });
  const G2 = makeSeries({ id: 'rb-new', name: 'Nhóm đổi', totalChapters: 0, chapters: [] });
  const ops = [opBetween('rb-new-op', 'tạo', [], [G], 'deferred')];
  const rebased = rebaseDraftOps([G], [G2], ops);
  const net = deferredNet(rebased);
  assert(net.length === 1 && net[0].before === null && net[0].after!.name === 'Nhóm đổi', 'rebase: bộ tạo trong nháp giữ before=null, after=A');
  const rebasedDel = rebaseDraftOps([G], [], ops);
  assert(deferredNet(rebasedDel).length === 0, 'rebase: xóa thẳng bộ tạo trong nháp → bỏ nháp');
}

// xóa thẳng bộ có nháp → bỏ nháp.
{
  const S = makeSeries({ id: 'rb-del', totalChapters: 1, chapters: [ch(1)] });
  const Sd = makeSeries({ id: 'rb-del', totalChapters: 1, chapters: [ownedCount(1, 1)] });
  const ops = [opBetween('rb-del-op', 'nháp', [S], [Sd], 'deferred')];
  const rebased = rebaseDraftOps([Sd], [], ops);
  assert(deferredNet(rebased).length === 0, 'rebase: xóa thẳng bộ có nháp → bỏ nháp');
}

// xóa thẳng tập thường → bỏ khỏi bản gốc.
{
  const B = makeSeries({ id: 'rb-ch', totalChapters: 2, chapters: [ch(1), ch(2)] });
  const C = makeSeries({ id: 'rb-ch', totalChapters: 2, chapters: [ownedCount(1, 1), ch(2)] });
  const A = makeSeries({ id: 'rb-ch', totalChapters: 2, chapters: [ownedCount(1, 1)] });
  const ops = [opBetween('rb-ch-op', 'nháp', [B], [C], 'deferred')];
  const rebased = rebaseDraftOps([C], [A], ops);
  const before = deferredNet(rebased)[0]!.before!;
  assert(before.chapters.length === 1 && before.chapters[0].number === 1, 'rebase: xóa thẳng tập thường → bỏ khỏi bản gốc');
}

// xóa thẳng tập đặc biệt → bỏ khỏi bản gốc.
{
  const B = makeSeries({ id: 'rb-spdel', totalChapters: 0, chapters: [], specialChapters: [spc('s1', 'ĐB'), spc('s2', 'ĐB2')] });
  const C = makeSeries({ id: 'rb-spdel', totalChapters: 0, chapters: [], specialChapters: [{ ...spc('s1', 'ĐB'), status: 'owned' as ChapterStatus }, spc('s2', 'ĐB2')] });
  const A = makeSeries({ id: 'rb-spdel', totalChapters: 0, chapters: [], specialChapters: [{ ...spc('s1', 'ĐB'), status: 'owned' as ChapterStatus }] });
  const ops = [opBetween('rb-spdel-op', 'nháp', [B], [C], 'deferred')];
  const rebased = rebaseDraftOps([C], [A], ops);
  const before = deferredNet(rebased)[0]!.before!;
  assert((before.specialChapters ?? []).length === 1 && before.specialChapters![0].id === 's1', 'rebase: xóa thẳng tập đặc biệt → bỏ khỏi bản gốc');
}

// thêm thẳng tập đặc biệt → bản gốc lấy theo A (không thành nháp).
{
  const B = makeSeries({ id: 'rb-sp', name: 'A', totalChapters: 0, chapters: [] });
  const C = makeSeries({ id: 'rb-sp', name: 'A2', totalChapters: 0, chapters: [] });
  const A = makeSeries({ id: 'rb-sp', name: 'A2', totalChapters: 0, chapters: [], specialChapters: [spc('sp1', 'ĐB')] });
  const ops = [opBetween('rb-sp-op', 'đổi tên', [B], [C], 'deferred')];
  const rebased = rebaseDraftOps([C], [A], ops);
  const before = deferredNet(rebased)[0]!.before!;
  assert((before.specialChapters ?? []).length === 1, 'rebase: thêm thẳng tập đặc biệt → bản gốc có tập');
  assert(listDraftItems([A], rebased).every((i) => i.kind !== 'special-chapter'), 'rebase: thêm thẳng tập đặc biệt không tạo mục nháp');
  assert(before.name === 'A', 'rebase: nháp đổi tên vẫn giữ (name B)');
}

// sửa tên và tag thẳng: A khác C → bản gốc lấy A; không khác → giữ B.
{
  const B = makeSeries({ id: 'rb-tag', name: 'A', tags: ['x'], totalChapters: 0, chapters: [] });
  const C = makeSeries({ id: 'rb-tag', name: 'B', tags: ['x'], totalChapters: 0, chapters: [] });
  const A = makeSeries({ id: 'rb-tag', name: 'B', tags: ['y'], totalChapters: 0, chapters: [] });
  const ops = [opBetween('rb-tag-op', 'đổi tên', [B], [C], 'deferred')];
  const rebased = rebaseDraftOps([C], [A], ops);
  const before = deferredNet(rebased)[0]!.before!;
  assert(before.name === 'A', 'rebase: tên không đổi thẳng → giữ B');
  assert(JSON.stringify(before.tags) === JSON.stringify(['y']), 'rebase: tag đổi thẳng → bản gốc lấy A');
}
// parentId mồ côi khi Xóa nháp (bộ lớn tạo trong nháp bị bỏ) → parentId về null.
{
  const X = makeSeries({ id: 'rb-x', totalChapters: 0, chapters: [] });
  const Xmoved = makeSeries({ id: 'rb-x', parentId: 'rb-g', totalChapters: 0, chapters: [] });
  const G = makeSeries({ id: 'rb-g', name: 'G', totalChapters: 0, chapters: [] });
  const list = [Xmoved, G];
  const ops = [
    opBetween('rb-g-op', 'tạo G', [], [G], 'deferred'),
    opBetween('rb-x-op', 'chuyển X', [X], [Xmoved], 'now'),
  ];
  const reverted = revertAll(list, ops);
  assert(!reverted.list.some((s) => s.id === 'rb-g'), 'rebase: Xóa nháp bỏ bộ lớn tạo trong nháp');
  assert(reverted.list.find((s) => s.id === 'rb-x')?.parentId == null, 'rebase: Xóa nháp → parentId mồ côi về null');
  assert(noDanglingParent(reverted.list), 'rebase: Xóa nháp không để parentId treo');
}

// rule e: B'.parentId trỏ bộ bị xóa thẳng → null.
{
  const P = makeSeries({ id: 'rb-p', totalChapters: 0, chapters: [] });
  const Q = makeSeries({ id: 'rb-q', totalChapters: 0, chapters: [] });
  const Xb = makeSeries({ id: 'rb-cx', parentId: 'rb-p', totalChapters: 0, chapters: [] });
  const Xc = makeSeries({ id: 'rb-cx', parentId: 'rb-q', totalChapters: 0, chapters: [] });
  const ops = [opBetween('rb-move', 'chuyển X vào Q', [P, Q, Xb], [P, Q, Xc], 'deferred')];
  const rebased = rebaseDraftOps([P, Q, Xc], [Q, Xc], ops);
  const before = deferredNet(rebased).find((c) => c.id === 'rb-cx')!.before!;
  assert(before.parentId == null, 'rebase: B\'.parentId trỏ bộ bị xóa thẳng → null');
}

// đổi ảnh/nhãn khi tạm tắt không tạo mục nháp (ảnh/nhãn lấy theo A, không thành viền vàng).
{
  const B = makeSeries({ id: 'rb-img', totalChapters: 1, chapters: [ch(1)] });
  const C = makeSeries({ id: 'rb-img', totalChapters: 1, chapters: [ownedCount(1, 1)] });
  const A = makeSeries({ id: 'rb-img', totalChapters: 1, chapters: [ownedCount(1, 1)], coverImageUri: 'new.jpg', groupTag: 3 });
  const ops = [opBetween('rb-img-op', 'nháp', [B], [C], 'deferred')];
  const rebased = rebaseDraftOps([C], [A], ops);
  const before = deferredNet(rebased)[0]!.before!;
  assert(before.coverImageUri === 'new.jpg' && before.groupTag === 3, 'rebase: ảnh/nhãn lấy theo A (bản gốc)');
  const items = listDraftItems([A], rebased);
  assert(items.length === 1 && items[0].kind === 'chapter', 'rebase: đổi ảnh/nhãn không tạo mục nháp mới');
}

// không mutate input; không có deferred thì trả nguyên ops.
{
  const B = makeSeries({ id: 'rb-fz', totalChapters: 1, chapters: [ch(1)] });
  const C = makeSeries({ id: 'rb-fz', totalChapters: 1, chapters: [ownedCount(1, 1)] });
  const A = makeSeries({ id: 'rb-fz', totalChapters: 1, chapters: [ownedCount(1, 3)] });
  const ops = [opBetween('rb-fz-op', 'nháp', [B], [C], 'deferred')];
  const frozenPrev = deepFreeze(clone([C]));
  const frozenNext = deepFreeze(clone([A]));
  const frozenOps = deepFreeze(clone(ops));
  rebaseDraftOps(frozenPrev, frozenNext, frozenOps);
  assert(sameList(frozenPrev, [C]) && sameList(frozenNext, [A]), 'rebase: không mutate prevList/nextList');
  assert(JSON.stringify(frozenOps) === JSON.stringify(ops), 'rebase: không mutate ops');
  const onlyNow = [opBetween('rb-now', 'sửa', [B], [C], 'now')];
  assert(rebaseDraftOps([C], [A], onlyNow) === onlyNow, 'rebase: không deferred → trả nguyên ops');
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);




