import type { AttributeGroup, Chapter, MangaSeries, SpecialChapter } from '@/types';
import { normalizeSeriesList } from '@/utils/groupOps';
import { getGroupTag, parseGroupTag } from '@/utils/groupTagOps';
import type { ChangeHistoryEntry } from '@/hooks/useMangaData';

export interface SkippedImportItem {
  index: number;
  name: string;
  reason: string;
}

export interface ParsedImportResult {
  list: MangaSeries[];
  groups: AttributeGroup[];
  skipped: SkippedImportItem[];
  /** Id TỰ SINH khi nhập (mục không có id gốc trong file). Dùng để khớp theo tên thay vì id. */
  generatedIds: Set<string>;
}

export interface MergeImportedResult {
  list: MangaSeries[];
  added: number;
  updated: number;
  unchanged: number;
}

// Map any raw imported item (JSON object) to standard MangaSeries structure
// (dời nguyên văn từ settings.tsx, hành vi giữ y hệt)
function mapToMangaSeries(item: any, idx: number): MangaSeries {
  const name = item.name || item.title || item.seriesName || `Bộ truyện #${idx + 1}`;
  const totalChapters = parseInt(item.totalChapters, 10) || item.chapters?.length || 0;
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const baseId = item.id || `import-${Date.now()}-${Math.random().toString(36).substring(2, 6)}-${slug}`;

  let chapters: Chapter[] = [];
  if (Array.isArray(item.chapters) && item.chapters.length > 0) {
    chapters = item.chapters.map((c: any, cIdx: number) => ({
      number: parseInt(c.number, 10) || (cIdx + 1),
      status: c.status === 'owned' || c.status === 'Đã có' ? 'owned' : 'missing',
      tags: Array.isArray(c.tags) ? c.tags : undefined,
      count: c.count !== undefined ? parseInt(c.count, 10) : undefined
    }));
  } else {
    // Reconstruct chapters from ownedChapters or missingChapters
    let ownedSet = new Set<number>();
    if (typeof item.ownedChapters === 'string') {
      item.ownedChapters.split(',').forEach((numStr: string) => {
        const num = parseInt(numStr.trim(), 10);
        if (!isNaN(num)) ownedSet.add(num);
      });
    } else if (Array.isArray(item.ownedChapters)) {
      item.ownedChapters.forEach((num: any) => {
        const n = parseInt(num, 10);
        if (!isNaN(n)) ownedSet.add(n);
      });
    }

    let missingSet = new Set<number>();
    if (typeof item.missingChapters === 'string') {
      item.missingChapters.split(',').forEach((numStr: string) => {
        const num = parseInt(numStr.trim(), 10);
        if (!isNaN(num)) missingSet.add(num);
      });
    } else if (Array.isArray(item.missingChapters)) {
      item.missingChapters.forEach((num: any) => {
        const n = parseInt(num, 10);
        if (!isNaN(n)) missingSet.add(n);
      });
    }

    chapters = Array.from({ length: totalChapters }, (_, i) => {
      const num = i + 1;
      let status: 'owned' | 'missing' = 'missing';
      if (ownedSet.size > 0) {
        status = ownedSet.has(num) ? 'owned' : 'missing';
      } else if (missingSet.size > 0) {
        status = missingSet.has(num) ? 'missing' : 'owned';
      } else {
        status = 'owned';
      }
      return {
        number: num,
        status
      };
    });
  }

  const specialChapters: SpecialChapter[] = Array.isArray(item.specialChapters)
    ? item.specialChapters.map((sc: any, scIdx: number) => ({
        id: sc.id || `${baseId}-special-${scIdx + 1}`,
        name: sc.name || `Tập đặc biệt ${scIdx + 1}`,
        status: sc.status === 'owned' || sc.status === 'Đã có' ? 'owned' : 'missing',
        tags: Array.isArray(sc.tags) ? sc.tags : undefined,
        count: sc.count !== undefined ? parseInt(sc.count, 10) : undefined
      }))
    : [];

  const groupTag = parseGroupTag(item.groupTag);

  return {
    id: baseId,
    name,
    totalChapters,
    chapters,
    specialChapters: specialChapters.length > 0 ? specialChapters : undefined,
    tags: Array.isArray(item.tags) ? item.tags : [],
    coverImageUri: item.coverImageUri,
    galleryImageUris: Array.isArray(item.galleryImageUris) ? item.galleryImageUris : undefined,
    parentId: typeof item.parentId === 'string' ? item.parentId : null,
    isGroup: item.isGroup === true,
    // Nhãn nhóm chỉ được ghi khi hợp lệ; không hợp lệ ⇒ không có khóa (coi như thiếu).
    ...(groupTag !== undefined ? { groupTag } : {}),
  };
}

