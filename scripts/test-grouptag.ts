import type { MangaSeries } from '../types';
import { buildRestoreList } from '../utils/importOps';
import {
  DEFAULT_GROUP_TAG,
  GROUP_TAGS,
  countByGroupTag,
  filterByGroupTags,
  getGroupTag,
  matchesGroupTags,
  normalizeGroupTag,
  parseGroupTag,
  sameSeriesIgnoringGroupTag,
  sameSeriesListIgnoringGroupTag,
  sanitizeGroupTagField,
  setGroupTagInList,
} from '../utils/groupTagOps';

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

// ---- Hằng số ----
assert(JSON.stringify(GROUP_TAGS) === JSON.stringify([1, 2, 3, 4, 5]), 'GROUP_TAGS = [1,2,3,4,5]');
assert(DEFAULT_GROUP_TAG === 1, 'DEFAULT_GROUP_TAG = 1');

// ---- parseGroupTag ----
assert(parseGroupTag(1) === 1, 'parseGroupTag: 1 giữ nguyên');
assert(parseGroupTag(2) === 2, 'parseGroupTag: 2 giữ nguyên');
assert(parseGroupTag(3) === 3, 'parseGroupTag: 3 giữ nguyên');
assert(parseGroupTag(4) === 4, 'parseGroupTag: 4 giữ nguyên');
assert(parseGroupTag(5) === 5, 'parseGroupTag: 5 giữ nguyên');
assert(parseGroupTag(0) === undefined, 'parseGroupTag: 0 không hợp lệ');
assert(parseGroupTag(6) === undefined, 'parseGroupTag: 6 không hợp lệ');
assert(parseGroupTag(-1) === undefined, 'parseGroupTag: -1 không hợp lệ');
assert(parseGroupTag(1.5) === undefined, 'parseGroupTag: 1.5 không hợp lệ');
assert(parseGroupTag(NaN) === undefined, 'parseGroupTag: NaN không hợp lệ');
assert(parseGroupTag(Infinity) === undefined, 'parseGroupTag: Infinity không hợp lệ');
assert(parseGroupTag('3') === undefined, "parseGroupTag: '3' không hợp lệ");
assert(parseGroupTag(null) === undefined, 'parseGroupTag: null không hợp lệ');
assert(parseGroupTag(undefined) === undefined, 'parseGroupTag: undefined không hợp lệ');
assert(parseGroupTag(true) === undefined, 'parseGroupTag: true không hợp lệ');
assert(parseGroupTag({}) === undefined, 'parseGroupTag: object không hợp lệ');
assert(parseGroupTag([]) === undefined, 'parseGroupTag: mảng không hợp lệ');

// ---- normalizeGroupTag ----
assert(normalizeGroupTag(3) === 3, 'normalizeGroupTag: 3 giữ nguyên');
assert(normalizeGroupTag(0) === 1, 'normalizeGroupTag: 0 => 1');
assert(normalizeGroupTag(6) === 1, 'normalizeGroupTag: 6 => 1');
assert(normalizeGroupTag(-1) === 1, 'normalizeGroupTag: -1 => 1');
assert(normalizeGroupTag(1.5) === 1, 'normalizeGroupTag: 1.5 => 1');
assert(normalizeGroupTag(NaN) === 1, 'normalizeGroupTag: NaN => 1');
assert(normalizeGroupTag(Infinity) === 1, 'normalizeGroupTag: Infinity => 1');
assert(normalizeGroupTag('3') === 1, "normalizeGroupTag: '3' => 1");
assert(normalizeGroupTag(null) === 1, 'normalizeGroupTag: null => 1');
assert(normalizeGroupTag(undefined) === 1, 'normalizeGroupTag: undefined => 1');
assert(normalizeGroupTag(true) === 1, 'normalizeGroupTag: true => 1');
assert(normalizeGroupTag({}) === 1, 'normalizeGroupTag: object => 1');
assert(normalizeGroupTag([]) === 1, 'normalizeGroupTag: mảng => 1');

// ---- getGroupTag ----
assert(getGroupTag({}) === 1, 'getGroupTag: thiếu => 1');
assert(getGroupTag({ groupTag: 4 }) === 4, 'getGroupTag: 4 => 4');
assert(getGroupTag({ groupTag: 9 }) === 1, 'getGroupTag: 9 => 1');

