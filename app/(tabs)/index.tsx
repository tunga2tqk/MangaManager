import MangaCard, { getOwnedCount, getSeriesStatus, getTrackedCount } from '@/components/MangaCard';
import MangaDetailModal, { ChapterCell, STATUS_COLORS, type ChapterFilter } from '@/components/MangaDetailModal';
import FilterModal from '@/components/FilterModal';
import SeriesPickerModal from '@/components/SeriesPickerModal';
import ImageCropper from '@/components/ImageCropper';
import DraftPanel from '@/components/DraftPanel';
import FormChapterGrid from '@/components/FormChapterGrid';
import SortButton from '@/components/SortButton';
import {
  GRID_GAP,
  GRID_PADDING,
  SCREEN_WIDTH,
  getFontSizeForLevel,
  getInfoLevel,
} from '@/constants/layout';
import { useAppData } from '@/contexts/AppDataContext';
import type { AttributeGroup, Chapter, ChapterStatus, GroupTag, MangaSeries } from '@/types';
import { tagsMatch } from '@/utils/tags';
import { removeSpecialChapter, setChapterCount, setSpecialChapterCount, toggleChapterStatus } from '@/utils/chapterOps';
import { buildChaptersForTotal, countOwnedChaptersDropped, parseTotalInput } from '@/utils/seriesTotal';
import { filterByChapterFilter } from '@/utils/chapterFilterOps';
import { capMatches, findChapterMatches, normalizeQueryText, parseSearchQuery, REGULAR_SEARCH_CAP } from '@/utils/searchOps';
import { computeSearchView } from '@/utils/searchViewOps';
import { getSeriesCardMetrics } from '@/utils/sizeOps';
import { DEFAULT_GROUP_TAG, GROUP_TAGS, getGroupTag, sameSeriesListIgnoringGroupTag } from '@/utils/groupTagOps';
import { hasGroupFilter, maskToTags, matchesGroupMask, toggleGroupBit } from '@/utils/groupFilterOps';
import { sortByKey, sortByName } from '@/utils/sortOps';
import {
  applyOverrides,
  chapterCount,
  countChangedCells,
  createEmptyOverrides,
  setRegularOverride,
  setSpecialOverride,
  specialChapterCount,
  toggleRegularOverride,
  toggleSpecialOverride,
  type FormOverrides,
} from '@/utils/formChapterOps';
import {
  applyGroupDraft,
  computeCreateParentId,
  generateId,
  getCompactPath,
  getDeleteSummary,
  getEligibleChildren,
  getEligibleParents,
  getHighlightedSeriesIds,
  getPath,
  groupErrorToMessage,
  isCyclic,
} from '@/utils/groupOps';
import { Ionicons } from '@expo/vector-icons';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect, useNavigation } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  BackHandler,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { ScrollViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { styles } from '@/styles/homeStyles';

type Screen = 'main' | 'detail';

const EMPTY_NUMBER_SET: ReadonlySet<number> = new Set<number>();
const EMPTY_STRING_SET: ReadonlySet<string> = new Set<string>();

export default function HomeScreen() {
  const navigation = useNavigation();
  const {
    seriesList,
    attributeGroups,
    setAttributeGroups,
    addGroup,
    removeGroup,
    addTagToGroup,
    removeTagFromGroup,
    getChildren,
    deleteSeries,
    saveError,
    getSeriesList,
    record,
    setSeriesGroupTag,
    pendingTouched,
    beginSession,
    flushNow,
    draftMode,
    countDraft,
    pauseDraft,
    setDraftModeOn,
    exitDraftApply,
    exitDraftDiscard,
    seriesSize,
    chapterSize,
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
    draftRequestCount,
    draftPanelRequestCount,
  } = useAppData();

  const [screen, setScreen] = useState<Screen>('main');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailStack, setDetailStack] = useState<string[]>([]);
  const [showDraftPanel, setShowDraftPanel] = useState(false);
  const [returnToDraft, setReturnToDraft] = useState(false);

  // Lưu vị trí cuộn của danh sách lưới chính để phục hồi khi đóng màn hình chi tiết
  const scrollOffsetRef = useRef(0);
  const gridScrollRef = useRef<ScrollViewInstance>(null);
  const exitLockRef = useRef(false);
  const handledCreateRef = useRef(createRequestCount);
  const handledDraftToggleRef = useRef(draftRequestCount);
  const handledDraftPanelRef = useRef(draftPanelRequestCount);
  const handleToggleDraftRef = useRef<(() => void) | null>(null);
  const lastChipTapRef = useRef<{ tag: string; time: number }>({ tag: '', time: 0 });
  const [exitRequested, setExitRequested] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [tagFilter, setTagFilter] = useState<string>('all');
  const [showFilterModal, setShowFilterModal] = useState(false);

  const [selectedFilterTags, setSelectedFilterTags] = useState<string[]>([]);
  const [selectedGroupMask, setSelectedGroupMask] = useState(0);
  const [showMissingPanel, setShowMissingPanel] = useState(true);
  const [filterMatchMode, setFilterMatchMode] = useState<'any' | 'all'>('all');

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [formName, setFormName] = useState('');
  const [formTotal, setFormTotal] = useState('');
  const [formSelectedTagChips, setFormSelectedTagChips] = useState<string[]>([]);
  const [formNewTags, setFormNewTags] = useState('');
  const [previewChapters, setPreviewChapters] = useState<Chapter[]>([]);
  const [formOverrides, setFormOverrides] = useState<FormOverrides>(createEmptyOverrides());

  const [chapterFilter, setChapterFilter] = useState<ChapterFilter>('all');

  const [editingSeriesId, setEditingSeriesId] = useState<string | null>(null);
  const [showEditChapterModal, setShowEditChapterModal] = useState(false);
  const [editingChapter, setEditingChapter] = useState<Chapter | null>(null);
  const [editingChapterTags, setEditingChapterTags] = useState('');
  const [showSpecialChapterModal, setShowSpecialChapterModal] = useState(false);
  const [specialChapterNames, setSpecialChapterNames] = useState('');
  const [showGalleryModal, setShowGalleryModal] = useState(false);
  const [selectedImageUri, setSelectedImageUri] = useState<string | null>(null);
  const [cropSource, setCropSource] = useState<{ uri: string; width: number; height: number } | null>(null);
  const [showQuantityModal, setShowQuantityModal] = useState(false);
  const [quantityChapterNumber, setQuantityChapterNumber] = useState<number | null>(null);
  const [quantityTargetType, setQuantityTargetType] = useState<'regular' | 'special'>('regular');
  const [quantitySpecialId, setQuantitySpecialId] = useState<string | null>(null);
  const [quantityValue, setQuantityValue] = useState(0);
  const [quantitySeriesId, setQuantitySeriesId] = useState<string | null>(null);

  const [formGroupValues, setFormGroupValues] = useState<{ [groupId: string]: string }>({});
  const [openGroupDropdownId, setOpenGroupDropdownId] = useState<string | null>(null);
  const [expandedGroupIds, setExpandedGroupIds] = useState<string[]>([]);

  // Nháp cho mục "Thuộc bộ" / "Bộ nhỏ" trong modal chỉnh sửa
  const [formGroupId, setFormGroupId] = useState<string | null>(null);
  const [formNewGroupName, setFormNewGroupName] = useState('');
  const [formIsGroup, setFormIsGroup] = useState(false);
  const [formGroupTag, setFormGroupTag] = useState<GroupTag>(DEFAULT_GROUP_TAG);
  const [formOriginalParentId, setFormOriginalParentId] = useState<string | null>(null);
  const [formAddedChildIds, setFormAddedChildIds] = useState<string[]>([]);
  const [formRemovedChildIds, setFormRemovedChildIds] = useState<string[]>([]);
  const [pickerMode, setPickerMode] = useState<'parent' | 'child' | null>(null);

  // Ngữ cảnh cha khi mở form tạo bộ từ nút "+" ở màn chi tiết (không dùng cho chế độ sửa).
  const [createParentId, setCreateParentId] = useState<string | null>(null);
  const [createRelation, setCreateRelation] = useState<'child' | 'sibling' | 'root' | null>(null);

  // Kích thước thẻ bộ truyện (dùng chung cho lưới chính và thẻ kết quả tìm kiếm).
  const metrics = getSeriesCardMetrics(seriesSize, SCREEN_WIDTH, GRID_PADDING, GRID_GAP);
  const {
    cardWidth,
    cardPadding,
    coverSize: seriesCoverSize,
    nameFontSize,
    nameLineHeight,
    metaFontSize,
    pathFontSize,
    barHeight,
  } = metrics;
  const infoLevel = getInfoLevel(seriesSize);
  const baseFontSize = getFontSizeForLevel(seriesSize);

  // Số con trực tiếp của mỗi bộ (để hiển thị "N bộ nhỏ" mà không gọi getChildren cho từng thẻ).
  const childCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const s of seriesList) {
      if (s.parentId) map[s.parentId] = (map[s.parentId] ?? 0) + 1;
    }
    return map;
  }, [seriesList]);

  // Danh sách bộ con trong nháp (con hiện có trừ con bị gỡ, cộng con thêm).
  const formChildren = useMemo(() => {
    if (!editingSeriesId) return [] as MangaSeries[];
    const removedSet = new Set(formRemovedChildIds);
    const result: MangaSeries[] = [];
    for (const c of getChildren(editingSeriesId)) {
      if (!removedSet.has(c.id)) result.push(c);
    }
    for (const id of formAddedChildIds) {
      const s = seriesList.find((x) => x.id === id);
      if (s && !result.some((r) => r.id === id)) result.push(s);
    }
    return sortByName(result, detailSortDirection);
  }, [editingSeriesId, seriesList, formRemovedChildIds, formAddedChildIds, detailSortDirection]);

  // Bộ đủ điều kiện làm cha (trừ chính nó và mọi con cháu, kể cả con đang thêm trong nháp).
  const parentCandidates = useMemo(() => {
    if (!editingSeriesId) return [] as MangaSeries[];
    return getEligibleParents(editingSeriesId, seriesList, formAddedChildIds);
  }, [editingSeriesId, seriesList, formAddedChildIds]);

  // Bộ đủ điều kiện làm con (trừ chính nó, tổ tiên, cha đang chọn trong nháp, và con hiện có).
  const childCandidates = useMemo(() => {
    if (!editingSeriesId) return [] as MangaSeries[];
    return getEligibleChildren(editingSeriesId, seriesList, {
      draftParentId: formGroupId,
      removedChildIds: formRemovedChildIds,
      addedChildIds: formAddedChildIds,
    });
  }, [editingSeriesId, seriesList, formGroupId, formRemovedChildIds, formAddedChildIds]);

  // Bộ đang sửa (baseline lưới form) — không lưu bản sao danh sách tập, chỉ tham chiếu seriesList.
  const editingBaseline = useMemo(
    () => (editingSeriesId ? seriesList.find((s) => s.id === editingSeriesId) ?? null : null),
    [editingSeriesId, seriesList],
  );
  const editingBaselineRef = useRef<MangaSeries | null>(null);
  editingBaselineRef.current = editingBaseline;

  // "Đang lọc" = đang lọc theo tag hoặc theo nhóm. Tìm kiếm đi nhánh renderSearchResults riêng nên không tính ở đây.
  const isFiltering = selectedFilterTags.length > 0 || tagFilter !== 'all' || hasGroupFilter(selectedGroupMask);

  // Đường dẫn "thuộc X › Y" cho một bộ (bỏ chính nó); null nếu bộ ở gốc.
  const pathTextFor = (id: string): string | null =>
    getCompactPath(id, seriesList, { includeSelf: false, leading: 'thuộc ' });

  // Breadcrumb và danh sách con của bộ đang xem chi tiết (suy trực tiếp từ seriesList).
  const detailPath = useMemo(
    () => (selectedId ? getPath(selectedId, seriesList) : []),
    [selectedId, seriesList],
  );

  const detailChildren = useMemo(() => {
    if (!selectedId) return [] as MangaSeries[];
    return sortByName(getChildren(selectedId), detailSortDirection);
  }, [selectedId, seriesList, detailSortDirection]);

  // Các id cần viền vàng trên lưới: bộ bị chạm + mọi tổ tiên (để bộ gốc sáng khi hậu duệ bị chạm).
  const touchedHighlightIds = useMemo(
    () => getHighlightedSeriesIds(pendingTouched.seriesIds, seriesList),
    [pendingTouched, seriesList],
  );

  // Tập thường/đặc biệt bị chạm của ĐÚNG bộ đang mở (đọc lại khi đổi bộ qua điều hướng lồng).
  const detailHighlight = useMemo(() => {
    const touched = pendingTouched.chapters.get(selectedId ?? '');
    return {
      chapterNumbers: touched?.numbers ?? EMPTY_NUMBER_SET,
      specialIds: touched?.specialIds ?? EMPTY_STRING_SET,
    };
  }, [pendingTouched, selectedId]);

  const copyImageToAppStorage = async (uri: string) => {
    const extension = uri.split('.').pop()?.split('?')[0] || 'jpg';
    const destination = `${FileSystem.documentDirectory}manga-image-${Date.now()}.${extension}`;
    await FileSystem.copyAsync({ from: uri, to: destination });
    return destination;
  };

  const savePickedImage = async (kind: 'cover' | 'gallery', uri: string) => {
    const storedUri = await copyImageToAppStorage(uri);
    const cur: MangaSeries[] = getSeriesList();
    const nextList: MangaSeries[] = cur.map((series) => {
      if (series.id !== selectedId) return series;
      if (kind === 'cover') return { ...series, coverImageUri: storedUri };
      const gallery = series.galleryImageUris || [];
      if (gallery.length >= 4) {
        Alert.alert('Đã đủ ảnh phụ', 'Mỗi bộ truyện chỉ được có tối đa 4 ảnh phụ.');
        return series;
      }
      return { ...series, galleryImageUris: [...gallery, storedUri] };
    });
    record('Lưu ảnh bộ truyện', nextList, { history: 'none' });
    setSelectedImageUri(storedUri);
  };

  const resolveImageSize = (uri: string, width?: number, height?: number) =>
    new Promise<{ width: number; height: number }>((resolve) => {
      if (width && height) {
        resolve({ width, height });
        return;
      }
      Image.getSize(
        uri,
        (w, h) => resolve({ width: w, height: h }),
        () => resolve({ width: 0, height: 0 }),
      );
    });

  const pickSeriesImage = async (kind: 'cover' | 'gallery') => {
    if (!selectedId) return;
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Cần quyền truy cập ảnh', 'Hãy cho phép ứng dụng truy cập thư viện ảnh để chọn ảnh.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 1,
    });
    if (result.canceled || !result.assets[0]?.uri) return;
    const asset = result.assets[0];

    if (kind === 'gallery') {
      await savePickedImage('gallery', asset.uri);
      return;
    }

    const { width, height } = await resolveImageSize(asset.uri, asset.width, asset.height);
    if (width <= 0 || height <= 0) {
      Alert.alert('Không đọc được ảnh', 'Không thể xác định kích thước ảnh. Vui lòng chọn ảnh khác.');
      return;
    }
    setCropSource({ uri: asset.uri, width, height });
  };

  const handleCropConfirm = async (resultUri: string) => {
    setCropSource(null);
    await savePickedImage('cover', resultUri);
    // Dọn file tạm do expo-image-manipulator tạo (best effort).
    try {
      await FileSystem.deleteAsync(resultUri, { idempotent: true });
    } catch {
      // bỏ qua lỗi dọn dẹp
    }
  };

  const removeSeriesImage = (kind: 'cover' | 'gallery', uri?: string) => {
    if (!selectedId) return;
    const cur: MangaSeries[] = getSeriesList();
    const nextList: MangaSeries[] = cur.map((series) => {
      if (series.id !== selectedId) return series;
      if (kind === 'cover') return { ...series, coverImageUri: undefined };
      return { ...series, galleryImageUris: (series.galleryImageUris || []).filter((item) => item !== uri) };
    });
    record('Xóa ảnh bộ truyện', nextList, { history: 'none' });
  };

  // Xóa ảnh đại diện trong form sửa: hộp xác nhận ngắn trước khi gọi removeSeriesImage('cover')
  // (ghi ngay qua kênh history:'none', không nháp/viền vàng/lịch sử).
  const confirmRemoveCover = () => {
    Alert.alert(
      'Xóa ảnh đại diện',
      'Bạn có chắc muốn xóa ảnh đại diện của bộ truyện này?',
      [
        { text: 'Hủy', style: 'cancel' },
        { text: 'Xóa ảnh', style: 'destructive', onPress: () => removeSeriesImage('cover') },
      ],
    );
  };

  const handleDeleteSeries = (id: string) => {
    const summary = getDeleteSummary(id, seriesList);
    if (!summary.found) return;

    const performDelete = (deleteChildren: boolean) => {
      const result = deleteSeries(id, { deleteChildren });
      if (!result.ok) {
        Alert.alert('Không thể xóa', result.error ?? groupErrorToMessage(result.code ?? 'not-found'));
        return;
      }

      const deletedIds = new Set(
        seriesList.filter((s) => !result.seriesList.some((r) => r.id === s.id)).map((s) => s.id),
      );

      // Dọn ngăn xếp điều hướng: gỡ mọi id đã xóa, bỏ qua id không còn tồn tại.
      let nextStack = detailStack.filter((stackId) => !deletedIds.has(stackId));
      while (nextStack.length > 0 && !result.seriesList.some((s) => s.id === nextStack[nextStack.length - 1])) {
        nextStack = nextStack.slice(0, -1);
      }
      if (nextStack.length === 0) {
        if (returnToDraft) setShowDraftPanel(true);
        goToMainScreen();
      } else {
        setDetailStack(nextStack);
        setSelectedId(nextStack[nextStack.length - 1]);
        setChapterFilter('all');
      }

      // Đóng modal chỉnh sửa nếu đang mở cho một bộ đã xóa và reset nháp liên quan.
      if (editingSeriesId && deletedIds.has(editingSeriesId)) {
        setShowCreateModal(false);
        resetCreateForm();
      }
    };

    if (summary.directChildren === 0) {
      Alert.alert(
        'Xác nhận xóa',
        `Bạn có chắc muốn xóa bộ truyện "${summary.name}"? Hành động này không thể hoàn tác.`,
        [
          { text: 'Hủy', style: 'cancel' },
          { text: 'Xóa', style: 'destructive', onPress: () => performDelete(false) },
        ],
      );
      return;
    }

    const keepNote = summary.newParentName
      ? `Nếu chọn "Chỉ xóa bộ này", ${summary.directChildren} bộ con trực tiếp sẽ chuyển lên "${summary.newParentName}".`
      : 'Nếu chọn "Chỉ xóa bộ này", các bộ con trực tiếp sẽ thành bộ độc lập.';

    Alert.alert(
      'Xác nhận xóa',
      `Bộ "${summary.name}" có ${summary.directChildren} bộ con trực tiếp và ${summary.descendants} bộ con cháu.\n\n${keepNote}`,
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: `Xóa cả ${summary.descendants} bộ con cháu`,
          style: 'destructive',
          onPress: () => performDelete(true),
        },
        { text: 'Chỉ xóa bộ này', onPress: () => performDelete(false) },
      ],
    );
  };

  const goToMainScreen = useCallback(() => {
    setScreen('main');
    setSelectedId(null);
    setDetailStack([]);
    setReturnToDraft(false);
    setShowCreateModal(false);
    setShowFilterModal(false);
    // Phục hồi vị trí cuộn sau khi overlay chi tiết được tháo khỏi giao diện
    setTimeout(() => {
      gridScrollRef.current?.scrollTo({ y: scrollOffsetRef.current, animated: false });
    }, 50);
  }, []);

  // Mở chi tiết bắt đầu một ngăn xếp mới [id].
  const openDetail = (id: string) => {
    setDetailStack([id]);
    setSelectedId(id);
    setChapterFilter('all');
    setScreen('detail');
  };

  // Mở chi tiết bộ từ trang Nháp: ẩn panel (nháp nguyên vẹn, KHÔNG gọi exitDraft*),
  // ghi nhớ returnToDraft để khi đóng chi tiết sẽ mở lại Nháp.
  const handleOpenSeriesFromDraft = (seriesId: string) => {
    if (!seriesList.some((s) => s.id === seriesId)) return;
    setReturnToDraft(true);
    setShowDraftPanel(false);
    openDetail(seriesId);
  };

  // Bật/tắt bit nhãn Nhóm (1..5) cho Bộ lọc; dùng setState dạng hàm để tham chiếu ổn định.
  const handleToggleGroup = useCallback((tag: number) => {
    setSelectedGroupMask((prev) => toggleGroupBit(prev, tag));
  }, []);

  // Đóng modal Bộ lọc (tham chiếu ổn định cho React.memo).
  const handleCloseFilterModal = useCallback(() => setShowFilterModal(false), []);

  // Chạm đúp một chip tag đang lọc (hai lần chạm cùng chip trong <= 300ms) → bỏ riêng tag đó.
  // Chạm một lần không làm gì. Chỉ bỏ lọc, không đổi dữ liệu.
  const handleChipTap = (tag: string) => {
    const now = Date.now();
    const last = lastChipTapRef.current;
    if (last.tag === tag && now - last.time <= 300) {
      setSelectedFilterTags((prev) => prev.filter((t) => t !== tag));
      lastChipTapRef.current = { tag: '', time: 0 };
      return;
    }
    lastChipTapRef.current = { tag, time: now };
  };

  // Chọn bộ truyện từ modal Bộ lọc: mở chi tiết rồi đóng modal.
  const handleFilterSelectSeries = useCallback((id: string) => {
    setDetailStack([id]);
    setSelectedId(id);
    setChapterFilter('all');
    setScreen('detail');
    setShowFilterModal(false);
  }, []);

  // Đẩy thêm id vào ngăn xếp (đi sâu vào con / tổ tiên qua breadcrumb).
  const pushDetail = (id: string) => {
    setDetailStack((prev) => [...prev, id]);
    setSelectedId(id);
    setChapterFilter('all');
    setScreen('detail');
  };

  // Lấy ra một id khỏi ngăn xếp; bỏ qua id không còn tồn tại; hết thì về main.
  const handleDetailBack = useCallback(() => {
    const rest = detailStack.slice(0, -1);
    let next = rest;
    while (next.length > 0 && !seriesList.some((s) => s.id === next[next.length - 1])) {
      next = next.slice(0, -1);
    }
    if (next.length === 0) {
      if (returnToDraft) setShowDraftPanel(true);
      goToMainScreen();
      return;
    }
    setDetailStack(next);
    setSelectedId(next[next.length - 1]);
    setChapterFilter('all');
  }, [detailStack, seriesList, goToMainScreen, returnToDraft]);

  useEffect(() => {
    const unsubscribe = (navigation as any).addListener('tabPress', () => {
      goToMainScreen();
    });
    return unsubscribe;
  }, [navigation, goToMainScreen]);

  useEffect(() => {
    const unsubscribe = (navigation as any).addListener('focus', () => {
      beginSession();
    });
    return unsubscribe;
  }, [navigation, beginSession]);

  // Nút thoát: nếu có thay đổi chưa chốt thì hỏi Lưu/Hủy, ngược lại thoát ngay.
  const requestExit = useCallback(() => {
    if (exitLockRef.current) return;
    exitLockRef.current = true;
    setExitRequested(true);
  }, []);

  // Bấm tab Nháp: đang bật → tạm tắt (pauseDraft tự tắt hẳn nếu hết nháp);
  // tắt hẳn hoặc tạm tắt → bật lại (giữ nhóm).
  const handleToggleDraft = useCallback(() => {
    if (draftMode) {
      pauseDraft();
      return;
    }
    setDraftModeOn();
  }, [draftMode, pauseDraft, setDraftModeOn]);

  // Cập nhật tham chiếu handleToggleDraft mới nhất (draftMode thay đổi) cho effect bên dưới.
  handleToggleDraftRef.current = handleToggleDraft;

  // Phản hồi yêu cầu bật/tắt Nháp từ nút Nháp trên thanh tab (route giả "draft").
  useEffect(() => {
    if (draftRequestCount === handledDraftToggleRef.current) return;
    handledDraftToggleRef.current = draftRequestCount;
    setReturnToDraft(false);
    handleToggleDraftRef.current?.();
  }, [draftRequestCount]);

  // Phản hồi yêu cầu mở bảng Nháp (nhấn giữ tab Nháp).
  useEffect(() => {
    if (draftPanelRequestCount === handledDraftPanelRef.current) return;
    handledDraftPanelRef.current = draftPanelRequestCount;
    setReturnToDraft(false);
    if (countDraft > 0) setShowDraftPanel(true);
  }, [draftPanelRequestCount, countDraft]);

  // Hộp thoại Back khi đang có nháp (đặc tả 5). Chạm ra ngoài = ở lại app.
  const showExitDraftDialog = useCallback(() => {
    Alert.alert(
      'Đang ở chế độ Nháp',
      `Còn ${countDraft} mục nháp chưa chốt. Bạn muốn thoát như thế nào?`,
      [
        { text: 'Giữ nháp & thoát', onPress: () => requestExit() },
        {
          text: 'Áp dụng & thoát',
          onPress: () => {
            exitDraftApply();
            requestExit();
          },
        },
        {
          text: 'Xóa nháp & thoát',
          style: 'destructive',
          onPress: () => {
            exitDraftDiscard();
            requestExit();
          },
        },
      ],
      { cancelable: true, onDismiss: () => {} },
    );
  }, [countDraft, exitDraftApply, exitDraftDiscard, requestExit]);

  // Handle Android hardware back button: detail -> quay lại màn trước; màn main -> hệ thống thoát app (Back không đổi dữ liệu).
  // Chỉ đăng ký khi Home đang được focus để không xử lý Back ngầm ở tab/màn khác.
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'android') return;

      const onBackPress = () => {
        if (screen === 'detail') {
          handleDetailBack();
          return true;
        }
        if (draftMode && countDraft > 0) {
          showExitDraftDialog();
          return true;
        }
        return false; // allow default behavior (exit app)
      };
      const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
      return () => sub.remove();
    }, [screen, handleDetailBack, draftMode, countDraft, showExitDraftDialog]),
  );

  // Sau khi commit/discard đã render (dataRef autosave đã mới), flush rồi mới thoát.
  // Lỗi lưu thì KHÔNG thoát và báo lỗi (cho phép thử lại).
  useEffect(() => {
    if (!exitRequested) return;
    (async () => {
      try {
        await flushNow();
        BackHandler.exitApp();
      } catch (error) {
        if (__DEV__) console.error('Flush failed on exit:', error);
        Alert.alert('Lỗi lưu', 'Không thể lưu dữ liệu. Vui lòng thử lại.');
        exitLockRef.current = false;
        setExitRequested(false);
      }
    })();
  }, [exitRequested, flushNow]);

  const allTags = useMemo(() => {
    const tags = new Set<string>();
    seriesList.forEach((s) => (s.tags || []).forEach((t) => t && tags.add(t)));
    seriesList.forEach((s) => s.chapters.forEach((ch) => (ch.tags || []).forEach((t) => t && tags.add(t))));
    return Array.from(tags);
  }, [seriesList]);

  const getMatchingCountForTags = useCallback(
    (testTags: string[], mode: 'any' | 'all', missingOnly: boolean) => {
      let count = 0;
      seriesList.forEach((series) => {
        if (!matchesGroupMask(series, selectedGroupMask)) return;
        if (missingOnly) {
          const missing = series.chapters.filter((c) => c.status === 'missing');
          if (missing.length === 0) return;
          let includeSeries = true;
          if (testTags.length > 0) {
            const seriesTagsMatch = tagsMatch(series.tags, testTags, mode);
            const chapterTagsMatch = missing.some((ch) => tagsMatch(ch.tags, testTags, mode));
            includeSeries = seriesTagsMatch || chapterTagsMatch;
          }
          if (!includeSeries) return;

          const displayedMissing = testTags.length > 0
            ? (tagsMatch(series.tags, testTags, mode) ? missing : missing.filter((ch) => tagsMatch(ch.tags, testTags, mode)))
            : missing;
          count += displayedMissing.length;
        } else {
          const chaptersToShow = testTags.length > 0
            ? (tagsMatch(series.tags, testTags, mode) ? series.chapters : series.chapters.filter((ch) => tagsMatch(ch.tags, testTags, mode)))
            : series.chapters;
          count += chaptersToShow.length;
        }
      });
      return count;
    },
    [seriesList, selectedGroupMask],
  );

  const dimmedUngroupedTags = useMemo(() => {
    const dimmedSet = new Set<string>();
    if (filterMatchMode !== 'all' || selectedFilterTags.length === 0) {
      return dimmedSet;
    }

    for (const tag of allTags) {
      if (selectedFilterTags.includes(tag)) continue;
      const testTags = [...selectedFilterTags, tag];
      const resultCount = getMatchingCountForTags(testTags, 'all', showMissingPanel);
      if (resultCount === 0) {
        dimmedSet.add(tag);
      }
    }
    return dimmedSet;
  }, [filterMatchMode, selectedFilterTags, allTags, showMissingPanel, selectedGroupMask, getMatchingCountForTags]);

  const filteredSeries = useMemo(() => {
    const activeTags = selectedFilterTags.length > 0 ? selectedFilterTags : (tagFilter === 'all' ? [] : [tagFilter]);
    const groupActive = hasGroupFilter(selectedGroupMask);
    const filtered = seriesList.filter((series) => {
      // Điều kiện Nhóm (AND với lọc tag): chỉ xét nhãn của CHÍNH bộ, không kế thừa cha/con.
      if (groupActive && !matchesGroupMask(series, selectedGroupMask)) return false;

      if (activeTags.length > 0) {
        // Đang lọc theo tag: hiện phẳng bộ khớp; bộ chứa thuần không có tập/tag nên ẩn (giữ nguyên quy tắc cũ).
        if (series.isGroup === true) return false;
        const seriesTagsMatch = tagsMatch(series.tags, activeTags, filterMatchMode);
        const chapterTagsMatch = series.chapters.some((ch) => tagsMatch(ch.tags, activeTags, filterMatchMode));
        return seriesTagsMatch || chapterTagsMatch;
      }
      if (groupActive) {
        // Chỉ lọc nhóm: hiện phẳng bộ khớp nhãn (kể cả bộ lớn theo nhãn của chính nó).
        return true;
      }
      // Không lọc: chỉ hiện bộ cấp gốc.
      return !series.parentId;
    });
    return homeSortMode === 'abc' ? sortByName(filtered, homeSortDirection) : filtered;
  }, [seriesList, tagFilter, selectedFilterTags, filterMatchMode, selectedGroupMask, homeSortMode, homeSortDirection]);

  // Enhanced search results: matching series + matching special chapters + matching regular chapters (by number).
  const searchResults = useMemo(() => {
    const query = searchQuery.toLowerCase().trim();
    if (!query) return null;

    // Tìm theo tên bộ: giữ NGUYÊN cách cũ (hạ thường, không bỏ dấu) để không làm mất kết quả theo tên.
    const rawMatchingSeries = seriesList.filter((series) =>
      series.name.toLowerCase().includes(query),
    );
    const matchingSeries =
      homeSortMode === 'abc' ? sortByName(rawMatchingSeries, homeSortDirection) : rawMatchingSeries;

    const rawMatchingSpecialChapters = seriesList.flatMap((series) =>
      (series.specialChapters || [])
        .filter((chapter) => chapter.name.toLowerCase().includes(query))
        .map((chapter) => ({ series, chapter })),
    );
    const matchingSpecialChapters =
      homeSortMode === 'abc'
        ? sortByKey(rawMatchingSpecialChapters, (x) => x.chapter.name, (x) => x.chapter.id, homeSortDirection)
        : rawMatchingSpecialChapters;

    // Khối bổ sung: tìm tập thường theo số. Không thay thế tìm tên ở trên.
    const parsed = parseSearchQuery(searchQuery);
    let matchingRegularChapters: { series: MangaSeries; chapterNumber: number; status: ChapterStatus }[] = [];
    let regularHiddenCount = 0;
    if (parsed) {
      const seriesById = new Map(seriesList.map((s) => [s.id, s]));
      const matches = findChapterMatches(seriesList, parsed, {
        nameMatches: (series) => normalizeQueryText(series.name).includes(parsed.namePart),
      });
      const capped = capMatches(matches, REGULAR_SEARCH_CAP);
      matchingRegularChapters = capped.shown.flatMap((m) => {
        const series = seriesById.get(m.seriesId);
        return series ? [{ series, chapterNumber: m.chapterNumber, status: m.status }] : [];
      });
      regularHiddenCount = capped.hiddenCount;
    }

    return { matchingSeries, matchingSpecialChapters, matchingRegularChapters, regularHiddenCount };
  }, [seriesList, searchQuery, homeSortMode, homeSortDirection]);

  const selectedSeries = useMemo(
    () => seriesList.find((s) => s.id === selectedId) ?? null,
    [seriesList, selectedId],
  );

  // Khi bảng Nháp mở trên màn chi tiết, "Xóa nháp" có thể làm mất bộ đang xem
  // (selectedSeries = null trong khi screen vẫn 'detail'). Dọn ngăn xếp điều hướng:
  // bỏ các id không còn tồn tại; rỗng thì về main, còn thì về id cuối và reset bộ lọc tập.
  useEffect(() => {
    if (screen !== 'detail' || !selectedId) return;
    if (seriesList.some((s) => s.id === selectedId)) return;
    const nextStack = detailStack.filter((id) => seriesList.some((s) => s.id === id));
    if (nextStack.length === 0) {
      goToMainScreen();
      return;
    }
    setDetailStack(nextStack);
    setSelectedId(nextStack[nextStack.length - 1]);
    setChapterFilter('all');
  }, [screen, selectedId, detailStack, seriesList, goToMainScreen]);

  const filteredChapters = useMemo(() => {
    if (!selectedSeries) return [];
    return filterByChapterFilter(selectedSeries.chapters, chapterFilter);
  }, [selectedSeries, chapterFilter]);

  useEffect(() => {
    const total = parseInt(formTotal, 10);
    if (isNaN(total) || total <= 0) {
      setPreviewChapters([]);
      return;
    }

    const capped = Math.min(total, 200);
    setPreviewChapters((prev) => {
      const statusMap = new Map(prev.map((ch) => [ch.number, ch.status]));
      return Array.from({ length: capped }, (_, i) => {
        const number = i + 1;
        return {
          number,
          status: statusMap.get(number) ?? 'missing',
        };
      });
    });
  }, [formTotal]);

  const openEditSeriesModal = (series: MangaSeries) => {
    setEditingSeriesId(series.id);
    setFormName(series.name);
    setFormTotal(String(series.totalChapters));
    setFormSelectedTagChips(series.tags || []);
    setFormNewTags('');
    setFormOverrides(createEmptyOverrides());

    const isGroup = series.isGroup === true;
    setFormIsGroup(isGroup);
    setFormGroupTag(getGroupTag(series));
    setFormGroupId(series.parentId ?? null);
    setFormOriginalParentId(series.parentId ?? null);
    setFormNewGroupName('');
    setFormAddedChildIds([]);
    setFormRemovedChildIds([]);
    setPickerMode(null);

    const initialVals: { [groupId: string]: string } = {};
    attributeGroups.forEach((group) => {
      const groupTagSet = new Set(group.tags.map((t) => t.toLowerCase()));
      const matchingTag = (series.tags || []).find((t) => groupTagSet.has(t.toLowerCase()));
      if (matchingTag) {
        initialVals[group.id] = matchingTag;
      }
    });
    setFormGroupValues(initialVals);
    setOpenGroupDropdownId(null);
    setShowCreateModal(true);
  };

  const resetCreateForm = () => {
    setFormName('');
    setFormTotal('');
    setFormSelectedTagChips([]);
    setFormNewTags('');
    setPreviewChapters([]);
    setFormOverrides(createEmptyOverrides());
    setEditingSeriesId(null);
    setFormGroupValues({});
    setOpenGroupDropdownId(null);
    setFormGroupId(null);
    setFormNewGroupName('');
    setFormIsGroup(false);
    setFormGroupTag(DEFAULT_GROUP_TAG);
    setFormOriginalParentId(null);
    setFormAddedChildIds([]);
    setFormRemovedChildIds([]);
    setPickerMode(null);
    setCreateParentId(null);
    setCreateRelation(null);
  };

  // Đọc giá trị mới nhất khi bấm "+" mà không cần thêm phụ thuộc vào useEffect dưới.
  const createCtxRef = useRef({ screen, showCreateModal, selectedSeries, seriesList });
  createCtxRef.current = { screen, showCreateModal, selectedSeries, seriesList };

  // Phản hồi yêu cầu tạo bộ từ nút "+" trên thanh tab (route giả "add").
  useEffect(() => {
    if (createRequestCount === handledCreateRef.current) return;
    handledCreateRef.current = createRequestCount;
    const ctx = createCtxRef.current;
    if (ctx.showCreateModal) return;
    if (ctx.screen === 'main') {
      resetCreateForm();
      setShowCreateModal(true);
      return;
    }
    const source = ctx.selectedSeries;
    const computed = source ? computeCreateParentId(source.id, ctx.seriesList) : null;
    if (!source || !computed || !computed.ok) {
      Alert.alert('', 'Không tìm thấy bộ đang mở. Hãy quay về danh sách chính để thêm bộ truyện.');
      return;
    }
    resetCreateForm();
    setCreateParentId(computed.parentId);
    setCreateRelation(computed.relation);
    setShowCreateModal(true);
  }, [createRequestCount]);

  // Chọn một bộ cha có sẵn trong nháp (so sánh theo parentId GỐC lúc mở modal).
  const handleSelectParent = (groupId: string) => {
    const groupName = seriesList.find((s) => s.id === groupId)?.name ?? '';
    const applySelect = () => {
      setFormGroupId(groupId);
      setFormNewGroupName('');
      setPickerMode(null);
    };

    if (formOriginalParentId && formOriginalParentId !== groupId) {
      const originalGroupName = seriesList.find((s) => s.id === formOriginalParentId)?.name ?? '';
      Alert.alert(
        'Xác nhận chuyển bộ',
        `Bộ "${formName.trim()}" đang thuộc "${originalGroupName}". Chuyển sang "${groupName}"?`,
        [
          { text: 'Hủy', style: 'cancel' },
          { text: 'Chuyển', onPress: applySelect },
        ],
      );
    } else {
      applySelect();
    }
  };

  // Chọn một bộ làm con trong nháp (so sánh theo parentId GỐC của bộ đó).
  const handleSelectChild = (childId: string) => {
    const child = seriesList.find((s) => s.id === childId);
    const childName = child?.name ?? '';
    const currentName = formName.trim();
    const childOriginalParentId = child?.parentId ?? null;

    const applyAdd = () => {
      setFormRemovedChildIds((prev) => prev.filter((id) => id !== childId));
      setFormAddedChildIds((prev) => {
        const isExistingChild = getChildren(editingSeriesId ?? '').some((c) => c.id === childId);
        if (isExistingChild) return prev;
        return prev.includes(childId) ? prev : [...prev, childId];
      });
      setPickerMode(null);
    };

    if (childOriginalParentId && childOriginalParentId !== editingSeriesId) {
      const parentName = seriesList.find((s) => s.id === childOriginalParentId)?.name ?? '';
      Alert.alert(
        'Xác nhận chuyển bộ',
        `Bộ "${childName}" đang thuộc "${parentName}". Chuyển sang "${currentName}"?`,
        [
          { text: 'Hủy', style: 'cancel' },
          { text: 'Chuyển', onPress: applyAdd },
        ],
      );
    } else {
      applyAdd();
    }
  };

  // Gỡ một con khỏi nháp (con mới thêm thì bỏ khỏi danh sách thêm; con có sẵn thì đánh dấu gỡ).
  const handleRemoveChild = (childId: string) => {
    setFormAddedChildIds((prev) => (prev.includes(childId) ? prev.filter((id) => id !== childId) : prev));
    setFormRemovedChildIds((prev) => {
      const isExistingChild = getChildren(editingSeriesId ?? '').some((c) => c.id === childId);
      if (isExistingChild && !prev.includes(childId)) return [...prev, childId];
      return prev;
    });
  };

  // Tạo bộ lớn mới trong nháp (chưa ghi; chỉ lưu tên để xử lý khi bấm Lưu).
  const handleCreateGroupDraft = (name: string) => {
    const applyCreate = () => {
      setFormNewGroupName(name);
      setFormGroupId(null);
      setPickerMode(null);
    };

    if (formOriginalParentId) {
      const originalGroupName = seriesList.find((s) => s.id === formOriginalParentId)?.name ?? '';
      Alert.alert(
        'Xác nhận chuyển bộ',
        `Bộ "${formName.trim()}" đang thuộc "${originalGroupName}". Chuyển sang "${name}"?`,
        [
          { text: 'Hủy', style: 'cancel' },
          { text: 'Chuyển', onPress: applyCreate },
        ],
      );
    } else {
      applyCreate();
    }
  };

  const handleSaveSeries = () => {
    const name = formName.trim();
    const total = parseTotalInput(formTotal);
    const newTags = formNewTags.split(',').map((t) => t.trim()).filter(Boolean);

    // Collect values from attribute group inputs
    const groupValuesToSave: { groupId: string; value: string }[] = [];
    Object.entries(formGroupValues).forEach(([groupId, val]) => {
      const trimmed = val.trim();
      if (trimmed) {
        groupValuesToSave.push({ groupId, value: trimmed });
      }
    });
    const extraGroupTags = groupValuesToSave.map((item) => item.value);

    const tags = Array.from(new Set([...(formSelectedTagChips || []), ...newTags, ...extraGroupTags]));

    const isGroup = formIsGroup;

    if (!name) {
      Alert.alert(
        'Thiếu thông tin',
        isGroup ? groupErrorToMessage('empty-name') : 'Vui lòng nhập tên truyện.',
      );
      return;
    }

    // Bộ thường cho phép 0 tập: ô trống = 0, hợp lệ (chỉ cần tên).

    const existing = editingSeriesId ? seriesList.find((s) => s.id === editingSeriesId) : undefined;
    if (editingSeriesId && !existing) {
      Alert.alert('Lỗi', 'Không tìm thấy bộ truyện.');
      return;
    }

    // Số tập thường "đã có" bị rơi khi giảm total (chỉ nhánh SỬA bộ thường).
    const dropped = editingSeriesId && !isGroup ? countOwnedChaptersDropped(existing?.chapters, total) : 0;

    // Số ô tập đã thay đổi trong lưới (thường + đặc biệt), không tính ô cut và ô mới chưa chạm.
    const changedCellCount = editingSeriesId && !isGroup
      ? (() => {
          const c = countChangedCells(existing?.chapters ?? [], existing?.specialChapters, total, formOverrides);
          return c.regular + c.special;
        })()
      : 0;

    // Giữ nguyên hành vi xem trước: tập MỚI (số không có trong existing) lấy trạng thái
    // từ previewChapters nếu người dùng đã đổi trong form.
    const withPreview = (chapters: Chapter[], existingChapters: Chapter[]): Chapter[] =>
      chapters.map((c) => {
        if (existingChapters.some((e) => e.number === c.number)) return c;
        const preview = previewChapters.find((p) => p.number === c.number);
        return preview ? { ...c, status: preview.status } : c;
      });

    const doSave = () => {
      // Auto update attribute groups to include newly typed tags (chỉ áp dụng cho bộ thường)
      if (!isGroup && groupValuesToSave.length > 0) {
        setAttributeGroups((prevGroups) =>
          prevGroups.map((g) => {
            const itemsForGroup = groupValuesToSave.filter((item) => item.groupId === g.id);
            if (itemsForGroup.length === 0) return g;
            const newTagsToAdd = itemsForGroup
              .map((item) => item.value)
              .filter((val) => !g.tags.some((existing) => existing.toLowerCase() === val.toLowerCase()));
            if (newTagsToAdd.length === 0) return g;
            return { ...g, tags: [...g.tags, ...newTagsToAdd] };
          }),
        );
      }

      // ---- Dựng danh sách nháp (bộ chứa thuần chỉ đổi tên, không đụng chapters/total/tags/ảnh) ----
      let workingList: MangaSeries[];
      let savedSeries: MangaSeries;
      let tagChanged = false;

      if (editingSeriesId) {
        const ex = existing!;
        // Nhãn nhóm là "dính": chỉ đổi qua setSeriesGroupTag (history 'none'), không đi vào record.
        tagChanged = formGroupTag !== getGroupTag(ex);
        if (isGroup) {
          const duplicate = seriesList.find(
            (s) =>
              s.isGroup === true &&
              s.id !== editingSeriesId &&
              s.name.toLowerCase() === name.toLowerCase(),
          );
          if (duplicate) {
            Alert.alert('Tên không hợp lệ', groupErrorToMessage('duplicate-name'));
            return;
          }
          savedSeries = { ...ex, name };
        } else {
          const applied = applyOverrides(ex, total, formOverrides);
          savedSeries = {
            ...ex,
            name,
            totalChapters: total,
            tags: tags.length ? tags : ex.tags ?? [],
            chapters: applied.chapters,
            ...(applied.specialChapters !== undefined ? { specialChapters: applied.specialChapters } : {}),
          } as MangaSeries;
        }
        workingList = seriesList.map((s) => (s.id === editingSeriesId ? savedSeries : s));
      } else {
        const newId = generateId();
        if (createParentId != null) {
          const parentExists = seriesList.some((s) => s.id === createParentId);
          if (!parentExists || isCyclic(newId, createParentId, seriesList)) {
            Alert.alert('Không thể tạo', 'Bộ cha không còn tồn tại hoặc thao tác tạo vòng lặp.');
            resetCreateForm();
            setShowCreateModal(false);
            return;
          }
        }
        savedSeries = {
          id: newId,
          name,
          totalChapters: total,
          tags: tags,
          groupTag: formGroupTag,
          ...(createParentId != null ? { parentId: createParentId } : {}),
          chapters: withPreview(buildChaptersForTotal([], total), []),
        } as MangaSeries;
        workingList = [savedSeries, ...seriesList];
      }

      // Áp dụng nháp cha/con (chỉ ở chế độ chỉnh sửa) trên CHÍNH workingList đang lưu.
      const groupDescriptionParts: string[] = [];

      if (editingSeriesId) {
        const applied = applyGroupDraft({
          seriesId: editingSeriesId,
          list: workingList,
          newGroupName: formNewGroupName || undefined,
          parentId: formGroupId,
          addedChildIds: formAddedChildIds,
          removedChildIds: formRemovedChildIds,
        });
        if (!applied.ok) {
          Alert.alert('Không thể lưu', groupErrorToMessage(applied.code ?? 'not-found'));
          return;
        }
        workingList = applied.seriesList;
        if (applied.parentDescription) groupDescriptionParts.push(applied.parentDescription);
        if (applied.removedCount > 0) groupDescriptionParts.push(`gỡ ${applied.removedCount} bộ nhỏ`);
        if (applied.addedCount > 0) groupDescriptionParts.push(`thêm ${applied.addedCount} bộ nhỏ`);
      }

      let details: string;
      let action: string;
      let label: string;
      if (isGroup) {
        details = `Chỉnh sửa bộ lớn "${name}"`;
        action = 'Edited group';
        label = 'Sửa bộ lớn';
      } else {
        details = editingSeriesId ? `Chỉnh sửa bộ truyện "${name}"` : `Tạo bộ truyện "${name}"`;
        action = editingSeriesId ? 'Edited series' : 'Created series';
        label = editingSeriesId ? 'Sửa bộ truyện' : 'Tạo bộ truyện';
      }
      if (groupDescriptionParts.length > 0) {
        details = `${details} · ${groupDescriptionParts.join(' · ')}`;
      }

      // Nhãn nhóm là "dính": thay đổi nhãn đi qua setSeriesGroupTag (history 'none'), KHÔNG đi vào
      // record(history:true), để khi đang Nháp không bị ép thành op nháp/gán nhóm nháp chỉ vì đổi nhãn.
      if (editingSeriesId && tagChanged) {
        // workingList giữ nguyên nhãn cũ (savedSeries dùng spread existing), nên so sánh bỏ qua nhãn
        // để biết có thay đổi THẬT nào khác ngoài nhãn hay không.
        const hasOtherChanges = !sameSeriesListIgnoringGroupTag(seriesList, workingList);
        if (hasOtherChanges) {
          // Ghi phần thay đổi khác (nhãn cũ) trước, rồi mới đổi nhãn (lời gọi sau thấy kết quả lời gọi trước).
          record(label, workingList, {
            history: true,
            historyAction: action,
            detail: details,
            historySeries: savedSeries,
          });
          setSeriesGroupTag(editingSeriesId, formGroupTag);
        } else {
          // Chỉ đổi nhãn: không ghi lịch sử.
          setSeriesGroupTag(editingSeriesId, formGroupTag);
        }
      } else {
        const saved = record(label, workingList, {
          history: true,
          historyAction: action,
          detail: details,
          historySeries: savedSeries,
        });
        if (!saved) {
          // Không ghi gì nếu thật sự không có thay đổi nào (no-op).
          resetCreateForm();
          setShowCreateModal(false);
          return;
        }
      }

      resetCreateForm();
      setShowCreateModal(false);
    };

    const proceedToSave = () => {
      // Nháp TẮT và có thay đổi tập trong lưới => xác nhận trước khi ghi (vẫn một lần record).
      if (!draftMode && changedCellCount > 0) {
        Alert.alert(
          `Có ${changedCellCount} thay đổi tập`,
          'Lưu các thay đổi trong lưới tập?',
          [
            { text: 'Hủy', style: 'cancel' },
            { text: 'Lưu', onPress: doSave },
          ],
        );
      } else {
        doSave();
      }
    };

    if (dropped > 0) {
      Alert.alert(
        'Giảm số tập thường',
        `Tổng số tập mới là ${total}. Việc này sẽ xóa các tập từ ${total + 1} trở đi, trong đó có ${dropped} tập đã có. Tiếp tục?`,
        [
          { text: 'Hủy', style: 'cancel' },
          { text: 'Tiếp tục', style: 'destructive', onPress: proceedToSave },
        ],
      );
    } else {
      proceedToSave();
    }
  };

  const handleTogglePreviewChapter = useCallback((chapterNumber: number) => {
    setPreviewChapters((prev) =>
      prev.map((ch) =>
        ch.number === chapterNumber
          ? { ...ch, status: ch.status === 'owned' ? 'missing' : 'owned' }
          : ch,
      ),
    );
  }, []);

  // Lưới tập của form SỬA bộ: chỉ ghi vào overrides; việc áp vào dữ liệu thật xảy ra khi bấm Lưu (applyOverrides trong doSave).
  const handleToggleRegularOverride = useCallback((number: number) => {
    const base = editingBaselineRef.current;
    const ch = base?.chapters.find((c) => c.number === number);
    const baselineCount = ch ? chapterCount(ch) : 0;
    setFormOverrides((prev) => toggleRegularOverride(prev, number, baselineCount));
  }, []);

  const handleToggleSpecialOverride = useCallback((id: string) => {
    const base = editingBaselineRef.current;
    const sp = base?.specialChapters?.find((c) => c.id === id);
    const baselineCount = sp ? specialChapterCount(sp) : 0;
    setFormOverrides((prev) => toggleSpecialOverride(prev, id, baselineCount));
  }, []);

  const handleSetRegularOverride = useCallback((number: number, count: number) => {
    const base = editingBaselineRef.current;
    const ch = base?.chapters.find((c) => c.number === number);
    const baselineCount = ch ? chapterCount(ch) : 0;
    setFormOverrides((prev) => setRegularOverride(prev, number, count, baselineCount));
  }, []);

  const handleSetSpecialOverride = useCallback((id: string, count: number) => {
    const base = editingBaselineRef.current;
    const sp = base?.specialChapters?.find((c) => c.id === id);
    const baselineCount = sp ? specialChapterCount(sp) : 0;
    setFormOverrides((prev) => setSpecialOverride(prev, id, count, baselineCount));
  }, []);

  // Mở modal điều chỉnh số lượng tập (thường)
  const handleOpenQuantityModalForChapter = useCallback((chapterNumber: number) => {
    if (!selectedId) return;
    const series = getSeriesList().find((s) => s.id === selectedId);
    if (!series) return;
    const chapter = series.chapters.find((ch) => ch.number === chapterNumber);
    const currentCount = chapter?.status === 'owned' ? chapter.count || 1 : 0;
    setQuantitySeriesId(selectedId);
    setQuantityTargetType('regular');
    setQuantityChapterNumber(chapterNumber);
    setQuantitySpecialId(null);
    setQuantityValue(Math.max(0, Math.min(99, currentCount)));
    setShowQuantityModal(true);
  }, [selectedId, getSeriesList]);

  // Mở modal điều chỉnh số lượng tập đặc biệt (đọc dữ liệu mới nhất từ getSeriesList).
  const openQuantityModalForSpecial = useCallback((seriesId: string, specialChapterId: string) => {
    const series = getSeriesList().find((s) => s.id === seriesId);
    if (!series) return; // không thấy bộ thì no-op
    const chapter = (series.specialChapters || []).find((ch) => ch.id === specialChapterId);
    const currentCount = chapter?.status === 'owned' ? chapter.count || 1 : 0;
    setQuantitySeriesId(seriesId);
    setQuantityTargetType('special');
    setQuantityChapterNumber(null);
    setQuantitySpecialId(specialChapterId);
    setQuantityValue(Math.max(0, Math.min(99, currentCount)));
    setShowQuantityModal(true);
  }, [getSeriesList]);

  // Chỉ mở modal cho tập đặc biệt từ màn chi tiết hiện tại.
  const handleOpenQuantityModalForSpecial = useCallback((specialChapterId: string) => {
    if (!selectedId) return;
    openQuantityModalForSpecial(selectedId, specialChapterId);
  }, [selectedId, openQuantityModalForSpecial]);

  // Tiêu đề modal: tên bộ truyện + gạch ngang + "tập" + số tập
  const getModalTitleText = () => {
    const series = quantitySeriesId ? seriesList.find((s) => s.id === quantitySeriesId) ?? null : null;
    if (!series) return '';
    let chapterIdentifier = '';
    if (quantityTargetType === 'regular' && quantityChapterNumber !== null) {
      chapterIdentifier = `tập ${quantityChapterNumber}`;
    } else if (quantityTargetType === 'special' && quantitySpecialId !== null) {
      const sp = (series.specialChapters || []).find((c) => c.id === quantitySpecialId);
      chapterIdentifier = `tập ${sp?.name || ''}`;
    }
    return `${series.name} - ${chapterIdentifier}`;
  };

  // Xác nhận thay đổi số lượng từ modal
  const handleConfirmQuantityModal = () => {
    if (!quantitySeriesId) return;
    const newCount = Math.max(0, Math.min(99, quantityValue));

    const cur: MangaSeries[] = getSeriesList();
    const series = cur.find((s) => s.id === quantitySeriesId);
    if (!series) return;

    let nextList: MangaSeries[] | null = null;
    let label = '';
    let action = '';
    let detail = '';

    if (quantityTargetType === 'regular' && quantityChapterNumber !== null) {
      const updated = setChapterCount(series, quantityChapterNumber, newCount);
      if (updated) {
        nextList = cur.map((s) => (s.id === quantitySeriesId ? updated : s));
        label = 'Đổi số lượng tập';
        action = 'Updated chapter quantity';
        detail = `Đổi số lượng tập ${quantityChapterNumber} thành ${newCount}`;
      }
    } else if (quantityTargetType === 'special' && quantitySpecialId !== null) {
      const sp = (series.specialChapters || []).find((c) => c.id === quantitySpecialId);
      const spName = sp?.name || 'tập đặc biệt';
      const updated = setSpecialChapterCount(series, quantitySpecialId, newCount);
      if (updated) {
        nextList = cur.map((s) => (s.id === quantitySeriesId ? updated : s));
        label = 'Đổi số lượng tập đặc biệt';
        action = 'Updated special chapter quantity';
        detail = `Đổi số lượng ${spName} thành ${newCount}`;
      }
    }

    if (nextList) {
      record(label, nextList, {
        history: true,
        historyAction: action,
        detail,
        historySeries: series,
      });
    }

    setShowQuantityModal(false);
    setQuantityChapterNumber(null);
    setQuantitySpecialId(null);
    setQuantitySeriesId(null);
  };

  const handleToggleChapter = (chapterNumber: number) => {
    if (!selectedId) return;
    const cur: MangaSeries[] = getSeriesList();
    const series = cur.find((s) => s.id === selectedId);
    if (!series) return; // bộ không tồn tại => no-op
    const nextSeries = toggleChapterStatus(series, chapterNumber);
    if (!nextSeries) return; // tập không tồn tại => no-op
    const nextList: MangaSeries[] = cur.map((s) => (s.id === selectedId ? nextSeries : s));
    record('Đổi trạng thái tập', nextList, {
      history: true,
      historyAction: 'Toggled chapter',
      detail: `Đổi trạng thái tập ${chapterNumber}`,
      historySeries: selectedSeries ?? undefined,
    });
  };

  // Nhấn giữ để thêm bản trùng (tăng số lượng bản đã có)
  const handleIncrementChapter = (chapterNumber: number) => {
    if (!selectedId) return;
    const cur: MangaSeries[] = getSeriesList();
    const nextList: MangaSeries[] = cur.map((series) => {
      if (series.id !== selectedId) return series;
      return {
        ...series,
        chapters: series.chapters.map((ch) =>
          ch.number === chapterNumber
            ? {
                ...ch,
                status: 'owned',
                count: (ch.count || 1) + 1,
              }
            : ch,
        ),
      };
    });
    record('Thêm bản trùng tập', nextList, {
      history: true,
      historyAction: 'Added duplicate chapter',
      detail: `Thêm bản trùng tập ${chapterNumber}`,
      historySeries: selectedSeries ?? undefined,
    });
  };

  const handleToggleSpecialChapter = (specialChapterId: string) => {
    if (!selectedId) return;
    const cur: MangaSeries[] = getSeriesList();
    const nextList: MangaSeries[] = cur.map((series) => {
      if (series.id !== selectedId) return series;
      return {
        ...series,
        specialChapters: (series.specialChapters || []).map((chapter) =>
          chapter.id === specialChapterId
            ? {
                ...chapter,
                status: chapter.status === 'owned' ? 'missing' : 'owned',
                count: chapter.status === 'owned' ? undefined : 1,
              }
            : chapter,
        ),
      };
    });
    record('Đổi trạng thái tập đặc biệt', nextList, {
      history: true,
      historyAction: 'Toggled special chapter',
      detail: 'Đổi trạng thái tập đặc biệt',
      historySeries: selectedSeries ?? undefined,
    });
  };

  // Đổi trạng thái tập thường ngay tại dòng kết quả tìm kiếm (Home).
  const handleToggleChapterInSearch = (seriesId: string, chapterNumber: number) => {
    const cur: MangaSeries[] = getSeriesList();
    const series = cur.find((s) => s.id === seriesId);
    if (!series) return; // bộ không tồn tại => no-op
    const nextSeries = toggleChapterStatus(series, chapterNumber);
    if (!nextSeries) return; // tập không tồn tại => no-op
    const nextList: MangaSeries[] = cur.map((s) => (s.id === seriesId ? nextSeries : s));
    const chapter = nextSeries.chapters.find((c) => c.number === chapterNumber);
    const statusLabel = chapter?.status === 'owned' ? 'Đã có' : 'Chưa có';
    record(`Đổi trạng thái tập ${series.name} · Tập ${chapterNumber} · ${statusLabel}`, nextList, {
      history: true,
    });
  };

  // Nhấn giữ để thêm bản trùng cho tập đặc biệt
  const handleIncrementSpecialChapter = (specialChapterId: string) => {
    if (!selectedId) return;
    const cur: MangaSeries[] = getSeriesList();
    const nextList: MangaSeries[] = cur.map((series) => {
      if (series.id !== selectedId) return series;
      return {
        ...series,
        specialChapters: (series.specialChapters || []).map((chapter) =>
          chapter.id === specialChapterId
            ? {
                ...chapter,
                status: 'owned',
                count: (chapter.count || 1) + 1,
              }
            : chapter,
        ),
      };
    });
    record('Thêm bản trùng tập đặc biệt', nextList, {
      history: true,
      historyAction: 'Added duplicate special chapter',
      detail: 'Thêm bản trùng tập đặc biệt',
      historySeries: selectedSeries ?? undefined,
    });
  };

  const handleAddSpecialChapters = () => {
    if (!selectedId) return;
    const names = specialChapterNames
      .split(/[\n,]/)
      .map((name) => name.trim())
      .filter(Boolean);
    if (names.length === 0) {
      Alert.alert('Thiếu thông tin', 'Vui lòng nhập ít nhất một tên tập đặc biệt.');
      return;
    }

    const cur: MangaSeries[] = getSeriesList();
    const nextList: MangaSeries[] = cur.map((series) => {
      if (series.id !== selectedId) return series;
      const existingNames = new Set((series.specialChapters || []).map((chapter) => chapter.name.toLowerCase()));
      const added = names
        .filter((name) => !existingNames.has(name.toLowerCase()))
        .map((name, index) => ({
          id: `${Date.now()}-${index}-${name}`,
          name,
          status: 'missing' as ChapterStatus,
          tags: [],
        }));
      return { ...series, specialChapters: [...(series.specialChapters || []), ...added] };
    });
    record('Thêm tập đặc biệt', nextList, {
      history: true,
      historyAction: 'Added special chapters',
      detail: `Thêm ${names.length} tập đặc biệt`,
      historySeries: selectedSeries ?? undefined,
    });
    setSpecialChapterNames('');
    setShowSpecialChapterModal(false);
  };

  const handleDeleteSpecialChapter = (specialChapterId: string) => {
    if (!quantitySeriesId) return;
    const cur: MangaSeries[] = getSeriesList();
    const target = cur.find((s) => s.id === quantitySeriesId);
    if (!target) return;
    const removed = removeSpecialChapter(target, specialChapterId);
    if (removed === target) return; // không tìm thấy tập đặc biệt => no-op
    const nextList: MangaSeries[] = cur.map((series) => (series.id === quantitySeriesId ? removed : series));
    record('Xóa tập đặc biệt', nextList, {
      history: true,
      historyAction: 'Deleted special chapter',
      detail: 'Xóa tập đặc biệt',
      historySeries: target,
    });
  };

  // Nút "Xóa tập này" trong hộp số lượng tập đặc biệt: xác nhận rồi xóa qua đúng kênh record.
  const handleRequestDeleteSpecialChapter = () => {
    if (!quantitySeriesId || quantityTargetType !== 'special' || quantitySpecialId === null) return;
    const series = seriesList.find((s) => s.id === quantitySeriesId) ?? null;
    if (!series) return;
    const sp = (series.specialChapters || []).find((c) => c.id === quantitySpecialId);
    const spName = sp?.name || 'tập đặc biệt';
    Alert.alert(
      'Xác nhận xóa',
      `Xóa tập đặc biệt "${spName}" khỏi bộ "${series.name}"?`,
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Xóa',
          style: 'destructive',
          onPress: () => {
            handleDeleteSpecialChapter(quantitySpecialId);
            setShowQuantityModal(false);
            setQuantityChapterNumber(null);
            setQuantitySpecialId(null);
            setQuantitySeriesId(null);
          },
        },
      ],
    );
  };

  const openSeriesOrGroup = (id: string) => {
    openDetail(id);
  };

  const renderSearchResults = () => {
    if (!searchResults) return null;
    const { matchingSeries, matchingSpecialChapters, matchingRegularChapters, regularHiddenCount } = searchResults;
    const searchView = computeSearchView({
      specialCount: matchingSpecialChapters.length,
      seriesCount: matchingSeries.length,
      regularCount: matchingRegularChapters.length,
      showSpecial: searchShowSpecial,
      showSeries: searchShowSeries,
    });

    const renderSearchToggle = (label: string, selected: boolean, onPress: () => void) => (
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected }}
        style={[styles.searchFilterToggle, selected && styles.searchFilterToggleOn]}
        onPress={onPress}>
        <Ionicons
          name={selected ? 'eye-outline' : 'eye-off-outline'}
          size={16}
          color={selected ? '#ffffff' : '#6366f1'}
        />
        <Text style={[styles.searchFilterToggleText, selected && styles.searchFilterToggleTextOn]}>{label}</Text>
      </Pressable>
    );

    return (
      <>
        <View style={styles.searchFilterRow}>
          {renderSearchToggle('Tập đặc biệt', searchShowSpecial, toggleSearchShowSpecial)}
          {renderSearchToggle('Bộ truyện', searchShowSeries, toggleSearchShowSeries)}
        </View>
        {searchView.showEmpty ? (
          <View style={styles.emptyState}>
            <Ionicons name="search-outline" size={64} color="#cbd5e1" />
            <Text style={styles.emptyTitle}>Không tìm thấy kết quả</Text>
            <Text style={styles.emptySubtitle}>
              Không có bộ truyện hoặc tập nào khớp với “{searchQuery}”
            </Text>
          </View>
        ) : (
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={styles.searchResultsContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag">
        {searchView.bothOff && (
          <Text style={styles.searchBothOffHint}>Đang tắt "Tập đặc biệt" và "Bộ truyện"</Text>
        )}
        {searchView.showSpecialBlock && (
          <>
            <Text style={styles.searchSectionTitle}>Tập đặc biệt ({matchingSpecialChapters.length})</Text>
            <View style={styles.searchChapterList}>
              {matchingSpecialChapters.map(({ series, chapter }) => {
                const touched = pendingTouched.chapters.get(series.id);
                const isTouched = touched?.specialIds.has(chapter.id) ?? false;
                return (
                  <View
                    key={chapter.id}
                    style={[
                      styles.searchChapterRow,
                      chapter.status === 'owned' && styles.searchChapterRowOwned,
                    ]}>
                    <Pressable
                      style={styles.searchChapterRowLeft}
                      onPress={() => openSeriesOrGroup(series.id)}>
                      <Ionicons
                        name={chapter.status === 'owned' ? 'checkmark-circle' : 'ellipse-outline'}
                        size={18}
                        color={chapter.status === 'owned' ? STATUS_COLORS.owned : STATUS_COLORS.missing}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.searchChapterName} numberOfLines={2}>{chapter.name}</Text>
                        <Text style={styles.searchChapterSeries}>{series.name}</Text>
                        {pathTextFor(series.id) ? (
                          <Text style={styles.searchSeriesPath} numberOfLines={1}>{pathTextFor(series.id)}</Text>
                        ) : null}
                      </View>
                    </Pressable>
                    <Pressable
                      style={[
                        styles.searchChapterStatusCell,
                        chapter.status === 'owned' && styles.searchChapterStatusOwned,
                      ]}
                      onPress={() => openQuantityModalForSpecial(series.id, chapter.id)}
                      hitSlop={8}>
                      <Text
                        style={[
                          styles.searchChapterStatusText,
                          chapter.status === 'owned' && styles.searchChapterStatusTextOwned,
                        ]}>
                        {specialChapterCount(chapter)}
                      </Text>
                    </Pressable>
                    {isTouched ? (
                      <View pointerEvents="none" style={[styles.pendingGoldOverlay, styles.pendingGoldBorder]} />
                    ) : null}
                  </View>
                );
              })}
            </View>
          </>
        )}
        {searchView.showSeriesBlock && (
          <>
            <Text style={styles.searchSectionTitle}>Bộ truyện ({matchingSeries.length})</Text>
            <View style={styles.searchSeriesGrid}>
              {matchingSeries.map((item) => {
                const owned = getOwnedCount(item);
                const total = getTrackedCount(item);
                const status = getSeriesStatus(item);
                const hasChildren = (childCounts[item.id] ?? 0) > 0;
                const hasOwnChapters = item.chapters.length > 0 || (item.specialChapters || []).length > 0;
                const pathText = pathTextFor(item.id);
                const isTouched = pendingTouched.seriesIds.has(item.id);
                const metaParts: string[] = [];
                if (hasChildren) metaParts.push(`${childCounts[item.id] ?? 0} bộ nhỏ`);
                if (hasOwnChapters) metaParts.push(`${owned}/${total} tập`);
                return (
                  <Pressable
                    key={item.id}
                    style={[styles.searchSeriesCard, { width: cardWidth, padding: cardPadding }]}
                    onPress={() => openSeriesOrGroup(item.id)}>
                    <View
                      style={[
                        styles.searchSeriesIconWrap,
                        {
                          width: seriesCoverSize,
                          height: seriesCoverSize,
                          borderRadius: Math.max(6, Math.round(cardPadding * 0.8)),
                          marginBottom: cardPadding,
                        },
                      ]}>
                      {item.coverImageUri ? (
                        <Image source={{ uri: item.coverImageUri }} style={styles.seriesCoverImage} />
                      ) : (
                        <Ionicons
                          name={item.isGroup === true || hasChildren ? 'folder' : 'library'}
                          size={Math.round(seriesCoverSize * 0.5)}
                          color="#6366f1"
                        />
                      )}
                    </View>
                    <Text
                      style={[
                        styles.searchSeriesName,
                        { fontSize: nameFontSize, lineHeight: nameLineHeight, minHeight: nameLineHeight * 2 },
                      ]}
                      numberOfLines={2}>
                      {item.name}
                    </Text>
                    {pathText ? (
                      <Text style={[styles.searchSeriesPath, { fontSize: pathFontSize }]} numberOfLines={1}>{pathText}</Text>
                    ) : null}
                    <Text
                      style={[styles.searchSeriesMeta, { fontSize: metaFontSize }]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.7}>
                      {metaParts.join(' · ')}
                    </Text>
                    {hasOwnChapters ? (
                      <View
                        style={[
                          styles.seriesStatusBar,
                          { height: barHeight },
                          status === 'completed' && { backgroundColor: STATUS_COLORS.owned },
                          status === 'collecting' && { backgroundColor: '#f59e0b' },
                          status === 'none' && { backgroundColor: STATUS_COLORS.missing },
                        ]}
                      />
                    ) : null}
                    {isTouched ? (
                      <View pointerEvents="none" style={[styles.pendingGoldOverlay, styles.pendingGoldBorder]} />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          </>
        )}

        {searchView.showRegularBlock && (
          <>
            <Text style={styles.searchSectionTitle}>Tập thường ({matchingRegularChapters.length})</Text>
            <View style={styles.searchChapterList}>
              {matchingRegularChapters.map(({ series, chapterNumber, status }) => {
                const touched = pendingTouched.chapters.get(series.id);
                const isTouched = touched?.numbers.has(chapterNumber) ?? false;
                return (
                  <View
                    key={`${series.id}-${chapterNumber}`}
                    style={[
                      styles.searchChapterRow,
                      status === 'owned' && styles.searchChapterRowOwned,
                      isTouched && styles.pendingGoldBorder,
                    ]}>
                    <Pressable
                      style={styles.searchChapterRowLeft}
                      onPress={() => openSeriesOrGroup(series.id)}>
                      <Ionicons
                        name={status === 'owned' ? 'checkmark-circle' : 'ellipse-outline'}
                        size={18}
                        color={status === 'owned' ? STATUS_COLORS.owned : STATUS_COLORS.missing}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.searchChapterName} numberOfLines={2}>
                          Tập {chapterNumber}
                        </Text>
                        <Text style={styles.searchChapterSeries}>{series.name}</Text>
                        {pathTextFor(series.id) ? (
                          <Text style={styles.searchSeriesPath} numberOfLines={1}>{pathTextFor(series.id)}</Text>
                        ) : null}
                      </View>
                    </Pressable>
                    <Pressable
                      style={[
                        styles.searchChapterStatusCell,
                        status === 'owned' && styles.searchChapterStatusOwned,
                      ]}
                      onPress={() => handleToggleChapterInSearch(series.id, chapterNumber)}
                      hitSlop={8}>
                      <Text
                        style={[
                          styles.searchChapterStatusText,
                          status === 'owned' && styles.searchChapterStatusTextOwned,
                        ]}>
                        {status === 'owned' ? 'Đã có' : 'Chưa có'}
                      </Text>
                    </Pressable>
                  </View>
                );
              })}
            </View>
            {regularHiddenCount > 0 && (
              <Text style={styles.searchChapterHiddenHint}>
                còn {regularHiddenCount} kết quả nữa, hãy gõ thêm tên bộ
              </Text>
            )}
          </>
        )}
      </ScrollView>
        )}
      </>
    );
  };

  const renderMainScreen = () => (
    <>
      <View style={styles.toolbar}>

        <View style={styles.searchBox}>
          <Ionicons name="search" size={18} color="#94a3b8" />
          <TextInput
            style={styles.searchInput}
            placeholder="Tìm kiếm..."
            placeholderTextColor="#94a3b8"
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          {searchQuery.length > 0 && (
            <Pressable onPress={() => setSearchQuery('')} hitSlop={8}>
              <Ionicons name="close-circle" size={18} color="#94a3b8" />
            </Pressable>
          )}
        </View>

        {/* Nút sắp xếp thay chỗ giữ (flex 1, cao 48) để ô tìm kiếm và nút lọc giữ nguyên kích thước. */}
        <SortButton
          mode={homeSortMode}
          direction={homeSortDirection}
          onChange={setHomeSort}
          containerStyle={styles.filterButton}
        />

        <Pressable
          style={[
            styles.filterButton,
            (selectedFilterTags.length > 0 || tagFilter !== 'all' || hasGroupFilter(selectedGroupMask)) && styles.filterButtonActive,
          ]}
          onPress={() => setShowFilterModal(true)}>
          <Ionicons name="filter" size={22} color="#6366f1" />
        </Pressable>

      </View>

      {(selectedFilterTags.length > 0 || tagFilter !== 'all' || hasGroupFilter(selectedGroupMask)) && (
        <View style={styles.activeFilters}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.activeFiltersScroll}
            contentContainerStyle={styles.activeFiltersScrollContent}>
            {selectedFilterTags.map((t) => (
              <Pressable key={t} style={styles.filterChip} onPress={() => handleChipTap(t)}>
                <Text style={styles.filterChipText}>{t}</Text>
              </Pressable>
            ))}
            {tagFilter !== 'all' && (
              <View style={styles.filterChip}>
                <Text style={styles.filterChipText}>{tagFilter}</Text>
              </View>
            )}
            {hasGroupFilter(selectedGroupMask) && (
              <View style={styles.filterChip}>
                <Text style={styles.filterChipText}>Nhóm {maskToTags(selectedGroupMask).join(', ')}</Text>
              </View>
            )}
          </ScrollView>
          {(selectedFilterTags.length > 0 || tagFilter !== 'all') && (
            <Pressable
              style={styles.clearFiltersButton}
              onPress={() => {
                setSelectedFilterTags([]);
                setTagFilter('all');
              }}
              accessibilityLabel="Xóa tất cả tag đang lọc">
              <Ionicons name="close-circle" size={20} color="#64748b" />
            </Pressable>
          )}
        </View>
      )}

      {searchQuery.trim().length > 0 ? (
        renderSearchResults()
      ) : filteredSeries.length === 0 ? (
        <View style={styles.emptyState}>
          <Ionicons name="book-outline" size={64} color="#cbd5e1" />
          <Text style={styles.emptyTitle}>Chưa có bộ truyện nào</Text>
          <Text style={styles.emptySubtitle}>
            Nhấn “Thêm mới” để bắt đầu quản lý truyện tranh
          </Text>
        </View>
      ) : (
        <ScrollView
          ref={gridScrollRef}
          style={styles.gridList}
          contentContainerStyle={styles.seriesGridContent}
          showsVerticalScrollIndicator={false}
          onScroll={(e) => {
            scrollOffsetRef.current = e.nativeEvent.contentOffset.y;
          }}
          scrollEventThrottle={16}
        >
          <View style={styles.seriesGrid}>
            {filteredSeries.map((item) => (
              <MangaCard
                key={item.id}
                series={item}
                cardWidth={cardWidth}
                cardPadding={cardPadding}
                seriesCoverSize={seriesCoverSize}
                nameFontSize={nameFontSize}
                infoLevel={infoLevel}
                childCount={childCounts[item.id] ?? 0}
                pathText={isFiltering ? (pathTextFor(item.id) ?? undefined) : undefined}
                highlighted={touchedHighlightIds.has(item.id)}
                onPress={() => openSeriesOrGroup(item.id)}
                onLongPress={() => {
                  setSelectedId(item.id);
                  setShowGalleryModal(true);
                }}
              />
            ))}
          </View>
        </ScrollView>
      )}
    </>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {saveError && (
        <View style={styles.errorBanner}>
          <Ionicons name="alert-circle" size={14} color="#ffffff" style={{ marginRight: 6 }} />
          <Text style={styles.errorBannerText}>Lỗi lưu!</Text>
        </View>
      )}

      {screen === 'detail' && (
        <View style={styles.header}>
          <Pressable style={styles.headerBackButton} onPress={handleDetailBack} hitSlop={8}>
            <Ionicons name="arrow-back" size={24} color="#1e293b" />
          </Pressable>
          <Pressable
            style={styles.headerTitlePressable}
            onPress={() => {
              if (selectedSeries) {
                openEditSeriesModal(selectedSeries);
              }
            }}>
            <Text style={styles.headerTitleText} numberOfLines={1}>
              {selectedSeries?.name ?? 'Chi tiết'}
            </Text>
          </Pressable>
        </View>
      )}

      <View style={styles.body}>
        {renderMainScreen()}
        {selectedSeries ? (
          <View style={styles.detailOverlay}>
            <MangaDetailModal
              series={selectedSeries}
              chapterFilter={chapterFilter}
              filteredChapters={filteredChapters}
              chapterSize={chapterSize}
              path={detailPath}
              children={detailChildren}
              onBreadcrumbPress={pushDetail}
              onChildPress={pushDetail}
              onGroupTagChange={(tag) => {
                if (selectedSeries) setSeriesGroupTag(selectedSeries.id, tag);
              }}
              onFilterChange={setChapterFilter}
              onAddSpecial={() => setShowSpecialChapterModal(true)}
              onChapterPress={handleOpenQuantityModalForChapter}
              onSpecialPress={handleOpenQuantityModalForSpecial}
              sortMode={detailSortMode}
              sortDirection={detailSortDirection}
              onSortChange={setDetailSort}
              highlightedChapterNumbers={detailHighlight.chapterNumbers}
              highlightedSpecialIds={detailHighlight.specialIds}
            />
          </View>
        ) : null}
      </View>

      {/* Modal tạo bộ truyện */}
      <Modal
        visible={showCreateModal}
        animationType="slide"
        transparent
        onRequestClose={() => {
          setShowCreateModal(false);
          resetCreateForm();
        }}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={{ flex: 1 }}>
        <View style={styles.modalOverlay}>
          <Pressable style={styles.modalBackdrop} onPress={Keyboard.dismiss} />
          <SafeAreaView edges={['bottom']} style={[styles.modalContent, styles.createModalContent]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingSeriesId
                  ? formIsGroup
                    ? 'Chỉnh sửa bộ lớn'
                    : 'Chỉnh sửa bộ truyện'
                  : 'Tạo bộ truyện mới'}
              </Text>
              <Pressable onPress={() => { setShowCreateModal(false); resetCreateForm(); }}>
                <Ionicons name="close" size={26} color="#64748b" />
              </Pressable>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              contentContainerStyle={{ flexGrow: 1 }}>
              {!editingSeriesId && createRelation != null && (
                <Text style={{ fontSize: 12, color: '#64748b', fontStyle: 'italic', marginBottom: 8 }}>
                  {createRelation === 'root'
                    ? 'Bộ mới sẽ được tạo ở danh sách chính'
                    : `Bộ mới sẽ thuộc: ${seriesList.find((s) => s.id === createParentId)?.name ?? ''}`}
                </Text>
              )}
              <Text style={styles.label}>Tên truyện</Text>
              <TextInput
                style={styles.input}
                placeholder="Nhập tên truyện..."
                placeholderTextColor="#94a3b8"
                value={formName}
                onChangeText={setFormName}
              />

              <Text style={styles.label}>Nhóm</Text>
              <View style={styles.tagGrid}>
                {GROUP_TAGS.map((tag) => {
                  const selected = formGroupTag === tag;
                  return (
                    <Pressable
                      key={tag}
                      style={[styles.tagChip, { minWidth: 44 }, selected && styles.tagChipActive]}
                      onPress={() => setFormGroupTag(tag)}>
                      <Text style={[styles.tagChipText, selected && styles.tagChipTextActive]}>{tag}</Text>
                    </Pressable>
                  );
                })}
              </View>

              {editingSeriesId && (
                <View style={styles.coverRow}>
                  <View style={styles.coverPreviewWrap}>
                    {selectedSeries?.coverImageUri ? (
                      <Image source={{ uri: selectedSeries.coverImageUri }} style={styles.coverPreviewImage} />
                    ) : (
                      <Ionicons name="image-outline" size={26} color="#94a3b8" />
                    )}
                  </View>
                  <View style={styles.coverActions}>
                    <Text style={styles.coverLabel}>Ảnh đại diện</Text>
                    <View style={styles.imageActionsRow}>
                      <Pressable style={styles.imageActionButton} onPress={() => pickSeriesImage('cover')}>
                        <Ionicons name="image-outline" size={18} color="#fff" />
                        <Text style={styles.imageActionText}>{selectedSeries?.coverImageUri ? 'Đổi ảnh' : 'Chọn ảnh'}</Text>
                      </Pressable>
                      {selectedSeries?.coverImageUri ? (
                        <Pressable style={styles.imageRemoveButton} onPress={confirmRemoveCover}>
                          <Ionicons name="trash-outline" size={18} color="#fff" />
                          <Text style={styles.imageRemoveText}>Xóa ảnh</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                </View>
              )}
              {editingSeriesId && (
                <View style={styles.groupRow}>
                  <View style={styles.groupSection}>
                    <Text style={styles.label}>Thuộc bộ</Text>
                    <View style={styles.groupCurrentRow}>
                      <Ionicons name="folder-outline" size={16} color="#6366f1" />
                      <Text style={styles.groupCurrentText} numberOfLines={2}>
                        {formNewGroupName
                          ? `Bộ lớn mới: "${formNewGroupName}" (sẽ tạo khi lưu)`
                          : formGroupId
                            ? getCompactPath(formGroupId, seriesList, { includeSelf: true, elide: false, maxLength: 80 })
                            : 'Chưa thuộc bộ nào'}
                      </Text>
                    </View>
                    <View style={styles.groupActionRow}>
                      <Pressable
                        style={styles.groupActionBtn}
                        onPress={() => setPickerMode('parent')}>
                        <Ionicons name="folder-open-outline" size={16} color="#4338ca" />
                        <Text style={styles.groupActionBtnText}>Chuyển vào bộ khác</Text>
                      </Pressable>
                      {(formGroupId || formNewGroupName) ? (
                        <Pressable
                          style={[styles.groupActionBtn, styles.groupDetachBtn]}
                          onPress={() => {
                            setFormGroupId(null);
                            setFormNewGroupName('');
                          }}>
                          <Ionicons name="log-out-outline" size={16} color="#dc2626" />
                          <Text style={[styles.groupActionBtnText, styles.groupDetachBtnText]}>Tách</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  </View>

                  <View style={styles.groupSection}>
                    <Text style={styles.label}>Bộ nhỏ</Text>
                    {formChildren.length === 0 ? (
                      <Text style={styles.childEmptyText}>Chưa có bộ nhỏ nào.</Text>
                    ) : (
                      formChildren.map((child) => (
                        <View key={child.id} style={styles.childRow}>
                          <Ionicons
                            name={child.isGroup === true ? 'folder' : 'library'}
                            size={16}
                            color="#6366f1"
                          />
                          <Text style={styles.childRowName} numberOfLines={2}>{child.name}</Text>
                          <Pressable onPress={() => handleRemoveChild(child.id)} hitSlop={8}>
                            <Ionicons name="remove-circle-outline" size={22} color="#dc2626" />
                          </Pressable>
                        </View>
                      ))
                    )}
                    <Pressable
                      style={[styles.groupActionBtn, { marginTop: 8 }]}
                      onPress={() => setPickerMode('child')}>
                      <Ionicons name="add" size={16} color="#4338ca" />
                      <Text style={styles.groupActionBtnText}>Thêm bộ nhỏ</Text>
                    </Pressable>
                  </View>
                </View>
              )}

              {!formIsGroup && (
                <>
                  <Text style={styles.label}>Tổng số tập</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Để trống nếu chưa có tập thường"
                    placeholderTextColor="#94a3b8"
                    value={formTotal}
                    onChangeText={(text) => setFormTotal(text.replace(/[^0-9]/g, ''))}
                    keyboardType="number-pad"
                  />

                  {editingSeriesId && editingBaseline && (
                    <FormChapterGrid
                      baseline={editingBaseline}
                      total={parseTotalInput(formTotal)}
                      overrides={formOverrides}
                      chapterSize={chapterSize}
                      sortMode={detailSortMode}
                      sortDirection={detailSortDirection}
                      onToggleRegular={handleToggleRegularOverride}
                      onToggleSpecial={handleToggleSpecialOverride}
                      onSetRegular={handleSetRegularOverride}
                      onSetSpecial={handleSetSpecialOverride}
                    />
                  )}

              {attributeGroups.length > 0 && (
                <View style={styles.attributeGroupsSection}>
                  <Text style={[styles.label, { marginTop: 12 }]}>Nhóm đặc điểm</Text>
                  {attributeGroups.map((group) => {
                    const isDropdownOpen = openGroupDropdownId === group.id;
                    const currentValue = formGroupValues[group.id] || '';

                    return (
                      <View key={group.id} style={styles.groupInputContainer}>
                        <Text style={styles.groupInputLabel}>{group.name}</Text>
                        <View style={styles.groupInputRow}>
                          <TextInput
                            style={[styles.input, { flex: 1, marginBottom: 0 }]}
                            placeholder={`Nhập ${group.name.toLowerCase()} (vd: ${group.tags[0] || 'mới'})...`}
                            placeholderTextColor="#94a3b8"
                            value={currentValue}
                            onChangeText={(text) =>
                              setFormGroupValues((prev) => ({ ...prev, [group.id]: text }))
                            }
                          />
                          {group.tags.length > 0 && (
                            <Pressable
                              style={styles.groupDropdownButton}
                              onPress={() =>
                                setOpenGroupDropdownId((prev) => (prev === group.id ? null : group.id))
                              }>
                              <Ionicons
                                name={isDropdownOpen ? 'chevron-up' : 'chevron-down'}
                                size={18}
                                color="#4338ca"
                              />
                              <Text style={styles.groupDropdownButtonText}>Chọn nhanh</Text>
                            </Pressable>
                          )}
                        </View>

                        {isDropdownOpen && group.tags.length > 0 && (
                          <View style={styles.groupDropdownMenu}>
                            <ScrollView
                              horizontal
                              showsHorizontalScrollIndicator={false}
                              contentContainerStyle={styles.groupDropdownScroll}>
                              {group.tags.map((tag) => {
                                const isSelected = currentValue.toLowerCase() === tag.toLowerCase();
                                return (
                                  <Pressable
                                    key={tag}
                                    style={[
                                      styles.groupDropdownChip,
                                      isSelected && styles.groupDropdownChipSelected,
                                    ]}
                                    onPress={() => {
                                      setFormGroupValues((prev) => ({ ...prev, [group.id]: tag }));
                                      setOpenGroupDropdownId(null);
                                    }}>
                                    <Text
                                      style={[
                                        styles.groupDropdownChipText,
                                        isSelected && styles.groupDropdownChipTextSelected,
                                      ]}>
                                      {tag}
                                    </Text>
                                  </Pressable>
                                );
                              })}
                            </ScrollView>
                          </View>
                        )}
                      </View>
                    );
                  })}
                </View>
              )}

              <Text style={styles.label}>Chọn Thẻ (chọn sẵn hoặc thêm mới)</Text>
              <View style={styles.tagGrid}>
                {allTags.map((tag) => {
                  const selected = formSelectedTagChips.includes(tag);
                  return (
                    <Pressable
                      key={tag}
                      style={[styles.tagChip, selected && styles.tagChipActive]}
                      onPress={() => {
                        setFormSelectedTagChips((prev) =>
                          prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
                        );
                      }}>
                      <Text style={[styles.tagChipText, selected && styles.tagChipTextActive]}>{tag}</Text>
                    </Pressable>
                  );
                })}
              </View>
              <Text style={styles.label}>Thêm tag mới (cách nhau bằng dấu phẩy)</Text>
              <TextInput
                style={styles.input}
                placeholder="Nhập tag mới..."
                placeholderTextColor="#94a3b8"
                value={formNewTags}
                onChangeText={setFormNewTags}
              />

              {!editingSeriesId && previewChapters.length > 0 && (
                <View style={styles.previewSection}>
                  <Text style={styles.previewTitle}>
                    Xem trước {previewChapters.length} tập · Nhấn để đổi trạng thái
                  </Text>
                  <View style={styles.previewGrid}>
                    {previewChapters.map((ch) => (
                      <ChapterCell
                        key={ch.number}
                        chapter={ch}
                        onPress={handleTogglePreviewChapter}
                      />
                    ))}
                  </View>
                </View>
              )}
                </>
              )}

              <Pressable style={styles.saveButton} onPress={handleSaveSeries}>
                <Ionicons name="save-outline" size={22} color="#fff" />
                <Text style={styles.saveButtonText}>{formIsGroup ? 'Lưu bộ lớn' : 'Lưu bộ truyện'}</Text>
              </Pressable>

              {editingSeriesId && (
                <>
                  <View style={styles.deleteDivider} />
                  <Pressable
                    style={styles.deleteSeriesButton}
                    onPress={() => handleDeleteSeries(editingSeriesId)}>
                    <Ionicons name="trash-outline" size={22} color="#dc2626" />
                    <Text style={styles.deleteSeriesButtonText}>Xóa bộ truyện</Text>
                  </Pressable>
                </>
              )}
            </ScrollView>
          </SafeAreaView>
        </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Modal lọc */}
      <FilterModal
        visible={showFilterModal}
        onClose={handleCloseFilterModal}
        seriesList={seriesList}
        attributeGroups={attributeGroups}
        allTags={allTags}
        dimmedUngroupedTags={dimmedUngroupedTags}
        baseFontSize={baseFontSize}
        selectedFilterTags={selectedFilterTags}
        setSelectedFilterTags={setSelectedFilterTags}
        selectedGroupMask={selectedGroupMask}
        onToggleGroup={handleToggleGroup}
        showMissingPanel={showMissingPanel}
        setShowMissingPanel={setShowMissingPanel}
        filterMatchMode={filterMatchMode}
        setFilterMatchMode={setFilterMatchMode}
        tagFilter={tagFilter}
        setTagFilter={setTagFilter}
        expandedGroupIds={expandedGroupIds}
        setExpandedGroupIds={setExpandedGroupIds}
        getMatchingCountForTags={getMatchingCountForTags}
        tagsMatch={tagsMatch}
        onSelectSeries={handleFilterSelectSeries}
        onAddGroup={addGroup}
        onRemoveGroup={removeGroup}
        onAddTagToGroup={addTagToGroup}
        onRemoveTagFromGroup={removeTagFromGroup}
        chapterSize={chapterSize}
      />

      <SeriesPickerModal
        visible={pickerMode !== null}
        mode={pickerMode ?? 'parent'}
        candidates={pickerMode === 'child' ? childCandidates : parentCandidates}
        allSeries={seriesList}
        childCounts={childCounts}
        selectedId={pickerMode === 'parent' ? formGroupId : null}
        onSelect={pickerMode === 'child' ? handleSelectChild : handleSelectParent}
        onCreateGroup={pickerMode === 'parent' ? handleCreateGroupDraft : undefined}
        onRequestClose={() => setPickerMode(null)}
      />

      <Modal visible={showSpecialChapterModal} animationType="slide" transparent onRequestClose={() => { setShowSpecialChapterModal(false); setSpecialChapterNames(''); }}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={{ flex: 1 }}>
          <View style={styles.modalOverlay}>
            <Pressable style={styles.modalBackdrop} onPress={Keyboard.dismiss} />
            <View style={styles.modalContent}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Thêm phụ kiện, tập đặc biệt,...</Text>
                <Pressable onPress={() => { setShowSpecialChapterModal(false); setSpecialChapterNames(''); }}>
                  <Ionicons name="close" size={26} color="#64748b" />
                </Pressable>
              </View>

              <ScrollView
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ flexGrow: 1 }}>
                <Text style={styles.label}>Tên tập</Text>
                <TextInput
                  style={[styles.input, styles.multilineInput]}
                  placeholder={'Mỗi dòng một tập, ví dụ:\nNgoại truyện 1\nTừ điển Pokemon\nDoremon movie'}
                  placeholderTextColor="#94a3b8"
                  value={specialChapterNames}
                  onChangeText={setSpecialChapterNames}
                  multiline
                  textAlignVertical="top"
                />
                <Pressable style={styles.saveButton} onPress={handleAddSpecialChapters}>
                  <Ionicons name="add-circle-outline" size={22} color="#fff" />
                  <Text style={styles.saveButtonText}>Thêm tập</Text>
                </Pressable>
              </ScrollView>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Modal ảnh */}
      <Modal visible={showGalleryModal} animationType="slide" transparent onRequestClose={() => setShowGalleryModal(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Ảnh bộ truyện</Text>
              <Pressable onPress={() => setShowGalleryModal(false)}>
                <Ionicons name="close" size={26} color="#64748b" />
              </Pressable>
            </View>

            {selectedImageUri ? (
              <Image source={{ uri: selectedImageUri }} style={styles.largePreviewImage} />
            ) : (
              <View style={styles.emptyImagePreview}>
                <Ionicons name="image-outline" size={48} color="#cbd5e1" />
                <Text style={styles.emptySubtitle}>Chưa có ảnh</Text>
              </View>
            )}

            <Text style={styles.label}>Ảnh chính (tối đa 1)</Text>
            <View style={styles.imageActionsRow}>
              <Pressable style={styles.imageActionButton} onPress={() => pickSeriesImage('cover')}>
                <Ionicons name="image-outline" size={18} color="#fff" />
                <Text style={styles.imageActionText}>{selectedSeries?.coverImageUri ? 'Thay ảnh' : 'Thêm ảnh'}</Text>
              </Pressable>
              {selectedSeries?.coverImageUri && (
                <Pressable style={styles.imageRemoveButton} onPress={() => removeSeriesImage('cover')}>
                  <Ionicons name="trash-outline" size={18} color="#fff" />
                  <Text style={styles.imageRemoveText}>Xóa</Text>
                </Pressable>
              )}
            </View>

            <View style={styles.galleryTitleRow}>
              <Text style={styles.label}>Ảnh phụ ({selectedSeries?.galleryImageUris?.length || 0}/4)</Text>
              <Pressable
                style={[
                  styles.imageActionButton,
                  (selectedSeries?.galleryImageUris?.length || 0) >= 4 && styles.imageActionButtonDisabled,
                ]}
                disabled={(selectedSeries?.galleryImageUris?.length || 0) >= 4}
                onPress={() => pickSeriesImage('gallery')}>
                <Ionicons name="add" size={18} color="#fff" />
                <Text style={styles.imageActionText}>Thêm ảnh phụ</Text>
              </Pressable>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.galleryRow}>
              {(selectedSeries?.galleryImageUris || []).map((uri) => (
                <Pressable key={uri} onPress={() => setSelectedImageUri(uri)} style={styles.galleryImageWrap}>
                  <Image source={{ uri }} style={styles.galleryImage} />
                  <Pressable style={styles.galleryRemoveButton} onPress={() => removeSeriesImage('gallery', uri)}>
                    <Ionicons name="close-circle" size={20} color="#dc2626" />
                  </Pressable>
                </Pressable>
              ))}
            </ScrollView>
            <Text style={styles.backupHint}>Ảnh được lưu cục bộ trên thiết bị và không gửi lên Google Sheets.</Text>
          </View>
        </View>
      </Modal>



      {/* Modal chỉnh tags cho tập */}
      <Modal visible={showEditChapterModal} animationType="slide" transparent onRequestClose={() => setShowEditChapterModal(false)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={{ flex: 1 }}>
          <View style={styles.modalOverlay}>
            <Pressable style={styles.modalBackdrop} onPress={Keyboard.dismiss} />
            <View style={styles.modalContent}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Chỉnh tags tập {editingChapter?.number}</Text>
                <Pressable onPress={() => setShowEditChapterModal(false)}>
                  <Ionicons name="close" size={26} color="#64748b" />
                </Pressable>
              </View>

              <ScrollView
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ flexGrow: 1 }}>
                <Text style={styles.label}>Tags (cách nhau bằng dấu phẩy)</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Ví dụ: Fanmade, Translated..."
                  placeholderTextColor="#94a3b8"
                  value={editingChapterTags}
                  onChangeText={setEditingChapterTags}
                />

                <Pressable
                  style={styles.saveButton}
                  onPress={() => {
                    if (!editingChapter) return;
                    // save chapter tags into series
                    const cur: MangaSeries[] = getSeriesList();
                    const nextList: MangaSeries[] = cur.map((series) => {
                      if (series.id !== selectedId) return series;
                      return {
                        ...series,
                        chapters: series.chapters.map((ch) =>
                          ch.number === editingChapter.number
                            ? { ...ch, tags: editingChapterTags.split(',').map((t) => t.trim()).filter(Boolean) }
                            : ch,
                        ),
                      };
                    });
                    record('Chỉnh tags tập', nextList, {
                      history: true,
                      historyAction: 'Edited chapter tags',
                      detail: `Chỉnh tags tập ${editingChapter.number}`,
                      historySeries: selectedSeries ?? undefined,
                    });
                    setShowEditChapterModal(false);
                    setEditingChapter(null);
                    setEditingChapterTags('');
                  }}>
                  <Ionicons name="save-outline" size={22} color="#fff" />
                  <Text style={styles.saveButtonText}>Lưu tags</Text>
                </Pressable>
              </ScrollView>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Modal điều chỉnh số lượng tập */}
      <Modal visible={showQuantityModal} animationType="slide" transparent onRequestClose={() => setShowQuantityModal(false)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={{ flex: 1 }}>
          <View style={styles.modalOverlay}>
            <Pressable style={styles.modalBackdrop} onPress={Keyboard.dismiss} />
            <View style={[styles.modalContent, styles.quantityModalContent]}>
              <ScrollView
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ flexGrow: 1 }}>
                {/* Dòng 1: Tên bộ truyện + gạch ngang + "tập" + số tập */}
                <View style={styles.quantityModalHeader}>
                  <Text style={styles.quantityModalTitle}>{getModalTitleText()}</Text>
                </View>

                {/* Dòng 2: Ô hiển thị số lượng tập ở giữa, bên trái là dấu trừ, bên phải là dấu cộng (0-99) */}
                <View style={styles.quantityControlRow}>
                  <Pressable
                    style={[styles.quantityStepBtn, quantityValue <= 0 && styles.quantityStepBtnDisabled]}
                    onPress={() => setQuantityValue((prev) => Math.max(0, prev - 1))}
                    disabled={quantityValue <= 0}>
                    <Ionicons name="remove" size={24} color={quantityValue <= 0 ? '#cbd5e1' : '#4338ca'} />
                  </Pressable>

                  <View style={styles.quantityDisplayBox}>
                    <TextInput
                      style={styles.quantityDisplayText}
                      keyboardType="number-pad"
                      value={String(quantityValue)}
                      onChangeText={(text) => {
                        const cleaned = text.replace(/[^0-9]/g, '');
                        if (cleaned === '') {
                          setQuantityValue(0);
                        } else {
                          const num = parseInt(cleaned, 10);
                          setQuantityValue(Math.max(0, Math.min(99, num)));
                        }
                      }}
                      maxLength={2}
                      selectTextOnFocus
                    />
                  </View>

                  <Pressable
                    style={[styles.quantityStepBtn, quantityValue >= 99 && styles.quantityStepBtnDisabled]}
                    onPress={() => setQuantityValue((prev) => Math.min(99, prev + 1))}
                    disabled={quantityValue >= 99}>
                    <Ionicons name="add" size={24} color={quantityValue >= 99 ? '#cbd5e1' : '#4338ca'} />
                  </Pressable>
                </View>

                {/* Nút xóa tập này (chỉ cho tập đặc biệt) */}
                {quantityTargetType === 'special' && (
                  <Pressable style={styles.quantityDeleteBtn} onPress={handleRequestDeleteSpecialChapter}>
                    <Text style={styles.quantityDeleteBtnText}>Xóa tập này</Text>
                  </Pressable>
                )}

                {/* Dòng 3: Hủy và Xác nhận */}
                <View style={styles.quantityActionRow}>
                  <Pressable style={styles.quantityCancelBtn} onPress={() => setShowQuantityModal(false)}>
                    <Text style={styles.quantityCancelBtnText}>Hủy</Text>
                  </Pressable>
                  <Pressable style={styles.quantityConfirmBtn} onPress={handleConfirmQuantityModal}>
                    <Text style={styles.quantityConfirmBtnText}>Xác nhận</Text>
                  </Pressable>
                </View>
              </ScrollView>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <ImageCropper
        visible={!!cropSource}
        imageUri={cropSource?.uri ?? ''}
        imageWidth={cropSource?.width ?? 0}
        imageHeight={cropSource?.height ?? 0}
        aspect={1}
        onCancel={() => setCropSource(null)}
        onConfirm={handleCropConfirm}
      />

      <DraftPanel
        visible={showDraftPanel}
        onClose={() => setShowDraftPanel(false)}
        onOpenSeries={handleOpenSeriesFromDraft}
      />

    </SafeAreaView>
  );
}
