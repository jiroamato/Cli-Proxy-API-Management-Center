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

const render = (files: AuthFileItem[]) => renderToStaticMarkup(createElement(Harness, { files }));

const marks = (files: AuthFileItem[]) => render(files).match(/<span/g)?.length ?? 0;

const barStates = (markup: string) =>
  Array.from(markup.matchAll(/data-state="(\w+)"/g), (match) => match[1]);

const only = (states: string[], state: string) => states.filter((each) => each === state);

const traffic = [{ time: '14:40-14:50', success: 2, failed: 1 }];

const quiet = (name: string, overrides: Partial<AuthFileItem> = {}): AuthFileItem => ({
  name,
  authIndex: name,
  recent_requests: [{ time: '14:40-14:50', success: 0, failed: 0 }],
  ...overrides,
});

const fleet = (size: number, overrides: Partial<AuthFileItem> = {}) =>
  Array.from({ length: size }, (_, index) => quiet(`cred-${index}`, overrides));

describe('VaultPulse', () => {
  test('draws a single baseline when no credential has anything to report', () => {
    expect(marks([])).toBe(1);
    expect(marks([quiet('a'), quiet('b'), quiet('c')])).toBe(1);
    expect(marks([quiet('a'), quiet('b', { disabled: true })])).toBe(1);
  });

  test('draws one bar per credential once any credential reports a health signal', () => {
    expect(marks([quiet('a', { recent_requests: traffic }), quiet('b'), quiet('c')])).toBe(3);
    expect(marks([quiet('a', { status_message: 'quota exhausted' }), quiet('b')])).toBe(2);
    expect(marks([quiet('a', { unavailable: true }), quiet('b', { disabled: true })])).toBe(2);
  });

  test('draws a problem past the 160-bar cap at its place in the fleet, not behind the +N', () => {
    const idleFleet = fleet(200);
    idleFleet[180] = quiet('cred-180', { unavailable: true });
    const idleMarkup = render(idleFleet);
    expect(idleMarkup).toContain('>+40<');
    const idleBars = barStates(idleMarkup);
    expect(idleBars).toHaveLength(160);
    expect(only(idleBars, 'problem')).toHaveLength(1);
    expect(idleBars.indexOf('problem')).toBe((180 / 200) * 160);

    const liveFleet = fleet(200, { recent_requests: traffic });
    liveFleet[190] = quiet('cred-190', { unavailable: true });
    const liveMarkup = render(liveFleet);
    expect(liveMarkup).toContain('>+40<');
    const liveBars = barStates(liveMarkup);
    expect(only(liveBars, 'problem')).toHaveLength(1);
    expect(only(liveBars, 'live')).toHaveLength(159);
  });
});
