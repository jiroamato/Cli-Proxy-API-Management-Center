import { describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { VaultPulse } from '@/features/authFiles/components/VaultPulse';
import { useAuthFilesStatusBarCache } from '@/features/authFiles/hooks/useAuthFilesStatusBarCache';
import type { AuthFileItem } from '@/types';

function Harness({ files }: { files: AuthFileItem[] }) {
  const statusBarCache = useAuthFilesStatusBarCache(files);
  return createElement(VaultPulse, { files, statusBarCache });
}

const marks = (files: AuthFileItem[]) =>
  renderToStaticMarkup(createElement(Harness, { files })).match(/<span/g)?.length ?? 0;

const quiet = (name: string, overrides: Partial<AuthFileItem> = {}): AuthFileItem => ({
  name,
  authIndex: name,
  recent_requests: [{ time: '14:40-14:50', success: 0, failed: 0 }],
  ...overrides,
});

describe('VaultPulse', () => {
  test('draws a single baseline when no credential has anything to report', () => {
    expect(marks([])).toBe(1);
    expect(marks([quiet('a'), quiet('b'), quiet('c')])).toBe(1);
    expect(marks([quiet('a'), quiet('b', { disabled: true })])).toBe(1);
  });

  test('draws one bar per credential once any credential reports a health signal', () => {
    const traffic = [{ time: '14:40-14:50', success: 2, failed: 1 }];
    expect(marks([quiet('a', { recent_requests: traffic }), quiet('b'), quiet('c')])).toBe(3);
    expect(marks([quiet('a', { status_message: 'quota exhausted' }), quiet('b')])).toBe(2);
    expect(marks([quiet('a', { unavailable: true }), quiet('b', { disabled: true })])).toBe(2);
  });
});
