import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import i18n from '../src/i18n/index';
import { QuotaTimeline } from '../src/features/quota/components/QuotaTimeline';
import { describeLedgerReset, maskEmails } from '../src/features/quota/ledger/model';
import type { QuotaFileEntry } from '../src/features/quota/logic';
import type { QuotaCardState } from '../src/features/quota/providers';
import { DEVIN_CONFIG } from '../src/features/quota/providers/devin/data';
import { apiCallApi } from '../src/services/api/apiCall';
import { readDevinQuotaResponse } from '../src/services/api/devinQuota';
import { buildKimiQuotaRows, formatInstantShort, formatRelativeInstant } from '../src/utils/quota';
import { getQuotaDisplayName } from '../src/utils/quota/identity';

const entries: QuotaFileEntry[] = [
  {
    file: { name: 'weekly-only.json', type: 'claude' },
    type: 'claude',
  },
];

const baseProps = {
  entries,
  displayNameFor: (entry: QuotaFileEntry) => entry.file.name,
  resolvedTheme: 'light' as const,
  now: new Date(2026, 6, 29, 12).getTime(),
};

describe('QuotaTimeline rendering', () => {
  test('shows the selected period date instead of always labelling it Today', () => {
    const markup = renderToStaticMarkup(
      createElement(QuotaTimeline, {
        ...baseProps,
        initialOffset: 1,
        quotaFor: () => ({
          status: 'success',
          windows: [
            {
              label: '7-day',
              usedPercent: 25,
              resetAtMs: new Date(2026, 7, 1, 12).getTime(),
              periodHours: 168,
            },
          ],
        }),
      })
    );

    // The next weekly period starts on Sunday 08/02. The button remains the
    // shortcut back to Today (aria-label/title), but its visible label now
    // reflects the period selected with the previous/next arrows.
    expect(markup).toMatch(
      /<button type="button" aria-label="[^"]+" title="[^"]+">08\/02<\/button>/
    );
  });

  test('keeps the panel and controls visible when 5-hour mode has no matching lanes', () => {
    const weeklyOnlyQuota = {
      status: 'success' as const,
      windows: [
        {
          label: '7-day',
          usedPercent: 25,
          resetAtMs: new Date(2026, 7, 1, 12).getTime(),
          periodHours: 168,
        },
      ],
    };

    const markup = renderToStaticMarkup(
      createElement(QuotaTimeline, {
        ...baseProps,
        initialMode: 'session',
        quotaFor: () => weeklyOnlyQuota,
      })
    );

    expect(markup).toContain('<section');
    expect(markup).toContain('aria-pressed="true"');
    expect(markup).toContain('role="status"');
  });

  test('renders a Kimi 5-hour lane from the protobuf-style time unit', () => {
    const rows = buildKimiQuotaRows({
      usage: {
        used: '1',
        limit: '100',
        resetTime: '2099-08-06T13:59:23.136523Z',
      },
      limits: [
        {
          window: { duration: 300, timeUnit: 'TIME_UNIT_MINUTE' },
          detail: {
            used: '2',
            limit: '100',
            resetTime: '2099-07-31T06:59:23.136523Z',
          },
        },
      ],
    });

    const markup = renderToStaticMarkup(
      createElement(QuotaTimeline, {
        entries: [
          {
            file: { name: 'kimi-real-response.json', type: 'kimi' },
            type: 'kimi',
          },
        ],
        displayNameFor: (entry: QuotaFileEntry) => entry.file.name,
        resolvedTheme: 'light',
        now: new Date('2099-07-31T04:40:00Z').getTime(),
        initialMode: 'session',
        quotaFor: () => ({ status: 'success', rows }),
      })
    );

    expect(markup).toContain('kimi-real-response.json');
    expect(markup).not.toContain('role="status"');
  });

  test('renders an unexpired Codex reset credit as an expiry tick', () => {
    const markup = renderToStaticMarkup(
      createElement(QuotaTimeline, {
        entries: [
          {
            file: { name: 'codex-credit.json', type: 'codex' },
            type: 'codex',
          },
        ],
        displayNameFor: (entry: QuotaFileEntry) => entry.file.name,
        resolvedTheme: 'light',
        now: new Date(2026, 6, 29, 12).getTime(),
        quotaFor: () => ({
          status: 'success',
          windows: [
            {
              label: '7-day',
              usedPercent: 90,
              resetAtMs: new Date(2026, 7, 1, 12).getTime(),
              periodHours: 168,
            },
          ],
          rateLimitResetCredits: [
            {
              id: 'credit-1',
              status: 'available',
              grantedAt: '2026-07-20T12:00:00Z',
              expiresAt: '2026-08-03T12:00:00Z',
            },
          ],
        }),
      })
    );

    expect(markup).toContain('role="img"');
    expect(markup).toContain(
      formatInstantShort(Date.parse('2026-08-03T12:00:00Z'), i18n.resolvedLanguage)
    );
  });

  test('stays hidden before any credential exposes a usable quota window', () => {
    const markup = renderToStaticMarkup(
      createElement(QuotaTimeline, {
        ...baseProps,
        quotaFor: () => undefined,
      })
    );

    expect(markup).toBe('');
  });
});

