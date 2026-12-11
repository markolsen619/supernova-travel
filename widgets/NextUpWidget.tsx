import React from 'react';
import { FlexWidget, ImageWidget, OverlapWidget, TextWidget } from 'react-native-android-widget';
import { entryAt, widgetPhotoUrl, type WidgetView } from '@/utils/widgetTimeline';

const EMPTY: WidgetView = { kind: 'empty', eyebrow: 'SUPERNOVA', title: 'Plan your next trip', detail: null, second: null, url: 'supernova://create', imageKey: null };
const STAR = require('../assets/widget/star.png');

/**
 * Supernova's Android Home Screen widget (spec docs/superpowers/specs/2026-11-12-packing-holidays-widget-design.md):
 * draws the entry in effect now from the app's precomputed entries (utils/widgetTimeline) — the same content as the
 * iPhone widget. Photo layouts (countdown, a trip day with nothing left — owner 2026-12-10) put the trip's cover behind
 * the text with the star in the corner; the rest is the ticket-like dark card. Tapping opens the flight, the trip or Create.
 */
export function NextUpWidget({ entries, coverUrl = null, width = 320, height = 160 }: { entries: { at: number; view: WidgetView }[]; coverUrl?: string | null; width?: number; height?: number }) {
  const v = entryAt(entries, Date.now()) ?? EMPTY;
  const photo = widgetPhotoUrl(v, coverUrl);
  const text = (
    <FlexWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri: v.url }}
      style={{
        height: 'match_parent',
        width: 'match_parent',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: 14,
        borderRadius: 16,
        backgroundGradient: photo
          ? { from: 'rgba(0, 0, 0, 0.05)', to: 'rgba(0, 0, 0, 0.65)', orientation: 'TOP_BOTTOM' }
          : { from: '#1a1035', to: '#0f0a29', orientation: 'TOP_BOTTOM' },
      }}
    >
      <FlexWidget style={{ width: 'match_parent', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <TextWidget text={v.eyebrow} style={{ fontSize: 11, fontWeight: '600', letterSpacing: 0.08, color: '#E8E4F2' }} maxLines={1} truncate="END" />
        {photo ? <ImageWidget image={STAR} imageWidth={18} imageHeight={18} /> : null}
      </FlexWidget>
      <FlexWidget style={{ flexDirection: 'column', flexGap: 2 }}>
        <TextWidget text={v.title} style={{ fontSize: 18, fontWeight: '600', color: '#FFFFFF' }} maxLines={2} truncate="END" />
        {v.detail ? <TextWidget text={v.detail} style={{ fontSize: 13, fontWeight: '500', color: '#E8E4F2' }} maxLines={1} truncate="END" /> : null}
        {v.second ? <TextWidget text={v.second} style={{ fontSize: 13, color: '#C9C2DD' }} maxLines={1} truncate="END" /> : null}
      </FlexWidget>
    </FlexWidget>
  );
  if (!photo) return text;
  return (
    <OverlapWidget style={{ height: 'match_parent', width: 'match_parent', borderRadius: 16, backgroundColor: '#0f0a29' }}>
      <ImageWidget image={photo as `https:${string}`} imageWidth={width} imageHeight={height} resizeMode="cover" radius={16} />
      {text}
    </OverlapWidget>
  );
}
