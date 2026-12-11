/**
 * Ledger view model: one normalized shape for every provider's quota state.
 *
 * The card grid lets each provider render its own body. The ledger and the
 * provider summary strip instead read every provider through the same
 * `LedgerCredential` shape so rows line up and totals can be summed.
 *
 * React-free / SCSS-free: consumed directly by tests/quotaLedgerModel.test.ts.
 */

import type { TFunction } from 'i18next';
import type {
  AntigravityQuotaState,
  ClaudeQuotaState,
  CodexQuotaState,
  CopilotQuotaState,
  DevinQuotaState,
  GoogleUltraQuotaState,
  KimiQuotaState,
  MetaQuotaState,
  PluginQuotaState,
  XaiQuotaState,
} from '@/types';
import type { AnthropicResetGrant } from '@/services/api/claudeResetGrants';
import {
  formatInstantShort,
  formatRelativeInstant,
  parseIsoToMs,
  resolveResetMs,
} from '@/utils/quota';
import type { QuotaCardState } from '../providers';
import type { QuotaProviderType } from '../providers/types';
import {
  resolveAntigravityCardTier,
  resolveClaudeCardTier,
  resolveCodexCardTier,
  resolveXaiCardTier,
  type QuotaCardTier,
} from '../cardTier';
import { getAntigravityPlanLabel } from '../providers/antigravity/planLabel';
import { getCodexPlanLabel } from '../providers/codex/planLabel';
import { formatPluginMetric, getPluginPlanLabel } from '../providers/plugin/format';
import { resolveXaiPlanLabel } from '../providers/xai/planLabel';
import { XAI_WEEKLY_ROW_ID, resetCreditRowId } from '../resetSchedule';

export type LedgerPlanTier = 'standard' | 'premium' | 'elite';

/** The card tier, in the ledger's naming: the card's flagship tier styles as elite. */
const toLedgerTier = (tier: QuotaCardTier): LedgerPlanTier =>
  tier === 'flagship' ? 'elite' : tier;

export interface LedgerMetric {
  /** Stable per-provider id; the summary strip groups credentials by it. */
  id: string;
  label: string;
  /** Remaining capacity 0-100; null when the provider reports no usable number. */
  remainingPercent: number | null;
  resetAtMs: number | null;
  /** Provider-baked reset label, used only when no instant is available. */
  resetLabel: string | null;
  /** Window length in hours; null when unknown. */
  periodHours: number | null;
}

/** A line under an extra block: free text, optionally followed by a countdown. */
export interface LedgerExtraLine {
  id: string;
  text: string;
  atMs: number | null;
}

/**
 * Provider-specific block beside the metric columns (Codex manual resets, xAI
 * credits). `value` is null for text-only blocks such as the xAI usage breakdown.
 */
export interface LedgerExtra {
  id: string;
  title: string;
  value: string | null;
  valueSuffix: string | null;
  lines: LedgerExtraLine[];
}

export interface LedgerCredential {
  plan: string | null;
  planTier: LedgerPlanTier;
  /** Subscription renewal instant shown beside the plan; null when unknown. */
  renewsAtMs: number | null;
  metrics: LedgerMetric[];
  extras: LedgerExtra[];
  /** Provider message shown instead of metrics (e.g. xAI paid-health). */
  message: string | null;
}

/** Windows shorter than a day (5-hour sessions) stay out of the provider summary. */
const SUMMARY_MIN_PERIOD_HOURS = 24;

/**
 * Metric ids that lead the row for a provider. Claude's model-scoped weekly
 * window is the one that actually gates Fable/Opus usage, so it reads first.
 */
const LEADING_METRIC_IDS: Partial<Record<QuotaProviderType, readonly string[]>> = {
  claude: ['seven-day-fable', 'seven-day-opus', 'seven-day-sonnet'],
};

const clampPercent = (value: number): number => Math.max(0, Math.min(100, value));

const remainingFromUsed = (used: number | null | undefined): number | null =>
  typeof used === 'number' && Number.isFinite(used) ? clampPercent(100 - used) : null;

