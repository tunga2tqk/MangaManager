import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as FileSystem from 'expo-file-system/legacy';

import { INITIAL_ATTRIBUTE_GROUPS, INITIAL_SERIES } from '@/constants/seedData';
import { HEXMAN_9X_SPECIAL_CHAPTER_NAMES } from '@/data/hexman-9x';
import { loadDataFromFile, useAutoSave } from '@/hooks/use-auto-save';
import type { AttributeGroup, ChapterStatus, MangaSeries } from '@/types';
import {
  computeCreateGroup,
  computeDeleteSeries,
  computeDetachFromGroup,
  computeMoveIntoGroup,
  getAncestors as getAncestorsPure,
  getChildren as getChildrenPure,
  getDescendants as getDescendantsPure,
  getGroups as getGroupsPure,
  getPath as getPathPure,
  getRootSeries as getRootSeriesPure,
  isCyclic as isCyclicPure,
  normalizeSeriesList,
  type CreateGroupResult,
  type DeleteSeriesResult,
  type DetachResult,
  type MoveResult,
} from '@/utils/groupOps';
import {
  applyInverseChanges,
  createPendingOp,
  diffSeriesLists,
  journalPush,
  journalUndo,
  netChanges,
  netChangesOfMode,
  resolveHistoryMode,
  summarizeChanges,
  summarizePendingOps,
  type HistoryMode,
  type PendingOp,
} from '@/utils/opLog';
import { HISTORY_MAX, trimHistory } from '@/utils/historyOps';
import {
  addGroup as addDraftGroupState,
  applyAll,
  applyGroup,
  assignSeriesToGroup,
  baseListOf,
  countDraft as countDraftItems,
  EMPTY_DRAFT_GROUPS,
  getGroupLabel,
  listDraftGroupSeriesIds,
  listDraftItems,
  MAX_DRAFT_GROUPS,
  mergeGroups,
  moveSeriesToGroup,
  nextGroupId,
  normalizeDeferredOps,
  parseDraft,
  removeGroupAndRevert,
  revertAll,
  revertChapter,
  revertSeries,
  revertSeriesInfo,
  revertSpecialChapter,
  sanitizeDraftGroups,
  serializeDraft,
  seriesComponent,
  touchedDraftItems,
  type DraftGroupsState,
  type DraftItem,
} from '@/utils/draftOps';

export interface ChangeHistoryEntry {
  timestamp: string;
  seriesId?: string;
  seriesName?: string;
  action: string;
  details?: string;
}

const DATA_FILE = FileSystem.documentDirectory + 'mangamanager-data.json';
const DATA_TMP_FILE = DATA_FILE + '.tmp';

// Tạo bộ truyện Hexman 9x với danh sách tập đặc biệt
function buildHexmanSeries(): MangaSeries {
  return {
    id: 'hexman-9x',
    name: 'Hexman 9x',
    totalChapters: 0,
    chapters: [],
    specialChapters: HEXMAN_9X_SPECIAL_CHAPTER_NAMES.map((name, index) => ({
      id: `hexman-9x-special-${index + 1}`,
      name,
      status: 'missing' as ChapterStatus,
      tags: [],
    })),
  };
}

/**
 * Custom hook quản lý toàn bộ dữ liệu truyện (seriesList, changeHistory, attributeGroups):
 * - Load dữ liệu từ file khi mount.
 * - Tự động lưu (debounce) mỗi khi dữ liệu thay đổi.
 */
