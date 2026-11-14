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
  if (__DEV__) {
    // TEMP-IMPORT-LOG
    console.log('[TEMP-IMPORT-LOG] asset.uri =', asset.uri);
    console.log('[TEMP-IMPORT-LOG] asset.size =', asset.size);
    console.log('[TEMP-IMPORT-LOG] asset.mimeType =', asset.mimeType);
    console.log('[TEMP-IMPORT-LOG] asset.name =', asset.name);
  }

  // (a) Phát hiện sớm file rỗng / không đọc được.
  if (asset.size === 0) {
    if (__DEV__) {
      // TEMP-IMPORT-LOG
      console.warn('[TEMP-IMPORT-LOG] Bước (a) thất bại: asset.size === 0');
    }
    throw new Error(EMPTY_FILE_MESSAGE);
  }
  if (__DEV__) {
    // TEMP-IMPORT-LOG
    console.log('[TEMP-IMPORT-LOG] Bước (a) vượt qua: asset.size !== 0');
  }

  // (b) Đọc bằng API hiện đang dùng.
  try {
    const text = await FileSystem.readAsStringAsync(asset.uri);
    if (__DEV__) {
      // TEMP-IMPORT-LOG
      console.log('[TEMP-IMPORT-LOG] Bước (b) thành công: FileSystem.readAsStringAsync');
    }
    return text;
  } catch (err) {
    if (__DEV__) {
      // TEMP-IMPORT-LOG
      console.warn('[TEMP-IMPORT-LOG] Bước (b) thất bại, chuyển sang (c):', err);
    }
  }

  // (c) Fallback bằng fetch khi bước (b) bị reject (IOException/rejected).
  try {
    const response = await fetch(asset.uri);
    if (!response.ok) {
      throw new Error(`fetch trả về HTTP ${response.status}`);
    }
    const text = await response.text();
    if (__DEV__) {
      // TEMP-IMPORT-LOG
      console.log('[TEMP-IMPORT-LOG] Bước (c) thành công: fetch(asset.uri).text()');
    }
    return text;
  } catch (err) {
    if (__DEV__) {
      // TEMP-IMPORT-LOG
      console.warn('[TEMP-IMPORT-LOG] Bước (c) thất bại:', err);
    }
  }

  // (d) Hết cách, ném lỗi tiếng Việt thân thiện.
  if (__DEV__) {
    // TEMP-IMPORT-LOG
    console.warn('[TEMP-IMPORT-LOG] Bước (d) đạt tới: không thể đọc file, ném lỗi thân thiện');
  }
  throw new Error(READ_FAILED_MESSAGE);
}
