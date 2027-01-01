import { setChapterCount, setSpecialChapterCount } from '../utils/chapterOps';
import type { MangaSeries } from '../types';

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

const base: MangaSeries = {
  id: 's1',
  name: 'S1',
  totalChapters: 3,
  chapters: [
    { number: 1, status: 'owned', count: 2, tags: ['a'] },
    { number: 2, status: 'missing', tags: ['b'] },
    { number: 3, status: 'owned', count: 1 },
  ],
  specialChapters: [
    { id: 'sp1', name: 'SP1', status: 'owned', count: 3, tags: ['x'] },
    { id: 'sp2', name: 'SP2', status: 'missing' },
  ],
  groupTag: 2,
};

// ---------- setChapterCount ----------

// 0 → N: owned + count
{
  const r = setChapterCount(base, 2, 5);
  assert(r !== null, 'setChapterCount: tập 2 tồn tại → không null');
  const ch = r?.chapters.find((c) => c.number === 2);
  assert(ch?.status === 'owned' && ch?.count === 5, 'setChapterCount: 0→N → owned, count = 5');
  assert(ch?.tags?.[0] === 'b', 'setChapterCount: giữ tags của tập đổi');
}

// N → 0: missing + count undefined
{
  const r = setChapterCount(base, 1, 0);
  const ch = r?.chapters.find((c) => c.number === 1);
  assert(ch?.status === 'missing' && ch?.count === undefined, 'setChapterCount: N→0 → missing, count undefined');
  assert(ch?.tags?.[0] === 'a', 'setChapterCount: giữ tags khi về 0');
}

// Tập khác giữ tham chiếu
{
  const r = setChapterCount(base, 1, 0);
  assert(r?.chapters[1] === base.chapters[1], 'setChapterCount: tập khác giữ tham chiếu');
  assert(r?.chapters[2] === base.chapters[2], 'setChapterCount: tập khác giữ tham chiếu (2)');
}

// Không đột biến
{
  setChapterCount(base, 1, 0);
  assert(base.chapters[0].status === 'owned' && base.chapters[0].count === 2, 'setChapterCount: không đột biến tập gốc');
  assert(base.chapters[1].status === 'missing', 'setChapterCount: không đột biến tập khác gốc');
}

// Không thấy tập → null
assert(setChapterCount(base, 99, 1) === null, 'setChapterCount: không thấy tập → null');

// ---------- setSpecialChapterCount ----------

// 0 → N: owned + count
{
  const r = setSpecialChapterCount(base, 'sp2', 7);
  assert(r !== null, 'setSpecialChapterCount: sp2 tồn tại → không null');
  const sp = r?.specialChapters?.find((c) => c.id === 'sp2');
  assert(sp?.status === 'owned' && sp?.count === 7, 'setSpecialChapterCount: 0→N → owned, count = 7');
  assert(sp?.name === 'SP2', 'setSpecialChapterCount: giữ name của tập đổi');
}

// N → 0: missing + count undefined
{
  const r = setSpecialChapterCount(base, 'sp1', 0);
  const sp = r?.specialChapters?.find((c) => c.id === 'sp1');
  assert(sp?.status === 'missing' && sp?.count === undefined, 'setSpecialChapterCount: N→0 → missing, count undefined');
  assert(sp?.tags?.[0] === 'x', 'setSpecialChapterCount: giữ tags khi về 0');
}

// Tập khác giữ tham chiếu (đặc biệt lẫn thường)
{
  const r = setSpecialChapterCount(base, 'sp1', 0);
  assert(r?.specialChapters?.[1] === base.specialChapters?.[1], 'setSpecialChapterCount: tập đặc biệt khác giữ tham chiếu');
  assert(r?.chapters === base.chapters, 'setSpecialChapterCount: danh sách tập thường giữ tham chiếu');
}

// Không đột biến
{
  setSpecialChapterCount(base, 'sp1', 0);
  assert(base.specialChapters?.[0]?.status === 'owned' && base.specialChapters?.[0]?.count === 3, 'setSpecialChapterCount: không đột biến tập gốc');
}

// Không thấy tập → null
assert(setSpecialChapterCount(base, 'sp-khong-co', 1) === null, 'setSpecialChapterCount: không thấy tập → null');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
