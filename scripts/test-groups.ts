import type { MangaSeries } from '../types';
import {
  applyGroupDraft,
  computeCreateGroup,
  computeDeleteSeries,
  computeDetachFromGroup,
  computeMoveIntoGroup,
  computeCreateParentId,
  getAncestors,
  getChildren,
  getDeleteSummary,
  getDescendants,
  getHighlightedSeriesIds,
  getEligibleChildren,
  getEligibleParents,
  getGroups,
  getPath,
  getRootSeries,
  groupErrorToMessage,
  isCyclic,
  normalizeSeriesList,
} from '../utils/groupOps';
import { toggleSpecialChapterStatus } from '../utils/chapterOps';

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

// Cây 3 cấp: Doremon > năm > truyện ngắn/dài
const doremon = makeSeries({ id: 'doremon', isGroup: true });
const nam2020 = makeSeries({ id: 'nam-2020', parentId: 'doremon' });
const nam2021 = makeSeries({ id: 'nam-2021', parentId: 'doremon' });
const truyenNgan = makeSeries({ id: 'ngan', parentId: 'nam-2020' });
const truyenDai = makeSeries({ id: 'dai', parentId: 'nam-2020' });
const docLap = makeSeries({ id: 'doc-lap' });

const tree: MangaSeries[] = [doremon, nam2020, nam2021, truyenNgan, truyenDai, docLap];

// getChildren
const childrenOfDoremon = getChildren('doremon', tree);
assert(childrenOfDoremon.length === 2, 'getChildren: doremon có 2 con trực tiếp');
assert(childrenOfDoremon.every((c) => c.parentId === 'doremon'), 'getChildren: con trực tiếp đúng cha');
assert(childrenOfDoremon.some((c) => c.id === 'nam-2020'), 'getChildren: con là bộ thường nam-2020');
assert(childrenOfDoremon.some((c) => c.id === 'nam-2021'), 'getChildren: con là bộ thường nam-2021');

// getDescendants (nhiều cấp)
const descendantIds = getDescendants('doremon', tree).map((s) => s.id).sort();
assert(descendantIds.length === 4, 'getDescendants: doremon có 4 con cháu');
assert(['dai', 'nam-2020', 'nam-2021', 'ngan'].every((id) => descendantIds.includes(id)), 'getDescendants: đủ 4 id con cháu');

// getRootSeries
const roots = getRootSeries(tree).map((s) => s.id).sort();
assert(roots.length === 2 && roots.includes('doremon') && roots.includes('doc-lap'), 'getRootSeries: chỉ còn doremon và doc-lap');

// getAncestors / getPath
const ancestorsOfNgan = getAncestors('ngan', tree).map((s) => s.id);
assert(ancestorsOfNgan.join(',') === 'nam-2020,doremon', 'getAncestors: ngan -> nam-2020 -> doremon');
const pathOfNgan = getPath('ngan', tree).map((s) => s.id);
assert(pathOfNgan.join(',') === 'doremon,nam-2020,ngan', 'getPath: doremon > nam-2020 > ngan');
const pathOfRoot = getPath('doremon', tree).map((s) => s.id);
assert(pathOfRoot.join(',') === 'doremon', 'getPath: root chỉ có chính nó');

// getHighlightedSeriesIds (viền vàng: bộ bị chạm + tổ tiên; không lặp vô hạn với chu trình/cha thiếu)
const highlightedFromNgan = getHighlightedSeriesIds(new Set(['ngan']), tree);
assert(highlightedFromNgan.has('ngan'), 'getHighlightedSeriesIds: bộ bị chạm luôn sáng');
assert(highlightedFromNgan.has('nam-2020'), 'getHighlightedSeriesIds: cha trực tiếp sáng');
assert(highlightedFromNgan.has('doremon'), 'getHighlightedSeriesIds: tổ tiên gốc sáng');
assert(!highlightedFromNgan.has('nam-2021'), 'getHighlightedSeriesIds: bộ anh em không sáng');
assert(!highlightedFromNgan.has('doc-lap'), 'getHighlightedSeriesIds: bộ ngoài cây không sáng');

const cycleA = makeSeries({ id: 'cycle-a', parentId: 'cycle-b' });
const cycleB = makeSeries({ id: 'cycle-b', parentId: 'cycle-a' });
const highlightedCycle = getHighlightedSeriesIds(new Set(['cycle-a']), [cycleA, cycleB]);
assert(
  highlightedCycle.has('cycle-a') && highlightedCycle.has('cycle-b'),
  'getHighlightedSeriesIds: chu trình cycle-a<->cycle-b vẫn chạy hết',
);

