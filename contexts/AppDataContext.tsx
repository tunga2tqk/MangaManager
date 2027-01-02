import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Alert, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';

import { useAuth } from '@/contexts/AuthContext';
import { useMangaData, type ChangeHistoryEntry } from '@/hooks/useMangaData';
import { loadDataFromFile } from '@/hooks/use-auto-save';
import { DEFAULT_BACKUP_ENDPOINT } from '@/services/authService';
import type { AttributeGroup, GroupTag, MangaSeries } from '@/types';
import {
  type CreateGroupResult,
  type DeleteSeriesResult,
  type DetachResult,
  type MoveResult,
} from '@/utils/groupOps';
import { buildRestoreList, parseImportJson, resolveRestoredHistory } from '@/utils/importOps';
import { HISTORY_MAX, trimHistory } from '@/utils/historyOps';
import type { ChangeSummary, PendingOp, SeriesChange, TouchedByDeferred } from '@/utils/opLog';
import type { DraftItem, DraftGroupsState } from '@/utils/draftOps';
import { makeBackupFileName } from '@/utils/exportFileName';
import { buildExportJsonContent } from '@/utils/exportOps';
import { classifySheetsResponse, interpretBackupResponse, isRestorePayloadOk } from '@/utils/sheetsResponse';
import { parseAppSettings, serializeAppSettings } from '@/utils/settingsOps';
import { clampLevel, DEFAULT_LEVEL } from '@/utils/sizeOps';
import type { SortDirection, SortMode } from '@/utils/sortOps';

const BACKUP_SETTINGS_FILE =
  FileSystem.documentDirectory + 'mangamanager-backup-settings.json';
const SETTINGS_FILE = FileSystem.documentDirectory + 'mangamanager-settings.json';
const EXPORT_DIR_URI_KEY = 'exportDirUri';

