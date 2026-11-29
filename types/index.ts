export type ChapterStatus = 'missing' | 'owned';

export interface AttributeGroup {
  id: string;
  name: string;
  tags: string[];
}

export interface Chapter {
  number: number;
  status: ChapterStatus;
  tags?: string[];
  count?: number; // số bản đã có (nếu > 1 là trùng)
}

export interface SpecialChapter {
  id: string;
  name: string;
  status: ChapterStatus;
  tags?: string[];
  count?: number; // số bản đã có (nếu > 1 là trùng)
}

export type GroupTag = 1 | 2 | 3 | 4 | 5;

export interface MangaSeries {
  id: string;
  name: string;
  totalChapters: number;
  tags?: string[]; // multiple tags per series
  chapters: Chapter[];
  specialChapters?: SpecialChapter[];
  coverImageUri?: string;
  galleryImageUris?: string[];
  parentId?: string | null; // id bộ lớn chứa bộ này; null/undefined = bộ độc lập
  isGroup?: boolean; // true = bộ lớn (container)
  groupTag?: GroupTag; // Nhóm mặc định 1–5; thiếu/không hợp lệ ⇒ 1
}
