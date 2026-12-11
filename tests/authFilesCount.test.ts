import { afterEach, describe, expect, mock, spyOn, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useAuthFilesData } from '@/features/authFiles/hooks/useAuthFilesData';
import { apiClient, authFilesApi } from '@/services/api';
import { useAuthFilesCountStore } from '@/stores/useAuthFilesCountStore';

const credentials = (count: number) => ({
  files: Array.from({ length: count }, (_, index) => ({ name: `c${index}.json`, type: 'codex' })),
});

const sidebarCount = () => useAuthFilesCountStore.getState().snapshot?.count ?? null;

afterEach(() => {
  mock.restore();
  useAuthFilesCountStore.setState({ snapshot: null });
});

describe('sidebar auth files count', () => {
  test('follows the Auth Files page when its refresh finds credentials removed', async () => {
    spyOn(apiClient, 'getConnectionRevision').mockReturnValue(1);
    const get = spyOn(apiClient, 'get').mockResolvedValue(credentials(3));
    let page!: ReturnType<typeof useAuthFilesData>;
    function Harness() {
      page = useAuthFilesData();
      return null;
    }
    renderToStaticMarkup(createElement(Harness));

    await page.loadFiles();
    expect(sidebarCount()).toBe(3);

    get.mockResolvedValue(credentials(0));
    await page.loadFiles({ background: true });
    expect(sidebarCount()).toBe(0);
  });

  test('ignores a list that arrives after the connection changed', async () => {
    const revision = spyOn(apiClient, 'getConnectionRevision').mockReturnValue(1);
    const pending = Promise.withResolvers<unknown>();
    spyOn(apiClient, 'get').mockReturnValue(pending.promise);

    const read = authFilesApi.list();
    revision.mockReturnValue(2);
    pending.resolve(credentials(4));
    await read;

    expect(useAuthFilesCountStore.getState().snapshot).toBeNull();
  });

  test('keeps the newest list when an older one finishes last', async () => {
    spyOn(apiClient, 'getConnectionRevision').mockReturnValue(1);
    const older = Promise.withResolvers<unknown>();
    const newer = Promise.withResolvers<unknown>();
    spyOn(apiClient, 'get').mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);

    const olderRead = authFilesApi.list();
    const newerRead = authFilesApi.list();
    newer.resolve(credentials(1));
    await newerRead;
    older.resolve(credentials(5));
    await olderRead;

    expect(sidebarCount()).toBe(1);
  });

  test('a single-credential lookup does not replace the total', async () => {
    spyOn(apiClient, 'getConnectionRevision').mockReturnValue(1);
    const get = spyOn(apiClient, 'get').mockResolvedValue(credentials(3));
    await authFilesApi.list();

    get.mockResolvedValue(credentials(1));
    await authFilesApi.list({ name: 'c0.json' });

    expect(sidebarCount()).toBe(3);
  });
});