interface AppDataContextValue {
  seriesList: MangaSeries[];
  setSeriesList: React.Dispatch<React.SetStateAction<MangaSeries[]>>;
  changeHistory: ChangeHistoryEntry[];
  setChangeHistory: React.Dispatch<React.SetStateAction<ChangeHistoryEntry[]>>;
  attributeGroups: AttributeGroup[];
  setAttributeGroups: React.Dispatch<React.SetStateAction<AttributeGroup[]>>;
  addGroup: (name: string) => void;
  removeGroup: (groupId: string) => void;
  addTagToGroup: (groupId: string, tag: string) => void;
  removeTagFromGroup: (groupId: string, tag: string) => void;
  dataLoaded: boolean;
  saveError: string | null;
  addHistory: (action: string, details?: string, series?: MangaSeries) => void;
  pendingOps: PendingOp[];
  pendingSummary: ChangeSummary;
  pendingNetChanges: SeriesChange[];
  pendingDeferredNetChanges: SeriesChange[];
  pendingDeferredSummary: ChangeSummary;
  pendingTouched: TouchedByDeferred;
  hasDeferredOps: boolean;
  draftMode: boolean;
  draftPaused: boolean;
  countDraft: number;
  baseList: MangaSeries[];
  draftItems: DraftItem[];
  pauseDraft: () => void;
  setDraftModeOn: () => void;
  exitDraftApply: () => void;
  exitDraftDiscard: () => void;
  exitDraftIfEmpty: () => void;
  revertDraftItem: (item: DraftItem) => void;
  revertDraftSeries: (seriesId: string) => { affectedSeriesIds: string[] };
  draftGroups: DraftGroupsState;
  startSplitGroups: () => void;
  ungroupDraft: () => void;
  addDraftGroup: () => boolean;
  moveDraftSeriesToGroup: (seriesId: string, groupId: string) => { movedCount: number };
  mergeDraftGroups: (fromId: string, intoId: string) => void;
  removeDraftGroup: (groupId: string) => void;
  applyDraftGroup: (groupId: string) => void;
  flushNow: () => Promise<void>;
  getSeriesList: () => MangaSeries[];
  beginSession: () => void;
  record: (label: string, after: MangaSeries[], opts?: { detail?: string; history?: boolean | 'none'; historyAction?: string; historySeries?: MangaSeries }) => boolean;
  setSeriesGroupTag: (seriesId: string, tag: GroupTag) => void;
  clear: () => void;
  resetToSeed: () => boolean;
  getGroups: () => MangaSeries[];
  getChildren: (parentId: string) => MangaSeries[];
  getDescendants: (parentId: string) => MangaSeries[];
  getRootSeries: () => MangaSeries[];
  getAncestors: (seriesId: string) => MangaSeries[];
  getPath: (seriesId: string) => MangaSeries[];
  createGroup: (name: string) => CreateGroupResult;
  moveIntoGroup: (seriesId: string, groupId: string, options?: { force?: boolean }) => MoveResult;
  addChildToGroup: (groupId: string, seriesId: string, options?: { force?: boolean }) => MoveResult;
  detachFromGroup: (seriesId: string) => DetachResult;
  deleteSeries: (seriesId: string, options: { deleteChildren: boolean }) => DeleteSeriesResult;
  isCyclic: (seriesId: string, newParentId: string) => boolean;
  seriesSize: number;
  chapterSize: number;
  handleSeriesSizeChange: (value: number) => void;
  handleChapterSizeChange: (value: number) => void;
  searchShowSpecial: boolean;
  searchShowSeries: boolean;
  toggleSearchShowSpecial: () => void;
  toggleSearchShowSeries: () => void;
  homeSortMode: SortMode;
  detailSortMode: SortMode;
  homeSortDirection: SortDirection;
  detailSortDirection: SortDirection;
  setHomeSort: (mode: SortMode, direction: SortDirection) => void;
  setDetailSort: (mode: SortMode, direction: SortDirection) => void;
  createRequestCount: number;
  requestCreateSeries: () => void;
  draftRequestCount: number;
  requestDraftToggle: () => void;
  draftPanelRequestCount: number;
  requestDraftPanel: () => void;
  backupEndpoint: string;
  setBackupEndpoint: React.Dispatch<React.SetStateAction<string>>;
  lastBackupDate: string | null;
  backupStatus: string | null;
  restoreStatus: string | null;
  restoreLoading: boolean;
  saveBackupSettings: (endpoint: string, date: string | null) => Promise<void>;
  backupToGoogleSheets: (automatic?: boolean) => Promise<void>;
  restoreFromGoogleSheets: () => Promise<void>;
  shareExportFile: (format: 'json' | 'csv') => Promise<void>;
  saveExportFileToDevice: (format: 'json' | 'csv') => Promise<void>;
  changeExportDirectory: () => Promise<void>;
  hasSavedExportDir: boolean;
}

const AppDataContext = createContext<AppDataContextValue | undefined>(undefined);

type SaveToDirectoryResult =
  | { ok: true; fileName: string; directoryName: string | null }
  | { ok: false; message: string };

function isDuplicateError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  const m = message.toLowerCase();
  return (
    m.includes('already exists') ||
    m.includes('exists') ||
    m.includes('duplicate') ||
    m.includes('trùng') ||
    m.includes('tồn tại')
  );
}

function friendlySaveErrorMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  if (/no space|insufficient|enospc|disk full/i.test(message)) {
    return 'Bộ nhớ máy đã đầy nên không thể lưu file.';
  }
  if (/permission|denied|security|access denied/i.test(message)) {
    return 'Không có quyền ghi vào thư mục đã chọn. Hãy chọn lại thư mục khác.';
  }
  return 'Không thể lưu file vào thư mục đã chọn. Hãy thử lại hoặc chọn thư mục khác.';
}

function directoryNameFromUri(uri: string): string | null {
  try {
    const decoded = decodeURIComponent(uri);
    const marker = '/tree/';
    const idx = decoded.indexOf(marker);
    if (idx === -1) return null;
    const docId = decoded.slice(idx + marker.length);
    const last = docId.split('/').pop() ?? '';
    const name = last.split(':').pop()?.trim() ?? '';
    return name || null;
  } catch {
    return null;
  }
}

