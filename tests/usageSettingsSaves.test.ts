import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useUsageDashboard } from '@/features/usage/hooks/useUsageDashboard';
import { apiClient } from '@/services/api/client';
import { usageStatsApi, type UsageSettings } from '@/services/api/usageStats';

afterEach(() => mock.restore());

const plan = { provider: 'claude', account: 'a@example.com', monthlyUsd: 20 };
const price = { input: 7, output: 7 };

async function openDashboardOnServerA() {
  let connection = 1;
  const servers: Record<number, UsageSettings> = {
    1: { modelPrices: { 'a-model': { input: 3, output: 3 } }, accountPlans: [] },
    2: { modelPrices: { 'b-model': { input: 5, output: 5 } }, accountPlans: [] },
  };
  const requests: number[] = [];
  const route = () => {
    requests.push(connection);
    return connection;
  };
  spyOn(apiClient, 'getConnectionRevision').mockImplementation(() => connection);
  spyOn(usageStatsApi, 'getStats').mockImplementation(async () => {
    route();
    return { from: 0, to: 0, groups: [], truncated: false, unpricedModels: [] };
  });
  spyOn(usageStatsApi, 'getSpeed').mockImplementation(async () => {
    route();
    return [];
  });
  spyOn(usageStatsApi, 'getSettings').mockImplementation(async () => ({
    settings: servers[route()],
    defaultPrices: {},
  }));
  const firstSent = Promise.withResolvers<void>();
  const firstReleased = Promise.withResolvers<void>();
  let saves = 0;
  spyOn(usageStatsApi, 'saveSettings').mockImplementation(async (settings) => {
    const server = route();
    if (saves++ === 0) {
      firstSent.resolve();
      await firstReleased.promise;
    }
    servers[server] = settings;
    return settings;
  });
  const recordingSent = Promise.withResolvers<void>();
  const recordingSettled = Promise.withResolvers<boolean>();
  spyOn(usageStatsApi, 'enableRecording').mockImplementation(async () => {
    route();
    recordingSent.resolve();
    return recordingSettled.promise;
  });

  let dashboard!: ReturnType<typeof useUsageDashboard>;
  function Harness() {
    dashboard = useUsageDashboard('7d');
    return null;
  }
  renderToStaticMarkup(createElement(Harness));
  await dashboard.refresh();

  const queueTwoSaves = () =>
    Promise.all([
      dashboard.updateSettings((current) => ({ ...current, accountPlans: [plan] })),
      dashboard.updateSettings((current) => ({
        ...current,
        modelPrices: { ...current.modelPrices, 'a-only-model': price },
      })),
    ]);

  return {
    servers,
    requests,
    queueTwoSaves,
    firstSent: firstSent.promise,
    releaseFirst: () => firstReleased.resolve(),
    failFirst: (error: Error) => firstReleased.reject(error),
    turnOnRecording: () => dashboard.enableRecording(),
    recordingSent: recordingSent.promise,
    finishRecording: (live: boolean) => recordingSettled.resolve(live),
    failRecording: (error: Error) => recordingSettled.reject(error),
    switchConnection: () => {
      connection = 2;
    },
  };
}

test('saves queued on one connection run in order, each built on the last', async () => {
  const flow = await openDashboardOnServerA();
  const saving = flow.queueTwoSaves();
  await flow.firstSent;
  flow.releaseFirst();
  await saving;
  expect(flow.servers[1]).toEqual({
    modelPrices: { 'a-model': { input: 3, output: 3 }, 'a-only-model': price },
    accountPlans: [plan],
  });
});

test('a save queued before the connection changed never reaches the next server', async () => {
  const flow = await openDashboardOnServerA();
  const saving = flow.queueTwoSaves();
  await flow.firstSent;
  flow.switchConnection();
  flow.releaseFirst();
  await saving;
  expect(flow.servers[1]).toEqual({
    modelPrices: { 'a-model': { input: 3, output: 3 } },
    accountPlans: [plan],
  });
  expect(flow.servers[2]).toEqual({
    modelPrices: { 'b-model': { input: 5, output: 5 } },
    accountPlans: [],
  });
  expect(flow.requests).not.toContain(2);
});

test('a save that fails after the connection changed settles without an error', async () => {
  const flow = await openDashboardOnServerA();
  const saving = flow.queueTwoSaves();
  await flow.firstSent;
  flow.switchConnection();
  flow.failFirst(new Error('timeout of 30000ms exceeded'));
  await expect(saving).resolves.toEqual([undefined, undefined]);
});

test('a save that fails on its own connection still rejects', async () => {
  const flow = await openDashboardOnServerA();
  const saving = flow.queueTwoSaves();
  await flow.firstSent;
  flow.failFirst(new Error('invalid settings'));
  await expect(saving).rejects.toThrow('invalid settings');
});

test('turning on recording that fails after the connection changed reports nothing', async () => {
  const flow = await openDashboardOnServerA();
  const turningOn = flow.turnOnRecording();
  await flow.recordingSent;
  flow.switchConnection();
  flow.failRecording(new Error('timeout of 30000ms exceeded'));
  await expect(turningOn).resolves.toBe('connection_changed');
});

test('turning on recording that finishes after the connection changed reports and reloads nothing', async () => {
  const flow = await openDashboardOnServerA();
  const turningOn = flow.turnOnRecording();
  await flow.recordingSent;
  flow.switchConnection();
  flow.finishRecording(false);
  await expect(turningOn).resolves.toBe('connection_changed');
  expect(flow.requests).not.toContain(2);
});

test('turning on recording that has not started on its own connection says so', async () => {
  const flow = await openDashboardOnServerA();
  const turningOn = flow.turnOnRecording();
  await flow.recordingSent;
  flow.finishRecording(false);
  await expect(turningOn).resolves.toBe('not_started');
});

test('turning on recording that fails on its own connection still rejects', async () => {
  const flow = await openDashboardOnServerA();
  const turningOn = flow.turnOnRecording();
  await flow.recordingSent;
  flow.failRecording(new Error('invalid_config'));
  await expect(turningOn).rejects.toThrow('invalid_config');
});

test('turning on recording reports nothing when the connection changes during its reload', async () => {
  const flow = await openDashboardOnServerA();
  const turningOn = flow.turnOnRecording();
  await flow.recordingSent;
  spyOn(usageStatsApi, 'getSettings').mockImplementation(async () => {
    flow.switchConnection();
    return { settings: { modelPrices: {}, accountPlans: [] }, defaultPrices: {} };
  });
  flow.finishRecording(false);
  await expect(turningOn).resolves.toBe('connection_changed');
});