function describeSkippedItem(item: any, index: number): string {
  if (item && typeof item === 'object') {
    const name = item.name || item.title || item.seriesName;
    if (name) return String(name);
  }
  return `Mục #${index + 1}`;
}

/**
 * Parse nội dung JSON nhập vào thành danh sách bộ truyện + nhóm.
 * KHÔNG đọc/đòi/validate trường lịch sử: file thiếu trường lịch sử hay có trường
 * lịch sử hỏng đều nhập bình thường, và lịch sử trong file bị bỏ qua an toàn.
 * Hành vi giữ nguyên processJsonImport cũ; chỉ THÊM việc ghi lại mục bị bỏ kèm lý do
 * (không đổi mục nào bị bỏ hay giữ).
 */
export function parseImportJson(content: string): ParsedImportResult {
  let parsed: any;
  try {
    parsed = JSON.parse(content);
  } catch (e) {
    throw new Error('File JSON không hợp lệ (lỗi cú pháp JSON).');
  }

  let rawList: any[] = [];
  let importedGroups: AttributeGroup[] = [];

  if (Array.isArray(parsed)) {
    rawList = parsed;
  } else if (parsed && typeof parsed === 'object') {
    if (Array.isArray(parsed.seriesList)) {
      rawList = parsed.seriesList;
    } else if (parsed.name || parsed.title) {
      rawList = [parsed];
    } else {
      const firstArrayKey = Object.keys(parsed).find(key => Array.isArray(parsed[key]));
      if (firstArrayKey) {
        rawList = parsed[firstArrayKey];
      }
    }

    if (Array.isArray(parsed.attributeGroups)) {
      importedGroups = parsed.attributeGroups;
    }
  }

  const validItems: any[] = [];
  const skipped: SkippedImportItem[] = [];
  rawList.forEach((item, index) => {
    if (item && (item.name || item.title)) {
      validItems.push(item);
    } else {
      skipped.push({
        index,
        name: describeSkippedItem(item, index),
        reason: item ? 'thiếu trường name hoặc title' : 'mục rỗng (null/undefined/giá trị không hợp lệ)',
      });
    }
  });

  if (validItems.length === 0) {
    throw new Error('Dữ liệu JSON không chứa bộ truyện hợp lệ (thiếu trường name hoặc title).');
  }

  const list: MangaSeries[] = [];
  const generatedIds = new Set<string>();
  validItems.forEach((item, idx) => {
    const mapped = mapToMangaSeries(item, idx);
    // Ghi lại id TỰ SINH (mục không có id gốc) để bước trộn khớp theo tên thay vì id.
    if (!item.id) {
      generatedIds.add(mapped.id);
    }
    list.push(mapped);
  });

  return { list, groups: importedGroups, skipped, generatedIds };
}

