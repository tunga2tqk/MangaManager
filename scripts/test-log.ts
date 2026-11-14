import type { MangaSeries } from '../types';
import {
  applyGroupDraft,
  computeCreateGroup,
  computeDeleteSeries,
  computeDetachFromGroup,
  computeMoveIntoGroup,
} from '../utils/groupOps';
import {
  applyInverseChanges,
  changedChapterNumbers,
  changedSpecialChapterIds,
  createPendingOp,
  diffSeriesLists,
  INITIAL_JOURNAL,
  journalClear,
  journalPush,
  journalUndo,
  netChanges,
  netChangesOfMode,
  resolveHistoryMode,
  summarizeChanges,
  summarizePendingOps,
  touchedByDeferred,
  formatChangeList,
  formatOneChange,
  type JournalState,
  type SeriesChange,
} from '../utils/opLog';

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
  return {
    name: partial.id,
    totalChapters: 0,
    chapters: [],
    ...partial,
  } as MangaSeries;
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

// Cây 3 cấp: Doremon > năm > truyện ngắn/dài (giống test-groups)
const doremon = makeSeries({ id: 'doremon', isGroup: true });
const nam2020 = makeSeries({ id: 'nam-2020', parentId: 'doremon' });
const nam2021 = makeSeries({ id: 'nam-2021', parentId: 'doremon' });
const truyenNgan = makeSeries({ id: 'ngan', parentId: 'nam-2020' });
const truyenDai = makeSeries({ id: 'dai', parentId: 'nam-2020' });
const docLap = makeSeries({ id: 'doc-lap' });

const tree: MangaSeries[] = [doremon, nam2020, nam2021, truyenNgan, truyenDai, docLap];

// ---------- a. diff ----------
assert(diffSeriesLists(tree, tree).length === 0, 'diff: cùng tham chiếu => rỗng');
assert(diffSeriesLists(tree, clone(tree)).length === 0, 'diff: bản copy giống hệt => rỗng');

const createdSeries = makeSeries({ id: 'moi', name: 'Bộ mới' });
const withNew = [...tree, createdSeries];
const diffNew = diffSeriesLists(tree, withNew);
assert(diffNew.length === 1, 'diff: tạo mới => 1 change');
assert(diffNew[0].before === null && diffNew[0].after?.id === 'moi' && diffNew[0].indexBefore === null, 'diff: tạo mới before null, indexBefore null');

const modifiedParent = tree.map((s) => (s.id === 'nam-2021' ? { ...s, parentId: 'nam-2020' } : s));
const diffModify = diffSeriesLists(tree, modifiedParent);
assert(diffModify.length === 1, 'diff: sửa parentId => 1 change');
assert(diffModify[0].before !== null && diffModify[0].after !== null && diffModify[0].indexBefore === 2, 'diff: sửa có indexBefore đúng');

const delAll = computeDeleteSeries('nam-2020', tree, { deleteChildren: true });
const diffDelAll = diffSeriesLists(tree, delAll.seriesList);
assert(diffDelAll.length === 3, 'diff: xóa cả cây con cháu => 3 change');
assert(diffDelAll.every((c) => c.after === null), 'diff: xóa cả cây => mọi change after null');
const idxDelAll = new Map(diffDelAll.map((c) => [c.id, c.indexBefore]));
assert(idxDelAll.get('nam-2020') === 1 && idxDelAll.get('ngan') === 3 && idxDelAll.get('dai') === 4, 'diff: xóa cả cây indexBefore đúng');

const delKeep = computeDeleteSeries('nam-2020', tree, { deleteChildren: false });
const diffDelKeep = diffSeriesLists(tree, delKeep.seriesList);
const removedDelKeep = diffDelKeep.filter((c) => c.after === null).length;
const modifiedDelKeep = diffDelKeep.filter((c) => c.before !== null && c.after !== null).length;
assert(removedDelKeep === 1 && modifiedDelKeep === 2, 'diff: xóa giữ con => 1 xóa + 2 sửa');