const orphanSeries = makeSeries({ id: 'orphan-series', parentId: 'khong-ton-tai' });
const highlightedOrphan = getHighlightedSeriesIds(new Set(['orphan-series']), [orphanSeries]);
assert(
  highlightedOrphan.size === 1 && highlightedOrphan.has('orphan-series'),
  'getHighlightedSeriesIds: cha không tồn tại không lỗi',
);

// getGroups (bộ chứa thuần isGroup)
assert(getGroups(tree).length === 1 && getGroups(tree)[0].id === 'doremon', 'getGroups: chỉ bộ chứa thuần isGroup');

// isCyclic (vòng trực tiếp & gián tiếp)
assert(isCyclic('doremon', 'ngan', tree) === true, 'isCyclic: đưa tổ tiên vào con cháu => cycle');
assert(isCyclic('ngan', 'doremon', tree) === false, 'isCyclic: đưa con vào tổ tiên => hợp lệ');
assert(isCyclic('doc-lap', 'doc-lap', tree) === true, 'isCyclic: tự trỏ chính mình => cycle');
assert(isCyclic('doc-lap', 'nam-2021', tree) === false, 'isCyclic: đưa bộ gốc vào con khác => hợp lệ');

// computeCreateGroup
const created = computeCreateGroup('  Nhóm Mới  ', tree);
assert(created.ok === true, 'createGroup: ok');
assert(created.group?.isGroup === true, 'createGroup: isGroup true');
assert(created.group?.name === 'Nhóm Mới', 'createGroup: trim tên');
assert(created.group?.parentId === null, 'createGroup: parentId null');
assert(created.seriesList.length === tree.length + 1, 'createGroup: list length +1');

const createdEmpty = computeCreateGroup('   ', tree);
assert(createdEmpty.ok === false, 'createGroup: tên rỗng bị từ chối');
assert(createdEmpty.code === 'empty-name', 'createGroup: code empty-name');
assert(createdEmpty.seriesList === tree, 'createGroup: tên rỗng giữ nguyên list');

const dupList = [makeSeries({ id: 'dup-g', isGroup: true, name: 'Bộ Lớn' }), docLap];
const createdDup = computeCreateGroup('  bộ lớn  ', dupList);
assert(createdDup.ok === false, 'createGroup: trùng tên bộ lớn bị từ chối');
assert(createdDup.code === 'duplicate-name', 'createGroup: code duplicate-name');
assert(createdDup.seriesList === dupList, 'createGroup: trùng tên giữ nguyên list');

// computeCreateParentId (xác định cha đích khi tạo bộ mới từ màn chi tiết)
const createFromNull = computeCreateParentId(null, tree);
assert(createFromNull.ok === true && createFromNull.parentId === null && createFromNull.relation === 'root', 'computeCreateParentId: sourceId null => root');

const createChildOfGroup = computeCreateParentId('doremon', tree);
assert(createChildOfGroup.ok === true && createChildOfGroup.parentId === 'doremon' && createChildOfGroup.relation === 'child', 'computeCreateParentId: bộ lớn => child chính nó');

const createSibling = computeCreateParentId('ngan', tree);
assert(createSibling.ok === true && createSibling.parentId === 'nam-2020' && createSibling.relation === 'sibling', 'computeCreateParentId: bộ thường có cha => sibling');

const createRootOfChildless = computeCreateParentId('doc-lap', tree);
assert(createRootOfChildless.ok === true && createRootOfChildless.parentId === null && createRootOfChildless.relation === 'root', 'computeCreateParentId: bộ thường không cha => root');

const createUnknown = computeCreateParentId('nope', tree);
assert(createUnknown.ok === false && createUnknown.code === 'not-found' && typeof createUnknown.error === 'string', 'computeCreateParentId: sourceId không tồn tại => not-found');

const orphanParentList = [makeSeries({ id: 'or-phan', parentId: 'mat-cha' })];
const createOrphanParent = computeCreateParentId('or-phan', orphanParentList);
assert(createOrphanParent.ok === false && createOrphanParent.code === 'not-found', 'computeCreateParentId: cha của bộ thường không tồn tại => not-found');

const nestedGroup = makeSeries({ id: 'nested-group', isGroup: true, parentId: 'outer-group' });
const outerGroup = makeSeries({ id: 'outer-group', isGroup: true });
const nestedList = [nestedGroup, outerGroup];
const createNestedGroup = computeCreateParentId('nested-group', nestedList);
assert(createNestedGroup.ok === true && createNestedGroup.parentId === 'nested-group' && createNestedGroup.relation === 'child', 'computeCreateParentId: bộ lớn lồng bộ lớn => vẫn child chính nó');