/**
 * Trộn các bộ nhập vào lên danh sách hiện tại. Khóa khớp KHÔNG bao giờ làm mất bộ do trùng tên:
 * 1. Có bộ cùng id → thay bằng bản imported (giữ ảnh cũ nếu file thiếu); updated/unchanged theo nội dung.
 * 2. id TỰ SINH (trong generatedIds) và không khớp id → khớp theo tên không phân biệt hoa thường,
 *    chỉ với bộ CHƯA được khớp/thêm trong lần trộn này (mỗi bộ một lần); khớp được thì dùng id bộ đang có.
 * 3. Còn lại (id gốc không trùng, hoặc id tự sinh không khớp tên) → THÊM MỚI.
 *
 * Vị trí chèn bộ thêm mới làm HAI LƯỢT để bộ đã bị xóa "quay lại gần vị trí cũ" thay vì bị đẩy cuối:
 * - Lượt 1 giữ nguyên toàn bộ bước khớp ở trên; mỗi mục trong file ghi lại resolvedId (id của bộ khớp
 *   trong danh sách hiện tại, hoặc id của chính nó nếu là bộ cần thêm). Bộ cần thêm KHÔNG chèn ở lượt này.
 * - Lượt 2 chèn các bộ cần thêm THEO THỨ TỰ FILE: chèn ngay sau anh chị em đứng trước (cùng parentId,
 *   null/undefined coi như nhau) gần nhất đã có mặt; không có thì trước anh chị em đứng sau đã khớp ở lượt 1;
 *   không có anh chị em nào và cha là bộ lớn đang có thì ngay sau cha; còn lại chèn đầu danh sách (chỉ số 0).
 * Cuối cùng vẫn normalizeSeriesList. Nếu không truyền generatedIds thì coi mọi id là id gốc.
 */
