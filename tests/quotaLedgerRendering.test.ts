import { beforeAll, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import i18n from '@/i18n';
import { QuotaLedger } from '@/features/quota/components/QuotaLedger';
import type { LedgerCredential, LedgerExtraLine } from '@/features/quota/ledger/model';
import type { QuotaFileEntry } from '@/features/quota/logic';

beforeAll(async () => {
  await i18n.changeLanguage('en');
});

const DAY = 24 * 60 * 60 * 1000;

const renderExtraLines = (lines: LedgerExtraLine[]) => {
  const entry = {
    file: { name: 'codex-a.json', type: 'codex' },
    type: 'codex',
  } as QuotaFileEntry;
  const credential: LedgerCredential = {
    plan: null,
    planTier: 'standard',
    renewsAtMs: null,
    metrics: [],
    extras: [{ id: 'resets', title: 'Manual resets', value: '2', valueSuffix: null, lines }],
    message: null,
  };
  return renderToStaticMarkup(
    createElement(QuotaLedger, {
      groups: [{ type: 'codex', provider: 'codex', entries: [entry] }],
      quotaFor: () => ({ status: 'success', windows: [] }),
      credentialFor: () => credential,
      displayNameFor: () => 'codex-a.json',
      resolvedTheme: 'light',
      canUseActions: true,
      resettingKey: null,
      cacheKeyFor: (item) => item.file.name,
      onRefresh: () => {},
      onReset: () => {},
    })
  );
};

const lineElement = (html: string, label: string) => {
  const match = [...html.matchAll(/<p([^>]*)>(.*?)<\/p>/g)].find(([, , inner]) =>
    inner.includes(label)
  );
  if (!match) throw new Error(`no line for ${label}`);
  const [, attributes, inner] = match;
  return {
    title: attributes.match(/ title="([^"]*)"/)?.[1] ?? null,
    shown: inner
      .replace(/<[^>]+>/g, '')
      .split('·')
      .map((part) => part.trim())
      .join(' · '),
  };
};

test('a clipped extra line carries everything it shows, countdown included, in its tooltip', () => {
  const lines = [
    { id: 'credit', text: 'Reset 1', atMs: Date.now() + 8 * DAY },
    { id: 'grant', text: 'Weekly reset · 2 / 2 resets remaining', atMs: Date.now() + 7 * DAY },
    { id: 'error', text: 'Failed to load manual reset expiry: upstream 502', atMs: null },
  ];
  const html = renderExtraLines(lines);
  for (const line of lines) {
    const { title, shown } = lineElement(html, line.text);
    expect(shown.startsWith(line.text)).toBe(true);
    expect(title).toBe(shown);
  }
  expect(lineElement(html, 'Reset 1').shown).toContain('in 8 days');
});