const deepChild = makeSeries({ id: 'deep-child', parentId: 'mid' });
const mid = makeSeries({ id: 'mid', parentId: 'root-group' });
const rootGroup = makeSeries({ id: 'root-group', isGroup: true });
const deepList = [deepChild, mid, rootGroup];
const createDeepChild = computeCreateParentId('deep-child', deepList);
assert(createDeepChild.ok === true && createDeepChild.parentId === 'mid' && createDeepChild.relation === 'sibling', 'computeCreateParentId: bộ thường lồng 2 cấp => sibling cha trực tiếp');

const listBeforeCreate = JSON.stringify(deepList);
computeCreateParentId('deep-child', deepList);
assert(JSON.stringify(deepList) === listBeforeCreate, 'computeCreateParentId: không mutate list đầu vào');

const emptyCreate = computeCreateParentId(null, []);
assert(emptyCreate.ok === true && emptyCreate.parentId === null && emptyCreate.relation === 'root', 'computeCreateParentId: list rỗng với sourceId null => root');

const emptyUnknown = computeCreateParentId('x', []);
assert(emptyUnknown.ok === false && emptyUnknown.code === 'not-found', 'computeCreateParentId: list rỗng với sourceId => not-found');

assert('code' in createUnknown && 'error' in createUnknown, 'computeCreateParentId: not-found có code/error');
assert(!('code' in createChildOfGroup) && !('error' in createChildOfGroup), 'computeCreateParentId: ok không có code/error');


// --- Ca mới: bộ chứa theo quy tắc isGroup HOẶC có con trực tiếp ---

// Bộ thường có tập riêng + 2 bộ nhỏ, isGroup false, cấp gốc (như Uggj) => child chính nó
const uggj = makeSeries({ id: 'uggj', totalChapters: 58, chapters: [{ number: 1, status: 'owned' }] });
const uggjChildA = makeSeries({ id: 'uggj-child-a', parentId: 'uggj' });
const uggjChildB = makeSeries({ id: 'uggj-child-b', parentId: 'uggj' });
const uggjList = [uggj, uggjChildA, uggjChildB];
const createUggj = computeCreateParentId('uggj', uggjList);
assert(createUggj.ok === true && createUggj.parentId === 'uggj' && createUggj.relation === 'child', 'computeCreateParentId: bộ thường có tập + 2 con (như Uggj) => child chính nó');

// Bộ thường có con nhưng bản thân cũng là con của bộ khác (3 cấp) => child chính nó
const lvlRoot = makeSeries({ id: 'lvl-root', isGroup: true });
const lvlMid = makeSeries({ id: 'lvl-mid', parentId: 'lvl-root' });
const lvlLeaf = makeSeries({ id: 'lvl-leaf', parentId: 'lvl-mid' });
const lvlList = [lvlRoot, lvlMid, lvlLeaf];
const createLvlMid = computeCreateParentId('lvl-mid', lvlList);
assert(createLvlMid.ok === true && createLvlMid.parentId === 'lvl-mid' && createLvlMid.relation === 'child', 'computeCreateParentId: bộ thường có con và có cha (3 cấp) => child chính nó');

// Bộ lá có cha (như Cfk) => sibling cha trực tiếp
const leafChild = makeSeries({ id: 'leaf-child', parentId: 'leaf-parent' });
const leafParent = makeSeries({ id: 'leaf-parent' });
const leafList = [leafChild, leafParent];
const createLeafChild = computeCreateParentId('leaf-child', leafList);
assert(createLeafChild.ok === true && createLeafChild.parentId === 'leaf-parent' && createLeafChild.relation === 'sibling', 'computeCreateParentId: bộ lá có cha => sibling cha trực tiếp');

// Bộ lá cấp gốc (như Độc lập) => root
const independent = makeSeries({ id: 'independent' });
const createIndependent = computeCreateParentId('independent', [independent]);
assert(createIndependent.ok === true && createIndependent.parentId === null && createIndependent.relation === 'root', 'computeCreateParentId: bộ lá cấp gốc => root');

// Bộ isGroup true nhưng không có con => vẫn child chính nó
const emptyGroup = makeSeries({ id: 'empty-group', isGroup: true });
const createEmptyGroup = computeCreateParentId('empty-group', [emptyGroup]);
assert(createEmptyGroup.ok === true && createEmptyGroup.parentId === 'empty-group' && createEmptyGroup.relation === 'child', 'computeCreateParentId: bộ lớn không có con => vẫn child');

// Bộ lá có cha nhưng cha không có trong list => not-found
const orphanLeaf = makeSeries({ id: 'orphan-leaf', parentId: 'missing-parent' });
const createOrphanLeaf = computeCreateParentId('orphan-leaf', [orphanLeaf]);
assert(createOrphanLeaf.ok === false && createOrphanLeaf.code === 'not-found', 'computeCreateParentId: bộ lá cha không tồn tại => not-found');

