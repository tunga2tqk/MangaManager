import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { GRID_PADDING } from '@/constants/layout';
import { useAppData } from '@/contexts/AppDataContext';
import { PENDING_GOLD, styles } from '@/styles/homeStyles';
import type { MangaSeries } from '@/types';
import {
  countDraftByGroup,
  describeDraftItem,
  getGroupLabel,
  groupDraftItemsBySeries,
  listDraftGroupSeriesIds,
  MAX_DRAFT_GROUPS,
  seriesComponent,
  type DraftItem,
  type DraftSeriesGroup,
} from '@/utils/draftOps';

const KIND_LABEL: Record<DraftSeriesGroup['kind'], string> = {
  created: 'Tạo mới',
  deleted: 'Đã xóa',
  modified: 'Sửa',
};

function draftItemKey(item: DraftItem): string {
  switch (item.kind) {
    case 'chapter':
      return `${item.seriesId}:chapter:${item.key}`;
    case 'special-chapter':
      return `${item.seriesId}:special:${item.key}`;
    default:
      return `${item.seriesId}:${item.kind}`;
  }
}

const DraftItemRow = React.memo(function DraftItemRow({
  title,
  detail,
  onRemove,
}: {
  title: string;
  detail?: string;
  onRemove?: () => void;
}) {
  return (
    <View style={dpStyles.itemRow}>
      <View style={dpStyles.itemTextWrap}>
        <Text style={dpStyles.itemTitle}>{title}</Text>
        {detail ? <Text style={dpStyles.itemDetail}>{detail}</Text> : null}
      </View>
      {onRemove ? (
        <Pressable
          style={dpStyles.removeItemButton}
          onPress={onRemove}
          hitSlop={8}
          accessibilityLabel="Bỏ mục nháp">
          <Text style={dpStyles.removeItemText}>Bỏ</Text>
        </Pressable>
      ) : null}
    </View>
  );
});

const DraftGroupCard = React.memo(function DraftGroupCard({
  group,
  baseList,
  seriesList,
  onRemoveItem,
  onRemoveSeries,
  groupLabel,
  onMoveSeries,
  onOpenSeries,
}: {
  group: DraftSeriesGroup;
  baseList: MangaSeries[];
  seriesList: MangaSeries[];
  onRemoveItem: (item: DraftItem) => void;
  onRemoveSeries: (seriesId: string, name: string) => void;
  groupLabel?: string;
  onMoveSeries?: () => void;
  onOpenSeries?: (seriesId: string) => void;
}) {
  const removable = group.kind !== 'created' && group.kind !== 'deleted';
  return (
    <View style={dpStyles.groupCard}>
      <View style={dpStyles.groupHeader}>
        {onOpenSeries && group.kind !== 'deleted' ? (
          <Pressable
            style={dpStyles.groupNamePressable}
            onPress={() => onOpenSeries(group.seriesId)}
            hitSlop={{ top: 4, bottom: 4 }}
            accessibilityLabel="Mở chi tiết bộ truyện">
            <Text style={dpStyles.groupName} numberOfLines={1}>
              {group.name}
            </Text>
          </Pressable>
        ) : (
          <Text style={dpStyles.groupName} numberOfLines={1}>
            {group.name}
          </Text>
        )}
        {onMoveSeries ? (
          <Pressable
            style={dpStyles.groupBadge}
            onPress={onMoveSeries}
            hitSlop={{ top: 4, bottom: 4, left: 6, right: 6 }}
            accessibilityLabel="Chuyển sang nhóm">
            <Text style={dpStyles.groupBadgeText}>{groupLabel} ▾</Text>
          </Pressable>
        ) : null}
        {group.kind !== 'modified' ? (
          <View
            style={[
              dpStyles.kindTag,
              group.kind === 'created' && dpStyles.kindTagCreated,
              group.kind === 'deleted' && dpStyles.kindTagDeleted,
            ]}>
            <Text style={dpStyles.kindTagText}>{KIND_LABEL[group.kind]}</Text>
          </View>
        ) : null}
        <Pressable
          style={dpStyles.removeSeriesIconButton}
          onPress={() => onRemoveSeries(group.seriesId, group.name)}
          hitSlop={4}
          accessibilityLabel="Bỏ cả bộ">
          <Ionicons name="trash-outline" size={18} color="#dc2626" />
        </Pressable>
      </View>

      {group.items.map((item) => {
        const desc = describeDraftItem(baseList, seriesList, item);
        return (
          <DraftItemRow
            key={draftItemKey(item)}
            title={desc.title}
            detail={desc.detail}
            onRemove={removable ? () => onRemoveItem(item) : undefined}
          />
        );
      })}

    </View>
  );
});