describe('QuotaTimeline credential names', () => {
  const now = Date.parse('2099-01-01T12:00:00Z');
  const devin: QuotaFileEntry = {
    file: {
      name: 'devin-dave.json',
      provider: 'devin',
      email: 'dave@example.com',
      authIndex: '7',
    },
    type: 'devin',
  };
  const devinQuota = {
    status: 'success' as const,
    ...readDevinQuotaResponse(
      {
        userStatus: {
          planStatus: {
            dailyQuotaRemainingPercent: 62,
            weeklyQuotaRemainingPercent: 40,
            dailyQuotaResetAtUnix: Date.parse('2099-01-02T00:00:00Z') / 1000,
            weeklyQuotaResetAtUnix: Date.parse('2099-01-05T00:00:00Z') / 1000,
          },
        },
      },
      now
    ),
  };
  const render = (showEmails: boolean) =>
    renderToStaticMarkup(
      createElement(QuotaTimeline, {
        entries: [devin],
        quotaFor: () => devinQuota,
        displayNameFor: (entry: QuotaFileEntry) => {
          const name = getQuotaDisplayName(entry.file);
          return showEmails ? name : maskEmails(name);
        },
        resolvedTheme: 'light',
        now,
      })
    );

  test('masks the Devin account email while emails are hidden', () => {
    const markup = render(false);
    expect(markup).toContain('devin-dave.json · d•••@e•••.com');
    expect(markup).not.toContain('dave@example.com');
  });

  test('shows the Devin account email once emails are revealed', () => {
    expect(render(true)).toContain('devin-dave.json · dave@example.com');
  });
});

describe('QuotaTimeline dates', () => {
  test.each(['en', 'zh-CN'])('write a reset the way the ledger does in %s', async (language) => {
    await i18n.changeLanguage(language);
    const resetAtMs = new Date(2026, 7, 1, 12).getTime();
    const markup = renderToStaticMarkup(
      createElement(QuotaTimeline, {
        ...baseProps,
        quotaFor: () => ({
          status: 'success',
          windows: [{ label: '7-day', usedPercent: 25, resetAtMs, periodHours: 168 }],
        }),
      })
    );

    const ledger = describeLedgerReset({ resetAtMs, resetLabel: null }, baseProps.now, language);
    expect(markup).toContain(`75% · ${ledger?.absolute}`);
  });
});

describe('QuotaTimeline chart note', () => {
  const render = (initialMode: 'weekly' | 'session', periodHours: number, resetAtMs: number) =>
    renderToStaticMarkup(
      createElement(QuotaTimeline, {
        ...baseProps,
        initialMode,
        quotaFor: () => ({
          status: 'success',
          windows: [{ label: 'window', usedPercent: 25, resetAtMs, periodHours }],
        }),
      })
    );

  test('explains the bars through an InfoTip after the title instead of a legend sentence', async () => {
    await i18n.changeLanguage('en');
    const markup = render('weekly', 168, new Date(2026, 7, 1, 12).getTime());
    const title = i18n.t('quota_management.windows_title');
    expect(markup).toContain(`>${title}</h2><button type="button" data-info-tip=""`);
    expect(markup).toContain(`aria-label="${i18n.t('common.more_info_about', { label: title })}"`);
    // The sentence lives only in the InfoTip's hidden description, not in the legend footer.
    const note = i18n.t('quota_management.windows_note_weekly');
    expect(markup).toContain(`hidden="">${note}</span>`);
    expect(markup.split(note)).toHaveLength(2);
    const legend = markup.slice(markup.lastIndexOf('<footer'));
    expect(legend).toContain(i18n.t('quota_management.windows_legend_current'));
    expect(legend).not.toContain(note);
  });

  test('follows the mode, and has nothing to explain when no lane is drawn', async () => {
    await i18n.changeLanguage('en');
    const session = render('session', 5, baseProps.now + 2 * 60 * 60 * 1000);
    expect(session).toContain(
      `hidden="">${i18n.t('quota_management.windows_note_session')}</span>`
    );
    expect(session).not.toContain(i18n.t('quota_management.windows_note_weekly'));

    // Weekly-only data in 5-hour mode: the empty state shows, so no chart note either.
    const empty = render('session', 168, new Date(2026, 7, 1, 12).getTime());
    expect(empty).toContain(i18n.t('quota_management.windows_empty_session'));
    expect(empty).not.toContain('data-info-tip');
  });
});