const afterMixed = [doremon, nam2020, { ...nam2021, name: 'nam-2021-moi' }, truyenNgan, truyenDai, createdSeries];
const diffMixed = diffSeriesLists(tree, afterMixed);
assert(diffMixed.length === 3, 'diff: hỗn hợp tạo+sửa+xóa => 3 change');
assert(diffMixed[0].id === 'nam-2021' && diffMixed[0].before !== null && diffMixed[0].after !== null, 'diff: hỗn hợp sửa trước (thứ tự before)');
assert(diffMixed[1].id === 'doc-lap' && diffMixed[1].after === null && diffMixed[1].indexBefore === 5, 'diff: hỗn hợp xóa sau (thứ tự before)');
assert(diffMixed[2].id === 'moi' && diffMixed[2].before === null && diffMixed[2].indexBefore === null, 'diff: hỗn hợp tạo cuối (thứ tự after)');

// ---------- b. applyInverseChanges ----------
assert(sameList(applyInverseChanges(diffNew, withNew), tree), 'applyInverse: undo tạo');
assert(sameList(applyInverseChanges(diffModify, modifiedParent), tree), 'applyInverse: undo sửa');
assert(sameList(applyInverseChanges(diffDelAll, delAll.seriesList), tree), 'applyInverse: undo xóa cả cây (đúng thứ tự)');
assert(sameList(applyInverseChanges(diffDelKeep, delKeep.seriesList), tree), 'applyInverse: undo xóa giữ con');

const ghostChange: SeriesChange = {
  id: 'ghost',
  before: makeSeries({ id: 'ghost' }),
  after: makeSeries({ id: 'ghost', name: 'khác' }),
  indexBefore: 0,
};
assert(sameList(applyInverseChanges([ghostChange], tree), tree), 'applyInverse: id không còn tồn tại => bỏ qua, không lỗi');

const reinsertExisting: SeriesChange = { id: 'doremon', before: clone(doremon), after: null, indexBefore: 0 };
assert(sameList(applyInverseChanges([reinsertExisting], tree), tree), 'applyInverse: id đã tồn tại khi chèn lại => bỏ qua');

// ---------- c. round-trip ----------
function checkRoundTrip(before: MangaSeries[], after: MangaSeries[], label: string): void {
  const changes = diffSeriesLists(before, after);
  const restored = applyInverseChanges(changes, after);
  assert(sameList(restored, before), `round-trip: ${label}`);
}

const createdGroup = computeCreateGroup('Bộ lớn X', tree);
checkRoundTrip(tree, createdGroup.seriesList, 'computeCreateGroup');

const movedInto = computeMoveIntoGroup('doc-lap', 'doremon', tree);
checkRoundTrip(tree, movedInto.seriesList, 'computeMoveIntoGroup');

const detached = computeDetachFromGroup('ngan', tree);
checkRoundTrip(tree, detached.seriesList, 'computeDetachFromGroup');

checkRoundTrip(tree, delAll.seriesList, 'computeDeleteSeries deleteChildren=true');
checkRoundTrip(tree, delKeep.seriesList, 'computeDeleteSeries deleteChildren=false');

const draftMove = applyGroupDraft({
  seriesId: 'doc-lap',
  list: tree,
  parentId: 'doremon',
  addedChildIds: [],
  removedChildIds: [],
});
checkRoundTrip(tree, draftMove.seriesList, 'applyGroupDraft đổi cha');

const draftCreate = applyGroupDraft({
  seriesId: 'doc-lap',
  list: tree,
  newGroupName: 'Bộ lớn mới',
  addedChildIds: [],
  removedChildIds: [],
});
checkRoundTrip(tree, draftCreate.seriesList, 'applyGroupDraft tạo bộ lớn + đổi cha');

const draftSwap = applyGroupDraft({
  seriesId: 'nam-2020',
  list: tree,
  parentId: 'ngan',
  addedChildIds: [],
  removedChildIds: ['ngan'],
});
checkRoundTrip(tree, draftSwap.seriesList, 'applyGroupDraft hoán đổi cha/con');

