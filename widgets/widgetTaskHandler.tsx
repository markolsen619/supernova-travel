import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { WidgetTaskHandlerProps } from 'react-native-android-widget';
import { NextUpWidget } from './NextUpWidget';
import { WIDGET_COVER_KEY, WIDGET_ENTRIES_KEY } from '@/services/widgetData';

/** Android redraws the widget (added, every 30 min, resized) from the entries the app last saved; none → the plan view. */
export async function widgetTaskHandler(props: WidgetTaskHandlerProps) {
  if (props.widgetAction === 'WIDGET_DELETED' || props.widgetAction === 'WIDGET_CLICK') return;
  let entries = [];
  let coverUrl: string | null = null;
  try {
    const raw = await AsyncStorage.getItem(WIDGET_ENTRIES_KEY);
    entries = raw ? JSON.parse(raw) : [];
    coverUrl = (await AsyncStorage.getItem(WIDGET_COVER_KEY)) || null;
  } catch {
    entries = [];
  }
  const { width, height } = props.widgetInfo;
  props.renderWidget(<NextUpWidget entries={Array.isArray(entries) ? entries : []} coverUrl={coverUrl} width={width} height={height} />);
}
