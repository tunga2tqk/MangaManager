import {
  filterByGroupMask,
  hasGroupFilter,
  maskToTags,
  matchesGroupMask,
  toggleGroupBit,
} from '../utils/groupFilterOps';
import { tagsMatch } from '../utils/tags';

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

// ---- toggleGroupBit: bật từng bit ----
assert(toggleGroupBit(0, 1) === 1, 'toggleGroupBit: bật bit 1 => 1');
assert(toggleGroupBit(0, 2) === 2, 'toggleGroupBit: bật bit 2 => 2');
assert(toggleGroupBit(0, 3) === 4, 'toggleGroupBit: bật bit 3 => 4');
assert(toggleGroupBit(0, 4) === 8, 'toggleGroupBit: bật bit 4 => 8');
assert(toggleGroupBit(0, 5) === 16, 'toggleGroupBit: bật bit 5 => 16');

// ---- toggleGroupBit: tắt từng bit ----
assert(toggleGroupBit(1, 1) === 0, 'toggleGroupBit: tắt bit 1 => 0');
assert(toggleGroupBit(2, 2) === 0, 'toggleGroupBit: tắt bit 2 => 0');
assert(toggleGroupBit(4, 3) === 0, 'toggleGroupBit: tắt bit 3 => 0');
assert(toggleGroupBit(8, 4) === 0, 'toggleGroupBit: tắt bit 4 => 0');
assert(toggleGroupBit(16, 5) === 0, 'toggleGroupBit: tắt bit 5 => 0');

// ---- toggleGroupBit: nhiều bit ----
assert(toggleGroupBit(1, 3) === 5, 'toggleGroupBit: mask 1 + bit 3 => 5');
assert(toggleGroupBit(5, 1) === 4, 'toggleGroupBit: mask 5 - bit 1 => 4');
assert(toggleGroupBit(5, 3) === 1, 'toggleGroupBit: mask 5 - bit 3 => 1');
assert(toggleGroupBit(31, 5) === 15, 'toggleGroupBit: mask 31 - bit 5 => 15');

// ---- toggleGroupBit: tag không hợp lệ => trả mask nguyên vẹn ----
assert(toggleGroupBit(5, 0) === 5, 'toggleGroupBit: tag 0 => mask nguyên vẹn');
assert(toggleGroupBit(5, 6) === 5, 'toggleGroupBit: tag 6 => mask nguyên vẹn');
assert(toggleGroupBit(5, -1) === 5, 'toggleGroupBit: tag -1 => mask nguyên vẹn');
assert(toggleGroupBit(5, 1.5) === 5, 'toggleGroupBit: tag 1.5 => mask nguyên vẹn');
assert(toggleGroupBit(5, NaN) === 5, 'toggleGroupBit: tag NaN => mask nguyên vẹn');

// ---- toggleGroupBit: mask rác coi như 0 rồi bật bit ----
assert(toggleGroupBit(-1, 1) === 1, 'toggleGroupBit: mask -1 + bit 1 => 1');
assert(toggleGroupBit(32, 1) === 1, 'toggleGroupBit: mask 32 + bit 1 => 1');
assert(toggleGroupBit(33, 2) === 2, 'toggleGroupBit: mask 33 + bit 2 => 2');
assert(toggleGroupBit(NaN, 1) === 1, 'toggleGroupBit: mask NaN + bit 1 => 1');
assert(toggleGroupBit(1.5, 1) === 1, 'toggleGroupBit: mask 1.5 + bit 1 => 1');

// ---- hasGroupFilter ----
assert(hasGroupFilter(0) === false, 'hasGroupFilter: 0 => false');
assert(hasGroupFilter(1) === true, 'hasGroupFilter: 1 => true');
assert(hasGroupFilter(31) === true, 'hasGroupFilter: 31 => true');
assert(hasGroupFilter(32) === false, 'hasGroupFilter: 32 => false');
assert(hasGroupFilter(-1) === false, 'hasGroupFilter: -1 => false');
assert(hasGroupFilter(NaN) === false, 'hasGroupFilter: NaN => false');
assert(hasGroupFilter(1.5) === false, 'hasGroupFilter: 1.5 => false');

