const pad2 = (n: number): string => (n < 10 ? `0${n}` : String(n));

/**
 * Tạo tên file sao lưu theo GIỜ ĐỊA PHƯƠNG.
 * Dạng: MangaManager_YYYY-MM-DD_HHmm.<đuôi>
 * Ví dụ: MangaManager_2026-11-12_1530.json
 */
export function makeBackupFileName(format: 'json' | 'csv', date: Date): string {
  const year = date.getFullYear();
  const month = pad2(date.getMonth() + 1);
  const day = pad2(date.getDate());
  const hour = pad2(date.getHours());
  const minute = pad2(date.getMinutes());
  return `MangaManager_${year}-${month}-${day}_${hour}${minute}.${format}`;
}
