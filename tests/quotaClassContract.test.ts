/**
 * Guard for the QuotaClassMap ↔ SCSS contract.
 *
 * `bindQuotaClasses` throws at *module initialization*, and both hosts bind at
 * import time — so a contract key missing from either stylesheet does not
 * degrade one row, it white-screens the whole application. This converts that
 * into a failing test.
 *
 * The check is textual rather than a module import on purpose: under `bun test`
 * the `tests/setup/cssModules.ts` preload loads every `.module.scss` import as an
 * empty map, not the class-name object Vite produces for the browser build, so
 * the stylesheet's real classes are only visible in its source text.
 */

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { QUOTA_CLASS_KEYS, bindQuotaClasses } from '@/features/quota/types';

const HOSTS = {
  'QuotaBody.module.scss': 'src/features/quota/components/QuotaBody.module.scss',
  'AuthFileQuota.module.scss': 'src/features/authFiles/components/AuthFileQuota.module.scss',
} as const;

const readHost = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

describe('quota class contract', () => {
  for (const [host, path] of Object.entries(HOSTS)) {
    test(`${host} defines every QuotaClassMap key`, () => {
      const css = readHost(path);
      const missing = QUOTA_CLASS_KEYS.filter(
        (key) => !new RegExp(`^\\s*\\.${key}\\b`, 'm').test(css)
      );
      expect(missing).toEqual([]);
    });
  }

  test('bindQuotaClasses reports every missing key rather than the first', () => {
    const partial = Object.fromEntries(QUOTA_CLASS_KEYS.map((key) => [key, `_${key}`]));
    delete partial.quotaReset;
    delete partial.quotaResetRelative;

    expect(() => bindQuotaClasses(partial, 'test-host')).toThrow(/quotaReset.*quotaResetRelative/);
  });

  test('bindQuotaClasses returns exactly the contract keys', () => {
    const full = Object.fromEntries(QUOTA_CLASS_KEYS.map((key) => [key, `_${key}`]));
    const bound = bindQuotaClasses({ ...full, strayKey: '_stray' }, 'test-host');

    expect(Object.keys(bound).sort()).toEqual([...QUOTA_CLASS_KEYS].sort());
  });
});