// ---- matchesGroupTags ----
assert(matchesGroupTags({ groupTag: 2 }, []) === true, 'matchesGroupTags: selected rỗng => true');
assert(matchesGroupTags({}, [1]) === true, 'matchesGroupTags: thiếu khớp chọn [1]');
assert(matchesGroupTags({}, [2]) === false, 'matchesGroupTags: thiếu không khớp chọn [2]');
assert(matchesGroupTags({ groupTag: 3 }, [3]) === true, 'matchesGroupTags: 3 khớp [3]');

// ---- filterByGroupTags ----
const ftList = [
  { id: 'a', groupTag: 1 },
  { id: 'b', groupTag: 3 },
  { id: 'c' },
  { id: 'd', groupTag: 3 },
];
assert(filterByGroupTags(ftList, []) === ftList, 'filterByGroupTags: selected rỗng trả chính list');
assert(
  filterByGroupTags(ftList, [3]).map((s) => s.id).join(',') === 'b,d',
  'filterByGroupTags: chọn [3] lấy đúng b,d',
);
assert(
  filterByGroupTags(ftList, [1, 3]).map((s) => s.id).join(',') === 'a,b,c,d',
  'filterByGroupTags: chọn [1,3] là OR, giữ thứ tự (a,b,c,d)',
);
assert(
  filterByGroupTags(ftList, [1]).map((s) => s.id).join(',') === 'a,c',
  'filterByGroupTags: chọn [1] lấy cả bộ thiếu (thiếu ≡ 1)',
);
assert(
  filterByGroupTags(ftList, [2]).map((s) => s.id).join(',') === '',
  'filterByGroupTags: chọn [2] loại bộ thiếu',
);
assert(filterByGroupTags(ftList, [9]).length === 0, 'filterByGroupTags: selected chỉ [9] => không bộ nào khớp');
const ftBefore = JSON.stringify(ftList);
filterByGroupTags(ftList, [3]);
assert(JSON.stringify(ftList) === ftBefore, 'filterByGroupTags: không đột biến list');
assert(filterByGroupTags(ftList, [3])[0] === ftList[1], 'filterByGroupTags: giữ nguyên tham chiếu phần tử');

// ---- countByGroupTag ----
const cnt = countByGroupTag(ftList);
assert(Object.keys(cnt).length === 5, 'countByGroupTag: đủ 5 khóa');
assert(cnt[1] === 2 && cnt[2] === 0 && cnt[3] === 2 && cnt[4] === 0 && cnt[5] === 0, 'countByGroupTag: thiếu tính vào 1 (1:2, 3:2)');
assert(cnt[1] + cnt[2] + cnt[3] + cnt[4] + cnt[5] === ftList.length, 'countByGroupTag: tổng bằng độ dài list');
const cntEmpty = countByGroupTag([]);
assert(cntEmpty[1] === 0 && cntEmpty[2] === 0 && cntEmpty[3] === 0 && cntEmpty[4] === 0 && cntEmpty[5] === 0, 'countByGroupTag: list rỗng => toàn 0');

// ---- sanitizeGroupTagField ----
const noKey: { id: string; name: string; groupTag?: unknown } = { id: 'a', name: 'A' };
assert(sanitizeGroupTagField(noKey) === noKey, 'sanitize: không có khóa => cùng tham chiếu');
assert(!('groupTag' in sanitizeGroupTagField(noKey)), 'sanitize: không thêm khóa khi thiếu');

const validKey = { id: 'b', groupTag: 3 };
assert(sanitizeGroupTagField(validKey) === validKey, 'sanitize: nhãn hợp lệ => cùng tham chiếu');

const invalidKey = { id: 'c', name: 'C', extra: 42, groupTag: 9 };
const invalidBefore = JSON.stringify(invalidKey);
const invalidRes = sanitizeGroupTagField(invalidKey);
assert(invalidRes !== invalidKey, 'sanitize: nhãn không hợp lệ => bản sao (khác tham chiếu)');
assert(!('groupTag' in invalidRes), 'sanitize: nhãn không hợp lệ bị bỏ khóa');
assert(invalidRes.id === 'c' && invalidRes.name === 'C' && invalidRes.extra === 42, 'sanitize: các trường khác nguyên vẹn');
assert(JSON.stringify(invalidKey) === invalidBefore, 'sanitize: bản gốc không đổi');