async function trySaveToDirectory(
  directoryUri: string,
  format: 'json' | 'csv',
  content: string,
): Promise<SaveToDirectoryResult> {
  const SAF = FileSystem.StorageAccessFramework;
  const mimeType = format === 'json' ? 'application/json' : 'text/csv';
  const extension = format === 'json' ? '.json' : '.csv';
  const fullName = makeBackupFileName(format, new Date());
  const baseName = fullName.slice(0, fullName.length - extension.length);

  let fileUri: string | null = null;
  let finalName = fullName;
  let lastError: unknown = null;
  const maxAttempts = 3;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const suffix = attempt === 0 ? '' : `_${attempt + 1}`;
    const candidateBase = `${baseName}${suffix}`;
    try {
      fileUri = await SAF.createFileAsync(directoryUri, candidateBase, mimeType);
      finalName = `${candidateBase}${extension}`;
      break;
    } catch (err) {
      lastError = err;
      if (!isDuplicateError(err)) {
        return { ok: false, message: friendlySaveErrorMessage(err) };
      }
    }
  }

  if (!fileUri) {
    return { ok: false, message: friendlySaveErrorMessage(lastError) };
  }

  try {
    await FileSystem.writeAsStringAsync(fileUri, content, {
      encoding: FileSystem.EncodingType.UTF8,
    });
  } catch (err) {
    return { ok: false, message: friendlySaveErrorMessage(err) };
  }

  return { ok: true, fileName: finalName, directoryName: directoryNameFromUri(directoryUri) };
}