export function mergeImportedSeries(
  current: MangaSeries[],
  imported: MangaSeries[],
  generatedIds?: Set<string>,
): MergeImportedResult {
  const merged = [...current];
  let added = 0;
  let updated = 0;
  let unchanged = 0;
  // Các bộ đã được khớp (theo id/tên) trong lượt 1 — mỗi bộ chỉ khớp MỘT lần.
  const usedIds = new Set<string>();

  const replaceWith = (
    importedSeries: MangaSeries,
    existing: MangaSeries,
    keepExistingId: boolean,
  ): MangaSeries => {
    const replacement: MangaSeries = {
      ...importedSeries,
      id: keepExistingId ? existing.id : importedSeries.id,
      coverImageUri: importedSeries.coverImageUri || existing.coverImageUri,
      galleryImageUris: importedSeries.galleryImageUris || existing.galleryImageUris,
    };
    // Quy tắc Trộn cho nhãn nhóm: file có nhãn hợp lệ → ghi đè; file thiếu → giữ nhãn hiện có.
    const importedTag = parseGroupTag(importedSeries.groupTag);
    if (importedTag !== undefined) {
      replacement.groupTag = importedTag;
    } else {
      const existingTag = parseGroupTag(existing.groupTag);
      if (existingTag !== undefined) {
        replacement.groupTag = existingTag;
      } else {
        delete replacement.groupTag;
      }
    }
    return replacement;
  };

  // resolvedIds[i] = id của bộ trong danh sách hiện tại tương ứng với imported[i]:
  // bộ khớp → id bộ đang có; bộ cần thêm → id của chính nó.
  const resolvedIds: string[] = new Array(imported.length);
  // Bộ cần thêm, theo đúng thứ tự file.
  const toAdd: { series: MangaSeries; fileIndex: number }[] = [];
  // resolvedId của các bộ đã khớp ở lượt 1 (đã có sẵn trong app) — làm mốc "đứng sau".
  const matchedIds = new Set<string>();

  // Lượt 1: khớp (giữ nguyên toàn bộ bước khớp hiện có).
  imported.forEach((importedSeries, fileIndex) => {
    // 1. Khớp theo id.
    const idIndex = merged.findIndex(s => s.id === importedSeries.id);
    if (idIndex !== -1) {
      const existing = merged[idIndex];
      const replacement = replaceWith(importedSeries, existing, false);
      merged[idIndex] = replacement;
      usedIds.add(existing.id);
      resolvedIds[fileIndex] = existing.id;
      matchedIds.add(existing.id);
      if (JSON.stringify(replacement) === JSON.stringify(existing)) {
        unchanged += 1;
      } else {
        updated += 1;
      }
      return;
    }

    const isGeneratedId = generatedIds ? generatedIds.has(importedSeries.id) : false;

    if (isGeneratedId) {
      // 2. id tự sinh: khớp theo tên không phân biệt hoa thường, chỉ với bộ chưa dùng.
      const nameIndex = merged.findIndex(
        s => !usedIds.has(s.id) && s.name.toLowerCase() === importedSeries.name.toLowerCase(),
      );
      if (nameIndex !== -1) {
        const existing = merged[nameIndex];
        // Dùng id của bộ đang có (không id tự sinh) để không làm hỏng quan hệ cha-con.
        const replacement = replaceWith(importedSeries, existing, true);
        merged[nameIndex] = replacement;
        usedIds.add(existing.id);
        resolvedIds[fileIndex] = existing.id;
        matchedIds.add(existing.id);
        if (JSON.stringify(replacement) === JSON.stringify(existing)) {
          unchanged += 1;
        } else {
          updated += 1;
        }
        return;
      }
    }

    // 3. Bộ cần thêm: chưa chèn, chỉ gom lại theo thứ tự file.
    resolvedIds[fileIndex] = importedSeries.id;
    toAdd.push({ series: importedSeries, fileIndex });
  });

  // Lượt 2: chèn các bộ cần thêm theo thứ tự file.
  if (toAdd.length > 0) {
    const parentKey = (s: MangaSeries): string | null => s.parentId ?? null;
    const presentIds = new Set(merged.map(s => s.id));

    for (const entry of toAdd) {
      const X = entry.series;
      const p = parentKey(X);

      // Bản đồ id → vị trí hiện tại (xây lại sau mỗi lần chèn).
      const idxOf = new Map<string, number>();
      merged.forEach((s, i) => idxOf.set(s.id, i));

      // 1. Bộ đứng TRƯỚC X gần nhất cùng parentId có resolvedId đã có mặt (kể cả vừa chèn).
      let target: number | null = null;
      for (let j = entry.fileIndex - 1; j >= 0; j--) {
        if (parentKey(imported[j]) !== p) continue;
        const rId = resolvedIds[j];
        if (presentIds.has(rId) && idxOf.has(rId)) {
          target = idxOf.get(rId)! + 1;
          break;
        }
      }

      // 2. Không có: bộ đứng SAU X gần nhất cùng parentId đã khớp ở lượt 1.
      if (target === null) {
        for (let j = entry.fileIndex + 1; j < imported.length; j++) {
          if (parentKey(imported[j]) !== p) continue;
          const rId = resolvedIds[j];
          if (matchedIds.has(rId) && idxOf.has(rId)) {
            target = idxOf.get(rId)!;
            break;
          }
        }
      }

      // 3. Không có anh chị em nào: chèn ngay sau bộ lớn cha (nếu cha có mặt).
      if (target === null && p !== null && idxOf.has(p)) {
        target = idxOf.get(p)! + 1;
      }

      // 4. Còn lại (bộ gốc không có anh chị em nào có mặt): chèn đầu danh sách.
      if (target === null) {
        target = 0;
      }

      merged.splice(target, 0, X);
      presentIds.add(X.id);
      added += 1;
    }
  }

  return { list: normalizeSeriesList(merged), added, updated, unchanged };
}

export interface BuildRestoreListResult {
  list: MangaSeries[];
  added: number;
  updated: number;
  unchanged: number;
  removed: number;
  imagesCarried: number;
}

// Chuỗi so sánh nội dung, BỎ QUA trường ảnh (ảnh được xử lý riêng ở bước giữ ảnh).
// Nhãn nhóm được chuẩn hóa: thiếu ≡ 1 (bỏ khóa khi bằng 1), còn 1 ≠ 2.
function contentSignature(s: MangaSeries): string {
  const rest: Record<string, unknown> = { ...s };
  delete rest.coverImageUri;
  delete rest.galleryImageUris;
  delete rest.groupTag;
  const tag = getGroupTag(s);
  return JSON.stringify(tag === 1 ? rest : { ...rest, groupTag: tag });
}

function hasGalleryImages(s: MangaSeries): boolean {
  return Array.isArray(s.galleryImageUris) && s.galleryImageUris.length > 0;
}

