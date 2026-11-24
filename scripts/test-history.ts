import { buildHistoryEntryKeys, HISTORY_MAX, trimHistory } from '../utils/historyOps';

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

interface Entry {
  id: number;
}

// Mảng mới nhất ở đầu: id giảm dần (id lớn = mới nhất).
const mk = (n: number): Entry[] => Array.from({ length: n }, (_, i) => ({ id: n - i }));

// ---- 1. Mảng rỗng ----
const empty: Entry[] = [];
assert(trimHistory(empty, HISTORY_MAX, true) === empty, 'rỗng: trả về chính mảng (cùng tham chiếu)');
assert(trimHistory(empty, HISTORY_MAX, true).length === 0, 'rỗng: độ dài 0');

// ---- 2. Dưới giới hạn ----
const under = mk(10);
assert(trimHistory(under, HISTORY_MAX, true) === under, 'dưới giới hạn: cùng tham chiếu');
assert(trimHistory(under, HISTORY_MAX, true).length === 10, 'dưới giới hạn: giữ nguyên độ dài');

// ---- 3. Đúng 500 ----
const exactly = mk(500);
assert(trimHistory(exactly, HISTORY_MAX, true) === exactly, 'đúng 500: cùng tham chiếu');
assert(trimHistory(exactly, HISTORY_MAX, true).length === 500, 'đúng 500: giữ nguyên độ dài');

// ---- 4. 501 ----
const t501 = mk(501);
const r501 = trimHistory(t501, HISTORY_MAX, true);
assert(r501.length === 500, '501: giữ 500 mục');
assert(r501[0].id === 501, '501: phần tử đầu là mới nhất (id 501)');
assert(r501[499].id === 2, '501: phần tử cuối là id 2');
assert(t501.length === 501, '501: không mutate đầu vào (độ dài giữ nguyên)');
assert(t501[500].id === 1, '501: mục cũ nhất (id 1) vẫn còn trong đầu vào');

// ---- 5. 1000 ----
const t1000 = mk(1000);
const r1000 = trimHistory(t1000, HISTORY_MAX, true);
assert(r1000.length === 500, '1000: giữ 500 mục');
assert(r1000[0].id === 1000, '1000: phần tử đầu là mới nhất (id 1000)');
assert(r1000[499].id === 501, '1000: phần tử cuối là id 501');
assert(t1000.length === 1000, '1000: không mutate đầu vào');

// ---- 6. Thứ tự được giữ ----
const ordered: Entry[] = [{ id: 3 }, { id: 2 }, { id: 1 }];
const rOrder = trimHistory(ordered, 2, true);
assert(rOrder.length === 2 && rOrder[0].id === 3 && rOrder[1].id === 2, 'thứ tự giữ nguyên sau khi cắt');

// ---- 7. newestFirst = false (mới nhất ở cuối) ----
const lastOrdered: Entry[] = [{ id: 1 }, { id: 2 }, { id: 3 }];
const rLast = trimHistory(lastOrdered, 2, false);
assert(rLast.length === 2 && rLast[0].id === 2 && rLast[1].id === 3, 'newestFirst=false: giữ 2 mục cuối (mới nhất)');

// ---- 8. Không mutate đầu vào ----
const noMut: Entry[] = [{ id: 5 }, { id: 4 }, { id: 3 }, { id: 2 }, { id: 1 }];
const rNoMut = trimHistory(noMut, 3, true);
assert(rNoMut.length === 3 && noMut.length === 5 && noMut[0].id === 5 && noMut[4].id === 1, 'không mutate đầu vào (nội dung giữ nguyên)');

// ---- 9. Vượt giới hạn trả mảng mới ----
const src5 = mk(5);
const rNew = trimHistory(src5, 3, true);
assert(rNew !== src5, 'vượt giới hạn: trả về mảng mới (khác tham chiếu)');

// ---- 10. max tùy chỉnh: 0, 1, 3 ----
assert(trimHistory(mk(5), 0, true).length === 0, 'max=0: trả về mảng rỗng');
const rMax1 = trimHistory(mk(5), 1, true);
assert(rMax1.length === 1 && rMax1[0].id === 5, 'max=1: giữ 1 mục mới nhất');
const rMax3 = trimHistory(mk(5), 3, true);
assert(rMax3.length === 3 && rMax3[0].id === 5 && rMax3[2].id === 3, 'max=3: giữ 3 mục mới nhất');