// Bộ thường có con giữa dữ liệu hỗn hợp nhiều bộ không liên quan => vẫn child đúng
const mixedTarget = makeSeries({ id: 'mixed-target' });
const mixedChild = makeSeries({ id: 'mixed-child', parentId: 'mixed-target' });
const mixedNoiseA = makeSeries({ id: 'mixed-noise-a' });
const mixedNoiseB = makeSeries({ id: 'mixed-noise-b', parentId: 'mixed-noise-a' });
const mixedNoiseC = makeSeries({ id: 'mixed-noise-c', isGroup: true });
const mixedList = [mixedNoiseA, mixedNoiseC, mixedTarget, mixedChild, mixedNoiseB];
const createMixed = computeCreateParentId('mixed-target', mixedList);
assert(createMixed.ok === true && createMixed.parentId === 'mixed-target' && createMixed.relation === 'child', 'computeCreateParentId: bộ thường có con giữa dữ liệu hỗn hợp => child đúng');

// Không mutate list đầu vào (so sánh sâu trước/sau)
const mutateList = [makeSeries({ id: 'mutate-target' }), makeSeries({ id: 'mutate-child', parentId: 'mutate-target' })];
const mutateBefore = JSON.stringify(mutateList);
computeCreateParentId('mutate-target', mutateList);
assert(JSON.stringify(mutateList) === mutateBefore, 'computeCreateParentId: bộ thường có con không mutate list đầu vào');

// computeMoveIntoGroup (đưa bộ bất kỳ loại vào bộ bất kỳ loại khác)
const moveOk = computeMoveIntoGroup('doc-lap', 'doremon', tree);
assert(moveOk.ok === true, 'move: đưa bộ gốc vào bộ chứa thành công');
assert(moveOk.moved?.parentId === 'doremon', 'move: parentId đặt đúng');
assert(moveOk.previousParentId === null, 'move: previousParentId null');

const moveIntoNonGroup = computeMoveIntoGroup('doc-lap', 'nam-2021', tree);
assert(moveIntoNonGroup.ok === true, 'move: đưa bộ vào bộ thường (cha bất kỳ loại) thành công');
assert(moveIntoNonGroup.moved?.parentId === 'nam-2021', 'move: cha là bộ thường đặt đúng');

const moveGroupIntoNonGroup = computeMoveIntoGroup('doremon', 'doc-lap', tree, { force: true });
assert(moveGroupIntoNonGroup.ok === true, 'move: đưa bộ chứa vào bộ thường thành công');
assert(moveGroupIntoNonGroup.moved?.parentId === 'doc-lap', 'move: bộ chứa giờ có cha là doc-lap');

const moveSameParent = computeMoveIntoGroup('ngan', 'nam-2020', tree);
assert(moveSameParent.ok === true, 'move: đã ở đúng cha => ok');
assert(moveSameParent.seriesList === tree, 'move: đã ở đúng cha giữ nguyên list');

const moveConflict = computeMoveIntoGroup('ngan', 'nam-2021', tree);
assert(moveConflict.ok === false, 'move: bộ đang có cha bị từ chối khi không force');
assert(moveConflict.code === 'already-in-group', 'move: code already-in-group');
assert(moveConflict.currentGroupId === 'nam-2020', 'move: currentGroupId đúng');
assert(moveConflict.currentGroupName === 'nam-2020', 'move: currentGroupName đúng');

const moveForced = computeMoveIntoGroup('ngan', 'nam-2021', tree, { force: true });
assert(moveForced.ok === true, 'move: force chuyển cha thành công');
assert(moveForced.moved?.parentId === 'nam-2021', 'move: force đổi parentId');

const moveSelf = computeMoveIntoGroup('ngan', 'ngan', tree);
assert(moveSelf.ok === false && moveSelf.code === 'self', 'move: tự đưa vào chính mình => self');

const moveCycle = computeMoveIntoGroup('doremon', 'ngan', tree);
assert(moveCycle.ok === false && moveCycle.code === 'cycle', 'move: đưa tổ tiên vào con cháu => cycle');

const moveUnknown = computeMoveIntoGroup('nope', 'doremon', tree);
assert(moveUnknown.ok === false, 'move: bộ không tồn tại => fail');
assert(moveUnknown.code === 'not-found', 'move: code not-found');

// computeDetachFromGroup
const detachOk = computeDetachFromGroup('ngan', tree);
assert(detachOk.ok === true, 'detach: tách con thành công');
assert(detachOk.detached?.parentId === null, 'detach: parentId -> null');

