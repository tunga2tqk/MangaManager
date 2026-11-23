import type { Chapter, ChapterStatus, MangaSeries, SpecialChapter } from '../types';
import {
  diffSeriesLists,
  netChanges,
  type HistoryMode,
  type PendingOp,
  type SeriesChange,
} from '../utils/opLog';
import { computeDeleteSeries } from '../utils/groupOps';
import { toggleChapterStatus, toggleSpecialChapterStatus } from '../utils/chapterOps';
import {
  applyAll,
  applyGroup,
  addGroup,
  assignSeriesToGroup,
  countDraft,
  countDraftByGroup,
  DRAFT_UNASSIGNED_GROUP_ID,
  EMPTY_DRAFT_GROUPS,
  getDraftOps,
  getGroupLabel,
  listDraftItems,
  MAX_DRAFT_GROUPS,
  mergeGroups,
  mergeGroupsState,
  moveSeriesToGroup,
  parseDraft,
  relabelGroups,
  removeGroupAndRevert,
  removeGroupState,
  revertAll,
  revertChapter,
  revertGroup,
  revertSeries,
  revertSeriesInfo,
  revertSpecialChapter,
  serializeDraft,
  seriesComponent,
  validateGroups,
  type DraftGroupsState,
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
  activeGroupId: 'g1',
};
const countByGroup = countDraftByGroup([sChOwned], [chOp], groupsForCount);
assert(countByGroup['g1'] === 1 && (countByGroup['g2'] ?? 0) === 0, 'đếm: countDraftByGroup gán đúng nhóm');
const unassigned = countDraftByGroup([sChOwned], [chOp], { ...EMPTY_DRAFT_GROUPS });
assert(unassigned[DRAFT_UNASSIGNED_GROUP_ID] === 1, 'đếm: chưa xếp nhóm tính vào key unassigned');

// ---------- Nhóm ----------

const g0 = clone(EMPTY_DRAFT_GROUPS);
const gA = addGroup(g0, 'A');
assert(gA.mode === 'groups' && gA.groups.length === 2 && gA.groups[0].id === 'A' && gA.groups[1].id === 'A-2', 'nhóm: thêm nhóm đầu từ none => 2 nhóm I, II');

const gB = addGroup(gA, 'B');
const gC = addGroup(gB, 'C');
const gD = addGroup(gC, 'D');
const gE = addGroup(gD, 'E');
assert(gD.groups.length === 5, 'nhóm: thêm tới tối đa 5 nhóm');
const gF = addGroup(gE, 'F');
assert(gF.groups.length === 5 && !gF.groups.some((x) => x.id === 'F'), 'nhóm: thêm nhóm thứ 6 là no-op');

const removedMiddle = removeGroupState(gD, 'B');
assert(
  removedMiddle.groups.length === 4 && removedMiddle.groups.map((x) => x.id).join(',') === 'A,A-2,C,D',
  'nhóm: xóa nhóm giữa => nhãn đánh số lại (C thành III)',
);
assert(getGroupLabel(removedMiddle, 'C') === 'III', 'nhóm: getGroupLabel đánh lại sau khi xóa giữa');

const removedLast = removeGroupState(gD, 'D');
assert(removedLast.groups.length === 4 && removedLast.groups[removedLast.groups.length - 1].id === 'C', 'nhóm: xóa nhóm cuối');

const twoOnly = removeGroupState(gA, 'A');
assert(twoOnly.mode === 'none' && twoOnly.groups.length === 0 && Object.keys(twoOnly.seriesToGroup).length === 0, 'nhóm: chỉ còn 1 nhóm => về mode none');

const gEmptyKept: DraftGroupsState = { mode: 'groups', groups: [{ id: 'x' }, { id: 'y' }, { id: 'z' }], seriesToGroup: { a: 'x' }, activeGroupId: 'x' };
const gRemoveY = removeGroupState(gEmptyKept, 'y');
assert(gRemoveY.groups.length === 2 && gRemoveY.seriesToGroup['a'] === 'x', 'nhóm: nhóm rỗng được giữ, xóa nhóm giữa rỗng không đụng seriesToGroup khác');

const gNoopRemove = removeGroupState(gD, 'NOPE');
assert(gNoopRemove === gD, 'nhóm: xóa nhóm không tồn tại là no-op');

const gNoopMerge = mergeGroupsState(gD, 'NOPE', 'A');
assert(gNoopMerge === gD, 'nhóm: gộp nhóm không tồn tại là no-op');

const merged = mergeGroups(gA, 'A', 'A-2');
assert(merged.groups.length === 0 && merged.mode === 'none', 'nhóm: gộp 2 nhóm còn 1 => về none');

const labels = [getGroupLabel(gD, 'A'), getGroupLabel(gD, 'A-2'), getGroupLabel(gD, 'B'), getGroupLabel(gD, 'C'), getGroupLabel(gD, 'D')];
assert(labels.join(',') === 'I,II,III,IV,V', 'nhóm: nhãn I..V theo thứ tự');
assert(getGroupLabel(gD, 'NOPE') === null, 'nhóm: nhãn nhóm không tồn tại => null');