/**
 * Dựng danh sách kết quả cho thao tác KHÔI PHỤC (thay thế toàn bộ danh sách hiện tại bằng
 * danh sách sao lưu, theo ĐÚNG THỨ TỰ của bản sao lưu).
 *
 * - list chứa đúng các bộ của bản sao lưu, qua normalizeSeriesList.
 * - Với mỗi bộ sao lưu khớp bộ hiện có theo id (id TỰ SINH trong generatedIds thì khớp theo
 *   tên không phân biệt hoa thường, một-một, dùng id của bộ đang có — như mergeImportedSeries):
 *   GIỮ coverImageUri và galleryImageUris của bản đang có khi bản sao lưu thiếu.
 * - removed = số bộ hiện có KHÔNG nằm trong bản sao lưu (sẽ bị xóa).
 * - added = bộ chỉ có trong sao lưu; updated/unchanged đếm theo so sánh nội dung (bỏ qua ảnh).
 * - imagesCarried = số bộ được giữ lại ảnh từ bản đang có (ảnh bìa hoặc ảnh thư viện).
 */
export function buildRestoreList(
  current: MangaSeries[],
  restored: MangaSeries[],
  generatedIds?: Set<string>,
): BuildRestoreListResult {
  let added = 0;
  let updated = 0;
  let unchanged = 0;
  let imagesCarried = 0;
  const usedIds = new Set<string>();

  const list: MangaSeries[] = restored.map((r) => {
    // 1. Khớp theo id (mỗi bộ hiện có chỉ khớp MỘT lần).
    let existing = current.find((s) => !usedIds.has(s.id) && s.id === r.id);

    // 2. id TỰ SINH không khớp id → khớp theo tên không phân biệt hoa thường, một-một.
    if (!existing && generatedIds?.has(r.id)) {
      existing = current.find(
        (s) => !usedIds.has(s.id) && s.name.toLowerCase() === r.name.toLowerCase(),
      );
    }

    if (!existing) {
      added += 1;
      return r;
    }

    usedIds.add(existing.id);

    const keepCover = !r.coverImageUri && !!existing.coverImageUri;
    const keepGallery = !hasGalleryImages(r) && hasGalleryImages(existing);
    if (keepCover || keepGallery) imagesCarried += 1;

    const replacement: MangaSeries = {
      ...r,
      id: existing.id,
      coverImageUri: r.coverImageUri || existing.coverImageUri,
      galleryImageUris: hasGalleryImages(r) ? r.galleryImageUris : existing.galleryImageUris,
    };

    if (contentSignature(replacement) === contentSignature(existing)) {
      unchanged += 1;
    } else {
      updated += 1;
    }

    return replacement;
  });

  const removed = current.filter((s) => !usedIds.has(s.id)).length;

  return { list: normalizeSeriesList(list), added, updated, unchanged, removed, imagesCarried };
}

/**
 * Một phần tử lịch sử hợp lệ phải là object (không phải mảng) có trường bắt buộc
 * `timestamp` (string) và `action` (string). Không chứa snapshot dữ liệu.
 */
export function isValidHistoryEntry(value: unknown): boolean {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const entry = value as Record<string, unknown>;
  return typeof entry.timestamp === 'string' && typeof entry.action === 'string';
}

/**
 * Chọn lịch sử cho thao tác khôi phục:
 * - backupHistory không phải mảng => giữ localHistory.
 * - backupHistory là mảng rỗng => [] (bản sao lưu cố ý rỗng).
 * - mảng không rỗng => giữ các phần tử hợp lệ theo đúng thứ tự; nếu toàn hỏng => localHistory.
 * Không mutate đầu vào, không chứa snapshot dữ liệu.
 */
export function resolveRestoredHistory(
  backupHistory: unknown,
  localHistory: ChangeHistoryEntry[],
): ChangeHistoryEntry[] {
  if (!Array.isArray(backupHistory)) {
    return localHistory;
  }
  if (backupHistory.length === 0) {
    return [];
  }
  const valid = backupHistory.filter(isValidHistoryEntry) as ChangeHistoryEntry[];
  return valid.length > 0 ? valid : localHistory;
}