// ---- 11. Đầu vào null/undefined/không phải mảng ----
assert(trimHistory(null as unknown as Entry[], HISTORY_MAX, true).length === 0, 'null: trả về []');
assert(trimHistory(undefined as unknown as Entry[], HISTORY_MAX, true).length === 0, 'undefined: trả về []');
assert(trimHistory('abc' as unknown as Entry[], HISTORY_MAX, true).length === 0, 'chuỗi: trả về []');
assert(trimHistory(42 as unknown as Entry[], HISTORY_MAX, true).length === 0, 'số: trả về []');
assert(trimHistory({} as unknown as Entry[], HISTORY_MAX, true).length === 0, 'object: trả về []');

// ---- 12. Nhiều mục trùng id ----
const dup: Entry[] = [{ id: 1 }, { id: 1 }, { id: 2 }, { id: 2 }, { id: 3 }];
const rDup = trimHistory(dup, 3, true);
assert(rDup.length === 3, 'mục trùng id: cắt đúng số lượng');
assert(rDup[0].id === 1 && rDup[1].id === 1 && rDup[2].id === 2, 'mục trùng id: giữ thứ tự 3 mục đầu');
assert(dup.length === 5, 'mục trùng id: không mutate');

// ---- buildHistoryEntryKeys: key duy nhất + ổn định cho mục lịch sử (timestamp có thể trùng) ----
interface HistEntry {
  timestamp: string;
  action: string;
}
const TS = '2026-11-12T00:00:00.000Z';

const tsDup: HistEntry[] = [
  { timestamp: TS, action: 'a' },
  { timestamp: TS, action: 'b' },
  { timestamp: TS, action: 'c' },
];
const keysDup = buildHistoryEntryKeys(tsDup);
assert(new Set(keysDup).size === 3, 'buildHistoryEntryKeys: 3 mục cùng timestamp → 3 key khác nhau');
assert(
  keysDup[0] === `${TS}#3` && keysDup[1] === `${TS}#2` && keysDup[2] === `${TS}#1`,
  'buildHistoryEntryKeys: cùng timestamp đếm từ đầu cũ (#1 ở cuối mảng)',
);

const prepended: HistEntry[] = [{ timestamp: TS, action: 'mới' }, ...tsDup];
const keysPrepended = buildHistoryEntryKeys(prepended);
assert(
  keysPrepended[1] === keysDup[0] && keysPrepended[2] === keysDup[1] && keysPrepended[3] === keysDup[2],
  'buildHistoryEntryKeys: chèn mục mới lên đầu → key các mục cũ không đổi',
);
assert(keysPrepended[0] === `${TS}#4`, 'buildHistoryEntryKeys: mục mới chèn đầu nhận key #4');

assert(buildHistoryEntryKeys([]).length === 0, 'buildHistoryEntryKeys: mảng rỗng → []');

const distinct: HistEntry[] = [
  { timestamp: 'T1', action: 'a' },
  { timestamp: 'T2', action: 'b' },
];
const keysDistinct = buildHistoryEntryKeys(distinct);
assert(keysDistinct[0] === 'T1#1' && keysDistinct[1] === 'T2#1', 'buildHistoryEntryKeys: timestamp khác nhau → key `timestamp#1`');

const fullForFilter: HistEntry[] = [
  { timestamp: 'T3', action: 'a' },
  { timestamp: 'T3', action: 'b' },
  { timestamp: 'T4', action: 'c' },
];
const fullKeys = buildHistoryEntryKeys(fullForFilter);
const recomputedOnFiltered = buildHistoryEntryKeys([fullForFilter[0], fullForFilter[2]]);
assert(fullKeys[0] === 'T3#2' && fullKeys[2] === 'T4#1', 'buildHistoryEntryKeys: key tính trên toàn mảng giữ nguyên giá trị');
assert(
  fullKeys[0] !== recomputedOnFiltered[0],
  'buildHistoryEntryKeys: nếu tính lại trên mảng đã lọc thì key bị đổi (phải dùng key toàn mảng)',
);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
