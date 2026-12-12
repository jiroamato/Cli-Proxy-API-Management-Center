import { describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import '../src/i18n/index';
import { UsageChart } from '../src/features/usage/components/UsageChart';
import { emptyMetrics, type SeriesPoint } from '../src/features/usage/logic';

const day = (key: string, inputTokens: number): SeriesPoint => ({
  key,
  metrics: { ...emptyMetrics(), requests: 1, inputTokens, totalTokens: inputTokens },
  costByModel: {},
});

/** Y-axis labels, bottom to top. */
const yAxisLabels = (series: SeriesPoint[]): string[] => {
  const markup = renderToStaticMarkup(
    createElement(UsageChart, { series, bucket: 'day', topModels: [] })
  );
  const axis = /<div aria-hidden="true">((?:<span>[^<]*<\/span>)+)<\/div>/.exec(markup);
  if (!axis) throw new Error('y-axis not found');
  return [...axis[1].matchAll(/<span>([^<]*)<\/span>/g)].map((match) => match[1]);
};

describe('UsageChart y-axis', () => {
  test('gives a one-token day distinct whole-token ticks', () => {
    expect(yAxisLabels([day('2026-12-10', 0), day('2026-12-11', 1)])).toEqual([
      '0',
      '1',
      '2',
      '3',
      '4',
    ]);
  });

  test('keeps ticks distinct for a handful of tokens and for tens of millions', () => {
    expect(yAxisLabels([day('2026-12-11', 5)])).toEqual(['0', '2', '4', '6', '8']);
    expect(yAxisLabels([day('2026-12-10', 3), day('2026-12-11', 30_000_000)])).toEqual([
      '0',
      '8M',
      '16M',
      '24M',
      '32M',
    ]);
  });
});
