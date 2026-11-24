import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useMemo } from 'react';
import { Alert, FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { GRID_PADDING } from '@/constants/layout';
import { useAppData } from '@/contexts/AppDataContext';
import { PENDING_GOLD, styles } from '@/styles/homeStyles';
import type { MangaSeries } from '@/types';
import {
  describeDraftItem,
  groupDraftItemsBySeries,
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
}: {
  group: DraftSeriesGroup;
  baseList: MangaSeries[];
  seriesList: MangaSeries[];
  onRemoveItem: (item: DraftItem) => void;
  onRemoveSeries: (seriesId: string, name: string) => void;
}) {
  const removable = group.kind !== 'created' && group.kind !== 'deleted';
  return (
    <View style={dpStyles.groupCard}>
      <View style={dpStyles.groupHeader}>
        <Text style={dpStyles.groupName} numberOfLines={1}>
          {group.name}
        </Text>
        <View
          style={[
            dpStyles.kindTag,
            group.kind === 'created' && dpStyles.kindTagCreated,
            group.kind === 'deleted' && dpStyles.kindTagDeleted,
          ]}>
          <Text style={dpStyles.kindTagText}>{KIND_LABEL[group.kind]}</Text>
        </View>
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

      <Pressable
        style={dpStyles.removeSeriesButton}
        onPress={() => onRemoveSeries(group.seriesId, group.name)}
        accessibilityLabel="Bỏ cả bộ">
        <Ionicons name="trash-outline" size={16} color="#dc2626" />
        <Text style={dpStyles.removeSeriesText}>Bỏ cả bộ</Text>
      </Pressable>
    </View>
  );
});

interface DraftPanelProps {
  visible: boolean;
  onClose: () => void;
}

export default function DraftPanel({ visible, onClose }: DraftPanelProps) {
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
  } = useAppData();

  const groups = useMemo(
    () => groupDraftItemsBySeries(baseList, seriesList, draftItems),
    [baseList, seriesList, draftItems],
  );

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
    Alert.alert('Tắt chế độ Nháp', `Còn ${countDraft} mục nháp chưa chốt. Bạn muốn làm gì?`, [
      { text: 'Áp dụng', onPress: applyAndClose },
      { text: 'Xóa nháp', style: 'destructive', onPress: discardAndClose },
      { text: 'Hủy', style: 'cancel' },
    ]);
  }, [countDraft, applyAndClose, discardAndClose]);

  const handleDiscardAll = useCallback(() => {
    Alert.alert('Xóa tất cả nháp', `${countDraft} mục sẽ bị bỏ.`, [
      { text: 'Hủy', style: 'cancel' },
      { text: 'Xóa tất cả', style: 'destructive', onPress: discardAndClose },
    ]);
  }, [countDraft, discardAndClose]);

  return (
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

        {groups.length === 0 ? (
          <View style={dpStyles.emptyWrap}>
            <Ionicons name="document-text-outline" size={48} color="#cbd5e1" />
            <Text style={dpStyles.emptyText}>Chưa có thay đổi nào</Text>
          </View>
        ) : (
          <FlatList
            style={{ flex: 1 }}
            contentContainerStyle={dpStyles.listContent}
            data={groups}
            keyExtractor={(g) => g.seriesId}
            renderItem={({ item }) => (
              <DraftGroupCard
                group={item}
                baseList={baseList}
                seriesList={seriesList}
                onRemoveItem={handleRemoveItem}
                onRemoveSeries={handleRemoveSeries}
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
  );
}

const dpStyles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: GRID_PADDING,
    paddingVertical: 10,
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
  removeSeriesButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 44,
    marginTop: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#fca5a5',
    backgroundColor: '#fff1f2',
  },
  removeSeriesText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#dc2626',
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
});


