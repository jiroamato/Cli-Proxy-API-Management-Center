import { useTranslation } from 'react-i18next';
import type { PluginQuotaState } from '@/types';
import { formatInstantShort } from '@/utils/quota';
import { InfoTip } from '@/components/ui/Tooltip';
import { QuotaMeter } from '../../components/QuotaMeter';
import type { QuotaBodyProps } from '../../types';
import { formatPluginMetric, getPluginPlanLabel } from './format';

const formatReset = (value: string | undefined, locale: string | undefined): string => {
  if (!value) return '-';
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? value : formatInstantShort(ms, locale);
};

export function PluginQuotaBody({ quota, classes }: QuotaBodyProps<PluginQuotaState>) {
  const { t, i18n } = useTranslation();
  const plan = getPluginPlanLabel(quota);

  return (
    <>
      {(plan || quota.summary.length > 0) && (
        <div className={classes.codexPlan}>
          {plan && (
            <span className={classes.codexPlanItem} data-quota-plan="">
              <span className={classes.codexPlanLabel}>{t('plugin_quota.plan_label')}</span>
              <span className={classes.codexPlanValue}>{plan}</span>
            </span>
          )}
          {quota.summary.map((metric) => (
            <span key={metric.key} className={classes.codexPlanItem}>
              <span className={classes.codexPlanLabel}>{metric.label}</span>
              <span className={classes.codexPlanValue}>{formatPluginMetric(metric)}</span>
            </span>
          ))}
        </div>
      )}
      {!plan && quota.summary.length === 0 && quota.groups.length === 0 ? (
        <div className={classes.quotaMessage}>{t('plugin_quota.empty_data')}</div>
      ) : (
        quota.groups.map((group) => (
          <div key={group.id} className={classes.antigravityQuotaGroup}>
            <div className={classes.antigravityQuotaGroupHeader}>
              <span>
                <span className={classes.antigravityQuotaGroupTitle}>{group.label}</span>
                {group.description && <InfoTip content={group.description} label={group.label} />}
              </span>
            </div>
            {group.buckets.map((bucket, index) => {
              const percent = Math.round(Math.max(0, Math.min(1, bucket.remainingFraction)) * 100);
              return (
                <div key={bucket.id} className={classes.quotaRow}>
                  <div className={classes.quotaRowHeader}>
                    <span className={classes.quotaModel} title={bucket.description}>
                      {bucket.label}
                    </span>
                    <div className={classes.quotaMeta}>
                      <span className={classes.quotaPercent}>
                        {t('plugin_quota.remaining_percent', { percent })}
                      </span>
                      <span className={classes.quotaReset}>
                        {formatReset(bucket.resetTime, i18n.resolvedLanguage)}
                      </span>
                    </div>
                  </div>
                  <QuotaMeter percent={percent} classes={classes} index={index} />
                </div>
              );
            })}
          </div>
        ))
      )}
    </>
  );
}
