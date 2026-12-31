import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { GoogleSignInButton } from '@/components/GoogleSignInButton';
import { ChapterCell } from '@/components/MangaDetailModal';
import { useAuth } from '@/contexts/AuthContext';
import { useAppData } from '@/contexts/AppDataContext';
import { INITIAL_SERIES } from '@/constants/seedData';
import { normalizeSeriesList } from '@/utils/groupOps';
import { readPickedFileText } from '@/utils/readPickedFileText';
import { mergeImportedSeries, parseImportJson, type SkippedImportItem } from '@/utils/importOps';
import type { AttributeGroup, MangaSeries, Chapter, SpecialChapter } from '@/types';
import { classifySheetsResponse, interpretPingResponse } from '@/utils/sheetsResponse';
import { isSheetEndpointConfigured } from '@/utils/sheetsEndpoint';
import { GRID_GAP, GRID_PADDING, SCREEN_WIDTH } from '@/constants/layout';
import {
  getChapterBaseColumns,
  getChapterCellWidth,
  getChapterColumns,
  getChapterFontSize,
  getSeriesColumns,
} from '@/utils/sizeOps';

// Helper to parse a CSV line, handling quotes and commas properly
function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current.trim());
  return result;
}

// (mapToMangaSeries đã dời sang utils/importOps.ts — hành vi giữ nguyên)