const detachRoot = computeDetachFromGroup('doc-lap', tree);
assert(detachRoot.ok === true, 'detach: bộ gốc no-op ok');
assert(!detachRoot.detached?.parentId, 'detach: bộ gốc parentId null');
assert(detachRoot.seriesList === tree, 'detach: bộ gốc giữ nguyên list');

const detachUnknown = computeDetachFromGroup('nope', tree);
assert(detachUnknown.ok === false && detachUnknown.code === 'not-found', 'detach: bộ không tồn tại => not-found');

// computeDeleteSeries: xóa giữa cây, chế độ xóa toàn bộ con cháu
const delAll = computeDeleteSeries('nam-2020', tree, { deleteChildren: true });
assert(delAll.ok === true, 'delete: xóa nam-2020 cùng con cháu ok');
assert(delAll.deletedChildrenCount === 2, 'delete: 2 con cháu bị xóa (ngan, dai)');
assert(delAll.promotedChildrenCount === 0, 'delete: không có con lên một cấp');
assert(
  !delAll.seriesList.some((s) => ['nam-2020', 'ngan', 'dai'].includes(s.id)),
  'delete: nam-2020, ngan, dai đã bị xóa',
);
assert(
  !delAll.seriesList.some((s) => s.parentId === 'nam-2020' || s.parentId === 'ngan' || s.parentId === 'dai'),
  'delete: không còn parentId mồ côi trỏ vào node đã xóa',
);

// computeDeleteSeries: xóa giữa cây, chế độ giữ con (con lên một cấp)
const delKeep = computeDeleteSeries('nam-2020', tree, { deleteChildren: false });
assert(delKeep.ok === true, 'delete: xóa nam-2020 giữ con ok');
assert(delKeep.promotedChildrenCount === 2, 'delete: 2 con được đẩy lên một cấp');
assert(delKeep.deletedChildrenCount === 0, 'delete: không xóa con cháu');
const keptNgan = delKeep.seriesList.find((s) => s.id === 'ngan');
const keptDai = delKeep.seriesList.find((s) => s.id === 'dai');
assert(keptNgan?.parentId === 'doremon', 'delete: con ngan lên đúng cha của nam-2020 (doremon)');
assert(keptDai?.parentId === 'doremon', 'delete: con dai lên đúng cha của nam-2020 (doremon)');
assert(!delKeep.seriesList.some((s) => s.id === 'nam-2020'), 'delete: nam-2020 đã bị xóa');

// computeDeleteSeries: xóa bộ gốc giữ con => con thành gốc, cháu giữ nguyên cha
const delRootKeep = computeDeleteSeries('doremon', tree, { deleteChildren: false });
assert(delRootKeep.ok === true, 'delete: xóa doremon giữ con ok');
assert(delRootKeep.promotedChildrenCount === 2, 'delete: 2 con của doremon được đẩy lên');
const promotedNam2020 = delRootKeep.seriesList.find((s) => s.id === 'nam-2020');
const promotedNam2021 = delRootKeep.seriesList.find((s) => s.id === 'nam-2021');
assert(promotedNam2020?.parentId === null, 'delete: con của node gốc thành null');
assert(promotedNam2021?.parentId === null, 'delete: con của node gốc thành null');
const promotedNgan = delRootKeep.seriesList.find((s) => s.id === 'ngan');
assert(promotedNgan?.parentId === 'nam-2020', 'delete: cháu giữ nguyên cha nam-2020');

// computeDeleteSeries: xóa lá
const delLeaf = computeDeleteSeries('ngan', tree, { deleteChildren: true });
assert(delLeaf.ok === true, 'delete: xóa lá ok');
assert(delLeaf.deletedChildrenCount === 0 && delLeaf.promotedChildrenCount === 0, 'delete: lá không có con => 0');

const delUnknown = computeDeleteSeries('nope', tree, { deleteChildren: true });
assert(delUnknown.ok === false && delUnknown.code === 'not-found', 'delete: id không tồn tại => not-found');

// getDeleteSummary: bộ lá
const summaryLeaf = getDeleteSummary('ngan', tree);
assert(summaryLeaf.found === true, 'getDeleteSummary: lá tồn tại');
assert(summaryLeaf.name === 'ngan', 'getDeleteSummary: lá đúng tên');
assert(summaryLeaf.directChildren === 0 && summaryLeaf.descendants === 0, 'getDeleteSummary: lá không có con');
assert(summaryLeaf.newParentId === 'nam-2020' && summaryLeaf.newParentName === 'nam-2020', 'getDeleteSummary: lá có cha mới là nam-2020');

