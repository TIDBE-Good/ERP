import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { DB, User } from '@/domain/types';
import { authenticate, createFirstSuperAdmin, type Ctx } from '@/domain/engine';
import { buildDemoDb, emptyDb } from '@/domain/seed';
import { can, type Permission } from '@/lib/rbac';

export type UiMode = 'simple' | 'advanced';
export const STORAGE_KEY = 'ai-erp-local-v1';

interface State {
  db: DB;
  /** Signed-in user, or null when signed out. */
  userId: string | null;
  mode: UiMode;
  sidebarCollapsed: boolean;
  assistantOpen: boolean;
  commandOpen: boolean;
  /** Runs an engine action as the signed-in user, atomically: on error nothing is saved. */
  run: <T>(fn: (c: Ctx) => T) => T;
  /** Signs in. Failed attempts are still saved (they count towards the lockout). */
  login: (username: string, password: string) => void;
  /** First run: creates the first Super Admin and signs them in. */
  createSuperAdmin: (a: { name: string; username: string; password: string; pin: string }) => void;
  logout: () => void;
  /** Shop-floor kiosk: an operator who entered their PIN becomes the session user. */
  switchUser: (id: string) => void;
  setMode: (m: UiMode) => void;
  toggleSidebar: () => void;
  setAssistant: (open: boolean) => void;
  setCommand: (open: boolean) => void;
  loadSampleData: () => void;
  /** Deletes everything, including every user. Next screen: create the Super Admin. */
  eraseAll: () => void;
}

const defaultModeFor = (u?: User): UiMode => (u && (u.role === 'counter' || u.title.toLowerCase().includes('operator') || u.title.toLowerCase().includes('store')) ? 'simple' : 'advanced');

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      db: emptyDb(),
      userId: null,
      mode: 'advanced',
      sidebarCollapsed: false,
      assistantOpen: false,
      commandOpen: false,
      run: (fn) => {
        const { db, userId } = get();
        const draft = structuredClone(db);
        const user = draft.users.find((u) => u.id === userId && u.active);
        if (!user) throw new Error('You are signed out. Sign in again.');
        const result = fn({ db: draft, user, now: new Date() });
        set({ db: draft });
        return result;
      },
      login: (username, password) => {
        const draft = structuredClone(get().db);
        try {
          const u = authenticate(draft, username, password, new Date());
          set({ db: draft, userId: u.id, mode: defaultModeFor(u) });
        } catch (e) {
          set({ db: draft });
          throw e;
        }
      },
      createSuperAdmin: (a) => {
        const draft = structuredClone(get().db);
        const u = createFirstSuperAdmin(draft, a, new Date());
        set({ db: draft, userId: u.id, mode: 'advanced' });
      },
      logout: () => set({ userId: null, assistantOpen: false, commandOpen: false }),
      switchUser: (id) => set((s) => ({ userId: id, mode: defaultModeFor(s.db.users.find((u) => u.id === id)) })),
      setMode: (mode) => set({ mode }),
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      setAssistant: (assistantOpen) => set({ assistantOpen }),
      setCommand: (commandOpen) => set({ commandOpen }),
      loadSampleData: () => set({ db: buildDemoDb(), userId: null, mode: 'advanced', assistantOpen: false }),
      eraseAll: () => set({ db: emptyDb(), userId: null, mode: 'advanced', assistantOpen: false }),
    }),
    {
      name: STORAGE_KEY,
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ db: s.db, userId: s.userId, mode: s.mode, sidebarCollapsed: s.sidebarCollapsed }),
      // v2 introduced real accounts. Older saved data (demo staff without passwords) is discarded,
      // so the app starts completely fresh: no users, no records.
      version: 2,
      migrate: () => ({ db: emptyDb(), userId: null, mode: 'advanced' as UiMode, sidebarCollapsed: false }),
    },
  ),
);

// Keep every open tab in sync. Without this, a tab holding old data writes it back on its next save.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) void useStore.persist.rehydrate();
  });
}

export const useDb = () => useStore((s) => s.db);
/** The signed-in user. Screens using this only render behind the sign-in gate, so it is always set. */
export const useUser = () => useStore((s) => s.db.users.find((u) => u.id === s.userId)!);
export const useSessionUser = () => useStore((s) => s.db.users.find((u) => u.id === s.userId && u.active) ?? null);
export const useCan = () => {
  const user = useUser();
  return (p: Permission) => !!user && can(user.role, p);
};

// ── toasts
export interface Toast { id: number; kind: 'success' | 'error' | 'info'; title: string; body?: string; action?: { label: string; onClick: () => void } }
interface ToastState { toasts: Toast[]; push: (t: Omit<Toast, 'id'>) => void; dismiss: (id: number) => void }
let tid = 0;
export const useToasts = create<ToastState>((set, get) => ({
  toasts: [],
  push: (t) => {
    const id = ++tid;
    set({ toasts: [...get().toasts, { ...t, id }] });
    setTimeout(() => get().dismiss(id), t.kind === 'error' ? 7000 : 4500);
  },
  dismiss: (id) => set({ toasts: get().toasts.filter((x) => x.id !== id) }),
}));
export const toast = {
  success: (title: string, body?: string) => useToasts.getState().push({ kind: 'success', title, body }),
  error: (title: string, body?: string) => useToasts.getState().push({ kind: 'error', title, body }),
  info: (title: string, body?: string) => useToasts.getState().push({ kind: 'info', title, body }),
};

/** Runs an action and reports the result as a toast. Returns the result, or undefined on failure. */
export function useAction() {
  const run = useStore((s) => s.run);
  return <T,>(fn: (c: Ctx) => T, success?: string | ((r: T) => string), whatsNext?: string): T | undefined => {
    try {
      const r = run(fn);
      if (success) toast.success(typeof success === 'function' ? success(r) : success, whatsNext);
      // Void actions return `true` so callers can test for success; failures return undefined.
      return (r === undefined ? true : r) as T;
    } catch (e) {
      console.error('[action failed]', e);
      toast.error('Could not complete that', e instanceof Error ? e.message : String(e));
      return undefined;
    }
  };
}