// ---------- d. không mutate đầu vào ----------
const frozenTree = deepFreeze(clone(tree));
const frozenAfter = deepFreeze(clone(withNew));
const frozenChanges = diffSeriesLists(frozenTree, frozenAfter);
assert(frozenChanges.length === 1, 'no-mutate: diff chạy trên dữ liệu đóng băng');
assert(sameList(applyInverseChanges(frozenChanges, frozenAfter), tree), 'no-mutate: applyInverse không đổi đầu vào');
assert(JSON.stringify(frozenTree) === JSON.stringify(tree), 'no-mutate: before giữ nguyên sau khi chạy');

const frozenSummary = summarizeChanges(frozenChanges);
assert(frozenSummary.added === 1 && frozenSummary.removed === 0 && frozenSummary.modified === 0, 'no-mutate: summarizeChanges');

const frozenOp = createPendingOp('thêm', frozenChanges, { id: 'frozen-op', now: 99 });
assert(frozenOp.id === 'frozen-op' && frozenOp.at === 99, 'no-mutate: createPendingOp');

const frozenOps = deepFreeze([frozenOp]);
assert(netChanges(frozenOps).length === 1, 'no-mutate: netChanges');
const frozenSummaryOps = summarizePendingOps(frozenOps);
assert(frozenSummaryOps.added === 1, 'no-mutate: summarizePendingOps');

const frozenState = deepFreeze<JournalState>({ ops: [], truncated: false });
const frozenPushed = journalPush(frozenState, frozenOp, 200);
assert(frozenPushed.ops.length === 1 && frozenState.ops.length === 0, 'no-mutate: journalPush không đổi state gốc');
const frozenUndo = journalUndo(frozenPushed);
assert(frozenUndo.undoneOp?.id === 'frozen-op', 'no-mutate: journalUndo');
const frozenCleared = journalClear(frozenPushed);
assert(frozenCleared.ops.length === 0 && frozenPushed.ops.length === 1, 'no-mutate: journalClear');

// ---------- e. netChanges / summarize ----------
const v1 = tree.map((s) => (s.id === 'nam-2021' ? { ...s, name: 'A' } : s));
const v2 = v1.map((s) => (s.id === 'nam-2021' ? { ...s, name: 'B' } : s));
const opA = createPendingOp('đổi A', diffSeriesLists(tree, v1), { id: 'opA' });
const opB = createPendingOp('đổi B', diffSeriesLists(v1, v2), { id: 'opB' });
const netAB = netChanges([opA, opB]);
assert(netAB.length === 1, 'netChanges: nhiều op cùng bộ gộp thành 1');
assert(netAB[0].before?.name === 'nam-2021' && netAB[0].after?.name === 'B', 'netChanges: before của lần đầu, after của lần cuối');
assert(netAB[0].indexBefore === 2, 'netChanges: giữ indexBefore của lần đầu');

const opCreate = createPendingOp('tạo', diffSeriesLists(tree, withNew), { id: 'opCreate' });
const opDelete = createPendingOp('xóa', diffSeriesLists(withNew, tree), { id: 'opDelete' });
assert(netChanges([opCreate, opDelete]).length === 0, 'netChanges: tạo rồi xóa => rỗng');
const sumCreateDelete = summarizePendingOps([opCreate, opDelete]);
assert(sumCreateDelete.added === 0 && sumCreateDelete.removed === 0 && sumCreateDelete.modified === 0, 'summarize: tạo rồi xóa => 0');

const opMod1 = createPendingOp('sửa', diffSeriesLists(tree, v1), { id: 'opMod1' });
const opMod2 = createPendingOp('sửa lại', diffSeriesLists(v1, tree), { id: 'opMod2' });
assert(netChanges([opMod1, opMod2]).length === 0, 'netChanges: sửa rồi sửa lại như cũ => rỗng');

const afterMany = tree
  .filter((s) => s.id !== 'doc-lap')
  .map((s) => (s.id === 'nam-2021' ? { ...s, name: 'C' } : s));
const opMany = createPendingOp('nhiều bộ', diffSeriesLists(tree, afterMany), { id: 'opMany' });
assert(netChanges([opMany]).length === 2, 'netChanges: nhiều bộ => 2 change');
const sumMany = summarizePendingOps([opMany]);
assert(sumMany.added === 0 && sumMany.removed === 1 && sumMany.modified === 1, 'summarize: nhiều bộ => 1 xóa + 1 sửa');

