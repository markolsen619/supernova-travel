import React from 'react';
import type { ViewStyle } from 'react-native';
import { CloudSlash } from 'phosphor-react-native';
import { EmptyState } from '@/components/ui/EmptyState';
import { FAILURE_HELP } from '@/utils/mutationFailure';

/** A load that failed. Never show an "empty" state for it: "Your wallet is empty" is alarming when it isn't. */
export function LoadErrorState({ title, onRetry, size, style }: { title: string; onRetry: () => void; size?: 'sm' | 'md'; style?: ViewStyle }) {
  return (
    <EmptyState icon={CloudSlash} title={title} description={FAILURE_HELP} actionLabel="Try again" onAction={onRetry}
      actionHaptic="light" size={size} style={style} />
  );
}