// getDeleteSummary: bộ giữa cây
const summaryMid = getDeleteSummary('nam-2020', tree);
assert(summaryMid.found === true && summaryMid.name === 'nam-2020', 'getDeleteSummary: bộ giữa tồn tại');
assert(summaryMid.directChildren === 2 && summaryMid.descendants === 2, 'getDeleteSummary: bộ giữa có 2 con trực tiếp và 2 con cháu');
assert(summaryMid.newParentId === 'doremon' && summaryMid.newParentName === 'doremon', 'getDeleteSummary: cha mới của bộ giữa là doremon');

// getDeleteSummary: bộ gốc có cháu sâu
const summaryRoot = getDeleteSummary('doremon', tree);
assert(summaryRoot.found === true && summaryRoot.name === 'doremon', 'getDeleteSummary: bộ gốc tồn tại');
assert(summaryRoot.directChildren === 2 && summaryRoot.descendants === 4, 'getDeleteSummary: bộ gốc có 2 con trực tiếp và 4 con cháu');
assert(summaryRoot.newParentId === null && summaryRoot.newParentName === null, 'getDeleteSummary: bộ gốc không có cha mới');

// getDeleteSummary: id không tồn tại
const summaryUnknown = getDeleteSummary('nope', tree);
assert(summaryUnknown.found === false, 'getDeleteSummary: id không tồn tại => found false');
assert(summaryUnknown.name === '' && summaryUnknown.directChildren === 0 && summaryUnknown.descendants === 0, 'getDeleteSummary: id không tồn tại trả về rỗng');
assert(summaryUnknown.newParentId === null && summaryUnknown.newParentName === null, 'getDeleteSummary: id không tồn tại không có cha mới');

// normalize: dữ liệu 2 cấp cũ phải không đổi (so sánh sâu)
const oldTwoLevel = [
  makeSeries({ id: 'g1', isGroup: true }),
  makeSeries({ id: 'c1', parentId: 'g1' }),
  makeSeries({ id: 'c2', parentId: 'g1' }),
];
const normalizedOld = normalizeSeriesList(oldTwoLevel);
assert(normalizedOld.length === oldTwoLevel.length, 'normalize: dữ liệu 2 cấp cũ giữ số lượng');
for (const orig of oldTwoLevel) {
  const norm = normalizedOld.find((s) => s.id === orig.id)!;
  assert(
    norm.parentId === (orig.parentId ?? null) && (norm.isGroup === true) === (orig.isGroup === true),
    `normalize: ${orig.id} giữ nguyên isGroup/parentId`,
  );
}

// normalize: cha không tồn tại -> null
const orphan = normalizeSeriesList([makeSeries({ id: 'x', parentId: 'ghost' })]);
assert(orphan[0].parentId === null, 'normalize: cha không tồn tại => null');

// normalize: tự trỏ chính mình -> null
const selfParent = normalizeSeriesList([makeSeries({ id: 'x', parentId: 'x' })]);
assert(selfParent[0].parentId === null, 'normalize: tự trỏ chính mình => null');

// normalize: vòng lặp bị phá xác định theo thứ tự danh sách (a -> b -> c -> a)
const cyclic = [
  makeSeries({ id: 'a', parentId: 'b' }),
  makeSeries({ id: 'b', parentId: 'c' }),
  makeSeries({ id: 'c', parentId: 'a' }),
];
const normalizedCyclic = normalizeSeriesList(cyclic);
const byId = new Map(normalizedCyclic.map((s) => [s.id, s]));
assert(byId.get('a')?.parentId === null, 'normalize: vòng a->b->c->a phá ở node đóng vòng a');
assert(byId.get('b')?.parentId === 'c', 'normalize: b vẫn trỏ c');
assert(byId.get('c')?.parentId === 'a', 'normalize: c vẫn trỏ a');

// normalize: vòng gián tiếp có gốc ngoài (r -> a -> b -> a)
const cyclic2 = [
  makeSeries({ id: 'r', parentId: 'a' }),
  makeSeries({ id: 'a', parentId: 'b' }),
  makeSeries({ id: 'b', parentId: 'a' }),
];
const normalizedCyclic2 = normalizeSeriesList(cyclic2);
const byId2 = new Map(normalizedCyclic2.map((s) => [s.id, s]));
assert(byId2.get('a')?.parentId === null, 'normalize: vòng gián tiếp a<->b phá ở a');
assert(byId2.get('b')?.parentId === 'a', 'normalize: b vẫn trỏ a');
assert(byId2.get('r')?.parentId === 'a', 'normalize: r vẫn trỏ a');

assert(normalizedOld.every((s) => typeof s.isGroup === 'boolean'), 'normalize: isGroup luôn boolean');

// groupErrorToMessage: đủ 6 mã đều trả chuỗi tiếng Việt không rỗng
const errorCodes = [
  'not-found',
  'self',
  'cycle',
  'already-in-group',
  'empty-name',
  'duplicate-name',
] as const;
errorCodes.forEach((code) => {
  assert(groupErrorToMessage(code).trim().length > 0, `groupErrorToMessage: "${code}" trả về thông báo`);
});

