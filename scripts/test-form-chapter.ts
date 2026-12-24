import type { Chapter, MangaSeries, SpecialChapter } from '../types';
import {
  applyOverrides,
  buildRegularCells,
  buildSpecialCells,
  countChangedCells,
  createEmptyOverrides,
  getDisplayTotal,
  setRegularOverride,
  setSpecialOverride,
  toggleRegularOverride,
  toggleSpecialOverride,
} from '../utils/formChapterOps';
import { diffSeriesLists } from '../utils/opLog';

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

function ch(number: number, status: Chapter['status'] = 'missing', tags?: string[], count?: number): Chapter {
  const c: Chapter = { number, status };
  if (tags !== undefined) c.tags = tags;
  if (count !== undefined) c.count = count;
  return c;
}

function sp(id: string, status: Chapter['status'] = 'missing', count?: number): SpecialChapter {
  const s: SpecialChapter = { id, name: id, status };
  if (count !== undefined) s.count = count;
  return s;
}

function mkSeries(totalChapters: number, chapters: Chapter[], specialChapters?: SpecialChapter[]): MangaSeries {
  const s: MangaSeries = { id: 's', name: 'S', totalChapters, chapters };
  if (specialChapters !== undefined) s.specialChapters = specialChapters;
  return s;
}

// ---------- chạm 0↔1 ----------
let ov = createEmptyOverrides();
ov = toggleRegularOverride(ov, 1, 0);
assert(ov.regular[1] === 1, 'chạm ô missing (baseline 0) => override 1');
ov = toggleRegularOverride(ov, 1, 0);
assert(!(1 in ov.regular), 'chạm lại => về 0 = baseline => xóa override');

// ---------- 3 → 0 → 1 (không về 3) ----------
let ov3 = createEmptyOverrides();
ov3 = toggleRegularOverride(ov3, 1, 3);
assert(ov3.regular[1] === 0, '3 bản: chạm => 0');
ov3 = toggleRegularOverride(ov3, 1, 3);
assert(ov3.regular[1] === 1, '3 bản: chạm nữa => 1');
assert(ov3.regular[1] !== 3, '3 bản: không quay về 3');

// ---------- đặt lại đúng số ban đầu thì hết changed ----------
let ovs = createEmptyOverrides();
ovs = setRegularOverride(ovs, 1, 5, 2);
assert(ovs.regular[1] === 5, 'đặt 5 (baseline 2) => override 5');
ovs = setRegularOverride(ovs, 1, 2, 2);
assert(!(1 in ovs.regular), 'đặt lại = baseline => xóa override');
assert(!(1 in setRegularOverride(createEmptyOverrides(), 1, 2, 2).regular), 'đặt = baseline ngay từ đầu => không có override');

// ---------- chạm/đặt special ----------
let ovsp = createEmptyOverrides();
ovsp = toggleSpecialOverride(ovsp, 'a', 0);
assert(ovsp.special['a'] === 1, 'chạm special missing => 1');
ovsp = toggleSpecialOverride(ovsp, 'a', 0);
assert(!('a' in ovsp.special), 'chạm lại special => xóa override');
assert(setSpecialOverride(createEmptyOverrides(), 'a', 1, 1).special['a'] === undefined, 'đặt special = baseline => không có override');