const explicitUndefined = { id: 'd', groupTag: undefined };
assert(!('groupTag' in sanitizeGroupTagField(explicitUndefined)), 'sanitize: khóa groupTag = undefined bị bỏ');

// ---- contentSignature (không export) kiểm gián tiếp qua buildRestoreList ----
function makeSeries(partial: Partial<MangaSeries> & { id: string }): MangaSeries {
  return { name: partial.id, totalChapters: 0, chapters: [], ...partial } as MangaSeries;
}

const csMissLocal = makeSeries({ id: 'cs-miss', name: 'CS' });
const csOneBackup = makeSeries({ id: 'cs-miss', name: 'CS', groupTag: 1 });
const csMiss = buildRestoreList([csMissLocal], [csOneBackup]);
assert(csMiss.unchanged === 1 && csMiss.updated === 0, 'contentSignature: local thiếu vs backup 1 => KHÔNG đổi');

const csOneLocal = makeSeries({ id: 'cs-diff', name: 'CS2', groupTag: 1 });
const csTwoBackup = makeSeries({ id: 'cs-diff', name: 'CS2', groupTag: 2 });
const csDiff = buildRestoreList([csOneLocal], [csTwoBackup]);
assert(csDiff.updated === 1 && csDiff.unchanged === 0, 'contentSignature: local 1 vs backup 2 => đổi');

// ---- setGroupTagInList ----
const gList = [
  makeSeries({ id: 'g-a', name: 'A' }),
  makeSeries({ id: 'g-b', name: 'B', groupTag: 3 }),
  makeSeries({ id: 'g-c', name: 'C', isGroup: true }),
];

// no-op: thiếu -> 1 (cùng tham chiếu), không ghi gì.
const noopTag1 = setGroupTagInList(gList, 'g-a', 1);
assert(noopTag1 === gList, 'setGroupTagInList: thiếu chọn 1 => cùng tham chiếu (no-op)');
assert(!('groupTag' in noopTag1[0]), 'setGroupTagInList: thiếu chọn 1 không thêm khóa groupTag');

// thiếu -> 3: chỉ đổi bộ đích, bộ khác giữ tham chiếu.
const missTo3 = setGroupTagInList(gList, 'g-a', 3);
assert(missTo3 !== gList, 'setGroupTagInList: thiếu -> 3 tạo danh sách mới');
assert(missTo3[0].groupTag === 3, 'setGroupTagInList: thiếu -> 3 ghi đúng 3');
assert(missTo3[1] === gList[1] && missTo3[2] === gList[2], 'setGroupTagInList: chỉ bộ đích đổi, bộ khác giữ tham chiếu');

// 3 -> 1.
const threeTo1 = setGroupTagInList(gList, 'g-b', 1);
assert(threeTo1[1].groupTag === 1, 'setGroupTagInList: 3 -> 1 ghi đúng 1');
assert(threeTo1[0] === gList[0] && threeTo1[2] === gList[2], 'setGroupTagInList: 3 -> 1 chỉ đổi bộ đích');

// Bộ lớn (container) cũng được ghi nhãn, không còn bị bỏ qua.
const groupMissTo2 = setGroupTagInList(gList, 'g-c', 2);
assert(groupMissTo2 !== gList, 'setGroupTagInList: bộ lớn thiếu -> 2 tạo danh sách mới');
assert(groupMissTo2[2].groupTag === 2, 'setGroupTagInList: bộ lớn ghi đúng nhãn 2');
assert(groupMissTo2[0] === gList[0] && groupMissTo2[1] === gList[1], 'setGroupTagInList: bộ lớn đổi, bộ khác giữ tham chiếu');
assert(setGroupTagInList(gList, 'g-c', 1) === gList, 'setGroupTagInList: bộ lớn thiếu chọn 1 => no-op (thiếu ≡ 1)');