const usableMs = (value: number | null | undefined): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

const usableLabel = (value: string | null | undefined): string | null => {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed && trimmed !== '-' ? trimmed : null;
};

const formatUsdFromCents = (cents: number | null): string => {
  if (cents === null) return '--';
  return new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' }).format(
    cents / 100
  );
};

export function orderLedgerMetrics(
  type: QuotaProviderType,
  metrics: LedgerMetric[]
): LedgerMetric[] {
  const leading = LEADING_METRIC_IDS[type];
  if (!leading || leading.length === 0) return metrics;
  const rank = (metric: LedgerMetric) => {
    const index = leading.indexOf(metric.id);
    return index === -1 ? leading.length : index;
  };
  return metrics
    .map((metric, index) => ({ metric, index }))
    .sort((a, b) => rank(a.metric) - rank(b.metric) || a.index - b.index)
    .map(({ metric }) => metric);
}

const formatMoney = (value: number | null, currency: string, divisor = 1): string => {
  if (value === null) return '--';
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(
      value / divisor
    );
  } catch {
    return `${(value / divisor).toFixed(2)} ${currency}`;
  }
};

const buildClaude = (quota: ClaudeQuotaState, t: TFunction): LedgerCredential => {
  const extras: LedgerExtra[] = [];
  const extraUsage = quota.extraUsage ?? null;
  if (extraUsage?.isEnabled) {
    // Extra usage is reported in cents.
    const currency = extraUsage.currency ?? 'USD';
    extras.push({
      id: 'claude:extra-usage',
      title: t('claude_quota.extra_usage_label'),
      value: formatMoney(extraUsage.usedCredits, currency, 100),
      valueSuffix:
        extraUsage.monthlyLimit === null
          ? null
          : `/ ${formatMoney(extraUsage.monthlyLimit, currency, 100)}`,
      lines: [],
    });
  }
  for (const balance of quota.dollarWindows ?? []) {
    extras.push({
      id: `claude:balance:${balance.key}`,
      title: balance.key,
      value: formatMoney(balance.remainingDollars, 'USD'),
      valueSuffix:
        balance.limitDollars === null ? null : `/ ${formatMoney(balance.limitDollars, 'USD')}`,
      lines: balance.resetsAt
        ? [
            {
              id: `claude:balance:${balance.key}:reset`,
              text: t('claude_quota.balance_reset'),
              atMs: parseIsoToMs(balance.resetsAt),
            },
          ]
        : [],
    });
  }
  return {
    plan: quota.planType ? t(`claude_quota.${quota.planType}`) : null,
    planTier: toLedgerTier(resolveClaudeCardTier(quota.planType)),
    renewsAtMs: null,
    message: null,
    extras,
    metrics: orderLedgerMetrics(
      'claude',
      (quota.windows ?? []).map((window) => ({
        id: window.id,
        label: window.labelKey ? t(window.labelKey) : window.label,
        remainingPercent: remainingFromUsed(window.usedPercent),
        resetAtMs: usableMs(window.resetAtMs),
        resetLabel: usableLabel(window.resetLabel),
        periodHours: window.periodHours ?? null,
      }))
    ),
  };
};

