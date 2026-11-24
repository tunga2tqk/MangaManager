import * as FileSystem from 'expo-file-system/legacy';
import type { DocumentPickerAsset } from 'expo-document-picker';

const EMPTY_FILE_MESSAGE =
  'File rỗng hoặc không đọc được, hãy chọn file từ bộ nhớ trong của máy';

const READ_FAILED_MESSAGE =
  'Không thể đọc file đã chọn. Vui lòng chọn lại file từ bộ nhớ trong của máy.';

/**
 * Đọc nội dung văn bản của file được chọn từ DocumentPicker.
 * Thứ tự thử: (a) kiểm tra file rỗng, (b) FileSystem.readAsStringAsync,
 * (c) fetch(uri).text() khi bước (b) bị reject, (d) ném lỗi tiếng Việt thân thiện.
 */
export async function readPickedFileText(asset: DocumentPickerAsset): Promise<string> {
  // (a) Phát hiện sớm file rỗng / không đọc được.
  if (asset.size === 0) {
    throw new Error(EMPTY_FILE_MESSAGE);
  }

  // (b) Đọc bằng API hiện đang dùng.
  try {
    const text = await FileSystem.readAsStringAsync(asset.uri);
    return text;
  } catch (err) {
  }

  // (c) Fallback bằng fetch khi bước (b) bị reject (IOException/rejected).
  try {
    const response = await fetch(asset.uri);
    if (!response.ok) {
      throw new Error(`fetch trả về HTTP ${response.status}`);
    }
    const text = await response.text();
    return text;
  } catch (err) {
  }

  // (d) Hết cách, ném lỗi tiếng Việt thân thiện.
  throw new Error(READ_FAILED_MESSAGE);
}
