import {
  countBoxesForBudget,
  initialBoxCount,
  nextBoxCount,
} from '../utils/progressiveOps';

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

// 1. Danh sách rỗng.
assert(countBoxesForBudget([], 0, 30) === 0, 'countBoxesForBudget: danh sách rỗng => 0');
assert(initialBoxCount([], 30) === 0, 'initialBoxCount: danh sách rỗng => 0');
assert(nextBoxCount([], 5, 30) === 0, 'nextBoxCount: danh sách rỗng => 0');

// 2. Một hộp lớn hơn budget: vẫn hiển thị ít nhất 1 hộp.
assert(initialBoxCount([50], 30) === 1, 'initialBoxCount: 1 hộp > budget => 1');

// 3. Vừa khít budget.
assert(initialBoxCount([10, 20], 30) === 2, 'initialBoxCount: 10+20 vừa khít budget 30 => 2');
assert(initialBoxCount([10, 20, 5], 30) === 2, 'initialBoxCount: dừng khi cộng dồn đủ 30 => 2');

// 4. current >= length => kết thúc ở length.
assert(nextBoxCount([10, 20, 5], 3, 30) === 3, 'nextBoxCount: current === length => length');
assert(nextBoxCount([10, 20, 5], 99, 30) === 3, 'nextBoxCount: current > length => length');

// 5. budget >= tổng số ô => hiển thị hết.
assert(initialBoxCount([1, 2, 3, 4, 5], 100) === 5, 'initialBoxCount: budget >= tổng ô => hết');

// 6. Tăng đơn điệu không giảm và luôn kết thúc ở length sau hữu hạn bước.
{
  const counts = [1, 2, 3, 0, 5];
  let cur = initialBoxCount(counts, 4);
  let steps = 0;
  let monotonic = true;
  while (cur < counts.length && steps < 100) {
    const next = nextBoxCount(counts, cur, 4);
    if (next < cur) monotonic = false;
    cur = next;
    steps += 1;
  }
  assert(monotonic && cur === counts.length, 'nextBoxCount: tăng đơn điệu không giảm và kết thúc ở length');
}

// 7. Hộp 0 ô tiến triển (trọng số 1).
assert(initialBoxCount([0, 0, 0], 1) === 1, 'initialBoxCount: hộp 0 ô tính trọng số 1 => 1');
assert(nextBoxCount([0, 0, 0], 1, 1) === 2, 'nextBoxCount: hộp 0 ô vẫn tăng từng hộp');

// 8. Đầu vào lạ: startIndex âm/NaN/vượt biên.
assert(countBoxesForBudget([5, 5, 5], -3, 10) === 2, 'countBoxesForBudget: startIndex âm => kẹp 0');
assert(countBoxesForBudget([5, 5, 5], NaN, 10) === 2, 'countBoxesForBudget: startIndex NaN => kẹp 0');
assert(countBoxesForBudget([5, 5, 5], 10, 10) === 3, 'countBoxesForBudget: startIndex vượt biên => length');

// 9. budget âm/NaN => vẫn thêm ít nhất 1 hộp.
assert(initialBoxCount([5, 5, 5], NaN) === 1, 'initialBoxCount: budget NaN => 1 hộp');
assert(initialBoxCount([5, 5, 5], -1) === 1, 'initialBoxCount: budget âm => 1 hộp');

// 10. Hộp 0 ô nằm giữa.
assert(countBoxesForBudget([3, 0, 2], 0, 4) === 2, 'countBoxesForBudget: 0 ô giữa tính trọng số 1');

// 11. startIndex đúng bằng length.
assert(countBoxesForBudget([5, 5], 2, 10) === 2, 'countBoxesForBudget: startIndex === length => length');

// 12. Không thay đổi list đầu vào.
{
  const input = [1, 2, 3];
  const before = JSON.stringify(input);
  initialBoxCount(input, 5);
  nextBoxCount(input, 1, 5);
  countBoxesForBudget(input, 0, 5);
  const after = JSON.stringify(input);
  assert(before === after, 'progressiveOps: không thay đổi list đầu vào');
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
