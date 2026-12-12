import { useTranslation } from 'react-i18next';
import type { GoogleUltraQuotaState } from '@/types';
import { formatInstantShort } from '@/utils/quota';
import { QuotaMeter } from '../../components/QuotaMeter';
import type { QuotaBodyProps } from '../../types';

export function GoogleUltraQuotaBody({ quota, classes }: QuotaBodyProps<GoogleUltraQuotaState>) {
  const { t, i18n } = useTranslation();
  return (
    <>
      {quota.groups.map((group) => (
        <div key={group.id} className={classes.antigravityQuotaGroup}>
          <div className={classes.antigravityQuotaGroupTitle}>{group.label}</div>
          {group.buckets.map((bucket, index) => {
            const percent = Number((bucket.remainingFraction * 100).toFixed(2));
            return (
              <div key={bucket.id} className={classes.quotaRow}>
                <div className={classes.quotaRowHeader}>
                  <span className={classes.quotaModel}>{bucket.label}</span>
                  <div className={classes.quotaMeta}>
                    <span className={classes.quotaPercent}>
                      {t('plugin_quota.remaining_percent', { percent })}
                    </span>
                    {bucket.resetTime && (
                      <time className={classes.quotaReset} dateTime={bucket.resetTime}>
                        {formatInstantShort(Date.parse(bucket.resetTime), i18n.resolvedLanguage)}
                      </time>
                    )}
                  </div>
                </div>
                <QuotaMeter percent={percent} classes={classes} index={index} />
              </div>
            );
          })}
        </div>
      ))}
      {quota.modelErrors?.map((message) => (
        <div key={message} className={classes.quotaMessage}>
          {t('google_ultra_quota.load_failed', { message })}
        </div>
      ))}
    </>
  );
}