const buildCodex = (quota: CodexQuotaState, t: TFunction): LedgerCredential => {
  const extras: LedgerExtra[] = [];
  const availableCount = quota.rateLimitResetCreditsAvailableCount ?? null;
  const credits = quota.rateLimitResetCredits ?? [];
  const creditsError = quota.rateLimitResetCreditsError;
  if (availableCount !== null || credits.length > 0) {
    // Without the credit list a reset cannot be chosen, so say why, as the card does.
    const lines: LedgerExtraLine[] =
      credits.length === 0 && creditsError
        ? [
            {
              id: 'codex:manual-resets:error',
              text: t('codex_quota.reset_credits_expiry_failed', { message: creditsError }),
              atMs: null,
            },
          ]
        : credits.map((credit, index) => ({
            id: resetCreditRowId(credit, index),
            text: t('codex_quota.reset_credit_number', { index: index + 1 }),
            atMs: parseIsoToMs(credit.expiresAt),
          }));
    extras.push({
      id: 'codex:manual-resets',
      title: t('codex_quota.reset_credits_label'),
      value: String(availableCount ?? credits.length),
      valueSuffix: t('quota_management.ledger_available'),
      lines,
    });
  }
  return {
    plan: getCodexPlanLabel(t, quota.planType),
    planTier: toLedgerTier(resolveCodexCardTier(quota.planType)),
    renewsAtMs: resolveResetMs([quota.subscriptionActiveUntil ?? null]),
    message: null,
    extras,
    metrics: (quota.windows ?? []).map((window) => ({
      id: window.id,
      label: window.labelKey
        ? t(window.labelKey, window.labelParams as Record<string, string | number>)
        : window.label,
      remainingPercent: remainingFromUsed(window.usedPercent),
      resetAtMs: usableMs(window.resetAtMs),
      resetLabel: usableLabel(window.resetLabel),
      periodHours: window.periodHours ?? null,
    })),
  };
};

const buildXai = (quota: XaiQuotaState, t: TFunction): LedgerCredential | null => {
  const billing = quota.billing;
  if (!billing) return null;
  const plan = resolveXaiPlanLabel(t, billing);
  const planTier = toLedgerTier(resolveXaiCardTier(billing));
  if (billing.mode === 'paid-health') {
    return {
      plan,
      planTier,
      renewsAtMs: null,
      metrics: [],
      extras: [],
      message: t('xai_quota.paid_health'),
    };
  }

  const metrics: LedgerMetric[] = [];
  const hasWeeklyData =
    billing.periodType === 'weekly' &&
    (billing.usagePercent !== null ||
      Boolean(billing.periodEnd) ||
      billing.productUsage.length > 0);
  if (hasWeeklyData) {
    metrics.push({
      id: XAI_WEEKLY_ROW_ID,
      label: t('xai_quota.weekly_limit'),
      remainingPercent: remainingFromUsed(billing.usagePercent),
      resetAtMs: usableMs(billing.resetAtMs),
      resetLabel: null,
      periodHours: billing.periodHours ?? 168,
    });
  }
  const onDemandCap = billing.onDemandCapCents ?? 0;
  if (onDemandCap > 0) {
    metrics.push({
      id: 'xai:on-demand',
      label: t('xai_quota.pay_as_you_go_label'),
      remainingPercent: remainingFromUsed(billing.onDemandUsedPercent),
      resetAtMs: null,
      resetLabel: null,
      periodHours: null,
    });
  }

  const extras: LedgerExtra[] = [];
  // Products draw from the one shared weekly pool, so their usage is a text
  // breakdown of that pool, not separate remaining meters.
  if (billing.productUsage.length > 0) {
    extras.push({
      id: 'xai:usage-breakdown',
      title: t('xai_quota.usage_breakdown'),
      value: null,
      valueSuffix: null,
      lines: billing.productUsage.map((item) => ({
        id: `xai:product:${item.product}`,
        text: `${t('xai_quota.product_usage', { product: item.product })}: ${
          item.usagePercent === null
            ? t('xai_quota.usage_unavailable')
            : `${Math.round(clampPercent(item.usagePercent))}%`
        }`,
        atMs: null,
      })),
    });
  }
  const hasMonthlyData =
    (billing.monthlyLimitCents !== null ||
      billing.usedCents !== null ||
      Boolean(billing.billingPeriodEnd)) &&
    !(hasWeeklyData && billing.monthlyLimitCents === 0 && billing.usedCents === 0);
  if (hasMonthlyData || onDemandCap === 0) {
    const remainingCents =
      billing.monthlyLimitCents !== null && billing.includedUsedCents !== null
        ? Math.max(0, billing.monthlyLimitCents - billing.includedUsedCents)
        : null;
    const lines: LedgerExtraLine[] = [];
    if (onDemandCap === 0) {
      lines.push({
        id: 'xai:on-demand-disabled',
        text: `${t('xai_quota.pay_as_you_go_label')}: ${t('xai_quota.pay_as_you_go_disabled')}`,
        atMs: null,
      });
    }
    const monthlyResetMs = parseIsoToMs(billing.billingPeriodEnd);
    if (monthlyResetMs !== null) {
      lines.push({
        id: 'xai:monthly-reset',
        text: t('xai_quota.resets_label'),
        atMs: monthlyResetMs,
      });
    }
    extras.push({
      id: 'xai:monthly',
      title: t('xai_quota.monthly_credits'),
      value: formatUsdFromCents(remainingCents),
      valueSuffix:
        billing.monthlyLimitCents === null
          ? null
          : `/ ${formatUsdFromCents(billing.monthlyLimitCents)}`,
      lines,
    });
  }
  return { plan, planTier, renewsAtMs: null, metrics, extras, message: null };
};

