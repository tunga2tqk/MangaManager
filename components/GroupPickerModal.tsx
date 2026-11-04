import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import {
  Alert,
  Keyboard,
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
import { groupErrorToMessage } from '@/utils/groupOps';

interface GroupPickerModalProps {
  visible: boolean;
  groups: MangaSeries[];
  childCounts: Record<string, number>;
  selectedGroupId: string | null;
  onSelectGroup: (groupId: string) => void;
  onCreateGroup: (name: string) => void;
  onRequestClose: () => void;
}

export default function GroupPickerModal({
  visible,
  groups,
  childCounts,
  selectedGroupId,
  onSelectGroup,
  onCreateGroup,
  onRequestClose,
}: GroupPickerModalProps) {
  const [newGroupName, setNewGroupName] = useState('');

  useEffect(() => {
    if (visible) {
      setNewGroupName('');
    }
  }, [visible]);

  const handleCreate = () => {
    const name = newGroupName.trim();
    if (!name) {
      Alert.alert('Tên không hợp lệ', groupErrorToMessage('empty-name'));
      return;
    }
    const isDuplicate = groups.some((g) => g.name.toLowerCase() === name.toLowerCase());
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
            <Pressable style={StyleSheet.absoluteFill} onPress={Keyboard.dismiss} />
            <SafeAreaView edges={['bottom']} style={[styles.modalContent, styles.groupPickerContent]}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Chọn bộ lớn</Text>
                <Pressable onPress={onRequestClose} hitSlop={8}>
                  <Ionicons name="close" size={26} color="#64748b" />
                </Pressable>
              </View>

              <Text style={styles.label}>Bộ lớn hiện có</Text>
              <ScrollView
                style={pickerStyles.list}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                showsVerticalScrollIndicator={false}>
                {groups.length === 0 ? (
                  <Text style={pickerStyles.emptyText}>
                    Chưa có bộ lớn nào. Hãy tạo bộ lớn mới bên dưới.
                  </Text>
                ) : (
                  groups.map((group) => {
                    const selected = group.id === selectedGroupId;
                    return (
                      <Pressable
                        key={group.id}
                        style={[pickerStyles.groupRow, selected && pickerStyles.groupRowSelected]}
                        onPress={() => onSelectGroup(group.id)}>
                        <Ionicons name="folder" size={18} color="#6366f1" />
                        <Text style={pickerStyles.groupName} numberOfLines={1}>
                          {group.name}
                        </Text>
                        <Text style={pickerStyles.groupChildCount}>
                          {childCounts[group.id] ?? 0} bộ nhỏ
                        </Text>
                        {selected && <Ionicons name="checkmark-circle" size={20} color="#4338ca" />}
                      </Pressable>
                    );
                  })
                )}
              </ScrollView>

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
            </SafeAreaView>
          </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const pickerStyles = StyleSheet.create({
  list: {
    maxHeight: 280,
  },
  emptyText: {
    fontSize: 13,
    color: '#94a3b8',
    fontStyle: 'italic',
    paddingVertical: 12,
  },
  groupRow: {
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
  groupRowSelected: {
    backgroundColor: '#eef2ff',
    borderColor: '#6366f1',
  },
  groupName: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: '#1e293b',
  },
  groupChildCount: {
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
