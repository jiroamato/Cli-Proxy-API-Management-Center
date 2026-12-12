import { afterEach, beforeAll, beforeEach, describe, expect, mock, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import i18n from '@/i18n';
import { useQuotaActions } from '@/features/quota/hooks/useQuotaActions';
import { QUOTA_ADAPTERS, type QuotaAdapter } from '@/features/quota/providers';
import { buildCodexCreditOverageContext } from '@/features/quota/providers/codex/creditOverage';
import { quotaDisplayNameNow, setShowEmails, useShowEmails } from '@/features/quota/showEmails';
import { useNotificationStore, useQuotaStore } from '@/stores';
import type { AuthFileItem } from '@/types';
import { getQuotaDisplayName } from '@/utils/quota/identity';

const claudeFile: AuthFileItem = { name: 'claude-bob@example.com.json', type: 'claude' };
const codexFile: AuthFileItem = {
  name: 'codex-alice@example.com-plus.json',
  type: 'codex',
  email: 'alice@example.com',
  auth_index: 'idx-a',
  chatgpt_account_id: 'acct-1',
};

const initialNotifications = useNotificationStore.getState();
const initialQuota = useQuotaStore.getState();

beforeAll(async () => {
  await i18n.changeLanguage('en');
});

afterEach(() => {
  setShowEmails(false);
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

test('emails stay hidden until the operator shows them', () => {
  expect(renderHook(useShowEmails)).toBe(false);
});

describe.each([
  {
    showEmails: false,
    claude: 'claude-b•••@e•••.com.json',
    codex: 'codex-a•••@e•••.com-plus.json',
    account: 'a•••@e•••.com',
  },
  {
    showEmails: true,
    claude: claudeFile.name,
    codex: codexFile.name,
    account: 'alice@example.com',
  },
])('with showEmails $showEmails', ({ showEmails, claude, codex, account }) => {
  beforeEach(() => setShowEmails(showEmails));

  test.each([
    ['success', `Quota refreshed for "${claude}"`],
    ['error', `Failed to refresh quota for "${claude}": boom`],
  ])('a Quota refresh %s toast names the credential', async (outcome, toast) => {
    const adapter: QuotaAdapter = {
      ...QUOTA_ADAPTERS.claude,
      enrichQuota: undefined,
      fetchQuota: async () => {
        if (outcome === 'error') throw new Error('boom');
        return {};
      },
      buildSuccessState: () => ({ status: 'success', windows: [] }),
    };

    await renderHook(() => useQuotaActions(false, quotaDisplayNameNow)).refreshQuota(
      claudeFile,
      adapter
    );

    expect(lastToast()).toBe(toast);
  });

  describe.each([
    { host: 'Quota', displayName: quotaDisplayNameNow, name: codex },
    { host: 'Auth Files', displayName: getQuotaDisplayName, name: codexFile.name },
  ])('on $host', ({ displayName, name }) => {
    test.each([
      ['success', `Reset Codex quota for "${name}"`],
      ['error', `Failed to reset Codex quota for "${name}": boom`],
    ])('the Codex reset dialog and its %s toast name the credential', async (outcome, toast) => {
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

      renderHook(() => useQuotaActions(false, displayName)).resetQuota(codexFile, {
        ...QUOTA_ADAPTERS.codex,
        resetQuota,
      });
      const options = useNotificationStore.getState().confirmation.options!;
      const dialog = renderToStaticMarkup(options.message);
      await options.onConfirm();

      expect(dialog).toContain(`the Codex quota for &quot;${name}&quot;.`);
      expect(lastToast()).toBe(toast);
    });
  });

  test('the Codex credit overage dialog and its toast name the account', () => {
    expect(buildCodexCreditOverageContext(codexFile, undefined)?.accountLabel).toBe(account);
  });
});