// getEligibleParents: loại trừ chính nó và mọi con cháu
const eligibleParentsForNgan = getEligibleParents('ngan', tree).map((s) => s.id).sort();
assert(
  eligibleParentsForNgan.join(',') === ['dai', 'doc-lap', 'doremon', 'nam-2020', 'nam-2021'].sort().join(','),
  'getEligibleParents: ngan chỉ loại trừ chính nó',
);
const eligibleParentsForDoremon = getEligibleParents('doremon', tree).map((s) => s.id);
assert(
  eligibleParentsForDoremon.length === 1 && eligibleParentsForDoremon[0] === 'doc-lap',
  'getEligibleParents: doremon loại trừ mọi con cháu',
);
const eligibleParentsWithDraftChild = getEligibleParents('doremon', tree, ['doc-lap']).map((s) => s.id);
assert(
  eligibleParentsWithDraftChild.length === 0,
  'getEligibleParents: con đang thêm trong nháp cũng bị loại trừ',
);

// getEligibleChildren: loại trừ chính nó, tổ tiên (kể cả cha nháp) và con hiện có
const eligibleChildrenForNgan = getEligibleChildren('ngan', tree, {}).map((s) => s.id).sort();
assert(
  eligibleChildrenForNgan.join(',') === ['dai', 'doc-lap', 'nam-2021'].sort().join(','),
  'getEligibleChildren: ngan loại trừ chính nó và tổ tiên doremon/nam-2020',
);
const eligibleChildrenWithDraftParent = getEligibleChildren('ngan', tree, { draftParentId: 'dai' }).map((s) => s.id);
assert(
  !eligibleChildrenWithDraftParent.includes('dai'),
  'getEligibleChildren: cha đang chọn trong nháp bị loại trừ',
);
const eligibleChildrenExcludingCurrent = getEligibleChildren('doremon', tree, {}).map((s) => s.id);
assert(
  !eligibleChildrenExcludingCurrent.includes('nam-2020') && !eligibleChildrenExcludingCurrent.includes('nam-2021'),
  'getEligibleChildren: con hiện có của doremon bị loại trừ',
);

// applyGroupDraft: gỡ con trước rồi mới đổi cha (tránh bị chặn oan do vòng lặp)
const appliedSwap = applyGroupDraft({
  seriesId: 'nam-2020',
  list: tree,
  parentId: 'ngan',
  addedChildIds: [],
  removedChildIds: ['ngan'],
});
assert(appliedSwap.ok === true, 'applyGroupDraft: gỡ con X rồi đổi cha sang X thành công');
const swappedParent = appliedSwap.seriesList.find((s) => s.id === 'nam-2020');
assert(swappedParent?.parentId === 'ngan', 'applyGroupDraft: nam-2020 giờ có cha là ngan');
const swappedChild = appliedSwap.seriesList.find((s) => s.id === 'ngan');
assert(swappedChild?.parentId === null, 'applyGroupDraft: ngan đã được gỡ về gốc');
assert(appliedSwap.removedCount === 1, 'applyGroupDraft: gỡ 1 con');
assert(appliedSwap.addedCount === 0, 'applyGroupDraft: không thêm con');

// applyGroupDraft: thêm con + đổi cha thành công
const appliedAdd = applyGroupDraft({
  seriesId: 'nam-2020',
  list: tree,
  parentId: null,
  addedChildIds: ['doc-lap'],
  removedChildIds: [],
});
assert(appliedAdd.ok === true, 'applyGroupDraft: thêm con thành công');
assert(appliedAdd.addedCount === 1, 'applyGroupDraft: thêm 1 con');
const addedChild = appliedAdd.seriesList.find((s) => s.id === 'doc-lap');
assert(addedChild?.parentId === 'nam-2020', 'applyGroupDraft: doc-lap giờ là con của nam-2020');

// applyGroupDraft: vòng lặp do KẾT HỢP cha mới và con mới => không đổi danh sách
// doc-lap (gốc) nhận nam-2021 làm cha, đồng thời nhận doremon làm con;
// doremon là tổ tiên của nam-2021 nên kết hợp tạo vòng doremon -> doc-lap -> nam-2021 -> doremon.
const appliedCycle = applyGroupDraft({
  seriesId: 'doc-lap',
  list: tree,
  parentId: 'nam-2021',
  addedChildIds: ['doremon'],
  removedChildIds: [],
});
assert(appliedCycle.ok === false, 'applyGroupDraft: kết hợp tạo vòng lặp => lỗi');
assert(appliedCycle.code === 'cycle', 'applyGroupDraft: mã lỗi cycle');
assert(appliedCycle.seriesList === tree, 'applyGroupDraft: danh sách không đổi khi lỗi');