export default function SettingsScreen() {
  const {
    user,
    isLoggedIn,
    loading: authLoading,
    webClientId,
    androidClientId,
    syncStatus,
    signInWithGoogle,
    signOut,
    updateClientIds,
    syncUserToGoogleSheets,
  } = useAuth();

  const {
    setSeriesList,
    addHistory,
    record,
    getSeriesList,
    clear,
    attributeGroups,
    setAttributeGroups,
    seriesSize,
    chapterSize,
    handleSeriesSizeChange,
    handleChapterSizeChange,
    backupEndpoint,
    setBackupEndpoint,
    lastBackupDate,
    backupStatus,
    restoreStatus,
    restoreLoading,
    saveBackupSettings,
    backupToGoogleSheets,
    restoreFromGoogleSheets,
    shareExportFile,
    saveExportFileToDevice,
    changeExportDirectory,
    hasSavedExportDir,
    resetToSeed,
    draftMode,
    draftPaused,
  } = useAppData();

  const router = useRouter();

  const [inputWebClientId, setInputWebClientId] = useState(webClientId);
  const [inputAndroidClientId, setInputAndroidClientId] = useState(androidClientId);
  const [newGroupName, setNewGroupName] = useState('');
  const [newTagInputs, setNewTagInputs] = useState<{ [groupId: string]: string }>({});

  const checkSheetsConnection = async () => {
    const endpoint = backupEndpoint.trim();
    if (!endpoint) {
      Alert.alert('Thiếu URL', 'Vui lòng nhập URL Google Apps Script trước khi kiểm tra kết nối.');
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    try {
      const sep = endpoint.includes('?') ? '&' : '?';
      const response = await fetch(`${endpoint}${sep}action=ping`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
      });
      const text = await response.text();
      const result = interpretPingResponse(classifySheetsResponse(response.status, text));
      if (result.ok) {
        let message = 'Kết nối Google Sheets thành công.';
        if (result.lastBackupAt) {
          message += `\nBản sao lưu gần nhất: ${result.lastBackupAt}`;
          if (typeof result.lastBackupSeries === 'number') {
            message += ` (${result.lastBackupSeries} bộ)`;
          }
        }
        Alert.alert('Kiểm tra kết nối', message);
      } else {
        Alert.alert('Kiểm tra kết nối', result.message);
      }
    } catch (error) {
      const message = controller.signal.aborted
        ? 'Hết thời gian chờ Google Sheets'
        : error instanceof Error
          ? error.message
          : 'Không thể kết nối Google Sheets.';
      Alert.alert('Kiểm tra kết nối', message);
    } finally {
      clearTimeout(timer);
    }
  };


  const promptImportAction = (
    importedList: MangaSeries[],
    importedGroups: AttributeGroup[],
    formatName: string,
    skipped: SkippedImportItem[] = [],
    generatedIds?: Set<string>,
  ) => {
    if (draftMode || draftPaused) {
      Alert.alert('Đang có nháp', 'Hãy nhấn giữ tab Nháp để Áp dụng hoặc Xóa nháp trước.');
      return;
    }
    Alert.alert(
      'Chọn phương thức nhập',
      `Phát hiện ${importedList.length} bộ truyện từ file ${formatName}. Bạn muốn nhập dữ liệu này như thế nào?`,
      [
        {
          text: 'Trộn dữ liệu (Khuyên dùng)',
          onPress: () => {
            const base = getSeriesList();
            const mergedResult = mergeImportedSeries(base, importedList, generatedIds);
            const saved = record('Trộn dữ liệu', mergedResult.list, {
              history: true,
              historyAction: 'Imported from file',
              detail: `Trộn ${importedList.length} bộ truyện từ file ${formatName}`,
            });

            if (!saved) {
              Alert.alert(
                'Không có gì mới',
                'Không có gì mới để trộn: tất cả bộ trong file đã có sẵn và giống hệt.',
              );
              return;
            }

            let message = `Đã nhập thành công: thêm mới ${mergedResult.added} bộ, cập nhật ${mergedResult.updated} bộ, không đổi ${mergedResult.unchanged} bộ.`;
            if (skipped.length > 0) {
              const shown = skipped
                .slice(0, 5)
                .map((s) => `• ${s.name} — ${s.reason}`)
                .join('\n');
              message += `\nBỏ qua ${skipped.length} bộ không hợp lệ:\n${shown}${skipped.length > 5 ? '\n…' : ''}`;
            }
            Alert.alert('Thành công', message);
          }
        },
        {
          text: 'Ghi đè (Xóa dữ liệu cũ)',
          style: 'destructive',
          onPress: () => {
            Alert.alert(
              'Xác nhận ghi đè',
              'Toàn bộ danh sách bộ truyện và nhóm đặc điểm hiện tại sẽ bị xóa sạch và thay thế (lịch sử trên máy được giữ nguyên). Bạn có chắc muốn tiếp tục?',
              [
                { text: 'Hủy', style: 'cancel' },
                {
                  text: 'Xác nhận xóa & ghi đè',
                  style: 'destructive',
                  onPress: () => {
                    setSeriesList(normalizeSeriesList(importedList));
                    clear();
                    if (importedGroups && importedGroups.length > 0) {
                      setAttributeGroups(importedGroups);
                    }
                    // KHÔNG thay thế hay xóa lịch sử trên máy bằng nội dung file.
                    // Chỉ ghi một mục lịch sử cho chính thao tác nhập (giữ nguyên hành vi cũ).
                    addHistory('Restored from file', `Ghi đè khôi phục ${importedList.length} bộ truyện từ file ${formatName}`);
                    const skippedNote = skipped.length > 0
                      ? ` (bỏ qua ${skipped.length} mục không hợp lệ)`
                      : '';
                    Alert.alert('Thành công', `Đã nhập thành công ${importedList.length} bộ truyện từ file${skippedNote}!`);
                  }
                }
              ]
            );
          }
        },
        { text: 'Hủy', style: 'cancel' }
      ]
    );
  };

  const processJsonImport = async (content: string) => {
    const parsedResult = parseImportJson(content);
    promptImportAction(parsedResult.list, parsedResult.groups, 'JSON', parsedResult.skipped, parsedResult.generatedIds);
  };

  const processCsvImport = async (content: string) => {
    const lines = content.split(/\r?\n/);
    if (lines.length <= 1) {
      throw new Error('File CSV trống hoặc không đúng định dạng.');
    }

    const headers = parseCsvLine(lines[0]);
    let seriesIdx = 0;
    let typeIdx = 1;
    let chapterIdx = 2;
    let statusIdx = 3;
    let tagsIdx = 4;

    if (headers.length >= 5) {
      const normHeaders = headers.map(h => h.trim().toLowerCase());
      const sIdx = normHeaders.indexOf('bộ truyện');
      const tIdx = normHeaders.indexOf('loại');
      const cIdx = normHeaders.indexOf('tập');
      const stIdx = normHeaders.indexOf('trạng thái');
      const tgIdx = normHeaders.indexOf('tags');

      if (sIdx !== -1) seriesIdx = sIdx;
      if (tIdx !== -1) typeIdx = tIdx;
      if (cIdx !== -1) chapterIdx = cIdx;
      if (stIdx !== -1) statusIdx = stIdx;
      if (tgIdx !== -1) tagsIdx = tgIdx;
    }

    const seriesMap = new Map<string, {
      name: string;
      chapters: Array<{ number: number; status: 'owned' | 'missing'; tags: string[] }>;
      specials: Array<{ name: string; status: 'owned' | 'missing'; tags: string[] }>;
    }>();

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      const columns = parseCsvLine(line);
      if (columns.length < 3) continue;

      const seriesName = columns[seriesIdx];
      if (!seriesName) continue;

      if (!seriesMap.has(seriesName)) {
        seriesMap.set(seriesName, {
          name: seriesName,
          chapters: [],
          specials: []
        });
      }

      const seriesData = seriesMap.get(seriesName)!;
      const cType = columns[typeIdx] || 'Tập thường';
      const cVal = columns[chapterIdx] || '';
      const cStatusText = columns[statusIdx] || '';
      const cTagsText = columns[tagsIdx] || '';

      const status: 'owned' | 'missing' = (cStatusText.toLowerCase() === 'đã có' || cStatusText.toLowerCase() === 'owned') ? 'owned' : 'missing';
      const tags = cTagsText ? cTagsText.split(',').map(t => t.trim()).filter(Boolean) : [];

      if (cType.includes('đặc biệt') || cType.includes('special')) {
        seriesData.specials.push({
          name: cVal,
          status,
          tags
        });
      } else {
        const chapterNum = parseInt(cVal, 10);
        if (!isNaN(chapterNum) && chapterNum > 0) {
          seriesData.chapters.push({
            number: chapterNum,
            status,
            tags
          });
        }
      }
    }

    if (seriesMap.size === 0) {
      throw new Error('Không tìm thấy dữ liệu bộ truyện hợp lệ từ file CSV.');
    }

    const mappedSeriesList: MangaSeries[] = [];
    seriesMap.forEach((data, seriesName) => {
      const slug = seriesName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const baseId = `import-${Date.now()}-${Math.random().toString(36).substring(2, 6)}-${slug}`;
      
      const maxChapter = data.chapters.reduce((max, c) => Math.max(max, c.number), 0);
      
      const chapters: Chapter[] = Array.from({ length: maxChapter }, (_, index) => {
        const number = index + 1;
        const found = data.chapters.find(c => c.number === number);
        if (found) {
          return {
            number,
            status: found.status,
            tags: found.tags.length > 0 ? found.tags : undefined
          };
        } else {
          return {
            number,
            status: 'missing'
          };
        }
      });

      const specialChapters: SpecialChapter[] = data.specials.map((s, idx) => ({
        id: `${baseId}-special-${idx + 1}`,
        name: s.name,
        status: s.status,
        tags: s.tags.length > 0 ? s.tags : undefined
      }));

      mappedSeriesList.push({
        id: baseId,
        name: seriesName,
        totalChapters: maxChapter,
        chapters,
        specialChapters: specialChapters.length > 0 ? specialChapters : undefined,
        tags: []
      });
    });

    promptImportAction(mappedSeriesList, [], 'CSV', [], new Set(mappedSeriesList.map((s) => s.id)));
  };

  const handleImportFile = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/json', 'text/csv', 'text/comma-separated-values', '*/*'],
        copyToCacheDirectory: true,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) {
        return;
      }

      const file = result.assets[0];
      const fileName = file.name.toLowerCase();

      const fileContent = await readPickedFileText(file);

      if (fileName.endsWith('.json')) {
        await processJsonImport(fileContent);
      } else if (fileName.endsWith('.csv')) {
        await processCsvImport(fileContent);
      } else {
        try {
          await processJsonImport(fileContent);
        } catch (jsonErr) {
          try {
            await processCsvImport(fileContent);
          } catch (csvErr) {
            Alert.alert(
              'Định dạng không hỗ trợ',
              'Vui lòng chọn file có đuôi mở rộng là .json hoặc .csv.'
            );
          }
        }
      }
    } catch (error) {
      console.error('Lỗi khi nhập file:', error);
      Alert.alert(
        'Lỗi đọc file',
        error instanceof Error ? error.message : 'Không thể đọc file đã chọn.'
      );
    }
  };



  useEffect(() => {
    setInputWebClientId(webClientId);
    setInputAndroidClientId(androidClientId);
  }, [webClientId, androidClientId]);

  const seriesPreviewScale = seriesSize / 5;
  const seriesPreviewBoxSize = Math.max(24, Math.min(48, 72 * seriesPreviewScale * 0.5));

  // Preview Cỡ tập theo trường hợp xấu nhất (nhãn 4 chữ số).
  const chapterPreviewLabelLen = 4;
  const chapterPreviewAvailable = SCREEN_WIDTH - GRID_PADDING * 2;
  const chapterPreviewColumns = getChapterColumns(
    chapterSize,
    chapterPreviewAvailable,
    GRID_GAP,
    chapterPreviewLabelLen,
  );
  const chapterPreviewCellWidth = getChapterCellWidth(
    chapterPreviewAvailable,
    chapterPreviewColumns,
    GRID_GAP,
  );
  const chapterPreviewFontSize = getChapterFontSize(
    chapterSize,
    chapterPreviewCellWidth,
    chapterPreviewLabelLen,
  );

  const handleAddAttributeGroup = () => {
    const trimmed = newGroupName.trim();
    if (!trimmed) {
      Alert.alert('Thiếu thông tin', 'Vui lòng nhập tên nhóm đặc điểm.');
      return;
    }
    if (attributeGroups.some((g) => g.name.toLowerCase() === trimmed.toLowerCase())) {
      Alert.alert('Đã tồn tại', `Nhóm đặc điểm "${trimmed}" đã tồn tại.`);
      return;
    }
    const newGroup: AttributeGroup = {
      id: `group-${Date.now()}`,
      name: trimmed,
      tags: [],
    };
    setAttributeGroups((prev) => [...prev, newGroup]);
    setNewGroupName('');
  };

  const handleDeleteAttributeGroup = (groupId: string) => {
    const group = attributeGroups.find((g) => g.id === groupId);
    if (!group) return;
    Alert.alert('Xóa nhóm đặc điểm', `Bạn có chắc muốn xóa nhóm "${group.name}"?`, [
      { text: 'Hủy', style: 'cancel' },
      {
        text: 'Xóa',
        style: 'destructive',
        onPress: () => {
          setAttributeGroups((prev) => prev.filter((g) => g.id !== groupId));
        },
      },
    ]);
  };

  const handleAddTagToGroup = (groupId: string) => {
    const input = (newTagInputs[groupId] || '').trim();
    if (!input) return;
    setAttributeGroups((prev) =>
      prev.map((g) => {
        if (g.id !== groupId) return g;
        if (g.tags.some((t) => t.toLowerCase() === input.toLowerCase())) return g;
        return { ...g, tags: [...g.tags, input] };
      }),
    );
    setNewTagInputs((prev) => ({ ...prev, [groupId]: '' }));
  };

  const handleRemoveTagFromGroup = (groupId: string, tagToRemove: string) => {
    setAttributeGroups((prev) =>
      prev.map((g) => {
        if (g.id !== groupId) return g;
        return { ...g, tags: g.tags.filter((t) => t.toLowerCase() !== tagToRemove.toLowerCase()) };
      }),
    );
  };

  const handleResetToSeed = () => {
    if (draftMode || draftPaused) {
      Alert.alert('Đang có nháp', 'Hãy nhấn giữ tab Nháp để Áp dụng hoặc Xóa nháp trước.');
      return;
    }
    Alert.alert(
      'Khôi phục dữ liệu mẫu',
      `Thao tác này sẽ thay thế dữ liệu hiện tại bằng ${INITIAL_SERIES.length + 1} bộ truyện mẫu (gồm Hexman 9x). Tiếp tục?`,
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Khôi phục',
          onPress: () => resetToSeed(),
        },
      ],
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Cài đặt hệ thống</Text>
      </View>

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}>
        <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled">
            <View style={styles.section}>
              <Pressable style={styles.navRow} onPress={() => router.push('/stats')}>
                <Ionicons name="stats-chart-outline" size={22} color="#4338ca" />
                <Text style={styles.navRowText}>Thống kê</Text>
                <Ionicons name="chevron-forward" size={20} color="#94a3b8" />
              </Pressable>
            </View>

            <View style={styles.section}>
              <Text style={styles.label}>Tài khoản Google & Đồng bộ</Text>
              {isLoggedIn && user ? (
                <View style={styles.card}>
                  <View style={styles.accountHeader}>
                    {user.photoURL ? (
                      <Image source={{ uri: user.photoURL }} style={styles.avatar} />
                    ) : (
                      <View style={styles.avatarPlaceholder}>
                        <Ionicons name="person" size={24} color="#4338ca" />
                      </View>
                    )}
                    <View style={styles.accountInfo}>
                      <Text style={styles.accountName}>
                        {user.displayName || 'Người dùng Google'}
                      </Text>
                      <Text style={styles.accountEmail}>{user.email}</Text>
                      <View style={styles.activeStatusRow}>
                        <View style={styles.statusDotActive} />
                        <Text style={styles.activeStatusText}>Đã đăng nhập qua Google</Text>
                      </View>
                    </View>
                  </View>

                  {syncStatus && <Text style={styles.statusText}>{syncStatus}</Text>}

                  <View style={styles.row}>
                    <Pressable
                      style={styles.primaryBtn}
                      onPress={() => {
                        if (!isSheetEndpointConfigured(backupEndpoint)) {
                          Alert.alert('Thiếu URL', 'Vui lòng nhập URL Google Apps Script.');
                          return;
                        }
                        syncUserToGoogleSheets(user, backupEndpoint);
                      }}>
                      <Ionicons name="sync-outline" size={16} color="#fff" />
                      <Text style={styles.primaryBtnText}>Đồng bộ Sheet</Text>
                    </Pressable>
                    <Pressable style={styles.signOutBtn} onPress={signOut}>
                      <Ionicons name="log-out-outline" size={16} color="#dc2626" />
                      <Text style={styles.signOutBtnText}>Đăng xuất</Text>
                    </Pressable>
                  </View>
                </View>
              ) : (
                <View style={styles.card}>
                  <Text style={styles.hint}>
                    Đăng nhập bằng tài khoản Google (Gmail) để lưu thông tin phiên làm việc và đồng bộ tự động với Google Sheets.
                  </Text>
                  <GoogleSignInButton
                    onPress={signInWithGoogle}
                    loading={authLoading}
                    style={{ marginTop: 10 }}
                  />
                </View>
              )}

              <Text style={[styles.label, { fontSize: 13, marginTop: 16 }]}>
                Cấu hình Google Client ID (Tùy chọn)
              </Text>
              <Text style={styles.hint}>
                Nhập OAuth Web/Android Client ID nếu kết nối với Google Cloud Console riêng.
              </Text>
              <TextInput
                style={styles.input}
                placeholder="Web Client ID (vd: xxx.apps.googleusercontent.com)"
                placeholderTextColor="#94a3b8"
                value={inputWebClientId}
                onChangeText={setInputWebClientId}
                autoCapitalize="none"
                autoCorrect={false}
              />
              <TextInput
                style={styles.input}
                placeholder="Android Client ID (vd: yyy.apps.googleusercontent.com)"
                placeholderTextColor="#94a3b8"
                value={inputAndroidClientId}
                onChangeText={setInputAndroidClientId}
                autoCapitalize="none"
                autoCorrect={false}
              />
              <Pressable
                style={styles.outlineBtn}
                onPress={async () => {
                  await updateClientIds(inputWebClientId, inputAndroidClientId);
                  Alert.alert('Thành công', 'Đã lưu cấu hình Google Client ID.');
                }}>
                <Ionicons name="save-outline" size={16} color="#4338ca" />
                <Text style={styles.outlineBtnText}>Lưu Client ID</Text>
              </Pressable>
            </View>

            <View style={styles.section}>
              <Text style={styles.label}>Cỡ bộ truyện</Text>
              <Text style={styles.hint}>
                Mức {seriesSize}/10 · {getSeriesColumns(seriesSize)} bộ mỗi hàng
              </Text>

              <View style={styles.sizeRow}>
                {Array.from({ length: 10 }, (_, i) => i + 1).map((value) => (
                  <Pressable
                    key={value}
                    style={[
                      styles.sizeOption,
                      seriesSize === value && styles.sizeOptionActive,
                    ]}
                    onPress={() => handleSeriesSizeChange(value)}>
                    <Text
                      style={[
                        styles.sizeOptionText,
                        seriesSize === value && styles.sizeOptionTextActive,
                      ]}>
                      {value}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <View style={styles.previewRow}>
                <View style={styles.previewItem}>
                  <View
                    style={[styles.previewBox, { width: seriesPreviewBoxSize, height: seriesPreviewBoxSize }]}>
                    <Ionicons
                      name="library"
                      size={Math.max(14, Math.round(20 * seriesPreviewScale))}
                      color="#6366f1"
                    />
                  </View>
                  <Text style={styles.previewLabel}>Bộ truyện</Text>
                </View>
              </View>
            </View>

            <View style={styles.section}>
              <Text style={styles.label}>Cỡ tập</Text>
              <Text style={styles.hint}>
                Mức {chapterSize}/10 · tối đa {getChapterBaseColumns(chapterSize)} tập mỗi hàng (bộ có số tập nhiều chữ số có thể ít cột hơn) · áp dụng cho trang chi tiết bộ và Bộ lọc
              </Text>

              <View style={styles.sizeRow}>
                {Array.from({ length: 10 }, (_, i) => i + 1).map((value) => (
                  <Pressable
                    key={value}
                    style={[
                      styles.sizeOption,
                      chapterSize === value && styles.sizeOptionActive,
                    ]}
                    onPress={() => handleChapterSizeChange(value)}>
                    <Text
                      style={[
                        styles.sizeOptionText,
                        chapterSize === value && styles.sizeOptionTextActive,
                      ]}>
                      {value}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <View style={styles.previewRow}>
                {['7', '42', '123', '1234'].map((label) => (
                  <View key={label} style={styles.previewItem}>
                    <ChapterCell
                      chapter={{ number: Number(label), status: 'owned' }}
                      cellWidth={chapterPreviewCellWidth}
                      fontSize={chapterPreviewFontSize}
                    />
                  </View>
                ))}
              </View>
            </View>

            <View style={styles.section}>
              <Text style={styles.label}>Quản lý Nhóm đặc điểm</Text>
              <Text style={styles.hint}>
                Tạo các nhóm đặc điểm (ví dụ: "Giá bìa", "Năm xuất bản") để tự động hiển thị trong Form tạo/sửa truyện và Bộ lọc.
              </Text>

              <View style={styles.addGroupRow}>
                <TextInput
                  style={[styles.input, { flex: 1, marginBottom: 0 }]}
                  placeholder="Tên nhóm mới (vd: Giá bìa)..."
                  placeholderTextColor="#94a3b8"
                  value={newGroupName}
                  onChangeText={setNewGroupName}
                />
                <Pressable style={styles.addGroupBtn} onPress={handleAddAttributeGroup}>
                  <Ionicons name="add-circle-outline" size={18} color="#fff" />
                  <Text style={styles.addGroupBtnText}>Thêm</Text>
                </Pressable>
              </View>

              <View style={styles.groupList}>
                {attributeGroups.map((group) => (
                  <View key={group.id} style={styles.groupCard}>
                    <View style={styles.groupCardHeader}>
                      <Text style={styles.groupCardTitle}>{group.name}</Text>
                      <Pressable
                        style={styles.groupCardDeleteBtn}
                        onPress={() => handleDeleteAttributeGroup(group.id)}>
                        <Ionicons name="trash-outline" size={18} color="#ef4444" />
                      </Pressable>
                    </View>

                    <View style={styles.groupTagsRow}>
                      {group.tags.length === 0 && (
                        <Text style={styles.noTagText}>Chưa có tag nào</Text>
                      )}
                      {group.tags.map((tag) => (
                        <View key={tag} style={styles.groupTagChip}>
                          <Text style={styles.groupTagChipText}>{tag}</Text>
                          <Pressable onPress={() => handleRemoveTagFromGroup(group.id, tag)}>
                            <Ionicons name="close-circle" size={16} color="#64748b" />
                          </Pressable>
                        </View>
                      ))}
                    </View>

                    <View style={styles.addTagToGroupRow}>
                      <TextInput
                        style={[styles.input, { flex: 1, marginBottom: 0, height: 38, fontSize: 13 }]}
                        placeholder={`Thêm giá trị cho ${group.name}...`}
                        placeholderTextColor="#94a3b8"
                        value={newTagInputs[group.id] || ''}
                        onChangeText={(text) =>
                          setNewTagInputs((prev) => ({ ...prev, [group.id]: text }))
                        }
                      />
                      <Pressable
                        style={styles.addTagToGroupBtn}
                        onPress={() => handleAddTagToGroup(group.id)}>
                        <Text style={styles.addTagToGroupBtnText}>+ Thêm</Text>
                      </Pressable>
                    </View>
                  </View>
                ))}
              </View>
            </View>

            <View style={styles.section}>
              <Text style={styles.label}>Sao lưu Google Sheets</Text>
              <Text style={styles.hint}>
                Dán URL Google Apps Script Web App. Ứng dụng sẽ sao lưu khi bấm nút và tối đa một lần mỗi ngày khi mở app.
              </Text>
              <TextInput
                style={styles.input}
                placeholder="https://script.google.com/macros/s/.../exec"
                placeholderTextColor="#94a3b8"
                value={backupEndpoint}
                onChangeText={setBackupEndpoint}
                autoCapitalize="none"
                autoCorrect={false}
              />
              <Pressable
                style={styles.primaryBtn}
                onPress={async () => {
                  await saveBackupSettings(backupEndpoint, lastBackupDate);
                  await backupToGoogleSheets();
                }}>
                <Ionicons name="cloud-upload-outline" size={22} color="#fff" />
                <Text style={styles.primaryBtnText}>Sao lưu ngay</Text>
              </Pressable>

              <Pressable style={styles.outlineBtn} onPress={checkSheetsConnection}>
                <Ionicons name="wifi-outline" size={18} color="#4338ca" />
                <Text style={styles.outlineBtnText}>Kiểm tra kết nối Sheets</Text>
              </Pressable>

              <Text style={[styles.label, { marginTop: 16 }]}>Đọc dữ liệu đã sao lưu</Text>
              <Text style={styles.hint}>
                Tải dữ liệu đã sao lưu trước đó từ Google Sheets về thiết bị. Dữ liệu hiện tại sẽ được thay thế.
              </Text>
              <Pressable
                style={[styles.primaryBtn, restoreLoading && styles.btnDisabled]}
                disabled={restoreLoading}
                onPress={restoreFromGoogleSheets}>
                <Ionicons name="cloud-download-outline" size={22} color="#fff" />
                <Text style={styles.primaryBtnText}>
                  {restoreLoading ? 'Đang đọc...' : 'Đọc bản ghi đã sao lưu'}
                </Text>
              </Pressable>
              {restoreStatus && <Text style={styles.statusText}>{restoreStatus}</Text>}

              <Pressable
                style={[styles.primaryBtn, { backgroundColor: '#0d9488', marginTop: 12 }]}
                onPress={handleImportFile}>
                <Ionicons name="folder-open-outline" size={22} color="#fff" />
                <Text style={styles.primaryBtnText}>📂 Nhập dữ liệu từ file (.json/.csv)</Text>
              </Pressable>

              <Text style={[styles.label, { marginTop: 16 }]}>Xuất file để gửi cho người khác</Text>
              <View style={styles.exportRow}>
                <Pressable style={styles.exportButton} onPress={() => shareExportFile('json')}>
                  <Ionicons name="document-text-outline" size={20} color="#4338ca" />
                  <Text style={styles.exportButtonText}>Chia sẻ JSON</Text>
                </Pressable>
                <Pressable style={styles.exportButton} onPress={() => shareExportFile('csv')}>
                  <Ionicons name="grid-outline" size={20} color="#4338ca" />
                  <Text style={styles.exportButtonText}>Chia sẻ CSV</Text>
                </Pressable>
              </View>
              {Platform.OS === 'android' && (
                <>
                  <View style={[styles.exportRow, { marginTop: 10 }]}>
                    <Pressable style={styles.exportButton} onPress={() => saveExportFileToDevice('json')}>
                      <Ionicons name="save-outline" size={20} color="#4338ca" />
                      <Text style={styles.exportButtonText}>Lưu JSON vào máy</Text>
                    </Pressable>
                    <Pressable style={styles.exportButton} onPress={() => saveExportFileToDevice('csv')}>
                      <Ionicons name="save-outline" size={20} color="#4338ca" />
                      <Text style={styles.exportButtonText}>Lưu CSV vào máy</Text>
                    </Pressable>
                  </View>
                  <Text style={styles.exportHint}>
                    Nếu máy không cho chọn Tải xuống, hãy tạo thư mục con (ví dụ MangaBackup) rồi chọn thư mục đó.
                  </Text>
                  {hasSavedExportDir && (
                    <Pressable style={styles.changeDirButton} onPress={changeExportDirectory}>
                      <Ionicons name="folder-outline" size={14} color="#4338ca" />
                      <Text style={styles.changeDirButtonText}>Đổi thư mục lưu</Text>
                    </Pressable>
                  )}
                </>
              )}
              {backupStatus && <Text style={styles.statusText}>{backupStatus}</Text>}
            </View>

            <View style={styles.section}>
              <Text style={styles.label}>Dữ liệu mẫu</Text>
              <Text style={styles.hint}>
                Khôi phục toàn bộ 40 bộ truyện mẫu. Dữ liệu hiện tại sẽ được thay thế.
              </Text>
              <Pressable style={styles.primaryBtn} onPress={handleResetToSeed}>
                <Ionicons name="refresh-outline" size={22} color="#fff" />
                <Text style={styles.primaryBtnText}>Khôi phục dữ liệu mẫu</Text>
              </Pressable>
            </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  header: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1e293b',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 32,
  },
  section: {
    marginBottom: 8,
  },
  label: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1e293b',
    marginTop: 12,
    marginBottom: 8,
  },
  hint: {
    fontSize: 12,
    color: '#64748b',
    marginBottom: 8,
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 12,
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    paddingHorizontal: 14,
    minHeight: 48,
  },
  navRowText: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: '#1e293b',
  },
  accountHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
  },
  avatarPlaceholder: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#eef2ff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountInfo: {
    flex: 1,
  },
  accountName: {
    fontSize: 15,
    fontWeight: '600',
    color: '#1e293b',
  },
  accountEmail: {
    fontSize: 12,
    color: '#64748b',
  },
  activeStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  statusDotActive: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#22c55e',
  },
  activeStatusText: {
    fontSize: 12,
    color: '#16a34a',
  },
  statusText: {
    fontSize: 13,
    color: '#6366f1',
    marginTop: 10,
  },
  row: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#6366f1',
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 16,
    marginTop: 8,
  },
  primaryBtnText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  btnDisabled: {
    opacity: 0.6,
  },
  signOutBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: '#fecaca',
    borderRadius: 10,
    paddingVertical: 12,
    marginTop: 8,
  },
  signOutBtnText: {
    color: '#dc2626',
    fontSize: 14,
    fontWeight: '600',
  },
  input: {
    backgroundColor: '#f8fafc',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#1e293b',
    marginBottom: 10,
  },
  outlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: '#c7d2fe',
    borderRadius: 10,
    paddingVertical: 10,
    marginTop: 4,
  },
  outlineBtnText: {
    color: '#4338ca',
    fontSize: 14,
    fontWeight: '600',
  },
  sizeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  sizeOption: {
    width: 36,
    height: 36,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f1f5f9',
  },
  sizeOptionActive: {
    backgroundColor: '#6366f1',
  },
  sizeOptionText: {
    fontSize: 14,
    color: '#64748b',
    fontWeight: '600',
  },
  sizeOptionTextActive: {
    color: '#fff',
  },
  previewRow: {
    flexDirection: 'row',
    gap: 24,
    marginTop: 16,
  },
  previewItem: {
    alignItems: 'center',
  },
  previewBox: {
    borderRadius: 8,
    backgroundColor: '#eef2ff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewLabel: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 6,
  },
  addGroupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  addGroupBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#6366f1',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginBottom: 10,
  },
  addGroupBtnText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '600',
  },
  groupList: {
    gap: 10,
    marginTop: 4,
  },
  groupCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 12,
  },
  groupCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  groupCardTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1e293b',
  },
  groupCardDeleteBtn: {
    padding: 4,
  },
  groupTagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  noTagText: {
    fontSize: 12,
    color: '#94a3b8',
    fontStyle: 'italic',
  },
  groupTagChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#f1f5f9',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  groupTagChipText: {
    fontSize: 12,
    color: '#1e293b',
  },
  addTagToGroupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
  },
  addTagToGroupBtn: {
    backgroundColor: '#eef2ff',
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginBottom: 10,
  },
  addTagToGroupBtnText: {
    color: '#4338ca',
    fontSize: 13,
    fontWeight: '600',
  },
  exportRow: {
    flexDirection: 'row',
    gap: 10,
  },
  exportButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#eef2ff',
    borderRadius: 10,
    paddingVertical: 12,
  },
  exportButtonText: {
    color: '#4338ca',
    fontSize: 13,
    fontWeight: '600',
  },
  exportHint: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 8,
  },
  changeDirButton: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    marginTop: 8,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: '#eef2ff',
  },
  changeDirButtonText: {
    color: '#4338ca',
    fontSize: 12,
    fontWeight: '600',
  },
});


