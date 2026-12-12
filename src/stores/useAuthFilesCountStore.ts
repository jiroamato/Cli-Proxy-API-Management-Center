import { create } from 'zustand';

export type AuthFilesCountSnapshot = { connectionRevision: number; count: number };

interface AuthFilesCountState {
  snapshot: AuthFilesCountSnapshot | null;
}

export const useAuthFilesCountStore = create<AuthFilesCountState>(() => ({ snapshot: null }));
