import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { styles } from '@/styles/homeStyles';
import type { MangaSeries } from '@/types';
import { getCompactPath, groupErrorToMessage } from '@/utils/groupOps';
import { normalizeSearch } from '@/utils/text';
import { sortByName } from '@/utils/sortOps';

interface SeriesPickerModalProps {
  visible: boolean;
  mode: 'parent' | 'child';
  candidates: MangaSeries[];
  allSeries: MangaSeries[];
  childCounts: Record<string, number>;
  selectedId: string | null;
  onSelect: (seriesId: string) => void;
  onCreateGroup?: (name: string) => void;
  onRequestClose: () => void;
}

export default function SeriesPickerModal({
  visible,
  mode,
  candidates,
  allSeries,
  childCounts,
  selectedId,
  onSelect,
  onCreateGroup,
  onRequestClose,
}: SeriesPickerModalProps) {
  const [query, setQuery] = useState('');
  const [newGroupName, setNewGroupName] = useState('');

  useEffect(() => {
    if (visible) {
      setQuery('');
      setNewGroupName('');
    }
  }, [visible]);

  const filtered = useMemo(() => {
    const q = normalizeSearch(query.trim());
    const base = q ? candidates.filter((s) => normalizeSearch(s.name).includes(q)) : candidates;
    return sortByName(base);
  }, [candidates, query]);

  const pathText = (seriesId: string): string | null =>
    getCompactPath(seriesId, allSeries, {
      includeSelf: false,
      leading: 'thuộc ',
      maxLength: 40,
    });

  const handleCreate = () => {
    if (!onCreateGroup) return;
    const name = newGroupName.trim();
    if (!name) {
      Alert.alert('Tên không hợp lệ', groupErrorToMessage('empty-name'));
      return;
    }
    const isDuplicate = allSeries.some(
      (s) => s.isGroup === true && s.name.toLowerCase() === name.toLowerCase(),
    );
    if (isDuplicate) {
      Alert.alert('Tên không hợp lệ', groupErrorToMessage('duplicate-name'));
      return;
    }
    onCreateGroup(name);
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onRequestClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}>
        <View style={styles.modalOverlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onRequestClose} />
          <SafeAreaView edges={['bottom']} style={[styles.modalContent, styles.groupPickerContent]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {mode === 'parent' ? 'Chuyển vào bộ khác' : 'Thêm bộ nhỏ'}
              </Text>
              <Pressable onPress={onRequestClose} hitSlop={8}>
                <Ionicons name="close" size={26} color="#64748b" />
              </Pressable>
            </View>

            <TextInput
              style={[styles.input, pickerStyles.searchInput]}
              placeholder="Tìm kiếm theo tên..."
              placeholderTextColor="#94a3b8"
              value={query}
              onChangeText={setQuery}
            />

            <ScrollView
              style={pickerStyles.list}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              showsVerticalScrollIndicator={false}>
              {filtered.length === 0 ? (
                <Text style={pickerStyles.emptyText}>Không có bộ nào phù hợp.</Text>
              ) : (
                filtered.map((series) => {
                  const selected = series.id === selectedId;
                  const path = pathText(series.id);
                  return (
                    <Pressable
                      key={series.id}
                      style={[pickerStyles.row, selected && pickerStyles.rowSelected]}
                      onPress={() => onSelect(series.id)}>
                      <Ionicons
                        name={series.isGroup === true ? 'folder' : 'library'}
                        size={18}
                        color="#6366f1"
                      />
                      <View style={pickerStyles.rowTextWrap}>
                        <Text style={pickerStyles.rowName} numberOfLines={1}>{series.name}</Text>
                        {path ? <Text style={pickerStyles.rowPath} numberOfLines={1}>{path}</Text> : null}
                      </View>
                      <Text style={pickerStyles.rowChildCount}>{childCounts[series.id] ?? 0} bộ nhỏ</Text>
                      {selected && <Ionicons name="checkmark-circle" size={20} color="#4338ca" />}
                    </Pressable>
                  );
                })
              )}
            </ScrollView>

            {mode === 'parent' && onCreateGroup ? (
              <>
                <Text style={styles.label}>Tạo bộ lớn mới</Text>
                <View style={pickerStyles.createRow}>
                  <TextInput
                    style={[styles.input, pickerStyles.createInput]}
                    placeholder="Nhập tên bộ lớn mới..."
                    placeholderTextColor="#94a3b8"
                    value={newGroupName}
                    onChangeText={setNewGroupName}
                    returnKeyType="done"
                    onSubmitEditing={handleCreate}
                  />
                  <Pressable style={pickerStyles.createBtn} onPress={handleCreate}>
                    <Ionicons name="add" size={18} color="#fff" />
                    <Text style={pickerStyles.createBtnText}>Tạo</Text>
                  </Pressable>
                </View>
              </>
            ) : null}
          </SafeAreaView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const pickerStyles = StyleSheet.create({
  searchInput: {
    marginBottom: 12,
  },
  list: {
    maxHeight: 280,
  },
  emptyText: {
    fontSize: 13,
    color: '#94a3b8',
    fontStyle: 'italic',
    paddingVertical: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#f8fafc',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 8,
  },
  rowSelected: {
    backgroundColor: '#eef2ff',
    borderColor: '#6366f1',
  },
  rowTextWrap: {
    flex: 1,
  },
  rowName: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1e293b',
  },
  rowPath: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 1,
  },
  rowChildCount: {
    fontSize: 12,
    color: '#64748b',
    fontWeight: '600',
  },
  createRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  createInput: {
    flex: 1,
  },
  createBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#6366f1',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    minHeight: 44,
    justifyContent: 'center',
  },
  createBtnText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
  },
});