export function AppDataProvider({ children }: { children: React.ReactNode }) {
  const {
    seriesList,
    setSeriesList,
    changeHistory,
    setChangeHistory,
    attributeGroups,
    setAttributeGroups,
    addGroup,
    removeGroup,
    addTagToGroup,
    removeTagFromGroup,
    dataLoaded,
    saveError,
    addHistory,
    resetToSeed,
    getGroups,
    getChildren,
    getDescendants,
    getRootSeries,
    getAncestors,
    getPath,
    createGroup,
    moveIntoGroup,
    addChildToGroup,
    detachFromGroup,
    deleteSeries,
    pendingOps,
    pendingSummary,
    pendingNetChanges,
    pendingDeferredNetChanges,
    pendingDeferredSummary,
    pendingTouched,
    hasDeferredOps,
    draftMode,
    draftPaused,
    countDraft,
    baseList,
    draftItems,
    pauseDraft,
    setDraftModeOn,
    exitDraftApply,
    exitDraftDiscard,
    exitDraftIfEmpty,
    revertDraftItem,
    revertDraftSeries,
    draftGroups,
    startSplitGroups,
    ungroupDraft,
    addDraftGroup,
    moveDraftSeriesToGroup,
    mergeDraftGroups,
    removeDraftGroup,
    applyDraftGroup,

    flushNow,
    getSeriesList,
    beginSession,
    record,
    setSeriesGroupTag,
    clear,
    isCyclic,
  } = useMangaData();

  const { user, syncUserToGoogleSheets } = useAuth();

  const [seriesSize, setSeriesSize] = useState(DEFAULT_LEVEL);
  const [chapterSize, setChapterSize] = useState(DEFAULT_LEVEL);
  const seriesSizeRef = useRef(DEFAULT_LEVEL);
  const chapterSizeRef = useRef(DEFAULT_LEVEL);
  const [searchShowSpecial, setSearchShowSpecial] = useState(true);
  const [searchShowSeries, setSearchShowSeries] = useState(true);
  const searchShowSpecialRef = useRef(true);
  const searchShowSeriesRef = useRef(true);
  const [homeSortMode, setHomeSortModeState] = useState<SortMode>('abc');
  const [detailSortMode, setDetailSortModeState] = useState<SortMode>('abc');
  const [homeSortDirection, setHomeSortDirectionState] = useState<SortDirection>('asc');
  const [detailSortDirection, setDetailSortDirectionState] = useState<SortDirection>('asc');
  const homeSortModeRef = useRef<SortMode>('abc');
  const detailSortModeRef = useRef<SortMode>('abc');
  const homeSortDirectionRef = useRef<SortDirection>('asc');
  const detailSortDirectionRef = useRef<SortDirection>('asc');
  // Chuỗi ghi settings tuần tự: mỗi lần ghi chờ lần trước xong, không bao giờ ghi song song.
  const writeChainRef = useRef<Promise<void>>(Promise.resolve());
  const [backupEndpoint, setBackupEndpoint] = useState(DEFAULT_BACKUP_ENDPOINT);
  const [lastBackupDate, setLastBackupDate] = useState<string | null>(null);
  const [backupStatus, setBackupStatus] = useState<string | null>(null);
  const [restoreStatus, setRestoreStatus] = useState<string | null>(null);
  const [restoreLoading, setRestoreLoading] = useState(false);
  const [hasSavedExportDir, setHasSavedExportDir] = useState(false);
  const [createRequestCount, setCreateRequestCount] = useState(0);
  const requestCreateSeries = useCallback(() => setCreateRequestCount((c) => c + 1), []);
  const [draftRequestCount, setDraftRequestCount] = useState(0);
  const requestDraftToggle = useCallback(() => setDraftRequestCount((c) => c + 1), []);
  const [draftPanelRequestCount, setDraftPanelRequestCount] = useState(0);
  const requestDraftPanel = useCallback(() => setDraftPanelRequestCount((c) => c + 1), []);

  useEffect(() => {
    (async () => {
      try {
        const backupSettings = await loadDataFromFile<{
          endpoint?: string;
          lastBackupDate?: string;
        }>(BACKUP_SETTINGS_FILE);
        setBackupEndpoint(backupSettings?.endpoint ?? DEFAULT_BACKUP_ENDPOINT);
        setLastBackupDate(backupSettings?.lastBackupDate ?? null);

        const appSettings = await loadDataFromFile<unknown>(SETTINGS_FILE);
        const parsed = parseAppSettings(appSettings);
        seriesSizeRef.current = parsed.seriesSize;
        chapterSizeRef.current = parsed.chapterSize;
        searchShowSpecialRef.current = parsed.searchShowSpecial;
        searchShowSeriesRef.current = parsed.searchShowSeries;
        homeSortModeRef.current = parsed.homeSortMode;
        detailSortModeRef.current = parsed.detailSortMode;
        homeSortDirectionRef.current = parsed.homeSortDirection;
        detailSortDirectionRef.current = parsed.detailSortDirection;
        setSeriesSize(parsed.seriesSize);
        setChapterSize(parsed.chapterSize);
        setSearchShowSpecial(parsed.searchShowSpecial);
        setSearchShowSeries(parsed.searchShowSeries);
        setHomeSortModeState(parsed.homeSortMode);
        setDetailSortModeState(parsed.detailSortMode);
        setHomeSortDirectionState(parsed.homeSortDirection);
        setDetailSortDirectionState(parsed.detailSortDirection);

        const storedExportDir = await AsyncStorage.getItem(EXPORT_DIR_URI_KEY).catch(() => null);
        setHasSavedExportDir(!!storedExportDir);
      } catch (e) {
        // bỏ qua lỗi
      }
    })();
  }, []);

  const saveBackupSettings = async (endpoint: string, date: string | null) => {
    await FileSystem.writeAsStringAsync(
      BACKUP_SETTINGS_FILE,
      JSON.stringify({ endpoint: endpoint.trim(), lastBackupDate: date }),
    );
  };

  const saveSettings = () => {
    const run = async () => {
      await FileSystem.writeAsStringAsync(
        SETTINGS_FILE,
        JSON.stringify(
          serializeAppSettings({
            seriesSize: seriesSizeRef.current,
            chapterSize: chapterSizeRef.current,
            searchShowSpecial: searchShowSpecialRef.current,
            searchShowSeries: searchShowSeriesRef.current,
            homeSortMode: homeSortModeRef.current,
            detailSortMode: detailSortModeRef.current,
            homeSortDirection: homeSortDirectionRef.current,
            detailSortDirection: detailSortDirectionRef.current,
          }),
        ),
      );
    };
    // Xếp chuỗi để không bao giờ ghi song song; một lần lỗi không làm kẹt chuỗi,
    // và luôn bắt lỗi để không có unhandled rejection.
    writeChainRef.current = writeChainRef.current.then(run, run).catch(() => {});
  };

  const handleSeriesSizeChange = (value: number) => {
    const clamped = clampLevel(value);
    seriesSizeRef.current = clamped;
    setSeriesSize(clamped);
    saveSettings();
  };

  const handleChapterSizeChange = (value: number) => {
    const clamped = clampLevel(value);
    chapterSizeRef.current = clamped;
    setChapterSize(clamped);
    saveSettings();
  };

  const toggleSearchShowSpecial = () => {
    searchShowSpecialRef.current = !searchShowSpecialRef.current;
    setSearchShowSpecial(searchShowSpecialRef.current);
    saveSettings();
  };

  const toggleSearchShowSeries = () => {
    searchShowSeriesRef.current = !searchShowSeriesRef.current;
    setSearchShowSeries(searchShowSeriesRef.current);
    saveSettings();
  };

  const setHomeSort = (mode: SortMode, direction: SortDirection) => {
    homeSortModeRef.current = mode;
    homeSortDirectionRef.current = direction;
    setHomeSortModeState(mode);
    setHomeSortDirectionState(direction);
    saveSettings();
  };

  const setDetailSort = (mode: SortMode, direction: SortDirection) => {
    detailSortModeRef.current = mode;
    detailSortDirectionRef.current = direction;
    setDetailSortModeState(mode);
    setDetailSortDirectionState(direction);
    saveSettings();
  };

  const seriesWithoutImages = (series: MangaSeries) => {
    const { coverImageUri, galleryImageUris, ...withoutImages } = series;
    return withoutImages;
  };

  const createCsv = () => {
    const escape = (value: string | number) =>
      `"${String(value).replace(/"/g, '""')}"`;
    const rows: Array<Array<string | number>> = [
      ['Bộ truyện', 'Loại', 'Tập', 'Trạng thái', 'Tags'],
    ];
    seriesList.forEach((series) => {
      series.chapters.forEach((chapter) =>
        rows.push([
          series.name,
          'Tập thường',
          chapter.number,
          chapter.status === 'owned' ? 'Đã có' : 'Chưa có',
          (chapter.tags || []).join(', '),
        ]),
      );
      (series.specialChapters || []).forEach((chapter) =>
        rows.push([
          series.name,
          'Tập đặc biệt',
          chapter.name,
          chapter.status === 'owned' ? 'Đã có' : 'Chưa có',
          (chapter.tags || []).join(', '),
        ]),
      );
    });
    return rows.map((row) => row.map(escape).join(',')).join('\n');
  };

  const buildExportContent = (format: 'json' | 'csv'): string => {
    if (format === 'json') {
      // Export JSON KHÔNG chứa lịch sử và KHÔNG chứa nháp (quyết định đã chốt).
      return buildExportJsonContent(seriesList, attributeGroups);
    }
    return createCsv();
  };

  const shareExportFile = async (format: 'json' | 'csv') => {
    try {
      const filePath = `${FileSystem.cacheDirectory}mangamanager-export.${format}`;
      const content = buildExportContent(format);
      await FileSystem.writeAsStringAsync(filePath, content);
      if (!(await Sharing.isAvailableAsync())) {
        Alert.alert('Không thể chia sẻ', 'Thiết bị này không hỗ trợ chia sẻ file.');
        return;
      }
      await Sharing.shareAsync(filePath, {
        mimeType: format === 'json' ? 'application/json' : 'text/csv',
        dialogTitle: 'Chia sẻ dữ liệu Librarian Cat',
      });
    } catch (error) {
      Alert.alert(
        'Lỗi xuất file',
        error instanceof Error ? error.message : 'Không thể tạo file.',
      );
    }
  };

  const saveExportFileToDevice = async (format: 'json' | 'csv') => {
    if (Platform.OS !== 'android') return;

    let content: string;
    try {
      content = buildExportContent(format);
    } catch (error) {
      Alert.alert(
        'Lỗi tạo file',
        error instanceof Error ? error.message : 'Không thể tạo nội dung file.',
      );
      return;
    }

    if (format === 'json') {
      try {
        JSON.parse(content);
      } catch {
        Alert.alert('Lỗi dữ liệu', 'Nội dung JSON không hợp lệ nên chưa lưu file.');
        return;
      }
    }

    const SAF = FileSystem.StorageAccessFramework;

    try {
      const rememberedUri = await AsyncStorage.getItem(EXPORT_DIR_URI_KEY).catch(() => null);

      if (rememberedUri) {
        const result = await trySaveToDirectory(rememberedUri, format, content);
        if (result.ok) {
          Alert.alert(
            'Đã lưu file',
            `Đã lưu ${result.fileName}${result.directoryName ? ` vào thư mục ${result.directoryName}` : ''}.`,
          );
          return;
        }
        // Quyền có thể đã hết hạn: xóa URI đã nhớ rồi hỏi chọn lại ngay.
        await AsyncStorage.removeItem(EXPORT_DIR_URI_KEY).catch(() => {});
        setHasSavedExportDir(false);
      }

      const permission = await SAF.requestDirectoryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Chưa chọn thư mục, chưa lưu file');
        return;
      }

      await AsyncStorage.setItem(EXPORT_DIR_URI_KEY, permission.directoryUri);
      setHasSavedExportDir(true);

      const result = await trySaveToDirectory(permission.directoryUri, format, content);
      if (result.ok) {
        Alert.alert(
          'Đã lưu file',
          `Đã lưu ${result.fileName}${result.directoryName ? ` vào thư mục ${result.directoryName}` : ''}.`,
        );
      } else {
        Alert.alert('Không lưu được file', result.message);
      }
    } catch (error) {
      Alert.alert(
        'Không lưu được file',
        error instanceof Error ? error.message : 'Đã có lỗi xảy ra khi lưu file.',
      );
    }
  };

  const changeExportDirectory = async () => {
    if (Platform.OS !== 'android') return;
    try {
      await AsyncStorage.removeItem(EXPORT_DIR_URI_KEY).catch(() => {});
      setHasSavedExportDir(false);

      const permission = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Chưa chọn thư mục', 'Bạn chưa chọn thư mục lưu mới.');
        return;
      }

      await AsyncStorage.setItem(EXPORT_DIR_URI_KEY, permission.directoryUri);
      setHasSavedExportDir(true);

      const dirName = directoryNameFromUri(permission.directoryUri);
      Alert.alert(
        'Đã đổi thư mục lưu',
        dirName ? `Đã chọn thư mục "${dirName}".` : 'Đã chọn thư mục lưu mới.',
      );
    } catch (error) {
      Alert.alert(
        'Không đổi được thư mục',
        error instanceof Error ? error.message : 'Đã có lỗi xảy ra khi đổi thư mục.',
      );
    }
  };

  const backupToGoogleSheets = async (automatic = false) => {
    const endpoint = backupEndpoint.trim();
    if (!endpoint) {
      if (!automatic) {
        Alert.alert('Thiếu URL', 'Vui lòng nhập URL Google Apps Script.');
      }
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    try {
      setBackupStatus('Đang sao lưu...');
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          exportedAt: new Date().toISOString(),
          seriesList: seriesList.map(seriesWithoutImages),
          history: changeHistory,
          attributeGroups,
          user: user
            ? {
                id: user.id,
                email: user.email,
                displayName: user.displayName,
                photoURL: user.photoURL,
              }
            : null,
        }),
        signal: controller.signal,
      });
      const text = await response.text();
      const classification = classifySheetsResponse(response.status, text);
      const result = interpretBackupResponse(classification, seriesList.length);
      if (!result.ok) {
        const detail = classification.snippet
          ? `\nChi tiết: ${classification.snippet}`
          : '';
        throw new Error(result.message + detail);
      }
      const date = new Date().toISOString().slice(0, 10);
      setLastBackupDate(date);
      await saveBackupSettings(endpoint, date);
      setBackupStatus('Đã sao lưu Google Sheets');

      if (user) {
        syncUserToGoogleSheets(user, endpoint);
      }
    } catch (error) {
      const message = controller.signal.aborted
        ? 'Hết thời gian chờ Google Sheets'
        : error instanceof Error
          ? error.message
          : 'Không thể kết nối Google Sheets.';
      setBackupStatus('Sao lưu thất bại');
      if (!automatic) {
        Alert.alert('Lỗi sao lưu', message);
      }
    } finally {
      clearTimeout(timer);
    }
  };

  useEffect(() => {
    const today = new Date().toISOString().slice(0, 10);
    if (dataLoaded && backupEndpoint && lastBackupDate !== today) {
      backupToGoogleSheets(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataLoaded, backupEndpoint, lastBackupDate]);

  const restoreFromGoogleSheets = async () => {
    // Đang có nháp (bật hoặc tạm tắt): chặn khôi phục từ Google Sheets (không đổi dữ liệu).
    if (draftMode || draftPaused) {
      Alert.alert('Đang có nháp', 'Hãy nhấn giữ tab Nháp để Áp dụng hoặc Xóa nháp trước.');
      return;
    }
    const endpoint = backupEndpoint.trim();
    if (!endpoint) {
      setRestoreStatus('Vui lòng nhập URL Google Apps Script.');
      return;
    }
    setRestoreLoading(true);
    setRestoreStatus('Đang đọc dữ liệu đã sao lưu...');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    try {
      const response = await fetch(endpoint, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
      });
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          throw new Error(
            'HTTP 401/403 - Google Apps Script yêu cầu đăng nhập. Hãy triển khai Web App với quyền "Anyone" (Bất kỳ ai).',
          );
        }
        throw new Error(`HTTP ${response.status}`);
      }
      const text = await response.text();
      const classification = classifySheetsResponse(response.status, text);
      if (classification.kind !== 'ok-json') {
        throw new Error(
          'Google Sheets trả về phản hồi không phải JSON hợp lệ. Hãy triển khai Web App với quyền "Bất kỳ ai" (Anyone) và dùng URL kết thúc bằng /exec.',
        );
      }
      const payload = classification.payload;
      if (!isRestorePayloadOk(payload)) {
        const record =
          payload !== null && typeof payload === 'object' && !Array.isArray(payload)
            ? (payload as Record<string, unknown>)
            : null;
        const errorValue = record?.error;
        const err =
          typeof errorValue === 'string' && errorValue.length > 0
            ? errorValue
            : 'Phản hồi không hợp lệ (thiếu trạng thái ok).';
        throw new Error(`Google Sheets báo lỗi: ${err}`);
      }
      const data =
        payload.data !== null && typeof payload.data === 'object' && !Array.isArray(payload.data)
          ? (payload.data as Record<string, unknown>)
          : null;

      // Lấy seriesList theo thứ tự payload.data.seriesList → payload.seriesList (giữ hai dạng như cũ).
      const rawSeriesList = data?.seriesList ?? payload.seriesList;
      if (!Array.isArray(rawSeriesList)) {
        throw new Error('Phản hồi từ Google Sheets không chứa danh sách bộ truyện hợp lệ (thiếu seriesList).');
      }

      // Chặn bản sao lưu rỗng: không ghi gì, không hiện Alert xác nhận.
      if (payload.empty === true || rawSeriesList.length === 0) {
        setRestoreStatus('Chưa có bản sao lưu nào trên Google Sheets.');
        Alert.alert('Khôi phục', 'Chưa có bản sao lưu nào trên Google Sheets, chưa khôi phục gì.');
        return;
      }

      // Chuẩn hóa từng mục bằng đúng đường nhập file đã vá (lọc mục hỏng, sinh id tự sinh).
      const parsed = parseImportJson(JSON.stringify({ seriesList: rawSeriesList }));
      const restoredSeries = parsed.list;

      // history dùng resolveRestoredHistory (giữ lịch sử cục bộ khi sao lưu thiếu/hỏng); groups sai kiểu thì giữ nguyên.
      const rawHistory = data?.history ?? payload.history;
      const rawGroups = data?.attributeGroups ?? payload.attributeGroups;
      const restoredGroups = Array.isArray(rawGroups) ? (rawGroups as AttributeGroup[]) : [];

      // Mọi tính toán xong TRƯỚC khi hiện Alert xác nhận.
      const currentList = getSeriesList();
      const restore = buildRestoreList(currentList, restoredSeries, parsed.generatedIds);

      const N = restoredSeries.length;
      const M = currentList.length;
      const K = restore.removed;
      const A = restore.added;
      const U = restore.updated;
      const S = parsed.skipped.length;

      let message = `Bản sao lưu: ${N} bộ · Máy hiện có: ${M} bộ · Sẽ xóa ${K} bộ chỉ có trên máy · Thêm ${A} · Cập nhật ${U}`;
      if (S > 0) {
        message += `\nBỏ qua ${S} mục lỗi.`;
      }
      message += `\nẢnh bìa/ảnh thư viện trên máy được giữ lại.`;
      if (N < M || K > 0) {
        message += `\n\nKhôi phục sẽ XÓA các bộ chỉ có trên máy.\nNên bấm Lưu JSON vào máy trước.`;
      }
      message += `\n\nLưu ý: bản sao lưu không chứa ảnh. Ảnh đang có trên máy được giữ lại theo từng bộ truyện; bộ đã bị xóa rồi khôi phục sẽ không có ảnh.`;

      Alert.alert(
        'Xác nhận khôi phục',
        message,
        [
          { text: 'Hủy', style: 'cancel', onPress: () => setRestoreStatus('Đã hủy khôi phục.') },
          {
            text: 'Khôi phục',
            style: 'destructive',
            onPress: () => {
              setSeriesList(restore.list);
              clear();
              setChangeHistory((prev) => trimHistory(resolveRestoredHistory(rawHistory, prev), HISTORY_MAX, true));
              if (restoredGroups.length > 0) {
                setAttributeGroups(restoredGroups);
              }
              addHistory(
                'Đã khôi phục từ bản sao lưu',
                `Khôi phục ${N} bộ truyện từ Google Sheets (thêm ${A} bộ, xóa ${K} bộ)`,
              );
              setRestoreStatus(`Đã khôi phục ${N} bộ truyện từ backup.`);
            },
          },
        ],
      );
    } catch (error) {
      const message = controller.signal.aborted
        ? 'Hết thời gian chờ Google Sheets'
        : error instanceof Error
          ? error.message
          : 'Không thể kết nối Google Sheets.';
      setRestoreStatus('Đọc backup thất bại');
      Alert.alert('Lỗi đọc backup', message);
    } finally {
      clearTimeout(timer);
      setRestoreLoading(false);
    }
  };

  const value: AppDataContextValue = {
    seriesList,
    setSeriesList,
    changeHistory,
    setChangeHistory,
    attributeGroups,
    setAttributeGroups,
    addGroup,
    removeGroup,
    addTagToGroup,
    removeTagFromGroup,
    dataLoaded,
    saveError,
    addHistory,
    resetToSeed,
    getGroups,
    getChildren,
    getDescendants,
    getRootSeries,
    getAncestors,
    getPath,
    createGroup,
    moveIntoGroup,
    addChildToGroup,
    detachFromGroup,
    deleteSeries,
    pendingOps,
    pendingSummary,
    pendingNetChanges,
    pendingDeferredNetChanges,
    pendingDeferredSummary,
    pendingTouched,
    hasDeferredOps,
    draftMode,
    draftPaused,
    countDraft,
    baseList,
    draftItems,
    pauseDraft,
    setDraftModeOn,
    exitDraftApply,
    exitDraftDiscard,
    exitDraftIfEmpty,
    revertDraftItem,
    revertDraftSeries,
    draftGroups,
    startSplitGroups,
    ungroupDraft,
    addDraftGroup,
    moveDraftSeriesToGroup,
    mergeDraftGroups,
    removeDraftGroup,
    applyDraftGroup,

    flushNow,
    getSeriesList,
    beginSession,
    record,
    setSeriesGroupTag,
    clear,
    isCyclic,
    seriesSize,
    chapterSize,
    handleSeriesSizeChange,
    handleChapterSizeChange,
    searchShowSpecial,
    searchShowSeries,
    toggleSearchShowSpecial,
    toggleSearchShowSeries,
    homeSortMode,
    detailSortMode,
    homeSortDirection,
    detailSortDirection,
    setHomeSort,
    setDetailSort,
    createRequestCount,
    requestCreateSeries,
    draftRequestCount,
    requestDraftToggle,
    draftPanelRequestCount,
    requestDraftPanel,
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
  };

  return (
    <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>
  );
}

export function useAppData() {
  const context = useContext(AppDataContext);
  if (!context) throw new Error('useAppData must be used within AppDataProvider');
  return context;
}