describe('QuotaTimeline in Chinese', () => {
  const HOUR = 60 * 60 * 1000;
  const now = Date.parse('2099-01-01T12:00:00Z');
  const english = i18n.getFixedT('en');
  const original = i18n.language;
  const devinFile = { name: 'devin-dave.json', provider: 'devin', authIndex: '7' };
  const devinPayload = {
    userStatus: {
      planStatus: {
        dailyQuotaRemainingPercent: 62,
        weeklyQuotaRemainingPercent: 40,
        dailyQuotaResetAtUnix: (now + 10 * HOUR) / 1000,
        weeklyQuotaResetAtUnix: (now + 96 * HOUR) / 1000,
      },
    },
  };
  const credit = { grantedAtMs: now - 24 * HOUR, expiresAtMs: now + 120 * HOUR };
  const codexQuotaFetchedInEnglish = {
    status: 'success',
    windows: [
      {
        id: 'five-hour',
        label: english('codex_quota.primary_window'),
        labelKey: 'codex_quota.primary_window',
        usedPercent: 12,
        resetAtMs: now + 2 * HOUR,
        periodHours: 5,
      },
      {
        id: 'weekly',
        label: english('codex_quota.secondary_window'),
        labelKey: 'codex_quota.secondary_window',
        usedPercent: 55,
        resetAtMs: now + 72 * HOUR,
        periodHours: 168,
      },
    ],
    rateLimitResetCredits: [
      {
        id: 'credit-1',
        status: 'available',
        grantedAt: new Date(credit.grantedAtMs).toISOString(),
        expiresAt: new Date(credit.expiresAtMs).toISOString(),
      },
    ],
  };

  const render = (quotas: Record<string, unknown>) =>
    renderToStaticMarkup(
      createElement(QuotaTimeline, {
        entries: Object.keys(quotas).map((name) => ({
          file: { name, type: name.split('-')[0] },
          type: name.split('-')[0] as QuotaFileEntry['type'],
        })),
        quotaFor: (entry: QuotaFileEntry) => quotas[entry.file.name] as QuotaCardState | undefined,
        displayNameFor: (entry: QuotaFileEntry) => entry.file.name,
        resolvedTheme: 'light',
        now,
      })
    );

  const readableStrings = (markup: string) =>
    [...markup.matchAll(/>([^<]+)<|\s(?:title|aria-label)="([^"]*)"/g)].map((match) =>
      (match[1] ?? match[2]).replace(/&(?:amp|lt|gt|quot|#x27);/g, ' ')
    );

  beforeAll(() => i18n.changeLanguage('zh-CN'));
  afterAll(() => i18n.changeLanguage(original));

  test('relabels a Devin lane fetched while the UI was English', async () => {
    const request = spyOn(apiCallApi, 'request').mockResolvedValue({
      statusCode: 200,
      header: {},
      bodyText: JSON.stringify(devinPayload),
      body: devinPayload,
    });
    const fetched = await DEVIN_CONFIG.fetchQuota(devinFile, english);
    request.mockRestore();

    const markup = render({ 'devin-dave.json': { status: 'success', ...fetched } });

    expect(markup).toContain(i18n.t('devin_quota.daily'));
    expect(markup).toContain(i18n.t('devin_quota.weekly'));
    expect(markup).not.toContain(english('devin_quota.daily'));
    expect(markup).not.toContain(english('devin_quota.weekly'));
  });

  test('writes lane labels, periods, and tooltips without English', () => {
    const markup = render({
      'devin-dave.json': {
        status: 'success',
        ...readDevinQuotaResponse(devinPayload, now),
      },
      'codex-alice.json': codexQuotaFetchedInEnglish,
    });

    const latin = readableStrings(markup)
      .map((text) => text.replace(/devin-dave\.json|codex-alice\.json/g, ''))
      .flatMap((text) => text.match(/[A-Za-z]+/g) ?? []);
    expect(latin).toEqual([]);
    expect(markup).toContain(i18n.t('quota_management.windows_period_days', { count: 7 }));
    expect(markup).toContain(i18n.t('plugin_quota.remaining_percent', { percent: 40 }));

    const creditTitle = markup.match(/title="([^"]*)" role="img"/)?.[1];
    const locale = i18n.resolvedLanguage;
    expect(creditTitle?.split('\n')).toEqual([
      i18n.t('quota_management.windows_reset_credit'),
      i18n.t('quota_management.windows_credit_granted', {
        date: formatInstantShort(credit.grantedAtMs, locale),
      }),
      i18n.t('quota_management.windows_credit_expires', {
        date: formatInstantShort(credit.expiresAtMs, locale),
      }),
      formatRelativeInstant(credit.expiresAtMs, now, locale),
    ]);
  });

  test('names Kimi and Antigravity limits the way their cards do', () => {
    const kimi = render({
      'kimi-real.json': {
        status: 'success',
        rows: buildKimiQuotaRows({
          usage: { used: '20', limit: '100', resetTime: new Date(now + 72 * HOUR).toISOString() },
        }),
      },
    });
    expect(kimi).toContain(`${i18n.t('kimi_quota.weekly_limit')} <b>80%</b>`);

    const antigravity = render({
      'antigravity-ann.json': {
        status: 'success',
        groups: [
          {
            id: 'gemini',
            label: 'Gemini Models',
            buckets: [
              {
                label: 'Weekly Limit Remaining',
                window: 'weekly',
                remainingFraction: 0.8,
                resetAtMs: now + 72 * HOUR,
                periodHours: 168,
              },
            ],
          },
        ],
      },
    });
    expect(antigravity).toContain(`${i18n.t('antigravity_quota.weekly_limit')} <b>80%</b>`);
    expect(antigravity).not.toContain('Weekly Limit Remaining');
  });
});
