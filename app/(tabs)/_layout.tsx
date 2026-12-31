import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import React from 'react';
import { View } from 'react-native';

import { HapticTab } from '@/components/haptic-tab';
import { useAppData } from '@/contexts/AppDataContext';
import { PENDING_GOLD } from '@/styles/homeStyles';

export const unstable_settings = {
  anchor: 'index',
};

export default function TabLayout() {
  const { requestCreateSeries, requestDraftToggle, requestDraftPanel, draftMode, draftPaused, countDraft, draftGroups } = useAppData();

  return (
    <Tabs
      backBehavior="initialRoute"
      screenOptions={{
        tabBarActiveTintColor: '#6366f1',
        tabBarInactiveTintColor: '#94a3b8',
        tabBarStyle: { backgroundColor: '#ffffff', borderTopColor: '#e2e8f0' },
        headerShown: false,
        tabBarButton: HapticTab,
      }}>
      <Tabs.Screen
        name="add"
        options={{
          title: 'Thêm bộ',
          tabBarAccessibilityLabel: 'Thêm bộ truyện',
          tabBarIcon: ({ focused }) => <Ionicons name="add-circle" size={30} color="#6366f1" />,
        }}
        listeners={({ navigation }) => ({
          tabPress: (e) => {
            e.preventDefault();
            navigation.navigate('index');
            requestCreateSeries();
          },
        })}
      />
      <Tabs.Screen
        name="draft"
        options={{
          title: draftMode || draftPaused ? `Nháp (${countDraft})` : 'Nháp',
          tabBarAccessibilityLabel: 'Nháp',
          ...(draftMode
            ? { tabBarInactiveTintColor: '#b45309', tabBarItemStyle: { backgroundColor: '#fef3c7' } }
            : draftPaused
              ? { tabBarInactiveTintColor: '#b45309', tabBarItemStyle: { borderColor: PENDING_GOLD, borderWidth: 1 } }
              : {}),
          tabBarIcon: ({ color }) => (
            <View>
              <Ionicons name="create-outline" size={24} color={draftMode || draftPaused ? '#b45309' : (color as string)} />
              {(draftMode || draftPaused) && draftGroups.mode === 'groups' ? (
                <View
                  style={{
                    position: 'absolute',
                    top: -2,
                    right: -4,
                    width: 8,
                    height: 8,
                    borderRadius: 4,
                    backgroundColor: PENDING_GOLD,
                  }}
                />
              ) : null}
            </View>
          ),
        }}
        listeners={({ navigation }) => ({
          tabPress: (e) => {
            e.preventDefault();
            navigation.navigate('index');
            requestDraftToggle();
          },
          tabLongPress: () => {
            navigation.navigate('index');
            requestDraftPanel();
          },
        })}
      />
      <Tabs.Screen
        name="index"
        options={{
          title: 'Trang chủ',
          tabBarIcon: ({ color }) => <Ionicons name="library-outline" size={24} color={color as string} />,
        }}
      />
      <Tabs.Screen
        name="history"
        options={{
          title: 'Lịch sử',
          tabBarIcon: ({ color }) => <Ionicons name="time-outline" size={24} color={color as string} />,
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Cài đặt',
          tabBarIcon: ({ color }) => <Ionicons name="settings-outline" size={24} color={color as string} />,
        }}
      />
    </Tabs>
  );
}
