import { useCallback } from 'react';
import { create } from 'zustand';
import type { AuthFileItem } from '@/types';
import { getQuotaDisplayName } from '@/utils/quota/identity';
import { maskEmails } from './ledger/model';
import { readQuotaUiState, writeQuotaUiState } from './uiState';

const useShowEmailsStore = create<{ showEmails: boolean }>(() => ({
  showEmails: readQuotaUiState()?.showEmails ?? false,
}));

const withSetting = (text: string, showEmails: boolean) => (showEmails ? text : maskEmails(text));

export const useShowEmails = (): boolean => useShowEmailsStore((state) => state.showEmails);

export function setShowEmails(showEmails: boolean) {
  writeQuotaUiState({ showEmails });
  useShowEmailsStore.setState({ showEmails });
}

export const maskEmailsUnlessShownNow = (text: string): string =>
  withSetting(text, useShowEmailsStore.getState().showEmails);

export const quotaDisplayNameNow = (file: AuthFileItem): string =>
  maskEmailsUnlessShownNow(getQuotaDisplayName(file));

export function useEmailMask(): (text: string) => string {
  const showEmails = useShowEmails();
  return useCallback((text: string) => withSetting(text, showEmails), [showEmails]);
}

export function useQuotaDisplayName(): (file: AuthFileItem) => string {
  const mask = useEmailMask();
  return useCallback((file: AuthFileItem) => mask(getQuotaDisplayName(file)), [mask]);
}
