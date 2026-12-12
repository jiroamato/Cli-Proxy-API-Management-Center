import { apiClient } from '@/services/api/client';
import { usageStatsApi } from '@/services/api/usageStats';

export type RecordingStart = 'live' | 'not_started' | 'connection_changed';

export async function startRecording(reload: () => Promise<void>): Promise<RecordingStart> {
  const connection = apiClient.getConnectionRevision();
  const isCurrent = () => connection === apiClient.getConnectionRevision();
  try {
    const live = await usageStatsApi.enableRecording();
    if (!isCurrent()) return 'connection_changed';
    await reload();
    if (!isCurrent()) return 'connection_changed';
    return live ? 'live' : 'not_started';
  } catch (enableError) {
    if (isCurrent()) throw enableError;
    return 'connection_changed';
  }
}
