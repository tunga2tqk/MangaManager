// Thuần — không import React / React Native / Expo.
// Dựng payload JSON xuất file (chia sẻ / lưu máy).

import type { AttributeGroup, MangaSeries } from '@/types';

/**
 * Payload JSON xuất ra. Cố ý KHÔNG chứa lịch sử (changeHistory) và KHÔNG chứa
 * nháp (draftMode/draftGroups/draftItems): file xuất ra phải nhập lại được ở
 * mọi phiên bản app, kể cả bản cũ chưa có trường lịch sử, và không rò rỉ nháp
 * chưa chốt.
 */
export interface ExportJsonPayload {
  exportedAt: string;
  seriesList: MangaSeries[];
  attributeGroups: AttributeGroup[];
}

export function buildExportJsonPayload(
  seriesList: MangaSeries[],
  attributeGroups: AttributeGroup[],
  exportedAt: string = new Date().toISOString(),
): ExportJsonPayload {
  return { exportedAt, seriesList, attributeGroups };
}

export function buildExportJsonContent(
  seriesList: MangaSeries[],
  attributeGroups: AttributeGroup[],
  exportedAt?: string,
): string {
  return JSON.stringify(buildExportJsonPayload(seriesList, attributeGroups, exportedAt), null, 2);
}