// ---------- f. journal ----------
let journal = INITIAL_JOURNAL;
for (let i = 0; i < 250; i++) {
  journal = journalPush(journal, createPendingOp(`op-${i}`, [], { id: `id-${i}` }), 200);
}
assert(journal.ops.length === 200, 'journal: cap 200 giữ 200 op');
assert(journal.truncated === true, 'journal: vượt cap => truncated true');
assert(journal.ops[0].id === 'id-50', 'journal: bỏ op cũ nhất');
assert(journal.ops[199].id === 'id-249', 'journal: giữ op mới nhất');

const j1 = journalPush(INITIAL_JOURNAL, createPendingOp('a', [], { id: 'a' }));
const j2 = journalPush(j1, createPendingOp('b', [], { id: 'b' }));
const u1 = journalUndo(j2);
assert(u1.undoneOp?.id === 'b' && u1.state.ops.length === 1, 'journal: LIFO lấy op b');
const u2 = journalUndo(u1.state);
assert(u2.undoneOp?.id === 'a' && u2.state.ops.length === 0, 'journal: LIFO lấy op a');
const u3 = journalUndo(u2.state);
assert(u3.undoneOp === null, 'journal: rỗng => undoneOp null');

const cleared = journalClear(j2);
assert(cleared.ops.length === 0 && cleared.truncated === false, 'journal: clear');

// ---------- g. formatOneChange / formatChangeList ----------
assert(formatChangeList([]).length === 0, 'format: danh sách rỗng => []');

const fmtA = makeSeries({ id: 'fmt-a', name: 'Bộ A' });
const fmtB = makeSeries({ id: 'fmt-b', name: 'Bộ B' });
const fmtC1 = makeSeries({ id: 'fmt-c', name: 'Bộ C' });
const fmtC2 = makeSeries({ id: 'fmt-c', name: 'Bộ C' });

const addChange: SeriesChange = { id: 'add', before: null, after: fmtA, indexBefore: null };
assert(formatOneChange(addChange) === '+ Bộ A', 'format: thêm dùng after.name');

const delChange: SeriesChange = { id: 'del', before: fmtB, after: null, indexBefore: 0 };
assert(formatOneChange(delChange) === '− Bộ B', 'format: xóa dùng before.name');

const modChange: SeriesChange = { id: 'mod', before: fmtA, after: fmtB, indexBefore: 0 };
assert(formatOneChange(modChange) === '~ Bộ A → Bộ B', 'format: sửa khác tên');

const modSameChange: SeriesChange = { id: 'mod-same', before: fmtC1, after: fmtC2, indexBefore: 0 };
assert(formatOneChange(modSameChange) === '~ Bộ C', 'format: sửa cùng tên');

const many12: SeriesChange[] = Array.from({ length: 12 }, (_, i) => ({
  id: `c-${i}`,
  before: null,
  after: makeSeries({ id: `c-${i}`, name: `Bộ ${i}` }),
  indexBefore: null,
}));
const lines12 = formatChangeList(many12, 10);
assert(lines12.length === 10, 'format: 12 thay đổi maxLines=10 => 10 dòng');
assert(lines12[0] === '+ Bộ 0' && lines12[8] === '+ Bộ 8', 'format: 12 thay đổi => 9 dòng chi tiết');
assert(lines12[9] === '… và 3 thay đổi khác', 'format: 12 thay đổi => dòng cuối "… và 3 thay đổi khác"');

const many10: SeriesChange[] = Array.from({ length: 10 }, (_, i) => ({
  id: `d-${i}`,
  before: null,
  after: makeSeries({ id: `d-${i}`, name: `Bộ ${i}` }),
  indexBefore: null,
}));
const lines10 = formatChangeList(many10, 10);
assert(lines10.length === 10, 'format: đúng 10 thay đổi => 10 dòng');
assert(lines10.every((l) => !l.includes('thay đổi khác')), 'format: đúng 10 thay đổi không có dòng "và N khác"');

const lines1 = formatChangeList(many12, 1);
assert(lines1.length === 1 && lines1[0] === '… và 12 thay đổi khác', 'format: maxLines=1 => chỉ 1 dòng');