const buildKimi = (quota: KimiQuotaState, t: TFunction): LedgerCredential => ({
  plan: null,
  planTier: 'standard',
  renewsAtMs: null,
  message: null,
  extras: [],
  metrics: (quota.rows ?? []).map((row) => {
    const remaining =
      row.limit > 0
        ? clampPercent(Math.round(((row.limit - row.used) / row.limit) * 100))
        : row.used > 0
          ? 0
          : null;
    return {
      id: row.id,
      label: row.labelKey
        ? t(row.labelKey, (row.labelParams ?? {}) as Record<string, string | number>)
        : (row.label ?? ''),
      remainingPercent: remaining,
      resetAtMs: usableMs(row.resetAtMs),
      resetLabel: usableLabel(row.resetHint),
      periodHours: row.periodHours ?? null,
    };
  }),
});

const buildGroupMetrics = (quota: AntigravityQuotaState): LedgerMetric[] =>
  (quota.groups ?? []).flatMap((group) =>
    group.buckets.map((bucket) => ({
      id: `${group.id}:${bucket.id}`,
      label: group.label ? `${group.label} · ${bucket.label}` : bucket.label,
      remainingPercent: Number.isFinite(bucket.remainingFraction)
        ? clampPercent(bucket.remainingFraction * 100)
        : null,
      resetAtMs: usableMs(bucket.resetAtMs),
      resetLabel: null,
      periodHours: bucket.periodHours ?? null,
    }))
  );

const buildAntigravity = (quota: AntigravityQuotaState, t: TFunction): LedgerCredential => ({
  plan: getAntigravityPlanLabel(quota.subscription, t),
  planTier: toLedgerTier(resolveAntigravityCardTier(quota.subscription?.plan)),
  renewsAtMs: null,
  message: null,
  extras: [],
  metrics: buildGroupMetrics(quota),
});

/** One group per model; models that failed to load are named in the message. */
const buildGoogleUltra = (quota: GoogleUltraQuotaState, t: TFunction): LedgerCredential => ({
  plan: null,
  planTier: 'standard',
  renewsAtMs: null,
  message: quota.modelErrors?.length
    ? t('google_ultra_quota.load_failed', { message: quota.modelErrors.join('; ') })
    : null,
  extras: [],
  metrics: buildGroupMetrics(quota),
});

const buildPlugin = (quota: PluginQuotaState): LedgerCredential => ({
  plan: getPluginPlanLabel(quota),
  planTier: 'standard',
  renewsAtMs: null,
  message: null,
  extras: (quota.summary ?? []).map((metric) => ({
    id: `plugin:summary:${metric.key}`,
    title: metric.label,
    value: formatPluginMetric(metric),
    valueSuffix: null,
    lines: [],
  })),
  metrics: (quota.groups ?? []).flatMap((group) =>
    group.buckets.map((bucket) => ({
      id: `${group.id}:${bucket.id}`,
      label: group.label ? `${group.label} · ${bucket.label}` : bucket.label,
      remainingPercent: Number.isFinite(bucket.remainingFraction)
        ? clampPercent(bucket.remainingFraction * 100)
        : null,
      resetAtMs: usableMs(bucket.resetAtMs) ?? parseIsoToMs(bucket.resetTime),
      resetLabel: null,
      periodHours: bucket.periodHours ?? null,
    }))
  ),
});

