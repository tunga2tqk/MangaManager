import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as FileSystem from 'expo-file-system/legacy';

import { INITIAL_ATTRIBUTE_GROUPS, INITIAL_SERIES } from '@/constants/seedData';
import { HEXMAN_9X_SPECIAL_CHAPTER_NAMES } from '@/data/hexman-9x';
import { loadDataFromFile, useAutoSave } from '@/hooks/use-auto-save';
import type { AttributeGroup, ChapterStatus, GroupTag, MangaSeries } from '@/types';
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
  createPendingOp,
  diffSeriesLists,
  journalPush,
  netChanges,
  netChangesOfMode,
  resolveHistoryMode,
  summarizeChanges,
  summarizePendingOps,
  type HistoryMode,
  type PendingOp,
} from '@/utils/opLog';
import { HISTORY_MAX, trimHistory } from '@/utils/historyOps';
import { setGroupTagInList } from '@/utils/groupTagOps';
import {
  addGroup as addDraftGroupState,
  applyAll,
  applyGroup,
  assignSeriesToGroup,
  baseListOf,
  clearDraftGroupsState,
  countDraft as countDraftItems,
  EMPTY_DRAFT_GROUPS,
  getGroupLabel,
  getTagMovesForGroupMerge,
  getTagMovesForGroupMove,
  listDraftGroupSeriesIds,
  listDraftItems,
  MAX_DRAFT_GROUPS,
  mergeGroups,
  moveSeriesToGroup,
  nextGroupId,
  normalizeDeferredOps,
  parseDraft,
  rebaseDraftOps,
  removeGroupAndRevert,
  retagClusterInGroups,
  revertAll,
  revertChapter,
  revertSeries,
  revertSeriesInfo,
  revertSpecialChapter,
  sanitizeDraftGroups,
  serializeDraft,
  seriesComponent,
  splitDraftByTags,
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

  const [draftMode, setDraftMode] = useState(false);
  const draftModeRef = useRef(false);
  const [draftPaused, setDraftPaused] = useState(false);
  const draftPausedRef = useRef(false);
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
        draftPausedRef.current = parsedDraft.draftPaused;
        setDraftPaused(parsedDraft.draftPaused);
        // Vệ sinh nhóm nháp khi khôi phục: bỏ bộ không còn tồn tại, hỏng thì về không chia.
        const restoredGroups = parsedDraft.draftMode || parsedDraft.draftPaused
          ? sanitizeDraftGroups(seriesListRef.current, parsedDraft.ops, parsedDraft.groups)
          : EMPTY_DRAFT_GROUPS;
        draftGroupsRef.current = restoredGroups;
        setDraftGroups(restoredGroups);
      } catch (e) {
        // bỏ qua lỗi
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
      draft: serializeDraft({ draftMode, draftPaused, ops: pendingOps, groups: draftGroups }),
    }),
    [seriesList, changeHistory, attributeGroups, draftMode, draftPaused, pendingOps, draftGroups],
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

  /** Khi đang tạm tắt mà hết mục nháp thì thoát tạm tắt (giữ nguyên dữ liệu thật). */
  const exitPauseIfEmpty = useCallback(() => {
    if (!draftPausedRef.current) return;
    if (countDraftItems(seriesListRef.current, pendingOpsRef.current) === 0) {
      // Bỏ op deferred còn sót (net-zero) trước khi tắt cờ để thao tác 'now' sau không bị ép thành deferred.
      commitPendingOps(pendingOpsRef.current.filter((op) => op.historyMode !== 'deferred'));
      draftPausedRef.current = false;
      setDraftPaused(false);
      draftGroupsRef.current = EMPTY_DRAFT_GROUPS;
      setDraftGroups(EMPTY_DRAFT_GROUPS);
      void flushNow();
    }
  }, [flushNow, commitPendingOps]);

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
      let historyMode: HistoryMode = resolveHistoryMode(requestedMode, pendingOpsRef.current, draftPausedRef.current);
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
      // Tạm tắt nháp: dịch bản gốc của các nháp đang có trước khi ghi op mới (mọi historyMode).
      const baseOps = draftPausedRef.current ? rebaseDraftOps(cur, after, prev) : prev;
      const next = journalPush({ ops: baseOps, truncated: false }, op);
      // Chế độ nháp: chuẩn hóa ngay để loại op deferred triệt tiêu (net-zero),
      // giữ pendingOps sạch, không để lại viền vàng ma hay op mồ côi.
      let nextOps = next.ops;
      if (draftModeRef.current && historyMode === 'deferred') {
        const normalized = normalizeDeferredOps(nextOps);
        nextOps = normalized;
      }
      commitPendingOps(nextOps);

      // Tạm tắt nháp: vệ sinh nhóm nháp (bỏ bộ không còn mục nháp) rồi thoát nếu hết nháp.
      if (draftPausedRef.current) {
        if (draftGroupsRef.current.mode === 'groups') {
          const draftIds = new Set(listDraftItems(after, nextOps).map((i) => i.seriesId));
          const seriesToGroup: Record<string, string> = {};
          for (const [sid, gid] of Object.entries(draftGroupsRef.current.seriesToGroup)) {
            if (draftIds.has(sid)) seriesToGroup[sid] = gid;
          }
          if (Object.keys(seriesToGroup).length !== Object.keys(draftGroupsRef.current.seriesToGroup).length) {
            const nextGroups = { ...draftGroupsRef.current, seriesToGroup };
            draftGroupsRef.current = nextGroups;
            setDraftGroups(nextGroups);
          }
        }
        exitPauseIfEmpty();
      }

      // Chia nhóm: bộ lần đầu có mục nháp (sau op này) gán theo quy tắc (cụm cha-con / nhãn Nhóm).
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
    [addHistory, commitSeriesList, commitPendingOps, exitPauseIfEmpty],
  );

  const clear = useCallback(() => {
    commitPendingOps([]);
  }, [commitPendingOps]);

  /**
   * Đổi nhãn nhóm (groupTag) của một bộ — kênh "dính" giống ảnh:
   * ghi NGAY vào dữ liệu thật với history 'none' (không viền vàng, không mục nháp,
   * không ghi lịch sử, không gán nhóm nháp), vẫn kích hoạt tự lưu như ảnh.
   */
  const setSeriesGroupTag = useCallback(
    (seriesId: string, tag: GroupTag): void => {
      const cur = seriesListRef.current;
      const next = setGroupTagInList(cur, seriesId, tag);
      if (next === cur) return;
      const ok = record('Đổi nhóm bộ truyện', next, { history: 'none' });
      if (!ok) return;
      // Trong chế độ chia nhóm: dời cả cụm nháp sang nhóm đúng nhãn (không đổi thêm nhãn thật).
      if ((draftModeRef.current || draftPausedRef.current) && draftGroupsRef.current.mode === 'groups') {
        const nextGroups = retagClusterInGroups(
          seriesListRef.current,
          pendingOpsRef.current,
          draftGroupsRef.current,
          seriesId,
          tag,
        );
        if (nextGroups !== draftGroupsRef.current) {
          draftGroupsRef.current = nextGroups;
          setDraftGroups(nextGroups);
          void flushNow();
        }
      }
    },
    [record, flushNow],
  );

  const setDraftModeOn = useCallback(() => {
    const wasPaused = draftPausedRef.current;
    draftModeRef.current = true;
    setDraftMode(true);
    draftPausedRef.current = false;
    setDraftPaused(false);
    // Đang tạm tắt thì bật lại và GIỮ draftGroups; còn không thì reset nhóm như cũ.
    if (!wasPaused) {
      draftGroupsRef.current = EMPTY_DRAFT_GROUPS;
      setDraftGroups(EMPTY_DRAFT_GROUPS);
    }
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
    draftModeRef.current = false;
    setDraftMode(false);
    draftPausedRef.current = false;
    setDraftPaused(false);
    draftGroupsRef.current = EMPTY_DRAFT_GROUPS;
    setDraftGroups(EMPTY_DRAFT_GROUPS);
    void flushNow();
  }, [addHistory, applyAll, commitPendingOps, flushNow]);

  const exitDraftDiscard = useCallback(() => {
    const result = revertAll(seriesListRef.current, pendingOpsRef.current);
    commitSeriesList(result.list);
    commitPendingOps(result.ops);
    draftModeRef.current = false;
    setDraftMode(false);
    draftPausedRef.current = false;
    setDraftPaused(false);
    draftGroupsRef.current = EMPTY_DRAFT_GROUPS;
    setDraftGroups(EMPTY_DRAFT_GROUPS);
    void flushNow();
  }, [revertAll, commitSeriesList, commitPendingOps, flushNow]);

  const exitDraftIfEmpty = useCallback(() => {
    if (!draftModeRef.current && !draftPausedRef.current) return;
    if (countDraftItems(seriesListRef.current, pendingOpsRef.current) === 0) {
      // Bất biến: draftMode tắt ⇒ không còn op deferred nào. Dọn nháp "mồ côi"
      // đã triệt tiêu (net-zero) trước khi tắt để viền vàng không còn sót.
      commitPendingOps(pendingOpsRef.current.filter((op) => op.historyMode !== 'deferred'));
      draftModeRef.current = false;
      setDraftMode(false);
      draftPausedRef.current = false;
      setDraftPaused(false);
      draftGroupsRef.current = EMPTY_DRAFT_GROUPS;
      setDraftGroups(EMPTY_DRAFT_GROUPS);
      void flushNow();
    }
  }, [flushNow, commitPendingOps]);

  /** Tạm tắt nháp: giữ nguyên nháp, thao tác mới ghi thẳng vào dữ liệu thật. */
  const pauseDraft = useCallback(() => {
    if (!draftModeRef.current) return;
    if (countDraftItems(seriesListRef.current, pendingOpsRef.current) === 0) {
      // Không còn mục nháp: tắt hẳn như exitDraftIfEmpty (dọn op deferred mồ côi).
      commitPendingOps(pendingOpsRef.current.filter((op) => op.historyMode !== 'deferred'));
      draftModeRef.current = false;
      setDraftMode(false);
      draftPausedRef.current = false;
      setDraftPaused(false);
      draftGroupsRef.current = EMPTY_DRAFT_GROUPS;
      setDraftGroups(EMPTY_DRAFT_GROUPS);
      void flushNow();
      return;
    }
    draftModeRef.current = false;
    setDraftMode(false);
    draftPausedRef.current = true;
    setDraftPaused(true);
    void flushNow();
  }, [commitPendingOps, flushNow]);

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
      exitPauseIfEmpty();
      void flushNow();
    },
    [commitSeriesList, commitPendingOps, exitPauseIfEmpty, flushNow],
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
      exitPauseIfEmpty();
      void flushNow();
      return { affectedSeriesIds };
    },
    [commitSeriesList, commitPendingOps, exitPauseIfEmpty, flushNow],
  );

  /** Bắt đầu chia nhóm từ 'none': chia theo các nhãn đang có trong nháp. */
  const startSplitGroups = useCallback(() => {
    if (!draftModeRef.current && !draftPausedRef.current) return;
    if (draftGroupsRef.current.mode !== 'none') return;
    const next = splitDraftByTags(
      seriesListRef.current,
      pendingOpsRef.current,
      draftGroupsRef.current,
    );
    draftGroupsRef.current = next;
    setDraftGroups(next);
    void flushNow();
  }, [flushNow]);

  /** Thoát chế độ chia nhóm: về 'none' nhưng GIỮ NGUYÊN mọi mục nháp (op deferred) và nhãn thật. */
  const ungroupDraft = useCallback(() => {
    if (!draftModeRef.current && !draftPausedRef.current) return;
    if (draftGroupsRef.current.mode !== 'groups') return;
    const next = clearDraftGroupsState();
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

  /** Chuyển bộ (cả cụm cha-con) sang nhóm; trả số bộ bị kéo theo. Nhãn thật đổi theo nhãn nhóm đích. */
  const moveDraftSeriesToGroup = useCallback(
    (seriesId: string, groupId: string): { movedCount: number } => {
      const list = seriesListRef.current;
      const ops = pendingOpsRef.current;
      const g = draftGroupsRef.current;
      if (g.mode !== 'groups') return { movedCount: 0 };
      if (!g.groups.some((x) => x.id === groupId)) return { movedCount: 0 };
      const comp = seriesComponent(list, ops, seriesId);
      const movedCount = comp.length > 0 ? comp.length : 1;
      // (a) Tính nhãn thật cần đổi TRƯỚC khi đổi state.
      const moves = getTagMovesForGroupMove(list, ops, g, seriesId, groupId);
      // (b) Đổi nhóm nháp như cũ.
      const next = moveSeriesToGroup(list, ops, g, seriesId, groupId);
      draftGroupsRef.current = next;
      setDraftGroups(next);
      // (c) Đổi nhãn thật một lần (kênh 'none': không mục nháp/viền vàng/lịch sử).
      if (moves.length > 0) {
        let newList = seriesListRef.current;
        for (const m of moves) {
          newList = setGroupTagInList(newList, m.seriesId, m.tag);
        }
        record('Đổi nhóm bộ truyện', newList, { history: 'none' });
      }
      // (d)
      void flushNow();
      return { movedCount };
    },
    [flushNow, record],
  );

  /** Gộp nhóm fromId vào intoId; nhãn thật của các bộ trong fromId đổi theo nhãn intoId. */
  const mergeDraftGroups = useCallback(
    (fromId: string, intoId: string) => {
      const list = seriesListRef.current;
      const ops = pendingOpsRef.current;
      const g = draftGroupsRef.current;
      const moves = getTagMovesForGroupMerge(list, ops, g, fromId, intoId);
      const next = mergeGroups(g, fromId, intoId);
      draftGroupsRef.current = next;
      setDraftGroups(next);
      if (moves.length > 0) {
        let newList = seriesListRef.current;
        for (const m of moves) {
          newList = setGroupTagInList(newList, m.seriesId, m.tag);
        }
        record('Đổi nhóm bộ truyện', newList, { history: 'none' });
      }
      void flushNow();
    },
    [flushNow, record],
  );

  /** Xóa nhóm + hoàn nguyên mọi mục nháp của nhóm (giữ ảnh); còn 1 nhóm giữ 'groups', 0 nhóm về 'none'. */
  const removeDraftGroup = useCallback(
    (groupId: string) => {
      const list = seriesListRef.current;
      const ops = pendingOpsRef.current;
      const result = removeGroupAndRevert(list, ops, draftGroupsRef.current, groupId);
      commitSeriesList(result.list);
      commitPendingOps(result.ops);
      draftGroupsRef.current = result.groups;
      setDraftGroups(result.groups);
      exitPauseIfEmpty();
      void flushNow();
    },
    [commitSeriesList, commitPendingOps, exitPauseIfEmpty, flushNow],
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
      exitPauseIfEmpty();
      void flushNow();
    },
    [commitPendingOps, addHistory, exitPauseIfEmpty, flushNow],
  );

  const beginSession = useCallback(() => {
    const ops = pendingOpsRef.current;
    if (!ops.some((op) => op.historyMode === 'deferred')) {
      clear();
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
    // Đang có nháp (bật hoặc tạm tắt): chặn đặt lại dữ liệu mẫu (không đổi dữ liệu).
    if (draftModeRef.current || draftPausedRef.current) return false;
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
    draftPaused,
    countDraft: draftCount,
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
    pendingOps,
    pendingSummary,
    pendingNetChanges,
    pendingDeferredNetChanges,
    pendingDeferredSummary,
    pendingTouched,
    hasDeferredOps,
    getSeriesList,
    beginSession,
    record,
    setSeriesGroupTag,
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