const relabeled = relabelGroups({ mode: 'groups', groups: [{ id: 'x' }, { id: 'y' }], seriesToGroup: { a: 'x', b: 'NOPE' }, activeGroupId: 'x' });
assert(relabeled.seriesToGroup['a'] === 'x' && relabeled.seriesToGroup['b'] === undefined, 'nhóm: relabel dọn seriesToGroup trỏ nhóm không tồn tại');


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
const clusterGroups: DraftGroupsState = { mode: 'groups', groups: [{ id: 'G1' }, { id: 'G2' }], seriesToGroup: { p: 'G1', 'c-new': 'G1' }, activeGroupId: 'G1' };
const movedCluster = moveSeriesToGroup(pcList, [pcOp], clusterGroups, 'p', 'G2');
assert(movedCluster.seriesToGroup['p'] === 'G2' && movedCluster.seriesToGroup['c-new'] === 'G2', 'cụm: chuyển cha thì cả cụm đi theo');

// validateGroups bắt vi phạm cố tình dựng
const violating: DraftGroupsState = { mode: 'groups', groups: [{ id: 'G1' }, { id: 'G2' }], seriesToGroup: { p: 'G1', 'c-new': 'G2' }, activeGroupId: 'G1' };
const violations = validateGroups(pcList, [pcOp], violating);
assert(violations.length === 1 && violations[0].groups.length === 2, 'cụm: validateGroups bắt vi phạm cố tình dựng');

// assign: bộ đã có nhóm giữ nguyên nhóm khi sửa tiếp
const assigned = assignSeriesToGroup(pcList, [pcOp], clusterGroups, 'p');
assert(assigned.seriesToGroup['p'] === 'G1', 'cụm: bộ đã có nhóm giữ nguyên nhóm');

// assign: bộ mới vào activeGroupId
const noGroupState: DraftGroupsState = { mode: 'groups', groups: [{ id: 'G1' }, { id: 'G2' }], seriesToGroup: {}, activeGroupId: 'G2' };
const assignedNew = assignSeriesToGroup([sChOwned], [chOp], noGroupState, 's1');
assert(assignedNew.seriesToGroup['s1'] === 'G2', 'cụm: bộ mới vào activeGroupId');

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

const twoGroupState: DraftGroupsState = { mode: 'groups', groups: [{ id: 'g1' }, { id: 'g2' }], seriesToGroup: { s1: 'g1', s2: 'g2' }, activeGroupId: 'g1' };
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
const parentChildGroups: DraftGroupsState = { mode: 'groups', groups: [{ id: 'g1' }, { id: 'g2' }], seriesToGroup: { np: 'g1', oc: 'g1' }, activeGroupId: 'g1' };
const revParentChild = revertGroup(parentChildList, [parentChildOp], parentChildGroups, 'g1');
assert(
  !revParentChild.list.some((s) => s.id === 'np') &&
    revParentChild.list.find((s) => s.id === 'oc')?.parentId === undefined,
  'revert nhóm: nhóm có cha tạo mới + con => hoàn nguyên cả hai',
);

const emptyGroupState: DraftGroupsState = { mode: 'groups', groups: [{ id: 'g1' }, { id: 'g2' }], seriesToGroup: { s1: 'g1' }, activeGroupId: 'g1' };
const revEmpty = revertGroup(twoOn, [twoOp], emptyGroupState, 'g2');
assert(sameList(revEmpty.list, twoOn) && revEmpty.ops.length === 1, 'revert nhóm: nhóm rỗng là no-op');

const removeRevert = removeGroupAndRevert(twoOn, [twoOp], twoGroupState, 'g1');
assert(
  removeRevert.groups.groups.length === 0 && removeRevert.groups.mode === 'none' &&
    removeRevert.list.find((s) => s.id === 's1')?.chapters[0].status === 'missing',
  'revert nhóm: removeGroupAndRevert hoàn nguyên + xóa nhóm + về none',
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

const imgGroupState: DraftGroupsState = { mode: 'groups', groups: [{ id: 'g1' }, { id: 'g2' }], seriesToGroup: { img1: 'g1' }, activeGroupId: 'g1' };
const revImgGroup = revertGroup([sWithNewImage], [imageToggleOp, imageNoneOp], imgGroupState, 'g1');
assert(
  revImgGroup.list.find((s) => s.id === 'img1')?.coverImageUri === 'new.jpg' &&
    revImgGroup.list.find((s) => s.id === 'img1')?.chapters[0].status === 'missing',
  'ảnh: revertGroup giữ ảnh hiện tại',
);

const imgItems = listDraftItems([sWithNewImage], [imageToggleOp, imageNoneOp]);
assert(imgItems.length === 1 && imgItems[0].kind === 'chapter', 'ảnh: ảnh không xuất hiện trong listDraftItems');


// ---------- Áp dụng ----------

const applyTwoState: DraftGroupsState = { mode: 'groups', groups: [{ id: 'g1' }, { id: 'g2' }], seriesToGroup: { s1: 'g1', s2: 'g2' }, activeGroupId: 'g1' };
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

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);