// ---------- tăng total ----------
const base2 = [ch(1, 'owned', ['a'], 3), ch(2, 'missing')];
const cells = buildRegularCells(base2, 4, createEmptyOverrides());
assert(cells.length === 4, 'tăng total: 4 ô');
assert(cells[0].count === 3 && cells[0].changed === false, 'tập 1 hiển thị 3, không changed');
assert(cells[2].number === 3 && cells[2].count === 0 && cells[2].changed === false && cells[2].cut === false, 'ô mới 3 mặc định 0, không changed');
assert(cells[3].number === 4 && cells[3].count === 0, 'ô mới 4 mặc định 0');
// ---------- giảm total: cut + override bị bỏ qua, tăng lại thì còn ----------
const base3 = [ch(1, 'owned', undefined, 1), ch(2, 'owned', undefined, 1), ch(3, 'owned', undefined, 1)];
let ovCut = createEmptyOverrides();
ovCut = setRegularOverride(ovCut, 2, 0, 1);
ovCut = setRegularOverride(ovCut, 3, 0, 1);
const cutCells = buildRegularCells(base3, 2, ovCut);
assert(cutCells.length === 3, 'giảm total: 2 ô + 1 ô cut');
assert(cutCells[2].number === 3 && cutCells[2].cut === true && cutCells[2].changed === false, 'tập 3 là cut, changed=false');
assert(cutCells[2].count === 1, 'ô cut hiển thị theo baseline (1)');
const series3 = mkSeries(3, base3);
const applied2 = applyOverrides(series3, 2, ovCut);
assert(applied2.chapters.length === 2, 'apply total 2: 2 tập');
assert(applied2.chapters[0].status === 'owned' && applied2.chapters[1].status === 'missing', 'tập 2 áp override => missing');
assert(ovCut.regular[3] === 0, 'override tập 3 không bị xóa khi giảm');
const applied3 = applyOverrides(series3, 3, ovCut);
assert(applied3.chapters.length === 3 && applied3.chapters[2].status === 'missing', 'tăng lại total: override tập 3 còn, áp missing');

// ---------- totalChapters = 0 ----------
assert(applyOverrides(mkSeries(0, []), 0, createEmptyOverrides()).chapters.length === 0, 'total 0 => chapters []');
assert(buildRegularCells([], 0, createEmptyOverrides()).length === 0, 'buildRegularCells total 0 => []');

// ---------- bộ chỉ có tập đặc biệt ----------
const spOnly = mkSeries(0, [], [sp('a', 'owned', 2), sp('b', 'missing')]);
const spApplied = applyOverrides(spOnly, 0, createEmptyOverrides());
assert(
  spApplied.chapters.length === 0 && spApplied.specialChapters !== undefined && spApplied.specialChapters.length === 2,
  'chỉ special: chapters [] và giữ 2 special',
);
assert(spApplied.specialChapters![0].count === 2, 'special giữ nguyên khi không override');
const spOv = setSpecialOverride(createEmptyOverrides(), 'a', 0, 2);
const spApplied2 = applyOverrides(spOnly, 0, spOv);
assert(spApplied2.specialChapters![0].status === 'missing', 'special override 0 => missing');
const spCells = buildSpecialCells(spOnly.specialChapters!, spOv);
assert(spCells[0].count === 0 && spCells[0].changed === true, 'special cell a: count 0, changed');
assert(spCells[1].count === 0 && spCells[1].changed === false, 'special cell b (missing): count 0, không changed');

// ---------- giữ tags khi áp override ----------
const withTags = mkSeries(1, [{ number: 1, status: 'owned', tags: ['a'], count: 3 }]);
const appliedTags = applyOverrides(withTags, 1, setRegularOverride(createEmptyOverrides(), 1, 0, 3));
assert(JSON.stringify(appliedTags.chapters[0].tags) === '["a"]', 'apply override giữ tags');
assert(appliedTags.chapters[0].status === 'missing', 'apply override 0 => missing');

// ---------- overrides rỗng + total không đổi => không có thay đổi ----------
const full = mkSeries(2, [ch(1, 'owned', ['a'], 1), ch(2, 'missing')]);
const appliedFull = applyOverrides(full, 2, createEmptyOverrides());
const afterFull: MangaSeries = { ...full, chapters: appliedFull.chapters };
assert(diffSeriesLists([full], [afterFull]).length === 0, 'overrides rỗng + total không đổi => diffSeriesLists không ra thay đổi');
const fullSp = mkSeries(2, [ch(1, 'owned', ['a'], 1), ch(2, 'missing')], [sp('x', 'owned', 1)]);
const appliedFullSp = applyOverrides(fullSp, 2, createEmptyOverrides());
const afterFullSp: MangaSeries = { ...fullSp, chapters: appliedFullSp.chapters, specialChapters: appliedFullSp.specialChapters };
assert(diffSeriesLists([fullSp], [afterFullSp]).length === 0, 'có special + overrides rỗng => không đổi');