assert(formatChangeList([addChange, delChange], 10).join('|') === '+ Bộ A|− Bộ B', 'format: added dùng after.name, removed dùng before.name');

// ---------- h. resolveHistoryMode ----------
const opDeferred = createPendingOp('chờ', [], { id: 'op-def', historyMode: 'deferred' });
const opNow = createPendingOp('ngay', [], { id: 'op-now', historyMode: 'now' });
assert(resolveHistoryMode('now', [opDeferred]) === 'deferred', 'resolveHistoryMode: now + có deferred => deferred');
assert(resolveHistoryMode('now', [opNow]) === 'now', 'resolveHistoryMode: now không có deferred => now');
assert(resolveHistoryMode('now', []) === 'now', 'resolveHistoryMode: now + rỗng => now');
assert(resolveHistoryMode('none', [opDeferred]) === 'none', 'resolveHistoryMode: none luôn none');
assert(resolveHistoryMode('deferred', [opNow]) === 'deferred', 'resolveHistoryMode: deferred luôn deferred');

// ---------- i. netChangesOfMode ----------
const nmDefSeries = makeSeries({ id: 'nm-def', name: 'Trước' });
const nmDefAfter = makeSeries({ id: 'nm-def', name: 'Sau' });
const opNmDeferred = createPendingOp('chờ đổi', [{ id: 'nm-def', before: nmDefSeries, after: nmDefAfter, indexBefore: 0 }], { id: 'op-nm-def', historyMode: 'deferred' });
const opNmNow = createPendingOp('ngay đổi', [{ id: 'nm-now', before: null, after: makeSeries({ id: 'nm-now' }), indexBefore: null }], { id: 'op-nm-now', historyMode: 'now' });
const netDeferredOnly = netChangesOfMode([opNmDeferred, opNmNow], 'deferred');
assert(netDeferredOnly.length === 1 && netDeferredOnly[0].id === 'nm-def' && netDeferredOnly[0].after?.name === 'Sau', 'netChangesOfMode: chỉ lấy op deferred (bỏ op now)');
assert(netChangesOfMode([opNmNow], 'deferred').length === 0, 'netChangesOfMode: chỉ op now => rỗng');
assert(netChangesOfMode([], 'deferred').length === 0, 'netChangesOfMode: rỗng => rỗng');

// ---------- j. changedChapterNumbers / changedSpecialChapterIds ----------
const chSeries = makeSeries({
  id: 'ch-series',
  totalChapters: 3,
  chapters: [
    { number: 1, status: 'missing' },
    { number: 2, status: 'missing' },
    { number: 3, status: 'missing' },
  ],
  specialChapters: [
    { id: 'sp-1', name: 'Đặc biệt 1', status: 'missing' },
    { id: 'sp-2', name: 'Đặc biệt 2', status: 'missing' },
  ],
});
const chSeriesStatus = makeSeries({
  id: 'ch-series',
  totalChapters: 3,
  chapters: [
    { number: 1, status: 'owned' },
    { number: 2, status: 'missing' },
    { number: 3, status: 'missing' },
  ],
  specialChapters: [
    { id: 'sp-1', name: 'Đặc biệt 1', status: 'owned' },
    { id: 'sp-2', name: 'Đặc biệt 2', status: 'missing' },
  ],
});
const chStatus: SeriesChange = { id: 'ch-series', before: chSeries, after: chSeriesStatus, indexBefore: 0 };
const numsStatus = changedChapterNumbers(chStatus);
assert(numsStatus.size === 1 && numsStatus.has(1), 'changedChapterNumbers: đổi status tập 1 => {1}');
const spIdsStatus = changedSpecialChapterIds(chStatus);
assert(spIdsStatus.size === 1 && spIdsStatus.has('sp-1'), 'changedSpecialChapterIds: đổi status tập đặc biệt sp-1 => {sp-1}');

