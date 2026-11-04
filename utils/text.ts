/** Chuẩn hóa chuỗi tìm kiếm: bỏ hoa/thường và bỏ dấu tiếng Việt (kể cả đ/Đ). */
export function normalizeSearch(text: string): string {
  return text
    .toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}
