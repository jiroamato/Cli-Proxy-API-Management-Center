import { describe, expect, test } from 'bun:test';
import { createElement, isValidElement, type ReactNode } from 'react';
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

const barKeysIn = (node: ReactNode): (string | null)[] => {
  if (Array.isArray(node)) return node.flatMap(barKeysIn);
  if (!isValidElement<{ children?: ReactNode; 'data-state'?: string }>(node)) return [];
  const own = node.props['data-state'] ? [node.key] : [];
  return [...own, ...barKeysIn(node.props.children)];
};

const barKeys = (files: AuthFileItem[]) => {
  const rendered: ReactNode[] = [];
  function Capture() {
    const statusBarCache = useAuthFilesStatusBarCache(files);
    const pulse = VaultPulse({ files, statusBarCache });
    rendered.push(pulse);
    return pulse;
  }
  renderToStaticMarkup(createElement(Capture));
  return barKeysIn(rendered[0]);
};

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

  test('folds every credential past the 160-bar cap into a bar at its place in the fleet', () => {
    const idleFleet = fleet(200);
    idleFleet[180] = quiet('cred-180', { unavailable: true });
    expect(marks(idleFleet)).toBe(160);
    const idleBars = barStates(render(idleFleet));
    expect(idleBars).toHaveLength(160);
    expect(only(idleBars, 'problem')).toHaveLength(1);
    expect(idleBars.indexOf('problem')).toBe((180 / 200) * 160);

    const liveFleet = fleet(200, { recent_requests: traffic });
    liveFleet[190] = quiet('cred-190', { unavailable: true });
    expect(marks(liveFleet)).toBe(160);
    const liveBars = barStates(render(liveFleet));
    expect(only(liveBars, 'problem')).toHaveLength(1);
    expect(only(liveBars, 'live')).toHaveLength(159);
  });

  test('keeps every bar mounted past the cap when a credential changes state or the fleet resizes', () => {
    const live = fleet(200, { recent_requests: traffic });
    const keys = barKeys(live);
    expect(new Set(keys).size).toBe(160);

    const flagged = [...live];
    flagged[181] = quiet('cred-181', { unavailable: true });
    expect(barKeys(flagged)).toEqual(keys);
    expect(barKeys(live.slice(1))).toEqual(keys);
    expect(barKeys([...live, quiet('cred-200', { recent_requests: traffic })])).toEqual(keys);
  });
});