const chAddChapter = makeSeries({
  id: 'ch-series',
  totalChapters: 4,
  chapters: [
    { number: 1, status: 'missing' },
    { number: 2, status: 'missing' },
    { number: 3, status: 'missing' },
    { number: 4, status: 'missing' },
  ],
});
const chAddChange: SeriesChange = { id: 'ch-series', before: chSeries, after: chAddChapter, indexBefore: 0 };
const numsAdd = changedChapterNumbers(chAddChange);
assert(numsAdd.size === 1 && numsAdd.has(4), 'changedChapterNumbers: thêm tập 4 => {4}');

const chRemoveChapter = makeSeries({
  id: 'ch-series',
  totalChapters: 2,
  chapters: [
    { number: 1, status: 'missing' },
    { number: 2, status: 'missing' },
  ],
});
const chRemoveChange: SeriesChange = { id: 'ch-series', before: chSeries, after: chRemoveChapter, indexBefore: 0 };
const numsRemove = changedChapterNumbers(chRemoveChange);
assert(numsRemove.size === 1 && numsRemove.has(3), 'changedChapterNumbers: xóa tập 3 => {3}');

const chAddSpecial = makeSeries({
  id: 'ch-series',
  totalChapters: 3,
  chapters: chSeries.chapters,
  specialChapters: [
    { id: 'sp-1', name: 'Đặc biệt 1', status: 'missing' },
    { id: 'sp-2', name: 'Đặc biệt 2', status: 'missing' },
    { id: 'sp-3', name: 'Đặc biệt 3', status: 'missing' },
  ],
});
const chAddSpecialChange: SeriesChange = { id: 'ch-series', before: chSeries, after: chAddSpecial, indexBefore: 0 };
const spIdsAdd = changedSpecialChapterIds(chAddSpecialChange);
assert(spIdsAdd.size === 1 && spIdsAdd.has('sp-3'), 'changedSpecialChapterIds: thêm tập đặc biệt sp-3 => {sp-3}');

const chRemoveSpecial = makeSeries({
  id: 'ch-series',
  totalChapters: 3,
  chapters: chSeries.chapters,
  specialChapters: [
    { id: 'sp-1', name: 'Đặc biệt 1', status: 'missing' },
  ],
});
const chRemoveSpecialChange: SeriesChange = { id: 'ch-series', before: chSeries, after: chRemoveSpecial, indexBefore: 0 };
const spIdsRemove = changedSpecialChapterIds(chRemoveSpecialChange);
assert(spIdsRemove.size === 1 && spIdsRemove.has('sp-2'), 'changedSpecialChapterIds: xóa tập đặc biệt sp-2 => {sp-2}');

const chNewSeries = makeSeries({
  id: 'ch-new',
  totalChapters: 2,
  chapters: [
    { number: 1, status: 'missing' },
    { number: 2, status: 'owned' },
  ],
  specialChapters: [{ id: 'nsp-1', name: 'NS đặc biệt', status: 'missing' }],
});
const chCreateChange: SeriesChange = { id: 'ch-new', before: null, after: chNewSeries, indexBefore: null };
const numsCreate = changedChapterNumbers(chCreateChange);
assert(numsCreate.size === 2 && numsCreate.has(1) && numsCreate.has(2), 'changedChapterNumbers: bộ mới tạo => mọi tập thường');
const spIdsCreate = changedSpecialChapterIds(chCreateChange);
assert(spIdsCreate.size === 1 && spIdsCreate.has('nsp-1'), 'changedSpecialChapterIds: bộ mới tạo => mọi tập đặc biệt');

const chDeleteChange: SeriesChange = { id: 'ch-new', before: chNewSeries, after: null, indexBefore: 0 };
const numsDelete = changedChapterNumbers(chDeleteChange);
assert(numsDelete.size === 2, 'changedChapterNumbers: bộ bị xóa => mọi tập thường');
const spIdsDelete = changedSpecialChapterIds(chDeleteChange);
assert(spIdsDelete.size === 1, 'changedSpecialChapterIds: bộ bị xóa => mọi tập đặc biệt');