// ---- maskToTags ----
assert(JSON.stringify(maskToTags(0)) === '[]', 'maskToTags: 0 => []');
assert(JSON.stringify(maskToTags(1)) === '[1]', 'maskToTags: 1 => [1]');
assert(JSON.stringify(maskToTags(2)) === '[2]', 'maskToTags: 2 => [2]');
assert(JSON.stringify(maskToTags(3)) === '[1,2]', 'maskToTags: 3 => [1,2]');
assert(JSON.stringify(maskToTags(4)) === '[3]', 'maskToTags: 4 => [3]');
assert(JSON.stringify(maskToTags(16)) === '[5]', 'maskToTags: 16 => [5]');
assert(JSON.stringify(maskToTags(31)) === '[1,2,3,4,5]', 'maskToTags: 31 => [1,2,3,4,5]');
assert(JSON.stringify(maskToTags(32)) === '[]', 'maskToTags: 32 => []');

// ---- matchesGroupMask ----
assert(matchesGroupMask({}, 0) === true, 'matchesGroupMask: mask 0 => true');
assert(matchesGroupMask({}, 1) === true, 'matchesGroupMask: bộ thiếu nhãn khớp mask 1 (thiếu ≡ 1)');
assert(matchesGroupMask({}, 2) === false, 'matchesGroupMask: bộ thiếu nhãn không khớp mask 2');
assert(matchesGroupMask({ groupTag: 3 }, 4) === true, 'matchesGroupMask: nhãn 3 khớp bit 3');
assert(matchesGroupMask({ groupTag: 3 }, 1) === false, 'matchesGroupMask: nhãn 3 không khớp bit 1');
assert(matchesGroupMask({ groupTag: 5 }, 16) === true, 'matchesGroupMask: nhãn 5 khớp bit 5');
assert(matchesGroupMask({ groupTag: 9 }, 1) === true, 'matchesGroupMask: nhãn rác => thiếu => khớp 1');
assert(matchesGroupMask({ groupTag: 2 }, 32) === true, 'matchesGroupMask: mask rác => 0 => true');

// ---- filterByGroupMask ----
const list = [
  { id: 'a', groupTag: 1 },
  { id: 'b', groupTag: 2 },
  { id: 'c' },
  { id: 'g', groupTag: 4, isGroup: true },
];

assert(filterByGroupMask(list, 0) === list, 'filterByGroupMask: mask 0 trả CHÍNH danh sách (cùng tham chiếu)');

const byMask1 = filterByGroupMask(list, 1);
assert(JSON.stringify(byMask1.map((x) => x.id)) === '["a","c"]', 'filterByGroupMask: mask 1 gồm nhãn 1 + thiếu');

const byMask2 = filterByGroupMask(list, 2);
assert(JSON.stringify(byMask2.map((x) => x.id)) === '["b"]', 'filterByGroupMask: mask 2 chỉ nhãn 2');

const byMask3 = filterByGroupMask(list, 3);
assert(JSON.stringify(byMask3.map((x) => x.id)) === '["a","b","c"]', 'filterByGroupMask: mask 3 = OR nhãn 1 và 2');

const byMask8 = filterByGroupMask(list, 8);
assert(JSON.stringify(byMask8.map((x) => x.id)) === '["g"]', 'filterByGroupMask: bộ lớn theo nhãn của chính nó (4)');