/** Premium-request counts can be fractional; keep one decimal and group thousands. */
const formatRequestCount = (value: number): string =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(value);

const buildCopilot = (quota: CopilotQuotaState, t: TFunction): LedgerCredential | null => {
  const data = quota.data;
  if (!data) return null;
  return {
    plan: null,
    planTier: 'standard',
    renewsAtMs: null,
    message: null,
    // Percentage-only quotas carry no request counts; the metric alone covers them.
    extras:
      data.remaining !== null && data.entitlement !== null && data.entitlement > 0
        ? [
            {
              id: 'copilot:premium-requests',
              title: t('copilot_quota.premium'),
              value: formatRequestCount(data.remaining),
              valueSuffix: `/ ${formatRequestCount(data.entitlement)}`,
              lines: [],
            },
          ]
        : [],
    metrics: [
      {
        id: 'premium',
        label: t('copilot_quota.premium'),
        remainingPercent: clampPercent(data.percentRemaining),
        resetAtMs: null,
        resetLabel: null,
        periodHours: null,
      },
    ],
  };
};

const buildDevin = (quota: DevinQuotaState, t: TFunction): LedgerCredential => ({
  plan: quota.plan ?? null,
  planTier: 'standard',
  renewsAtMs: usableMs(quota.planEndMs),
  message: null,
  extras: [],
  metrics: (quota.windows ?? []).map((window) => ({
    id: window.id,
    label: t(`devin_quota.${window.id}`),
    remainingPercent:
      window.remainingPercent === null ? null : clampPercent(window.remainingPercent),
    resetAtMs: usableMs(window.resetAtMs),
    resetLabel: null,
    periodHours: window.periodHours,
  })),
});

const buildMeta = (quota: MetaQuotaState, t: TFunction): LedgerCredential | null => {
  const data = quota.data;
  if (!data) return null;
  return {
    plan: data.planName ?? null,
    planTier: 'standard',
    renewsAtMs: null,
    message: null,
    extras: [],
    metrics: data.windows.map((window) => ({
      id: window.id,
      label:
        window.id === 'window' && window.durationMinutes
          ? t('meta_quota.window_duration', { minutes: window.durationMinutes })
          : t(`meta_quota.${window.id}`),
      remainingPercent: remainingFromUsed(window.usedPercent),
      resetAtMs: window.resetAt === undefined ? null : window.resetAt * 1000,
      resetLabel: null,
      periodHours:
        window.id === 'weekly' ? 168 : window.durationMinutes ? window.durationMinutes / 60 : null,
    })),
  };
};

/**
 * A credential with columns updated from recorded quota state: matching
 * columns take the recorded remaining percent and reset, and windows the
 * credential has not loaded are added. Null stays null when nothing is recorded.
 */
export function withRecordedMetrics(
  type: QuotaProviderType,
  credential: LedgerCredential | null,
  recorded: readonly LedgerMetric[]
): LedgerCredential | null {
  if (recorded.length === 0) return credential;
  const base: LedgerCredential = credential ?? {
    plan: null,
    planTier: 'standard',
    renewsAtMs: null,
    metrics: [],
    extras: [],
    message: null,
  };
  const recordedById = new Map(recorded.map((metric) => [metric.id, metric]));
  const metrics = base.metrics.map((metric) => {
    const update = recordedById.get(metric.id);
    return update
      ? { ...metric, remainingPercent: update.remainingPercent, resetAtMs: update.resetAtMs }
      : metric;
  });
  const known = new Set(base.metrics.map((metric) => metric.id));
  const added = recorded.filter((metric) => !known.has(metric.id));
  return { ...base, metrics: orderLedgerMetrics(type, [...metrics, ...added]) };
}

