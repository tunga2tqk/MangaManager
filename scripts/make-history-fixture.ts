// Sinh file JSON fixture chứa ~620 mục lịch sử hợp lệ để test tay việc nhập/cắt lịch sử.
// Chạy: npx tsx scripts/make-history-fixture.ts
// @ts-expect-error — dự án chưa cài @types/node; script chỉ chạy bằng tsx (Node).
import { writeFileSync } from 'node:fs';
// @ts-expect-error — dự án chưa cài @types/node; script chỉ chạy bằng tsx (Node).
import { resolve } from 'node:path';

const HISTORY_COUNT = 620;

const ACTIONS = [
  'Created series',
  'Updated chapters',
  'Moved into group',
  'Deleted series',
  'Added tag',
];

const base = Date.UTC(2026, 10, 21, 12, 0, 0);

const history = Array.from({ length: HISTORY_COUNT }, (_, i) => ({
  timestamp: new Date(base - i * 60_000).toISOString(),
  seriesId: `fixture-series-${(i % 5) + 1}`,
  seriesName: `Bộ truyện mẫu ${(i % 5) + 1}`,
  action: ACTIONS[i % ACTIONS.length],
  details: `Thao tác mẫu thứ ${i + 1}`,
}));

// parseImportJson yêu cầu ít nhất một bộ truyện hợp lệ (có name) mới nhập được.
const seriesList = [
  {
    id: 'fixture-series-1',
    name: 'Bộ truyện mẫu 1',
    totalChapters: 0,
    chapters: [],
    specialChapters: [],
    tags: [],
    parentId: null,
    isGroup: false,
  },
];

const payload = {
  exportedAt: new Date().toISOString(),
  seriesList,
  history,
  attributeGroups: [],
};

const outPath = resolve(process.cwd(), 'mangamanager-history-fixture.json');
writeFileSync(outPath, JSON.stringify(payload, null, 2), 'utf8');

console.log(`Đã tạo ${history.length} mục lịch sử tại:\n${outPath}`);
console.log('Nhập file này bằng mục "Nhập" (chọn "Ghi đè") để test lịch sử dài.');