export function useMangaData() {
  const [seriesList, setSeriesListRaw] = useState<MangaSeries[]>([]);
  const [changeHistory, setChangeHistory] = useState<ChangeHistoryEntry[]>([]);
  const [attributeGroups, setAttributeGroups] = useState<AttributeGroup[]>([]);
  const [dataLoaded, setDataLoaded] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const seriesListRef = useRef<MangaSeries[]>(seriesList);
  const [pendingOps, setPendingOps] = useState<PendingOp[]>([]);
  const pendingOpsRef = useRef<PendingOp[]>(pendingOps);
  const [sessionBase, setSessionBase] = useState(0);
  const sessionBaseRef = useRef(0);

  const [draftMode, setDraftMode] = useState(false);
  const draftModeRef = useRef(false);
  const [draftGroups, setDraftGroups] = useState<DraftGroupsState>(EMPTY_DRAFT_GROUPS);
  const draftGroupsRef = useRef<DraftGroupsState>(EMPTY_DRAFT_GROUPS);

  // Load dữ liệu đã lưu khi mount
  useEffect(() => {
    (async () => {
      try {
        let fileData = await loadDataFromFile<{
          seriesList?: MangaSeries[];
          history?: ChangeHistoryEntry[];
          attributeGroups?: AttributeGroup[];
          draft?: unknown;
        }>(DATA_FILE);

        // Nếu file chính không tồn tại hoặc đọc/parse lỗi, thử phục hồi từ file tạm (.tmp)
        if (!fileData) {
          fileData = await loadDataFromFile<{
            seriesList?: MangaSeries[];
            history?: ChangeHistoryEntry[];
            attributeGroups?: AttributeGroup[];
            draft?: unknown;
          }>(DATA_TMP_FILE);
        }

        if (fileData?.seriesList && Array.isArray(fileData.seriesList) && fileData.seriesList.length > 0) {
          commitSeriesList(normalizeSeriesList(fileData.seriesList));
          setChangeHistory(trimHistory(fileData.history || [], HISTORY_MAX, true));
        } else {
          commitSeriesList(normalizeSeriesList([buildHexmanSeries(), ...INITIAL_SERIES]));
          setChangeHistory([]);
        }

        if (fileData?.attributeGroups && Array.isArray(fileData.attributeGroups) && fileData.attributeGroups.length > 0) {
          setAttributeGroups(fileData.attributeGroups);
        } else {
          setAttributeGroups(INITIAL_ATTRIBUTE_GROUPS);
        }

        // Khôi phục nháp (draftMode + nháp đã gộp + nhóm nháp) nếu có; file cũ → rỗng an toàn.
        const parsedDraft = parseDraft(fileData?.draft);
        pendingOpsRef.current = parsedDraft.ops;
        setPendingOps(parsedDraft.ops);
        draftModeRef.current = parsedDraft.draftMode;
        setDraftMode(parsedDraft.draftMode);
        // Vệ sinh nhóm nháp khi khôi phục: bỏ bộ không còn tồn tại, hỏng thì về không chia.
        const restoredGroups = parsedDraft.draftMode
          ? sanitizeDraftGroups(seriesListRef.current, parsedDraft.ops, parsedDraft.groups)
          : EMPTY_DRAFT_GROUPS;
        draftGroupsRef.current = restoredGroups;
        setDraftGroups(restoredGroups);
        sessionBaseRef.current = parsedDraft.ops.length;
        setSessionBase(parsedDraft.ops.length);
      } catch (e) {
        console.log('Failed to load data', e);
      } finally {
        setDataLoaded(true);
      }
    })();
  }, []);

  // Tự động lưu (debounce 1 giây)
  // useMemo để timer chỉ restart khi dữ liệu thật sự thay đổi, không restart mỗi render
  const autoSaveData = useMemo(
    () => ({
      seriesList,
      history: changeHistory,
      attributeGroups,
      draft: serializeDraft({ draftMode, ops: pendingOps, groups: draftGroups }),
    }),
    [seriesList, changeHistory, attributeGroups, draftMode, pendingOps, draftGroups],
  );

  const { flush } = useAutoSave(
    autoSaveData,
    DATA_FILE,
    {
      delay: 1000,
      enabled: dataLoaded,
      onError: (error) => {
        setSaveError(error.message);
        setTimeout(() => setSaveError(null), 3000);
      },
      onSuccess: () => {
        setSaveError(null);
      },
    },
  );

  const flushNow = useCallback((): Promise<void> => flush(), [flush]);

  const addHistory = useCallback((action: string, details?: string, series?: MangaSeries) => {
    const entry: ChangeHistoryEntry = {
      timestamp: new Date().toISOString(),
      seriesId: series?.id,
      seriesName: series?.name,
      action,
      details,
    };
    setChangeHistory((prev) => trimHistory([entry, ...prev], HISTORY_MAX, true));
  }, []);

  const commitSeriesList = useCallback(
    (next: MangaSeries[] | ((prev: MangaSeries[]) => MangaSeries[])) => {
      const resolved = typeof next === 'function' ? next(seriesListRef.current) : next;
      seriesListRef.current = resolved;
      setSeriesListRaw(resolved);
    },
    [],
  );

  // Setter đồng bộ: mọi cập nhật seriesList (kể cả từ context) đều phải đi qua
  // commitSeriesList để seriesListRef luôn khớp state, tránh mất dữ liệu ở thao tác kế tiếp.
  const setSeriesList = useCallback(
    (next: MangaSeries[] | ((prev: MangaSeries[]) => MangaSeries[])) => {
      commitSeriesList(next);
    },
    [commitSeriesList],
  );

  const commitPendingOps = useCallback((next: PendingOp[]) => {
    pendingOpsRef.current = next;
    setPendingOps(next);
  }, []);

  const getSeriesList = useCallback((): MangaSeries[] => seriesListRef.current, []);

  const pendingSummary = useMemo(() => summarizePendingOps(pendingOps), [pendingOps]);
  const pendingNetChanges = useMemo(() => netChanges(pendingOps), [pendingOps]);
  const pendingDeferredNetChanges = useMemo(
    () => netChangesOfMode(pendingOps, 'deferred'),
    [pendingOps],
  );
  const pendingDeferredSummary = useMemo(
    () => summarizeChanges(pendingDeferredNetChanges),
    [pendingDeferredNetChanges],
  );
  const pendingTouched = useMemo(
    () => touchedDraftItems(seriesList, pendingOps),
    [seriesList, pendingOps],
  );
  const hasDeferredOps = useMemo(
    () => pendingOps.some((op) => op.historyMode === 'deferred'),
    [pendingOps],
  );
  const draftCount = useMemo(
    () => countDraftItems(seriesList, pendingOps),
    [seriesList, pendingOps],
  );
  const baseList = useMemo(() => baseListOf(seriesList, pendingOps), [seriesList, pendingOps]);
  const draftItems = useMemo(() => listDraftItems(seriesList, pendingOps), [seriesList, pendingOps]);
  const sessionOpCount = Math.max(0, pendingOps.length - sessionBase);

  const record = useCallback(
    (
      label: string,
      after: MangaSeries[],
      opts?: {
        detail?: string;
        history?: boolean | 'none';
        historyAction?: string;
        historySeries?: MangaSeries;
      },
    ): boolean => {
      const requestedMode: HistoryMode =
        opts?.history === 'none' ? 'none' : opts?.history === false ? 'deferred' : 'now';
      let historyMode: HistoryMode = resolveHistoryMode(requestedMode, pendingOpsRef.current);
      // Chế độ nháp: mọi op không phải ảnh ('none') đều thành deferred (nháp), kể cả 'now'.
      if (draftModeRef.current && historyMode !== 'none') {
        historyMode = 'deferred';
      }

      const cur = seriesListRef.current;
      if (after === cur) return false;
      const diff = diffSeriesLists(cur, after);
      if (diff.length === 0) return false;

      commitSeriesList(after);

      const op = createPendingOp(label, diff, { detail: opts?.detail, historyMode });
      const prev = pendingOpsRef.current;
      const next = journalPush({ ops: prev, truncated: false }, op);
      const dropped = prev.length + 1 - next.ops.length;
      if (dropped > 0) {
        sessionBaseRef.current = Math.max(0, sessionBaseRef.current - dropped);
        setSessionBase(sessionBaseRef.current);
      }
      // Chế độ nháp: chuẩn hóa ngay để loại op deferred triệt tiêu (net-zero),
      // giữ pendingOps sạch, không để lại viền vàng ma hay op mồ côi.
      let nextOps = next.ops;
      if (draftModeRef.current && historyMode === 'deferred') {
        const normalized = normalizeDeferredOps(nextOps);
        const pruned = nextOps.length - normalized.length;
        if (pruned > 0) {
          sessionBaseRef.current = Math.max(0, sessionBaseRef.current - pruned);
          setSessionBase(sessionBaseRef.current);
        }
        nextOps = normalized;
      }
      commitPendingOps(nextOps);

      // Chia nhóm: bộ lần đầu có mục nháp (sau op này) gán theo quy tắc (cụm cha-con / activeGroupId).
      if (draftModeRef.current && historyMode === 'deferred' && draftGroupsRef.current.mode === 'groups') {
        const beforeIds = new Set(listDraftItems(cur, prev).map((i) => i.seriesId));
        const newIds: string[] = [];
        const seen = new Set<string>();
        for (const item of listDraftItems(after, nextOps)) {
          if (!beforeIds.has(item.seriesId) && !seen.has(item.seriesId)) {
            seen.add(item.seriesId);
            newIds.push(item.seriesId);
          }
        }
        if (newIds.length > 0) {
          let groups = draftGroupsRef.current;
          for (const id of newIds) {
            groups = assignSeriesToGroup(after, nextOps, groups, id);
          }
          draftGroupsRef.current = groups;
          setDraftGroups(groups);
        }
      }

      if (historyMode === 'now') {
        addHistory(opts?.historyAction ?? label, opts?.detail, opts?.historySeries);
      }

      return true;
    },
    [addHistory, commitSeriesList, commitPendingOps],
  );

  const undo = useCallback((): boolean => {
    const prev = pendingOpsRef.current;
    if (prev.length === 0) return false;
    const { state, undoneOp } = journalUndo({ ops: prev, truncated: false });
    if (!undoneOp) return false;
    commitSeriesList(applyInverseChanges(undoneOp.changes, seriesListRef.current));
    commitPendingOps(state.ops);
    if (undoneOp.historyMode === 'now') {
      addHistory('Đã hoàn tác', undoneOp.label);
    }
    return true;
  }, [addHistory, commitSeriesList, commitPendingOps]);

  const undoAll = useCallback((): boolean => {
    const ops = pendingOpsRef.current;
    if (ops.length === 0) return false;
    let working = seriesListRef.current;
    let nowCount = 0;
    for (let i = ops.length - 1; i >= 0; i--) {
      working = applyInverseChanges(ops[i].changes, working);
      if (ops[i].historyMode === 'now') nowCount += 1;
    }
    commitSeriesList(working);
    commitPendingOps([]);
    sessionBaseRef.current = 0;
    setSessionBase(0);
    if (nowCount > 0) {
      addHistory(`Đã hoàn tác ${ops.length} thao tác`);
    }
    return true;
  }, [addHistory, commitSeriesList, commitPendingOps]);

  const commit = useCallback(
    (historyLabel?: string) => {
      const ops = pendingOpsRef.current;
      const deferred = ops.filter((op) => op.historyMode === 'deferred');
      if (deferred.length === 0) return;
      const summary = summarizePendingOps(deferred);
      const details = `+${summary.added} / −${summary.removed} / ~${summary.modified}`;
      addHistory(historyLabel ?? 'Đã chốt thay đổi', details);
      commitPendingOps([]);
      sessionBaseRef.current = 0;
      setSessionBase(0);
    },
    [addHistory, commitPendingOps],
  );

  const discard = useCallback((): boolean => {
    if (pendingOpsRef.current.length === 0) return false;
    undoAll();
    if (pendingOpsRef.current.length > 0) {
      commitPendingOps([]);
      sessionBaseRef.current = 0;
      setSessionBase(0);
    }
    return true;
  }, [undoAll, commitPendingOps]);

  const clear = useCallback(() => {
    commitPendingOps([]);
    sessionBaseRef.current = 0;
    setSessionBase(0);
  }, [commitPendingOps]);

  const setDraftModeOn = useCallback(() => {
    draftModeRef.current = true;
    setDraftMode(true);
    draftGroupsRef.current = EMPTY_DRAFT_GROUPS;
    setDraftGroups(EMPTY_DRAFT_GROUPS);
    void flushNow();
  }, [flushNow]);

  const exitDraftApply = useCallback(() => {
    const ops = pendingOpsRef.current;
    const deferred = ops.filter((op) => op.historyMode === 'deferred');
    if (deferred.length > 0) {
      const summary = summarizePendingOps(deferred);
      addHistory('Đã áp dụng nháp', `+${summary.added} / −${summary.removed} / ~${summary.modified}`);
    }
    const result = applyAll(seriesListRef.current, ops, draftGroupsRef.current);
    commitPendingOps(result.ops);
    sessionBaseRef.current = 0;
    setSessionBase(0);
    draftModeRef.current = false;
    setDraftMode(false);
    draftGroupsRef.current = EMPTY_DRAFT_GROUPS;
    setDraftGroups(EMPTY_DRAFT_GROUPS);
    void flushNow();
  }, [addHistory, applyAll, commitPendingOps, flushNow]);

  const exitDraftDiscard = useCallback(() => {
    const result = revertAll(seriesListRef.current, pendingOpsRef.current);
    commitSeriesList(result.list);
    commitPendingOps(result.ops);
    sessionBaseRef.current = 0;
    setSessionBase(0);
    draftModeRef.current = false;
    setDraftMode(false);
    draftGroupsRef.current = EMPTY_DRAFT_GROUPS;
    setDraftGroups(EMPTY_DRAFT_GROUPS);
    void flushNow();
  }, [revertAll, commitSeriesList, commitPendingOps, flushNow]);

  const exitDraftIfEmpty = useCallback(() => {
    if (!draftModeRef.current) return;
    if (countDraftItems(seriesListRef.current, pendingOpsRef.current) === 0) {
      // Bất biến: draftMode tắt ⇒ không còn op deferred nào. Dọn nháp "mồ côi"
      // đã triệt tiêu (net-zero) trước khi tắt để viền vàng không còn sót.
      commitPendingOps(pendingOpsRef.current.filter((op) => op.historyMode !== 'deferred'));
      sessionBaseRef.current = 0;
      setSessionBase(0);
      draftModeRef.current = false;
      setDraftMode(false);
      draftGroupsRef.current = EMPTY_DRAFT_GROUPS;
      setDraftGroups(EMPTY_DRAFT_GROUPS);
      void flushNow();
    }
  }, [flushNow, commitPendingOps]);

  /** Bỏ một mục nháp (không hỏi xác nhận); cập nhật seriesList + pendingOps cùng lúc rồi flush. */
  const revertDraftItem = useCallback(
    (item: DraftItem): void => {
      const list = seriesListRef.current;
      const ops = pendingOpsRef.current;
      let result: { list: MangaSeries[]; ops: PendingOp[] };
      switch (item.kind) {
        case 'chapter':
          result = revertChapter(list, ops, item.seriesId, item.key);
          break;
        case 'special-chapter':
          result = revertSpecialChapter(list, ops, item.seriesId, item.key);
          break;
        case 'series-info':
          result = revertSeriesInfo(list, ops, item.seriesId);
          break;
        default:
          result = revertSeries(list, ops, item.seriesId);
          break;
      }
      commitSeriesList(result.list);
      commitPendingOps(result.ops);
      void flushNow();
    },
    [commitSeriesList, commitPendingOps, flushNow],
  );

  /** Bỏ cả bộ nháp (kể cả cụm cha-con kéo theo); trả danh sách id bộ bị ảnh hưởng. */
  const revertDraftSeries = useCallback(
    (seriesId: string): { affectedSeriesIds: string[] } => {
      const list = seriesListRef.current;
      const ops = pendingOpsRef.current;
      const comp = seriesComponent(list, ops, seriesId);
      const affectedSeriesIds = comp.length > 0 ? comp : [seriesId];
      const result = revertSeries(list, ops, seriesId);
      commitSeriesList(result.list);
      commitPendingOps(result.ops);
      void flushNow();
      return { affectedSeriesIds };
    },
    [commitSeriesList, commitPendingOps, flushNow],
  );

  /** Bắt đầu chia nhóm từ 'none': tạo nhóm I, II và gán mọi bộ đang có nháp vào nhóm I. */
  const startSplitGroups = useCallback(() => {
    if (!draftModeRef.current) return;
    if (draftGroupsRef.current.mode !== 'none') return;
    const id = nextGroupId(draftGroupsRef.current);
    const list = seriesListRef.current;
    const ops = pendingOpsRef.current;
    let next = addDraftGroupState(draftGroupsRef.current, id);
    const seriesToGroup = { ...next.seriesToGroup };
    for (const item of listDraftItems(list, ops)) {
      seriesToGroup[item.seriesId] = id;
    }
    next = { ...next, seriesToGroup, activeGroupId: id };
    draftGroupsRef.current = next;
    setDraftGroups(next);
    void flushNow();
  }, [flushNow]);

  /** Thêm nhóm mới (tối đa 5); nhóm mới thành nhóm đang chọn. Trả false nếu đã đủ 5. */
  const addDraftGroup = useCallback((): boolean => {
    const g = draftGroupsRef.current;
    if (g.mode !== 'groups' || g.groups.length >= MAX_DRAFT_GROUPS) return false;
    const next = addDraftGroupState(g, nextGroupId(g));
    draftGroupsRef.current = next;
    setDraftGroups(next);
    void flushNow();
    return true;
  }, [flushNow]);

  /** Đặt nhóm đang chọn. */
  const setActiveDraftGroup = useCallback((id: string) => {
    const g = draftGroupsRef.current;
    if (g.mode !== 'groups' || !g.groups.some((x) => x.id === id)) return;
    const next = { ...g, activeGroupId: id };
    draftGroupsRef.current = next;
    setDraftGroups(next);
    void flushNow();
  }, [flushNow]);

  /** Chuyển bộ (cả cụm cha-con) sang nhóm; trả số bộ bị kéo theo. */
  const moveDraftSeriesToGroup = useCallback(
    (seriesId: string, groupId: string): { movedCount: number } => {
      const list = seriesListRef.current;
      const ops = pendingOpsRef.current;
      const g = draftGroupsRef.current;
      if (g.mode !== 'groups') return { movedCount: 0 };
      const comp = seriesComponent(list, ops, seriesId);
      const movedCount = comp.length > 0 ? comp.length : 1;
      const next = moveSeriesToGroup(list, ops, g, seriesId, groupId);
      draftGroupsRef.current = next;
      setDraftGroups(next);
      void flushNow();
      return { movedCount };
    },
    [flushNow],
  );

  /** Gộp nhóm fromId vào intoId; nhãn tự đánh số lại. */
  const mergeDraftGroups = useCallback((fromId: string, intoId: string) => {
    const next = mergeGroups(draftGroupsRef.current, fromId, intoId);
    draftGroupsRef.current = next;
    setDraftGroups(next);
    void flushNow();
  }, [flushNow]);

  /** Xóa nhóm + hoàn nguyên mọi mục nháp của nhóm (giữ ảnh); còn 1 nhóm thì về 'none'. */
  const removeDraftGroup = useCallback(
    (groupId: string) => {
      const list = seriesListRef.current;
      const ops = pendingOpsRef.current;
      const result = removeGroupAndRevert(list, ops, draftGroupsRef.current, groupId);
      commitSeriesList(result.list);
      commitPendingOps(result.ops);
      draftGroupsRef.current = result.groups;
      setDraftGroups(result.groups);
      void flushNow();
    },
    [commitSeriesList, commitPendingOps, flushNow],
  );

  /** Áp dụng một nhóm (nháp vẫn bật); nhóm rỗng thì không làm gì. Ghi một mục lịch sử. */
  const applyDraftGroup = useCallback(
    (groupId: string) => {
      const list = seriesListRef.current;
      const ops = pendingOpsRef.current;
      const g = draftGroupsRef.current;
      if (listDraftGroupSeriesIds(list, ops, g, groupId).length === 0) return;
      const label = getGroupLabel(g, groupId) ?? groupId;
      const result = applyGroup(list, ops, g, groupId);
      commitPendingOps(result.ops);
      const summary = summarizePendingOps(result.applied);
      addHistory(
        'Đã áp dụng nhóm nháp',
        `Nhóm ${label}: +${summary.added} / −${summary.removed} / ~${summary.modified}`,
      );
      draftGroupsRef.current = result.groups;
      setDraftGroups(result.groups);
      void flushNow();
    },
    [commitPendingOps, addHistory, flushNow],
  );

  const beginSession = useCallback(() => {
    const ops = pendingOpsRef.current;
    if (!ops.some((op) => op.historyMode === 'deferred')) {
      clear();
    } else {
      sessionBaseRef.current = ops.length;
      setSessionBase(ops.length);
    }
  }, [clear]);

  const addGroup = useCallback((name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const newGroup: AttributeGroup = {
      id: `group-${Date.now()}`,
      name: trimmed,
      tags: [],
    };
    setAttributeGroups((prev) => [...prev, newGroup]);
  }, []);

  const removeGroup = useCallback((groupId: string) => {
    setAttributeGroups((prev) => prev.filter((g) => g.id !== groupId));
  }, []);

  const addTagToGroup = useCallback((groupId: string, tag: string) => {
    const trimmedTag = tag.trim();
    if (!trimmedTag) return;
    setAttributeGroups((prev) =>
      prev.map((g) => {
        // Loại bỏ tag khỏi nhóm khác nếu có
        const tagsWithout = g.tags.filter((t) => t.toLowerCase() !== trimmedTag.toLowerCase());
        if (g.id === groupId) {
          return { ...g, tags: [...tagsWithout, trimmedTag] };
        }
        return { ...g, tags: tagsWithout };
      }),
    );
  }, []);

  const removeTagFromGroup = useCallback((groupId: string, tagToRemove: string) => {
    setAttributeGroups((prev) =>
      prev.map((g) => {
        if (g.id !== groupId) return g;
        return { ...g, tags: g.tags.filter((t) => t.toLowerCase() !== tagToRemove.toLowerCase()) };
      }),
    );
  }, []);

  const resetToSeed = useCallback((): boolean => {
    // Chế độ nháp: chặn đặt lại dữ liệu mẫu (không đổi dữ liệu).
    if (draftModeRef.current) return false;
    commitSeriesList(normalizeSeriesList([buildHexmanSeries(), ...INITIAL_SERIES]));
    setChangeHistory([]);
    setAttributeGroups(INITIAL_ATTRIBUTE_GROUPS);
    clear();
    return true;
  }, [clear, commitSeriesList]);

  const getGroups = useCallback(() => getGroupsPure(seriesList), [seriesList]);

  const getChildren = useCallback(
    (parentId: string) => getChildrenPure(parentId, seriesList),
    [seriesList],
  );

  const getDescendants = useCallback(
    (groupId: string) => getDescendantsPure(groupId, seriesList),
    [seriesList],
  );

  const getRootSeries = useCallback(
    () => getRootSeriesPure(seriesList),
    [seriesList],
  );

  const getAncestors = useCallback(
    (seriesId: string) => getAncestorsPure(seriesId, seriesList),
    [seriesList],
  );

  const getPath = useCallback(
    (seriesId: string) => getPathPure(seriesId, seriesList),
    [seriesList],
  );

  const createGroup = useCallback(
    (name: string): CreateGroupResult => {
      const result = computeCreateGroup(name, seriesListRef.current);
      if (result.ok && result.group) {
        record('Tạo bộ lớn', result.seriesList, {
          history: true,
          historyAction: 'Created group',
          detail: `Tạo bộ lớn "${result.group.name}"`,
          historySeries: result.group,
        });
      }
      return result;
    },
    [record],
  );

  const moveIntoGroup = useCallback(
    (seriesId: string, groupId: string, options?: { force?: boolean }): MoveResult => {
      const result = computeMoveIntoGroup(seriesId, groupId, seriesListRef.current, options);
      if (result.ok && result.moved) {
        const targetName = seriesListRef.current.find((s) => s.id === groupId)?.name ?? groupId;
        record('Di chuyển vào nhóm', result.seriesList, {
          history: true,
          historyAction: 'Moved into group',
          detail: `Đưa "${result.moved.name}" vào "${targetName}"`,
          historySeries: result.moved,
        });
      }
      return result;
    },
    [record],
  );

  const addChildToGroup = useCallback(
    (groupId: string, seriesId: string, options?: { force?: boolean }): MoveResult =>
      moveIntoGroup(seriesId, groupId, options),
    [moveIntoGroup],
  );

  const detachFromGroup = useCallback(
    (seriesId: string): DetachResult => {
      const result = computeDetachFromGroup(seriesId, seriesListRef.current);
      if (result.ok && result.detached) {
        record('Tách khỏi nhóm', result.seriesList, {
          history: true,
          historyAction: 'Detached from group',
          detail: `Tách "${result.detached.name}" về gốc`,
          historySeries: result.detached,
        });
      }
      return result;
    },
    [record],
  );

  const deleteSeries = useCallback(
    (seriesId: string, options: { deleteChildren: boolean }): DeleteSeriesResult => {
      const result = computeDeleteSeries(seriesId, seriesListRef.current, options);
      if (result.ok) {
        const name = seriesListRef.current.find((s) => s.id === seriesId)?.name ?? seriesId;
        const details = options.deleteChildren
          ? `Xóa "${name}" cùng ${result.deletedChildrenCount ?? 0} bộ con cháu`
          : `Xóa "${name}", ${result.promotedChildrenCount ?? 0} bộ con lên một cấp`;
        record('Xóa bộ truyện', result.seriesList, {
          history: true,
          historyAction: 'Deleted series',
          detail: details,
        });
      }
      return result;
    },
    [record],
  );

  const isCyclic = useCallback(
    (seriesId: string, newParentId: string): boolean =>
      isCyclicPure(seriesId, newParentId, seriesList),
    [seriesList],
  );

  return {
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
    flushNow,
    draftMode,
    countDraft: draftCount,
    baseList,
    draftItems,
    setDraftModeOn,
    exitDraftApply,
    exitDraftDiscard,
    exitDraftIfEmpty,
    revertDraftItem,
    revertDraftSeries,
    draftGroups,
    startSplitGroups,
    addDraftGroup,
    setActiveDraftGroup,
    moveDraftSeriesToGroup,
    mergeDraftGroups,
    removeDraftGroup,
    applyDraftGroup,
    pendingOps,
    pendingSummary,
    pendingNetChanges,
    pendingDeferredNetChanges,
    pendingDeferredSummary,
    pendingTouched,
    hasDeferredOps,
    sessionOpCount,
    getSeriesList,
    beginSession,
    record,
    undo,
    undoAll,
    commit,
    discard,
    clear,
    addHistory,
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
    isCyclic,
    resetToSeed,
  };
}