// applyGroupDraft: không thay đổi gì thì danh sách giữ nguyên tham chiếu
const appliedNoop = applyGroupDraft({
  seriesId: 'nam-2020',
  list: tree,
  parentId: 'doremon',
  addedChildIds: [],
  removedChildIds: [],
});
assert(appliedNoop.ok === true && appliedNoop.seriesList === tree, 'applyGroupDraft: không thay đổi thì giữ nguyên list');

// ---------- toggleSpecialChapterStatus ----------
const spSeries = makeSeries({
  id: 'sp-series',
  chapters: [{ number: 1, status: 'owned' }],
  specialChapters: [
    { id: 'sp-a', name: 'Đặc biệt A', status: 'missing' },
    { id: 'sp-b', name: 'Đặc biệt B', status: 'owned', count: 2 },
  ],
});

const toggledA = toggleSpecialChapterStatus(spSeries, 'sp-a');
assert(toggledA !== null, 'toggleSpecialChapterStatus: đổi được tập sp-a');
const spA = toggledA?.specialChapters?.find((c) => c.id === 'sp-a');
assert(spA?.status === 'owned', 'toggleSpecialChapterStatus: sp-a missing -> owned');
assert(spA?.count === 1, 'toggleSpecialChapterStatus: sp-a có count = 1');
assert(toggledA?.chapters[0].status === 'owned', 'toggleSpecialChapterStatus: không đổi tập thường');

const toggledB = toggleSpecialChapterStatus(spSeries, 'sp-b');
const spB = toggledB?.specialChapters?.find((c) => c.id === 'sp-b');
assert(spB?.status === 'missing', 'toggleSpecialChapterStatus: sp-b owned -> missing');
assert(spB?.count === undefined, 'toggleSpecialChapterStatus: sp-b bỏ count khi missing');

const noopToggle = toggleSpecialChapterStatus(spSeries, 'sp-khong-ton-tai');
assert(noopToggle === null, 'toggleSpecialChapterStatus: id không tồn tại => null (no-op)');

const noSpecialSeries = makeSeries({ id: 'no-special', chapters: [] });
assert(
  toggleSpecialChapterStatus(noSpecialSeries, 'x') === null,
  'toggleSpecialChapterStatus: bộ không có tập đặc biệt => null',
);

const toggledAgain = toggleSpecialChapterStatus(spSeries, 'sp-a');
const spBOther = toggledAgain?.specialChapters?.find((c) => c.id === 'sp-b');
assert(
  spBOther?.status === 'owned' && spBOther?.count === 2,
  'toggleSpecialChapterStatus: không đổi tập đặc biệt khác',
);

// ---- normalizeSeriesList: nhãn nhóm (groupTag) ----
const gtValid = normalizeSeriesList([makeSeries({ id: 'gt-valid', groupTag: 3 })]);
assert(gtValid[0].groupTag === 3, 'normalize: nhãn hợp lệ giữ nguyên');

const gtBad = normalizeSeriesList([
  { id: 'gt-bad', name: 'gt-bad', totalChapters: 0, chapters: [], groupTag: 9 } as unknown as MangaSeries,
]);
assert(!('groupTag' in gtBad[0]), 'normalize: nhãn không hợp lệ bị bỏ khóa');

const gtMiss = normalizeSeriesList([makeSeries({ id: 'gt-miss' })]);
assert(!('groupTag' in gtMiss[0]), 'normalize: nhãn thiếu không bị thêm khóa');

// Kết hợp với vòng cha-con: nhãn được chuẩn hóa độc lập, vòng vẫn bị phá như cũ.
const gtMixed = normalizeSeriesList([
  { id: 'gt-mix-a', name: 'gt-mix-a', totalChapters: 0, chapters: [], groupTag: 5, parentId: 'gt-mix-b' } as unknown as MangaSeries,
  { id: 'gt-mix-b', name: 'gt-mix-b', totalChapters: 0, chapters: [], groupTag: 8, parentId: 'gt-mix-a' } as unknown as MangaSeries,
]);
const gtMixA = gtMixed.find((s) => s.id === 'gt-mix-a');
const gtMixB = gtMixed.find((s) => s.id === 'gt-mix-b');
assert(gtMixA?.groupTag === 5, 'normalize kết hợp: nhãn hợp lệ giữ khi có vòng');
assert(gtMixB !== undefined && !('groupTag' in gtMixB), 'normalize kết hợp: nhãn hỏng bị bỏ khi có vòng');
assert(gtMixA?.parentId === null, 'normalize kết hợp: vòng vẫn bị phá như cũ');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);