/** Copy for a successful load with nothing to show; providers never agreed on one key. */
export const LEDGER_EMPTY_MESSAGE_KEYS: Record<QuotaProviderType, string> = {
  claude: 'claude_quota.empty_windows',
  codex: 'codex_quota.empty_windows',
  copilot: 'copilot_quota.unavailable',
  xai: 'xai_quota.empty_data',
  kimi: 'kimi_quota.empty_data',
  antigravity: 'antigravity_quota.empty_models',
  'google-ultra': 'plugin_quota.empty_data',
  devin: 'devin_quota.empty_data',
  meta: 'meta_quota.empty_data',
  plugin: 'plugin_quota.empty_data',
};

/** Null for anything but a successful load; the row renders its status instead. */
export function buildLedgerCredential(
  type: QuotaProviderType,
  quota: QuotaCardState | undefined,
  t: TFunction
): LedgerCredential | null {
  if (!quota || quota.status !== 'success') return null;
  switch (type) {
    case 'claude':
      return buildClaude(quota as ClaudeQuotaState, t);
    case 'codex':
      return buildCodex(quota as CodexQuotaState, t);
    case 'xai':
      return buildXai(quota as XaiQuotaState, t);
    case 'kimi':
      return buildKimi(quota as KimiQuotaState, t);
    case 'antigravity':
      return buildAntigravity(quota as AntigravityQuotaState, t);
    case 'google-ultra':
      return buildGoogleUltra(quota as GoogleUltraQuotaState, t);
    case 'copilot':
      return buildCopilot(quota as CopilotQuotaState, t);
    case 'devin':
      return buildDevin(quota as DevinQuotaState, t);
    case 'meta':
      return buildMeta(quota as MetaQuotaState, t);
    case 'plugin':
      return buildPlugin(quota as PluginQuotaState);
    default: {
      // A new provider type must get a ledger builder, not silently render as unloaded.
      const unhandled: never = type;
      return unhandled;
    }
  }
}

/**
 * Claude's banked manual resets, shaped like Codex's manual-reset block. The
 * grants come from a separate request owned by the row, not from the quota
 * state, so the row appends this block itself. Null when nothing is known.
 */
export function buildClaudeResetExtra(
  count: number | null,
  grants: readonly AnthropicResetGrant[],
  t: TFunction
): LedgerExtra | null {
  const remaining = grants
    .filter((grant) => grant.resetsLeft > 0)
    .sort((a, b) => (parseIsoToMs(a.endsAt) ?? Infinity) - (parseIsoToMs(b.endsAt) ?? Infinity));
  if (count === null && remaining.length === 0) return null;
  return {
    id: 'claude:manual-resets',
    title: t('claude_reset.remaining'),
    value: String(count ?? '--'),
    valueSuffix: t('quota_management.ledger_available'),
    lines: remaining.map((grant, index) => ({
      id: grant.id,
      text: `${grant.label || t('claude_reset.grant_number', { index: index + 1 })} · ${t(
        'claude_reset.count',
        { left: grant.resetsLeft, total: grant.resetsTotal }
      )}`,
      atMs: parseIsoToMs(grant.endsAt),
    })),
  };
}

/* ---------- Reset labels ---------- */

export interface LedgerResetDisplay {
  /** Countdown such as "in 1 day"; null when only a baked label was available. */
  relative: string | null;
  absolute: string;
}

/**
 * `in 1 day · 09/13, 13:00`: the countdown leads because it is what the
 * reader reacts to; the instant follows for planning. Null means nothing is
 * pending and the caller renders its "no reset" copy.
 */
export function describeLedgerReset(
  metric: Pick<LedgerMetric, 'resetAtMs' | 'resetLabel'>,
  nowMs: number,
  locale?: string
): LedgerResetDisplay | null {
  if (metric.resetAtMs !== null) {
    return {
      relative: formatRelativeInstant(metric.resetAtMs, nowMs, locale),
      absolute: formatInstantShort(metric.resetAtMs, locale),
    };
  }
  if (metric.resetLabel) return { relative: null, absolute: metric.resetLabel };
  return null;
}

