/**
 * Every quota surface that names a credential follows the "Show emails"
 * setting, which is off by default.
 */

import { afterEach, beforeAll, describe, expect, mock, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import i18n from '@/i18n';
import { useQuotaActions } from '@/features/quota/hooks/useQuotaActions';
import { QUOTA_ADAPTERS, type QuotaAdapter } from '@/features/quota/providers';
import { buildCodexCreditOverageContext } from '@/features/quota/providers/codex/creditOverage';
import { useNotificationStore, useQuotaStore } from '@/stores';
import type { AuthFileItem } from '@/types';

const claudeFile: AuthFileItem = { name: 'claude-bob@example.com.json', type: 'claude' };
const codexFile: AuthFileItem = {
  name: 'codex-alice@example.com-plus.json',
  type: 'codex',
  email: 'alice@example.com',
  auth_index: 'idx-a',
  chatgpt_account_id: 'acct-1',
};
const MASKED_CLAUDE = 'claude-b•••@e•••.com.json';
const MASKED_CODEX = 'codex-a•••@e•••.com-plus.json';

const initialNotifications = useNotificationStore.getState();
const initialQuota = useQuotaStore.getState();

beforeAll(async () => {
  await i18n.changeLanguage('en');
});

afterEach(() => {
  useNotificationStore.setState(initialNotifications);
  useQuotaStore.setState(initialQuota);
});

function renderHook<T>(useHook: () => T): T {
  let result!: T;
  function Harness() {
    result = useHook();
    return null;
  }
  renderToStaticMarkup(createElement(Harness));
  return result;
}

const lastToast = () => useNotificationStore.getState().notifications.at(-1)?.message;

describe('quota surfaces with emails hidden by default', () => {
  test.each(['success', 'error'] as const)('the %s toast of a refresh', async (outcome) => {
    const adapter: QuotaAdapter = {
      ...QUOTA_ADAPTERS.claude,
      enrichQuota: undefined,
      fetchQuota: async () => {
        if (outcome === 'error') throw new Error('boom');
        return {};
      },
      buildSuccessState: () => ({ status: 'success', windows: [] }),
    };

    await renderHook(() => useQuotaActions(false)).refreshQuota(claudeFile, adapter);

    expect(lastToast()).toContain(MASKED_CLAUDE);
    expect(lastToast()).not.toContain('bob@example.com');
  });

  test.each(['success', 'error'] as const)(
    'the Codex reset dialog and its %s toast',
    async (outcome) => {
      useQuotaStore.setState({
        codexQuota: {
          [codexFile.name]: {
            status: 'success',
            windows: [],
            rateLimitResetCreditsAvailableCount: 1,
            rateLimitResetCredits: [
              {
                id: 'credit',
                status: 'available',
                grantedAt: '',
                expiresAt: '2099-01-01T00:00:00Z',
              },
            ],
          },
        },
      });
      const resetQuota = mock(async () => {
        if (outcome === 'error') throw new Error('boom');
        return { status: 'success' as const, windows: [] };
      });

      renderHook(() => useQuotaActions(false)).resetQuota(codexFile, {
        ...QUOTA_ADAPTERS.codex,
        resetQuota,
      });
      const options = useNotificationStore.getState().confirmation.options!;
      const dialog = renderToStaticMarkup(options.message);
      await options.onConfirm();

      expect(dialog).toContain(MASKED_CODEX);
      expect(dialog).not.toContain('alice@example.com');
      expect(lastToast()).toContain(MASKED_CODEX);
      expect(lastToast()).not.toContain('alice@example.com');
    }
  );

  test('the account named by the Codex credit overage dialog and its toast', () => {
    expect(buildCodexCreditOverageContext(codexFile, undefined)?.accountLabel).toBe(
      'a•••@e•••.com'
    );
  });
});