// ---------- k. touchedByDeferred ----------
const tcSeries = makeSeries({
  id: 'tc-series',
  totalChapters: 2,
  chapters: [
    { number: 1, status: 'missing' },
    { number: 2, status: 'missing' },
  ],
  specialChapters: [{ id: 'tc-sp-1', name: 'TC đặc biệt', status: 'missing' }],
});
const tcOwned = makeSeries({
  id: 'tc-series',
  totalChapters: 2,
  chapters: [
    { number: 1, status: 'owned' },
    { number: 2, status: 'missing' },
  ],
  specialChapters: [{ id: 'tc-sp-1', name: 'TC đặc biệt', status: 'owned' }],
});
const tcChapter1Owned = makeSeries({
  id: 'tc-series',
  totalChapters: 2,
  chapters: [
    { number: 1, status: 'owned' },
    { number: 2, status: 'missing' },
  ],
  specialChapters: [{ id: 'tc-sp-1', name: 'TC đặc biệt', status: 'missing' }],
});
const tcSpecialOwned = makeSeries({
  id: 'tc-series',
  totalChapters: 2,
  chapters: [
    { number: 1, status: 'missing' },
    { number: 2, status: 'missing' },
  ],
  specialChapters: [{ id: 'tc-sp-1', name: 'TC đặc biệt', status: 'owned' }],
});
const opToggleOn = createPendingOp('bật', [{ id: 'tc-series', before: tcSeries, after: tcOwned, indexBefore: 0 }], { id: 'op-toggle-on', historyMode: 'deferred' });
const opToggleOff = createPendingOp('tắt', [{ id: 'tc-series', before: tcOwned, after: tcSeries, indexBefore: 0 }], { id: 'op-toggle-off', historyMode: 'deferred' });
const touchedToggle = touchedByDeferred([opToggleOn, opToggleOff]);
assert(touchedToggle.seriesIds.size === 1 && touchedToggle.seriesIds.has('tc-series'), 'touchedByDeferred: bật rồi tắt vẫn chạm series');
const tcEntryToggle = touchedToggle.chapters.get('tc-series');
assert(tcEntryToggle?.numbers.has(1) === true && tcEntryToggle?.numbers.has(2) === false, 'touchedByDeferred: bật rồi tắt vẫn chạm tập 1 (không chạm tập 2)');
assert(tcEntryToggle?.specialIds.has('tc-sp-1') === true, 'touchedByDeferred: bật rồi tắt vẫn chạm tập đặc biệt');

const opNowToggle = createPendingOp('ngay', [{ id: 'tc-series', before: tcSeries, after: tcOwned, indexBefore: 0 }], { id: 'op-now-toggle', historyMode: 'now' });
const touchedNowOnly = touchedByDeferred([opNowToggle]);
assert(touchedNowOnly.seriesIds.size === 0 && touchedNowOnly.chapters.size === 0, 'touchedByDeferred: op now không được tính');

const opCh1 = createPendingOp('tập 1', [{ id: 'tc-series', before: tcSeries, after: tcChapter1Owned, indexBefore: 0 }], { id: 'op-ch1', historyMode: 'deferred' });
const opSp1 = createPendingOp('tập đặc biệt', [{ id: 'tc-series', before: tcSeries, after: tcSpecialOwned, indexBefore: 0 }], { id: 'op-sp1', historyMode: 'deferred' });
const touchedMulti = touchedByDeferred([opCh1, opSp1]);
const tcEntryMulti = touchedMulti.chapters.get('tc-series');
assert(touchedMulti.seriesIds.size === 1 && touchedMulti.seriesIds.has('tc-series'), 'touchedByDeferred: nhiều op cùng bộ => 1 seriesId');
assert(tcEntryMulti?.numbers.has(1) === true, 'touchedByDeferred: nhiều op cùng bộ gộp số tập thường');
assert(tcEntryMulti?.specialIds.has('tc-sp-1') === true, 'touchedByDeferred: nhiều op cùng bộ gộp id tập đặc biệt');

const frozenTouchOps = deepFreeze(clone([opToggleOn, opToggleOff]));
assert(touchedByDeferred(frozenTouchOps).seriesIds.has('tc-series'), 'touchedByDeferred: chạy trên dữ liệu đóng băng');
assert(JSON.stringify(frozenTouchOps) === JSON.stringify([opToggleOn, opToggleOff]), 'touchedByDeferred: không mutate đầu vào');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
