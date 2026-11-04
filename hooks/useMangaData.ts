import { useCallback, useEffect, useState } from 'react';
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

export interface ChangeHistoryEntry {
  timestamp: string;
  seriesId?: string;
  seriesName?: string;
  action: string;
  details?: string;
}

const DATA_FILE = FileSystem.documentDirectory + 'mangamanager-data.json';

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
  const [seriesList, setSeriesList] = useState<MangaSeries[]>([]);
  const [changeHistory, setChangeHistory] = useState<ChangeHistoryEntry[]>([]);
  const [attributeGroups, setAttributeGroups] = useState<AttributeGroup[]>([]);
  const [dataLoaded, setDataLoaded] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Load dữ liệu đã lưu khi mount
  useEffect(() => {
    (async () => {
      try {
        const fileData = await loadDataFromFile<{
          seriesList?: MangaSeries[];
          history?: ChangeHistoryEntry[];
          attributeGroups?: AttributeGroup[];
        }>(DATA_FILE);

        if (fileData?.seriesList && Array.isArray(fileData.seriesList) && fileData.seriesList.length > 0) {
          setSeriesList(normalizeSeriesList(fileData.seriesList));
          setChangeHistory(fileData.history || []);
        } else {
          setSeriesList(normalizeSeriesList([buildHexmanSeries(), ...INITIAL_SERIES]));
          setChangeHistory([]);
        }

        if (fileData?.attributeGroups && Array.isArray(fileData.attributeGroups) && fileData.attributeGroups.length > 0) {
          setAttributeGroups(fileData.attributeGroups);
        } else {
          setAttributeGroups(INITIAL_ATTRIBUTE_GROUPS);
        }
      } catch (e) {
        console.log('Failed to load data', e);
      } finally {
        setDataLoaded(true);
      }
    })();
  }, []);

  // Tự động lưu (debounce 1 giây)
  useAutoSave(
    { seriesList, history: changeHistory, attributeGroups },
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

  const addHistory = useCallback((action: string, details?: string, series?: MangaSeries) => {
    const entry: ChangeHistoryEntry = {
      timestamp: new Date().toISOString(),
      seriesId: series?.id,
      seriesName: series?.name,
      action,
      details,
    };
    setChangeHistory((prev) => [entry, ...prev]);
  }, []);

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

  const resetToSeed = useCallback(() => {
    setSeriesList(normalizeSeriesList([buildHexmanSeries(), ...INITIAL_SERIES]));
    setChangeHistory([]);
    setAttributeGroups(INITIAL_ATTRIBUTE_GROUPS);
  }, []);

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
      const result = computeCreateGroup(name, seriesList);
      if (result.ok && result.group && result.seriesList !== seriesList) {
        setSeriesList(result.seriesList);
        addHistory('Created group', `Tạo bộ lớn "${result.group.name}"`, result.group);
      }
      return result;
    },
    [seriesList, addHistory],
  );

  const moveIntoGroup = useCallback(
    (seriesId: string, groupId: string, options?: { force?: boolean }): MoveResult => {
      const result = computeMoveIntoGroup(seriesId, groupId, seriesList, options);
      if (result.ok && result.moved && result.seriesList !== seriesList) {
        setSeriesList(result.seriesList);
        const targetName = seriesList.find((s) => s.id === groupId)?.name ?? groupId;
        addHistory('Moved into group', `Đưa "${result.moved.name}" vào "${targetName}"`, result.moved);
      }
      return result;
    },
    [seriesList, addHistory],
  );

  const addChildToGroup = useCallback(
    (groupId: string, seriesId: string, options?: { force?: boolean }): MoveResult =>
      moveIntoGroup(seriesId, groupId, options),
    [moveIntoGroup],
  );

  const detachFromGroup = useCallback(
    (seriesId: string): DetachResult => {
      const result = computeDetachFromGroup(seriesId, seriesList);
      if (result.ok && result.detached && result.seriesList !== seriesList) {
        setSeriesList(result.seriesList);
        addHistory('Detached from group', `Tách "${result.detached.name}" về gốc`, result.detached);
      }
      return result;
    },
    [seriesList, addHistory],
  );

  const deleteSeries = useCallback(
    (seriesId: string, options: { deleteChildren: boolean }): DeleteSeriesResult => {
      const result = computeDeleteSeries(seriesId, seriesList, options);
      if (result.ok && result.seriesList !== seriesList) {
        setSeriesList(result.seriesList);
        const name = seriesList.find((s) => s.id === seriesId)?.name ?? seriesId;
        const details = options.deleteChildren
          ? `Xóa "${name}" cùng ${result.deletedChildrenCount ?? 0} bộ con cháu`
          : `Xóa "${name}", ${result.promotedChildrenCount ?? 0} bộ con lên một cấp`;
        addHistory('Deleted series', details);
      }
      return result;
    },
    [seriesList, addHistory],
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
