import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import i18n from '../src/i18n/index';
import { useQuotaPools } from '@/features/quota/hooks/useQuotaPools';
import { apiClient } from '@/services/api/client';
import { configApi } from '@/services/api/config';
import { quotaSamplesApi } from '@/services/api/quotaSamples';
import { usageStatsApi } from '@/services/api/usageStats';
import { useConfigStore, useNotificationStore } from '@/stores';

afterEach(() => {
  mock.restore();
  useNotificationStore.setState({ notifications: [] });
  useConfigStore.getState().clearCache();
});

function openQuotaPageOnServerA() {
  let connection = 1;
  const reads: number[] = [];
  spyOn(apiClient, 'getConnectionRevision').mockImplementation(() => connection);
  spyOn(quotaSamplesApi, 'list').mockImplementation(async (range) => {
    reads.push(connection);
    return { ...range, series: [] };
  });
  spyOn(configApi, 'getConfig').mockImplementation(async () => {
    reads.push(connection);
    return {};
  });
  const recordingSent = Promise.withResolvers<void>();
  const recordingSettled = Promise.withResolvers<boolean>();
  spyOn(usageStatsApi, 'enableRecording').mockImplementation(async () => {
    recordingSent.resolve();
    return recordingSettled.promise;
  });

  let pools!: ReturnType<typeof useQuotaPools>;
  function Harness() {
    pools = useQuotaPools({
      entries: [],
      quotaFor: () => undefined,
      credentialFor: () => null,
      displayNameFor: () => '',
      connected: true,
      session: 0,
    });
    return null;
  }
  renderToStaticMarkup(createElement(Harness));

  return {
    reads,
    turnOnRecording: () => pools.enableRecording(),
    recordingSent: recordingSent.promise,
    finishRecording: (live: boolean) => recordingSettled.resolve(live),
    failRecording: (error: Error) => recordingSettled.reject(error),
    switchConnection: () => {
      connection = 2;
    },
  };
}

const shown = () =>
  useNotificationStore.getState().notifications.map(({ message, type }) => ({ message, type }));

test('turning on recording that finishes after the connection changed shows and reloads nothing', async () => {
  const flow = openQuotaPageOnServerA();
  const turningOn = flow.turnOnRecording();
  await flow.recordingSent;
  flow.switchConnection();
  flow.finishRecording(false);
  await turningOn;
  expect(shown()).toEqual([]);
  expect(flow.reads).not.toContain(2);
});

test('turning on recording that fails after the connection changed shows nothing', async () => {
  const flow = openQuotaPageOnServerA();
  const turningOn = flow.turnOnRecording();
  await flow.recordingSent;
  flow.switchConnection();
  flow.failRecording(new Error('timeout of 30000ms exceeded'));
  await turningOn;
  expect(shown()).toEqual([]);
});

test('turning on recording shows nothing when the connection changes during its reload', async () => {
  const flow = openQuotaPageOnServerA();
  const turningOn = flow.turnOnRecording();
  await flow.recordingSent;
  spyOn(quotaSamplesApi, 'list').mockImplementation(async (range) => {
    flow.switchConnection();
    return { ...range, series: [] };
  });
  flow.finishRecording(false);
  await turningOn;
  expect(shown()).toEqual([]);
  expect(flow.reads).not.toContain(2);
});

test('turning on recording that has not started on its own connection warns and reloads', async () => {
  const flow = openQuotaPageOnServerA();
  const turningOn = flow.turnOnRecording();
  await flow.recordingSent;
  flow.finishRecording(false);
  await turningOn;
  expect(shown()).toEqual([{ message: i18n.t('usage.disabled.not_started'), type: 'warning' }]);
  expect(flow.reads).toEqual([1, 1]);
});

test('turning on recording that fails on its own connection shows the error', async () => {
  const flow = openQuotaPageOnServerA();
  const turningOn = flow.turnOnRecording();
  await flow.recordingSent;
  flow.failRecording(new Error('invalid_config'));
  await turningOn;
  expect(shown()).toEqual([{ message: 'invalid_config', type: 'error' }]);
});
