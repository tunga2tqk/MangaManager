import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import React from 'react';

import { HapticTab } from '@/components/haptic-tab';
import { useAppData } from '@/contexts/AppDataContext';

// TEMP-PLUS-LOG
const plusLog = (...a: unknown[]) => console.log('[TEMP-PLUS-LOG]', Date.now() % 100000, ...a);

export default function TabLayout() {
  const { requestCreateSeries } = useAppData();

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: '#6366f1',
        tabBarInactiveTintColor: '#94a3b8',
        tabBarStyle: { backgroundColor: '#ffffff', borderTopColor: '#e2e8f0' },
        headerShown: false,
        tabBarButton: HapticTab,
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: 'Trang chủ',
          tabBarIcon: ({ color }) => <Ionicons name="library-outline" size={24} color={color as string} />,
        }}
      />
      <Tabs.Screen
        name="add"
        options={{
          title: 'Thêm bộ',
          tabBarAccessibilityLabel: 'Thêm bộ truyện',
          tabBarIcon: ({ focused }) => <Ionicons name="add-circle" size={30} color="#6366f1" />,
        }}
        listeners={({ navigation }) => ({
          tabPress: (e) => {
            plusLog('add:tabPress');
            e.preventDefault();
            navigation.navigate('index');
            plusLog('add:after-navigate');
            requestCreateSeries();
            plusLog('add:after-request');
          },
        })}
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