interface DraftPanelProps {
  visible: boolean;
  onClose: () => void;
  onOpenSeries: (seriesId: string) => void;
}

export default function DraftPanel({ visible, onClose, onOpenSeries }: DraftPanelProps) {
  const {
    seriesList,
    baseList,
    draftItems,
    pendingOps,
    countDraft,
    revertDraftItem,
    revertDraftSeries,
    exitDraftApply,
    exitDraftDiscard,
    draftGroups,
    startSplitGroups,
    ungroupDraft,
    addDraftGroup,
    moveDraftSeriesToGroup,
    mergeDraftGroups,
    removeDraftGroup,
    applyDraftGroup,
  } = useAppData();

  const [picker, setPicker] = useState<{
    title: string;
    groups: { id: string; label: string }[];
    onPick: (id: string) => void;
  } | null>(null);

  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);

  const [menuOpen, setMenuOpen] = useState(false);

  // Khi ẩn panel (vd để mở chi tiết bộ), đóng modal con để không chồng lên màn chi tiết.
  useEffect(() => {
    if (!visible) {
      setPicker(null);
      setMenuOpen(false);
    }
  }, [visible]);

  const groups = useMemo(
    () => groupDraftItemsBySeries(baseList, seriesList, draftItems),
    [baseList, seriesList, draftItems],
  );

  const groupCounts = useMemo(
    () => (draftGroups.mode === 'groups' ? countDraftByGroup(seriesList, pendingOps, draftGroups) : {}),
    [seriesList, pendingOps, draftGroups],
  );

  const selectedGid =
    draftGroups.mode === 'groups' &&
    selectedGroupId !== null &&
    draftGroups.groups.some((g) => g.id === selectedGroupId)
      ? selectedGroupId
      : null;

  const selectedGroupSeriesIds = useMemo(
    () =>
      selectedGid
        ? listDraftGroupSeriesIds(seriesList, pendingOps, draftGroups, selectedGid)
        : [],
    [seriesList, pendingOps, draftGroups, selectedGid],
  );

  const visibleGroups = useMemo(() => {
    if (!selectedGid) return groups;
    return groups.filter((g) => draftGroups.seriesToGroup[g.seriesId] === selectedGid);
  }, [groups, draftGroups, selectedGid]);

  const nameOf = useCallback(
    (id: string) =>
      (seriesList.find((s) => s.id === id) ?? baseList.find((s) => s.id === id))?.name ?? '(không tên)',
    [seriesList, baseList],
  );

  const applyAndClose = useCallback(() => {
    exitDraftApply();
    onClose();
  }, [exitDraftApply, onClose]);

  const discardAndClose = useCallback(() => {
    exitDraftDiscard();
    onClose();
  }, [exitDraftDiscard, onClose]);

  const handleRemoveItem = useCallback((item: DraftItem) => revertDraftItem(item), [revertDraftItem]);

  const handleRemoveSeries = useCallback(
    (seriesId: string, name: string) => {
      const comp = seriesComponent(seriesList, pendingOps, seriesId);
      const compIds = comp.length > 0 ? comp : [seriesId];
      const dragged = compIds.filter((id) => id !== seriesId);
      const draggedNames = dragged.map(nameOf);
      const message =
        dragged.length > 0
          ? `Bỏ cả bộ "${name}" sẽ kéo theo ${dragged.length} bộ khác: ${draggedNames.join(', ')}.`
          : `Bỏ toàn bộ nháp của bộ "${name}"?`;
      Alert.alert('Bỏ cả bộ', message, [
        { text: 'Hủy', style: 'cancel' },
        { text: 'Bỏ', style: 'destructive', onPress: () => revertDraftSeries(seriesId) },
      ]);
    },
    [seriesList, pendingOps, nameOf, revertDraftSeries],
  );

  const handleTurnOff = useCallback(() => {
    const groupNote = draftGroups.mode === 'groups' ? ` trong ${draftGroups.groups.length} nhóm` : '';
    Alert.alert('Tắt chế độ Nháp', `Còn ${countDraft} mục nháp${groupNote} chưa chốt. Bạn muốn làm gì?`, [
      { text: 'Áp dụng', onPress: applyAndClose },
      { text: 'Xóa nháp', style: 'destructive', onPress: discardAndClose },
      { text: 'Hủy', style: 'cancel' },
    ]);
  }, [countDraft, draftGroups, applyAndClose, discardAndClose]);

  const handleDiscardAll = useCallback(() => {
    const groupNote = draftGroups.mode === 'groups' ? ` trong ${draftGroups.groups.length} nhóm` : '';
    Alert.alert('Xóa tất cả nháp', `${countDraft} mục${groupNote} sẽ bị bỏ.`, [
      { text: 'Hủy', style: 'cancel' },
      { text: 'Xóa tất cả', style: 'destructive', onPress: discardAndClose },
    ]);
  }, [countDraft, draftGroups, discardAndClose]);

  const handleSplit = useCallback(() => startSplitGroups(), [startSplitGroups]);

  const handleUngroup = useCallback(() => ungroupDraft(), [ungroupDraft]);

  const handleAddGroup = useCallback(() => {
    if (!addDraftGroup()) Alert.alert('Không thể thêm', 'Tối đa 5 nhóm.');
  }, [addDraftGroup]);

  const openMovePicker = useCallback(
    (seriesId: string, name: string) => {
      const currentGid = draftGroups.seriesToGroup[seriesId];
      const options = draftGroups.groups
        .filter((grp) => grp.id !== currentGid)
        .map((grp) => ({ id: grp.id, label: getGroupLabel(draftGroups, grp.id) ?? grp.id }));
      setPicker({
        title: `Chuyển "${name}" sang nhóm`,
        groups: options,
        onPick: (targetId) => {
          setPicker(null);
          const { movedCount } = moveDraftSeriesToGroup(seriesId, targetId);
          if (movedCount > 1) {
            Alert.alert(
              'Đã chuyển nhóm',
              `Đã chuyển ${movedCount} bộ sang nhóm ${getGroupLabel(draftGroups, targetId) ?? targetId} (do liên quan cha-con).`,
            );
          }
        },
      });
    },
    [draftGroups, moveDraftSeriesToGroup],
  );

  const openMergePicker = useCallback(
    (sourceId: string) => {
      const options = draftGroups.groups
        .filter((grp) => grp.id !== sourceId)
        .map((grp) => ({ id: grp.id, label: getGroupLabel(draftGroups, grp.id) ?? grp.id }));
      setPicker({
        title: 'Gộp vào nhóm',
        groups: options,
        onPick: (targetId) => {
          setPicker(null);
          mergeDraftGroups(sourceId, targetId);
          setSelectedGroupId(targetId);
        },
      });
    },
    [draftGroups, mergeDraftGroups],
  );

  const handleRemoveSelectedGroup = useCallback(() => {
    if (!selectedGid) return;
    const n = selectedGroupSeriesIds.length;
    const m = groupCounts[selectedGid] ?? 0;
    if (n === 0 && m === 0) {
      removeDraftGroup(selectedGid);
      return;
    }
    Alert.alert('Xóa nhóm', `${n} bộ, ${m} thay đổi sẽ bị bỏ.`, [
      { text: 'Hủy', style: 'cancel' },
      { text: 'Xóa nhóm', style: 'destructive', onPress: () => removeDraftGroup(selectedGid) },
    ]);
  }, [selectedGid, selectedGroupSeriesIds, groupCounts, removeDraftGroup]);

  return (
    <>
      <Modal visible={visible} animationType="slide" transparent={false} onRequestClose={onClose}>
        <SafeAreaView style={styles.fullscreenModal}>
        <View style={dpStyles.header}>
          <Pressable style={dpStyles.backButton} onPress={onClose} hitSlop={8} accessibilityLabel="Quay lại">
            <Ionicons name="arrow-back" size={24} color="#1e293b" />
          </Pressable>
          <Text style={dpStyles.title} numberOfLines={1}>
            Nháp ({countDraft})
          </Text>
          <Pressable style={dpStyles.turnOffButton} onPress={handleTurnOff} accessibilityLabel="Tắt nháp">
            <Text style={dpStyles.turnOffText}>Tắt nháp</Text>
          </Pressable>
        </View>

        {draftGroups.mode === 'none' && groups.length > 0 ? (
          <Pressable style={dpStyles.splitButton} onPress={handleSplit} accessibilityLabel="Chia theo nhãn">
            <Ionicons name="git-branch-outline" size={18} color="#6366f1" />
            <Text style={dpStyles.splitButtonText}>Chia theo nhãn</Text>
          </Pressable>
        ) : null}

        {draftGroups.mode === 'groups' ? (
          <View style={dpStyles.chipBar}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={dpStyles.chipScroll}
              contentContainerStyle={dpStyles.chipBarContent}>
              <Pressable
                style={[dpStyles.chip, selectedGid === null && dpStyles.chipActive]}
                onPress={() => setSelectedGroupId(null)}
                hitSlop={{ top: 6, bottom: 6, left: 2, right: 2 }}
                accessibilityLabel="Tất cả">
                <Text style={[dpStyles.chipText, selectedGid === null && dpStyles.chipTextActive]}>
                  Tất cả
                </Text>
              </Pressable>
              {draftGroups.groups.map((grp) => {
                const label = getGroupLabel(draftGroups, grp.id) ?? grp.id;
                const count = groupCounts[grp.id] ?? 0;
                const active = selectedGid === grp.id;
                return (
                  <Pressable
                    key={grp.id}
                    style={[dpStyles.chip, active && dpStyles.chipActive]}
                    onPress={() => setSelectedGroupId(active ? null : grp.id)}
                    hitSlop={{ top: 6, bottom: 6, left: 2, right: 2 }}
                    accessibilityLabel={`Nhóm ${label}`}>
                    <Text style={[dpStyles.chipText, active && dpStyles.chipTextActive]}>
                      {label} ({count})
                    </Text>
                  </Pressable>
                );
              })}
              {draftGroups.groups.length < MAX_DRAFT_GROUPS ? (
                <Pressable
                  style={[dpStyles.chip, dpStyles.chipAdd]}
                  onPress={handleAddGroup}
                  hitSlop={{ top: 6, bottom: 6, left: 2, right: 2 }}
                  accessibilityLabel="Thêm nhóm">
                  <Text style={dpStyles.chipAddText}>+</Text>
                </Pressable>
              ) : null}
            </ScrollView>
            <Pressable
              style={dpStyles.menuButton}
              onPress={() => setMenuOpen(true)}
              accessibilityLabel="Menu nhóm">
              <Ionicons name="ellipsis-horizontal" size={22} color="#1e293b" />
            </Pressable>
          </View>
        ) : null}

        {groups.length === 0 ? (
          <View style={dpStyles.emptyWrap}>
            <Ionicons name="document-text-outline" size={48} color="#cbd5e1" />
            <Text style={dpStyles.emptyText}>Chưa có thay đổi nào</Text>
          </View>
        ) : (
          <FlatList
            style={{ flex: 1 }}
            contentContainerStyle={dpStyles.listContent}
            data={visibleGroups}
            keyExtractor={(g) => g.seriesId}
            ListEmptyComponent={
              visibleGroups.length === 0 ? <Text style={dpStyles.emptyText}>Nhóm này chưa có bộ nào</Text> : undefined
            }
            renderItem={({ item }) => (
              <DraftGroupCard
                group={item}
                baseList={baseList}
                seriesList={seriesList}
                onRemoveItem={handleRemoveItem}
                onRemoveSeries={handleRemoveSeries}
                groupLabel={
                  draftGroups.mode === 'groups'
                    ? getGroupLabel(draftGroups, draftGroups.seriesToGroup[item.seriesId]) ?? '?'
                    : undefined
                }
                onMoveSeries={
                  draftGroups.mode === 'groups' ? () => openMovePicker(item.seriesId, item.name) : undefined
                }
                onOpenSeries={onOpenSeries}
              />
            )}
          />
        )}

        <View style={dpStyles.footer}>
          <Pressable style={[dpStyles.footerButton, dpStyles.footerApply]} onPress={applyAndClose}>
            <Text style={dpStyles.footerApplyText}>Áp dụng tất cả</Text>
          </Pressable>
          <Pressable style={[dpStyles.footerButton, dpStyles.footerDiscard]} onPress={handleDiscardAll}>
            <Text style={dpStyles.footerDiscardText}>Xóa tất cả</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </Modal>

    <Modal visible={picker !== null} animationType="fade" transparent onRequestClose={() => setPicker(null)}>
      <Pressable style={dpStyles.pickerBackdrop} onPress={() => setPicker(null)}>
        <Pressable style={dpStyles.pickerSheet} onPress={() => {}}>
          <Text style={dpStyles.pickerTitle}>{picker?.title}</Text>
          {picker?.groups.map((opt) => (
            <Pressable key={opt.id} style={dpStyles.pickerRow} onPress={() => picker.onPick(opt.id)}>
              <Text style={dpStyles.pickerRowText}>Nhóm {opt.label}</Text>
            </Pressable>
          ))}
          <Pressable style={dpStyles.pickerCancel} onPress={() => setPicker(null)}>
            <Text style={dpStyles.pickerCancelText}>Hủy</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>

    <Modal visible={menuOpen} animationType="fade" transparent onRequestClose={() => setMenuOpen(false)}>
      <Pressable style={dpStyles.pickerBackdrop} onPress={() => setMenuOpen(false)}>
        <Pressable style={dpStyles.pickerSheet} onPress={() => {}}>
          <Text style={dpStyles.pickerTitle}>
            {selectedGid
              ? `Nhóm ${getGroupLabel(draftGroups, selectedGid) ?? selectedGid}`
              : 'Nhóm nháp'}
          </Text>
          {selectedGid ? (
            <>
              {selectedGroupSeriesIds.length > 0 ? (
                <Pressable
                  style={dpStyles.pickerRow}
                  onPress={() => {
                    setMenuOpen(false);
                    applyDraftGroup(selectedGid);
                  }}>
                  <Text style={dpStyles.pickerRowText}>Áp dụng nhóm này</Text>
                </Pressable>
              ) : null}
              {selectedGroupSeriesIds.length > 0 && draftGroups.groups.length > 1 ? (
                <Pressable
                  style={dpStyles.pickerRow}
                  onPress={() => {
                    setMenuOpen(false);
                    openMergePicker(selectedGid);
                  }}>
                  <Text style={dpStyles.pickerRowText}>Gộp vào nhóm khác…</Text>
                </Pressable>
              ) : null}
              <Pressable
                style={dpStyles.pickerRow}
                onPress={() => {
                  setMenuOpen(false);
                  handleRemoveSelectedGroup();
                }}>
                <Text style={[dpStyles.pickerRowText, dpStyles.menuDeleteText]}>Xóa nhóm</Text>
              </Pressable>
            </>
          ) : null}
          <Pressable
            style={dpStyles.pickerRow}
            onPress={() => {
              setMenuOpen(false);
              setSelectedGroupId(null);
              handleUngroup();
            }}>
            <Text style={dpStyles.pickerRowText}>Không chia</Text>
          </Pressable>
          {!selectedGid ? (
            <Text style={dpStyles.menuHintText}>Chọn một nhóm ở thanh chip để áp dụng/gộp/xóa.</Text>
          ) : null}
          <Pressable style={dpStyles.pickerCancel} onPress={() => setMenuOpen(false)}>
            <Text style={dpStyles.pickerCancelText}>Đóng</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  </>
  );
}