// Bộ lớn đã có nhãn: đặt lại cùng nhãn => no-op; đặt khác => ghi đúng, bộ khác giữ tham chiếu.
const gListTagged = [gList[0], gList[1], makeSeries({ id: 'g-c', name: 'C', isGroup: true, groupTag: 3 })];
assert(setGroupTagInList(gListTagged, 'g-c', 3) === gListTagged, 'setGroupTagInList: bộ lớn đã nhãn 3 chọn 3 => no-op');
const group3To5 = setGroupTagInList(gListTagged, 'g-c', 5);
assert(group3To5[2].groupTag === 5 && group3To5[0] === gListTagged[0] && group3To5[1] === gListTagged[1], 'setGroupTagInList: bộ lớn 3 -> 5 ghi đúng, bộ khác giữ tham chiếu');

// id không tồn tại.
assert(setGroupTagInList(gList, 'khong-co', 2) === gList, 'setGroupTagInList: id không tồn tại => cùng tham chiếu');

// tag không hợp lệ.
const badTags: unknown[] = [0, 6, '3', 2.5, null, undefined];
for (const bad of badTags) {
  assert(setGroupTagInList(gList, 'g-a', bad) === gList, `setGroupTagInList: tag không hợp lệ (${String(bad)}) => cùng tham chiếu`);
}

// không bao giờ có groupTag: undefined.
assert(missTo3[0].groupTag === 3 && missTo3[0].groupTag !== undefined, 'setGroupTagInList: không có groupTag undefined');
assert(!Object.values(missTo3).some((s) => 'groupTag' in s && s.groupTag === undefined), 'setGroupTagInList: không bộ nào có khóa groupTag=undefined');

// ---- sameSeriesIgnoringGroupTag ----
assert(sameSeriesIgnoringGroupTag(makeSeries({ id: 's1', name: 'A' }), makeSeries({ id: 's1', name: 'A' })) === true, 'sameSeriesIgnoringGroupTag: giống hệt => true');
assert(sameSeriesIgnoringGroupTag(makeSeries({ id: 's1', name: 'A' }), makeSeries({ id: 's1', name: 'A', groupTag: 3 })) === true, 'sameSeriesIgnoringGroupTag: chỉ khác nhãn => true');
assert(sameSeriesIgnoringGroupTag(makeSeries({ id: 's1', name: 'A', groupTag: 1 }), makeSeries({ id: 's1', name: 'A', groupTag: 3 })) === true, 'sameSeriesIgnoringGroupTag: 1 vs 3 => true (bỏ qua nhãn)');
assert(sameSeriesIgnoringGroupTag(makeSeries({ id: 's1', name: 'A' }), makeSeries({ id: 's1', name: 'B' })) === false, 'sameSeriesIgnoringGroupTag: khác tên => false');

// ---- sameSeriesListIgnoringGroupTag ----
assert(sameSeriesListIgnoringGroupTag(gList, gList) === true, 'sameSeriesListIgnoringGroupTag: cùng tham chiếu => true');
const gList2 = [
  makeSeries({ id: 'g-a', name: 'A', groupTag: 5 }),
  makeSeries({ id: 'g-b', name: 'B', groupTag: 3 }),
  makeSeries({ id: 'g-c', name: 'C', isGroup: true }),
];
assert(sameSeriesListIgnoringGroupTag(gList, gList2) === true, 'sameSeriesListIgnoringGroupTag: chỉ khác nhãn => true');
const gList3 = [
  makeSeries({ id: 'g-a', name: 'A đổi' }),
  makeSeries({ id: 'g-b', name: 'B', groupTag: 3 }),
  makeSeries({ id: 'g-c', name: 'C', isGroup: true }),
];
assert(sameSeriesListIgnoringGroupTag(gList, gList3) === false, 'sameSeriesListIgnoringGroupTag: khác tên => false');
const gList4 = [makeSeries({ id: 'g-a', name: 'A' }), makeSeries({ id: 'g-b', name: 'B', groupTag: 3 })];
assert(sameSeriesListIgnoringGroupTag(gList, gList4) === false, 'sameSeriesListIgnoringGroupTag: khác độ dài => false');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