/* ---------- Identity masking ---------- */

/**
 * Hide the account in a credential filename while keeping it recognisable:
 * `claude-ab12-tom@lab.dev.json` becomes `claude-ab12-t•••@l•••.dev.json`.
 *
 * The local part stops at the last `-` so provider/hash prefixes survive;
 * only the first label of the domain is masked so the TLD still hints at the
 * organisation. Applied to display strings only: cache keys and API calls
 * keep the real name.
 */
const EMAIL_PATTERN = /([A-Za-z0-9._%+]+)@([A-Za-z0-9-]+)((?:\.[A-Za-z0-9-]+)*)/g;

export function maskEmails(text: string): string {
  return text.replace(
    EMAIL_PATTERN,
    (_match, local: string, domain: string, rest: string) =>
      `${local.charAt(0)}•••@${domain.charAt(0)}•••${rest}`
  );
}

/* ---------- Provider summary ---------- */

export interface SummaryMetric {
  id: string;
  label: string;
  /** Sum of remaining % across loaded credentials carrying this metric; null when none. */
  totalRemaining: number | null;
  /** Credential count × 100: what the sum would be with every window untouched. */
  capacity: number;
  /** One slot per credential in group order; null = not loaded or no such window. */
  segments: (number | null)[];
  soonestResetMs: number | null;
}

export interface ProviderSummary {
  type: QuotaProviderType;
  /** Icon/label key; differs from `type` only for plugin quota providers. */
  provider: string;
  count: number;
  loadedCount: number;
  headline: SummaryMetric | null;
  secondary: SummaryMetric[];
}

const isSummaryWindow = (metric: LedgerMetric): boolean =>
  metric.periodHours === null || metric.periodHours >= SUMMARY_MIN_PERIOD_HOURS;

/**
 * Roll one provider's credentials up into a headline window plus collapsible
 * secondary windows.
 *
 * Only day-or-longer windows take part: a 5-hour session recovers before the
 * reader has finished comparing accounts, so it would only add noise. The
 * headline is the first such window in row order (after `orderLedgerMetrics`),
 * which puts Claude's model-scoped weekly limit on top. Credentials that have
 * not loaded contribute an empty segment and nothing to the sum, so the total
 * is always "of what we know" rather than an invented number.
 */
export function buildProviderSummary(
  type: QuotaProviderType,
  credentials: ReadonlyArray<LedgerCredential | null>,
  provider: string = type
): ProviderSummary {
  const count = credentials.length;
  const loaded = credentials.filter((credential): credential is LedgerCredential =>
    Boolean(credential)
  );

  const order: string[] = [];
  const labels = new Map<string, string>();
  loaded.forEach((credential) => {
    credential.metrics.filter(isSummaryWindow).forEach((metric) => {
      if (!labels.has(metric.id)) {
        order.push(metric.id);
        labels.set(metric.id, metric.label);
      }
    });
  });

  const metrics = order.map((id): SummaryMetric => {
    let total: number | null = null;
    let soonest: number | null = null;
    const segments = credentials.map((credential) => {
      const metric = credential?.metrics.find((candidate) => candidate.id === id);
      if (!metric) return null;
      if (metric.resetAtMs !== null && (soonest === null || metric.resetAtMs < soonest)) {
        soonest = metric.resetAtMs;
      }
      if (metric.remainingPercent === null) return null;
      total = (total ?? 0) + metric.remainingPercent;
      return metric.remainingPercent;
    });
    return {
      id,
      label: labels.get(id) ?? id,
      totalRemaining: total,
      capacity: count * 100,
      segments,
      soonestResetMs: soonest,
    };
  });

  return {
    type,
    provider,
    count,
    loadedCount: loaded.length,
    headline: metrics[0] ?? null,
    secondary: metrics.slice(1),
  };
}