// giữ thứ tự + không mutate
const list2 = [
  { id: 'x', groupTag: 2 },
  { id: 'y', groupTag: 1 },
  { id: 'z', groupTag: 2 },
];
const byMask2Order = filterByGroupMask(list2, 2);
assert(JSON.stringify(byMask2Order.map((x) => x.id)) === '["x","z"]', 'filterByGroupMask: giữ thứ tự');
assert(JSON.stringify(list2.map((x) => x.id)) === '["x","y","z"]', 'filterByGroupMask: không mutate list gốc');

// không kế thừa cha-con: chỉ nhãn của chính bộ đó
const parent = { id: 'p', groupTag: 2, isGroup: true };
const child = { id: 'k', groupTag: 3, parentId: 'p' };
const mask2 = filterByGroupMask([parent, child], 2);
assert(JSON.stringify(mask2.map((x) => x.id)) === '["p"]', 'filterByGroupMask: cha nhãn 2 không kéo con nhãn 3');
const mask4 = filterByGroupMask([parent, child], 4);
assert(JSON.stringify(mask4.map((x) => x.id)) === '["k"]', 'filterByGroupMask: con nhãn 3 không kế thừa cha nhãn 2');

// ---- Pipeline panel (Bộ lọc): lọc nhóm bằng mask, bỏ bộ lớn, AND với tag ----
const panelSeries = [
  { id: 'a', groupTag: 1, isGroup: false, tags: [], chapters: [] },
  { id: 'b', groupTag: 2, isGroup: false, tags: ['vip'], chapters: [] },
  { id: 'c', groupTag: 3, isGroup: false, tags: [], chapters: [] },
  { id: 'd', isGroup: false, tags: [], chapters: [] },
  { id: 'g', groupTag: 2, isGroup: true, tags: [], chapters: [] },
];
const panelVisible = <T extends { groupTag?: unknown; isGroup?: unknown }>(
  list: readonly T[],
  mask: number,
): T[] => filterByGroupMask(list, mask).filter((s) => s.isGroup !== true);

assert(filterByGroupMask(panelSeries, 0) === panelSeries, 'pipeline: mask 0 giữ nguyên danh sách (cùng tham chiếu)');
assert(
  JSON.stringify(filterByGroupMask(panelSeries, 2).map((x) => x.id)) === '["b","g"]',
  'pipeline: mask 2 chỉ bộ nhãn 2',
);
assert(
  JSON.stringify(filterByGroupMask(panelSeries, 1).map((x) => x.id)) === '["a","d"]',
  'pipeline: mask 1 gồm bộ thiếu nhãn',
);
assert(
  JSON.stringify(filterByGroupMask(panelSeries, 3).map((x) => x.id)) === '["a","b","d","g"]',
  'pipeline: mask 3 = OR nhóm 1 và 2',
);
const groupThenTag = panelVisible(panelSeries, 2).filter((s) => tagsMatch(s.tags, ['vip'], 'all'));
assert(
  JSON.stringify(groupThenTag.map((x) => x.id)) === '["b"]',
  'pipeline: mask 2 AND tag vip => chỉ b',
);
assert(
  JSON.stringify(panelVisible(panelSeries, 2).map((x) => x.id)) === '["b"]',
  'pipeline: bộ lớn nhãn 2 bị loại khỏi hàng panel dù khớp nhóm',
);
const panelParent = { id: 'p', groupTag: 2, isGroup: true, tags: [], chapters: [] };
const panelChild = { id: 'k', groupTag: 3, isGroup: false, parentId: 'p', tags: [], chapters: [] };
assert(
  JSON.stringify(panelVisible([panelParent, panelChild], 2).map((x) => x.id)) === '[]',
  'pipeline: cha nhãn 2 không kéo con nhãn 3 khi mask 2 (panel bỏ cả hai)',
);
assert(
  filterByGroupMask(panelSeries, 32) === panelSeries &&
    filterByGroupMask(panelSeries, -1) === panelSeries &&
    filterByGroupMask(panelSeries, NaN) === panelSeries,
  'pipeline: mask rác (32/-1/NaN) như không lọc',
);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