// ---------- đếm thay đổi (thường/đặc biệt riêng) ----------
const cnt = countChangedCells(base3, undefined, 2, ovCut);
assert(cnt.regular === 1 && cnt.special === 0, 'đếm: chỉ tập 2 changed (tập 3 cut không tính)');
assert(countChangedCells(base2, undefined, 4, createEmptyOverrides()).regular === 0, 'ô mới chưa chạm không tính changed');
const cntSp = countChangedCells([], spOnly.specialChapters, 0, spOv);
assert(cntSp.special === 1 && cntSp.regular === 0, 'đếm special: 1 changed');

// ---------- áp overrides (thường + đặc biệt, kèm đổi tên) rồi diffSeriesLists ----------
const editBase: MangaSeries = {
  id: 'edit-1',
  name: 'Tên cũ',
  totalChapters: 2,
  tags: ['a'],
  groupTag: 2,
  chapters: [ch(1, 'owned', ['a'], 2), ch(2, 'missing')],
  specialChapters: [sp('sp1', 'owned', 1), sp('sp2', 'missing')],
};
let editOv = createEmptyOverrides();
editOv = setRegularOverride(editOv, 1, 0, 2); // tập 1: 2 bản -> 0
editOv = setSpecialOverride(editOv, 'sp2', 1, 0); // special sp2: missing -> owned 1
const editApplied = applyOverrides(editBase, 2, editOv);
const editAfter: MangaSeries = {
  ...editBase,
  name: 'Tên mới',
  chapters: editApplied.chapters,
  ...(editApplied.specialChapters !== undefined ? { specialChapters: editApplied.specialChapters } : {}),
};
const editDiff = diffSeriesLists([editBase], [editAfter]);
assert(editDiff.length === 1, 'đổi tên + tập thường + tập đặc biệt => MỘT mục thay đổi');
assert(editDiff[0].before?.name === 'Tên cũ' && editDiff[0].after?.name === 'Tên mới', 'diff: đổi tên nằm trong cùng một change');
assert(editDiff[0].after?.chapters[0].status === 'missing', 'diff: override tập thường 2->0 áp thành missing');
assert(
  editDiff[0].after?.specialChapters?.find((s) => s.id === 'sp2')?.status === 'owned',
  'diff: override tập đặc biệt missing->owned áp thành owned',
);
assert(editDiff[0].after?.specialChapters?.find((s) => s.id === 'sp1')?.status === 'owned', 'diff: tập đặc biệt không override giữ nguyên');
assert(editDiff[0].after?.groupTag === 2, 'diff: nhãn Nhóm không bị ghi đè khi áp overrides');

// ---------- getDisplayTotal: giới hạn ô hiển thị ----------
assert(getDisplayTotal([], 0) === 0, 'getDisplayTotal: total 0 => 0');
assert(getDisplayTotal([], 5) === 5, 'getDisplayTotal: total 5 (< 200) => 5');
assert(getDisplayTotal([], 999999) === 200, 'getDisplayTotal: total lớn, baseline rỗng => 200');
assert(getDisplayTotal([ch(250, 'owned')], 300) === 250, 'getDisplayTotal: baseline 250 => cap 250');
assert(getDisplayTotal([ch(150, 'owned')], 100) === 100, 'getDisplayTotal: total 100 < cap => 100 (giữ cut)');

// ---------- đầu vào không bị mutate ----------
const frozenSeries = mkSeries(2, [ch(1, 'owned', ['a'], 1), ch(2, 'missing')]);
const frozenOv = setRegularOverride(createEmptyOverrides(), 1, 0, 1);
const seriesJson = JSON.stringify(frozenSeries);
const ovJson = JSON.stringify(frozenOv);
applyOverrides(frozenSeries, 2, frozenOv);
buildRegularCells(frozenSeries.chapters, 2, frozenOv);
toggleRegularOverride(frozenOv, 2, 0);
setRegularOverride(frozenOv, 2, 1, 0);
assert(JSON.stringify(frozenSeries) === seriesJson, 'series không bị mutate');
assert(JSON.stringify(frozenOv) === ovJson, 'overrides không bị mutate');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