const dpStyles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: GRID_PADDING,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    backgroundColor: '#fff',
  },
  backButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
  },
  title: {
    flex: 1,
    fontSize: 18,
    fontWeight: '700',
    color: '#1e293b',
  },
  turnOffButton: {
    minHeight: 44,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fef3c7',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: PENDING_GOLD,
  },
  turnOffText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#b45309',
  },
  listContent: {
    padding: GRID_PADDING,
    paddingBottom: 16,
  },
  groupCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  groupName: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    color: '#1e293b',
  },
  groupNamePressable: {
    flex: 1,
    minHeight: 36,
    justifyContent: 'center',
  },
  kindTag: {
    backgroundColor: '#eef2ff',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  kindTagCreated: {
    backgroundColor: '#dcfce7',
  },
  kindTagDeleted: {
    backgroundColor: '#fee2e2',
  },
  kindTagText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#4338ca',
  },
  groupBadge: {
    minWidth: 64,
    minHeight: 36,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#c7d2fe',
    backgroundColor: '#eef2ff',
  },
  groupBadgeText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#4338ca',
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  itemTextWrap: {
    flex: 1,
  },
  itemTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1e293b',
  },
  itemDetail: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 2,
  },
  removeItemButton: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fee2e2',
    borderRadius: 8,
  },
  removeItemText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#dc2626',
  },
  removeSeriesIconButton: {
    minWidth: 36,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  emptyWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: GRID_PADDING,
  },
  emptyText: {
    fontSize: 15,
    color: '#94a3b8',
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    padding: GRID_PADDING,
    paddingBottom: 12,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    backgroundColor: '#fff',
  },
  footerButton: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
  },
  footerApply: {
    backgroundColor: '#16a34a',
  },
  footerApplyText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#ffffff',
  },
  footerDiscard: {
    backgroundColor: '#fee2e2',
    borderWidth: 1,
    borderColor: '#fca5a5',
  },
  footerDiscardText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#dc2626',
  },
  splitButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 44,
    marginHorizontal: GRID_PADDING,
    marginTop: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#c7d2fe',
    backgroundColor: '#eef2ff',
  },
  splitButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#4338ca',
  },
  chipBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  chipScroll: {
    flex: 1,
  },
  chipBarContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
    paddingLeft: GRID_PADDING,
    paddingRight: 8,
  },
  chip: {
    minHeight: 32,
    minWidth: 64,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#f8fafc',
  },
  chipActive: {
    backgroundColor: '#eef2ff',
    borderColor: '#6366f1',
  },
  chipText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#475569',
  },
  chipTextActive: {
    color: '#4338ca',
  },
  chipAdd: {
    minWidth: 44,
    backgroundColor: '#ffffff',
    borderStyle: 'dashed',
  },
  chipAddText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#6366f1',
  },
  menuButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 4,
  },
  pickerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    padding: GRID_PADDING,
  },
  pickerSheet: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
  },
  pickerTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1e293b',
    marginBottom: 8,
  },
  pickerRow: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 8,
    borderRadius: 8,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  pickerRowText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#334155',
  },
  menuDeleteText: {
    color: '#dc2626',
  },
  menuHintText: {
    fontSize: 13,
    color: '#64748b',
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  pickerCancel: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
  },
  pickerCancelText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#475569',
  },
});


