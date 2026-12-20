import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import {
  LayoutDashboard,
  FolderOpen,
  Clock,
  Star,
  Users,
  Share2,
  Trash2,
  Search,
  MessageSquare,
  BarChart3,
  Settings,
  Upload,
  Bell,
  Sun,
  Moon,
  LogOut,
  Menu,
  X,
  CheckCheck,
} from 'lucide-react';
import { auth, authFetch, logOut } from './lib/firebase.ts';
import type {
  DashboardData,
  FolderItem,
  NavSection,
  NotificationItem,
  ThemeMode,
  UserProfile,
} from './types/vault.ts';
import { formatBytes, formatRelativeTime } from './lib/format.ts';
import { BrandLogo } from './components/BrandLogo.tsx';
import { AuthScreen } from './components/AuthScreen.tsx';
import { PublicShareView } from './components/PublicShareView.tsx';
import { OverviewView } from './components/OverviewView.tsx';
import { FilesView } from './components/FilesView.tsx';
import { SharesView } from './components/SharesView.tsx';
import { AiSearchView } from './components/AiSearchView.tsx';
import { AiAssistantView } from './components/AiAssistantView.tsx';
import { AnalyticsView } from './components/AnalyticsView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { UploadModal } from './components/UploadModal.tsx';
import { FileDetailDrawer } from './components/FileDetailDrawer.tsx';
import { ToastViewport, type ToastMessage } from './components/Toast.tsx';

const PRIMARY_NAV: Array<{ id: NavSection; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'files', label: 'My Files', icon: FolderOpen },
  { id: 'recent', label: 'Recent Files', icon: Clock },
  { id: 'starred', label: 'Starred', icon: Star },
  { id: 'shared-with-me', label: 'Shared With Me', icon: Users },
  { id: 'shared-by-me', label: 'Shared By Me', icon: Share2 },
  { id: 'trash', label: 'Trash', icon: Trash2 },
];

const INTELLIGENCE_NAV: Array<{ id: NavSection; label: string; icon: typeof Search }> = [
  { id: 'ai-search', label: 'AI Search', icon: Search },
  { id: 'ai-assistant', label: 'AI Assistant', icon: MessageSquare },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export default function App() {
  const [shareToken, setShareToken] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('share');
  });

  const [authReady, setAuthReady] = useState(false);
  const [fbUser, setFbUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [section, setSection] = useState<NavSection>('overview');
  const [activeFolderId, setActiveFolderId] = useState<number | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [selectedFileId, setSelectedFileId] = useState<number | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('cloudvault_theme');
    return saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'light';
  });

  const isDark = useMemo(() => {
    if (themeMode === 'dark') return true;
    if (themeMode === 'light') return false;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  }, [themeMode]);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
    localStorage.setItem('cloudvault_theme', themeMode);
  }, [isDark, themeMode]);

  const notify = useCallback((kind: ToastMessage['kind'], title: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-3), { id, kind, title }]);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFbUser(user);
      setAuthReady(true);
      if (!user) {
        setProfile(null);
        setDashboard(null);
        setFolders([]);
        setNotifications([]);
      }
    });
    return () => unsub();
  }, []);

  const loadWorkspace = useCallback(async () => {
    if (!fbUser) return;
    try {
      const [meRes, dashRes, foldRes, notifRes] = await Promise.all([
        authFetch('/api/auth/me'),
        authFetch('/api/dashboard'),
        authFetch('/api/folders'),
        authFetch('/api/notifications'),
      ]);

      if (meRes.ok) {
        const meJson = await meRes.json();
        setProfile(meJson.user);
      }
      if (dashRes.ok) {
        const dashJson = await dashRes.json();
        setDashboard(dashJson);
      }
      if (foldRes.ok) {
        const foldJson = await foldRes.json();
        setFolders(foldJson.folders || []);
      }
      if (notifRes.ok) {
        const notifJson = await notifRes.json();
        setNotifications(notifJson.notifications || []);
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to sync workspace data.');
    }
  }, [fbUser, notify]);

  useEffect(() => {
    if (fbUser && !shareToken) {
      void loadWorkspace();
    }
  }, [fbUser, shareToken, refreshTick, loadWorkspace]);

  const bumpRefresh = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  const handleToggleTheme = () => {
    const next: ThemeMode = isDark ? 'light' : 'dark';
    setThemeMode(next);
    if (profile) {
      setProfile({ ...profile, theme: next });
      void authFetch('/api/settings/profile', {
        method: 'PATCH',
        body: JSON.stringify({ theme: next }),
      }).catch(() => {});
    }
  };

  const handleThemeSelect = (mode: ThemeMode) => {
    setThemeMode(mode);
    if (profile) {
      setProfile({ ...profile, theme: mode });
      void authFetch('/api/settings/profile', {
        method: 'PATCH',
        body: JSON.stringify({ theme: mode }),
      }).catch(() => {});
    }
  };

  const handleGrantAiConsent = async () => {
    try {
      const res = await authFetch('/api/settings/profile', {
        method: 'PATCH',
        body: JSON.stringify({ aiConsentGranted: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update consent');
      setProfile(data.user);
      notify('success', 'AI document intelligence and search enabled.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update consent.');
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await authFetch('/api/notifications/read-all', { method: 'POST' });
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      if (dashboard) setDashboard({ ...dashboard, unreadNotifications: 0 });
    } catch {
      notify('error', 'Unable to update notifications.');
    }
  };

  const handleNavigate = (next: NavSection) => {
    setSection(next);
    if (next !== 'files') setActiveFolderId(null);
    setMobileMenuOpen(false);
    setShowNotifications(false);
  };

  // Public shared link route
  if (shareToken) {
    return (
      <PublicShareView
        token={shareToken}
        onBackHome={() => {
          window.history.replaceState({}, '', window.location.pathname);
          setShareToken(null);
        }}
      />
    );
  }

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F8FA] dark:bg-[#0B0F17]">
        <BrandLogo />
      </div>
    );
  }

  if (!fbUser) {
    return (
      <>
        <AuthScreen isDark={isDark} onToggleTheme={handleToggleTheme} />
        <ToastViewport toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const userName = profile?.displayName || fbUser.displayName || fbUser.email?.split('@')[0] || 'Member';
  const usedBytes = dashboard?.storage.usedBytes ?? 0;
  const quotaBytes = dashboard?.storage.quotaBytes ?? 524288000;
  const percentUsed = dashboard?.storage.percentUsed ?? 0;

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white dark:bg-[#111827] border-r border-[#E5E8EE] dark:border-[#1F2937]">
      <div className="px-5 py-4 border-b border-[#E5E8EE] dark:border-[#1F2937] flex items-center justify-between">
        <BrandLogo />
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden p-1 text-[#64748B]"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6" aria-label="Main navigation">
        <div className="space-y-0.5">
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#EEF2FF] dark:bg-[#1E293B] text-[#2B50EC] dark:text-[#8CA4FF]'
                    : 'text-[#475569] dark:text-[#94A3B8] hover:bg-[#F8FAFC] dark:hover:bg-[#161F30] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="space-y-0.5 pt-4 border-t border-[#E5E8EE] dark:border-[#1F2937]">
          <p className="px-3 pb-1.5 text-[11px] font-medium text-[#64748B] dark:text-[#64748B]">
            Intelligence & account
          </p>
          {INTELLIGENCE_NAV.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#EEF2FF] dark:bg-[#1E293B] text-[#2B50EC] dark:text-[#8CA4FF]'
                    : 'text-[#475569] dark:text-[#94A3B8] hover:bg-[#F8FAFC] dark:hover:bg-[#161F30] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Storage usage meter */}
      <div className="p-4 border-t border-[#E5E8EE] dark:border-[#1F2937] space-y-3">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#475569] dark:text-[#94A3B8] font-medium">Storage used</span>
            <span className="font-mono tabular-nums text-[#64748B] dark:text-[#94A3B8]">
              {percentUsed.toFixed(0)}%
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-[#EEF1F5] dark:bg-[#1F2937] overflow-hidden">
            <div
              className={`h-full transition-[width] ${
                percentUsed >= 85 ? 'bg-[#D97706]' : 'bg-[#2B50EC] dark:bg-[#5B7CFA]'
              }`}
              style={{ width: `${Math.max(usedBytes > 0 ? 2 : 0, percentUsed)}%` }}
            />
          </div>
          <p className="text-[11px] font-mono tabular-nums text-[#64748B] dark:text-[#94A3B8]">
            {formatBytes(usedBytes)} of {formatBytes(quotaBytes)}
          </p>
        </div>

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E5E8EE] dark:border-[#1F2937]">
          <div className="min-w-0">
            <p className="text-xs font-medium truncate text-[#0F172A] dark:text-[#F1F5F9]">{userName}</p>
            <p className="text-[11px] truncate text-[#64748B] dark:text-[#94A3B8]">{fbUser.email}</p>
          </div>
          <button
            type="button"
            onClick={() => void logOut()}
            title="Sign out"
            aria-label="Sign out"
            className="p-2 rounded-lg text-[#64748B] hover:text-[#DC2626] hover:bg-[#FEE2E2]/60 dark:hover:bg-[#451A1A] shrink-0"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F7F8FA] dark:bg-[#0B0F17] text-[#0F172A] dark:text-[#F1F5F9]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[252px] shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-[#0B0F17]/50" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative w-[264px] max-w-[85vw] h-full z-10">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 bg-white/95 dark:bg-[#111827]/95 backdrop-blur-sm border-b border-[#E5E8EE] dark:border-[#1F2937] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg text-[#475569] dark:text-[#94A3B8] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('ai-search')}
              className="hidden sm:flex items-center gap-2.5 max-w-md w-full px-3.5 py-2 rounded-lg border border-[#E2E6EC] dark:border-[#1F2937] bg-[#F8FAFC] dark:bg-[#0D131F] text-xs text-[#64748B] dark:text-[#94A3B8] hover:border-[#CBD5E1] dark:hover:border-[#334155] transition-colors text-left"
            >
              <Search className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">Search files with natural language…</span>
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowNotifications((v) => !v)}
                aria-label="Open notifications"
                className="relative inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[#E2E6EC] dark:border-[#1F2937] bg-white dark:bg-[#111827] text-[#475569] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]"
              >
                <Bell className="w-4 h-4" aria-hidden="true" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#2B50EC] text-white text-[10px] font-mono flex items-center justify-center">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {showNotifications && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] shadow-xl overflow-hidden z-40">
                  <div className="px-4 py-3 border-b border-[#E5E8EE] dark:border-[#1F2937] flex items-center justify-between">
                    <span className="font-display text-xs font-semibold">Notifications</span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={() => void handleMarkAllRead()}
                        className="inline-flex items-center gap-1 text-[11px] text-[#2B50EC] dark:text-[#5B7CFA] hover:underline"
                      >
                        <CheckCheck className="w-3 h-3" aria-hidden="true" />
                        <span>Mark all read</span>
                      </button>
                    )}
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-[#E5E8EE] dark:divide-[#1F2937]">
                    {notifications.length === 0 ? (
                      <p className="p-6 text-center text-xs text-[#64748B]">No notifications yet.</p>
                    ) : (
                      notifications.map((n) => (
                        <div
                          key={n.id}
                          className={`px-4 py-3 text-xs space-y-0.5 ${
                            !n.isRead ? 'bg-[#EEF2FF]/45 dark:bg-[#17203A]/50' : ''
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">{n.title}</span>
                            <span className="font-mono text-[10px] text-[#94A3B8] shrink-0">
                              {formatRelativeTime(n.createdAt)}
                            </span>
                          </div>
                          <p className="text-[#64748B] dark:text-[#94A3B8] leading-relaxed">{n.message}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[#E2E6EC] dark:border-[#1F2937] bg-white dark:bg-[#111827] text-[#475569] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setUploadOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#2B50EC] hover:bg-[#2342C7] text-white text-xs font-medium whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Upload</span>
            </button>
          </div>
        </header>

        {/* Active View */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1360px] w-full mx-auto">
          {section === 'overview' && (
            <OverviewView
              data={dashboard}
              loading={!dashboard}
              userName={userName}
              onOpenUpload={() => setUploadOpen(true)}
              onNavigate={handleNavigate}
              onSelectFile={(id) => setSelectedFileId(id)}
            />
          )}

          {(section === 'files' || section === 'recent' || section === 'starred' || section === 'trash') && (
            <FilesView
              mode={section === 'files' ? 'all' : section}
              folders={folders}
              activeFolderId={activeFolderId}
              refreshTick={refreshTick}
              onChangeFolder={setActiveFolderId}
              onFoldersChanged={bumpRefresh}
              onFilesChanged={bumpRefresh}
              onOpenUpload={() => setUploadOpen(true)}
              onSelectFile={(id) => setSelectedFileId(id)}
              onNotify={notify}
            />
          )}

          {section === 'shared-with-me' && (
            <SharesView
              mode="with-me"
              refreshTick={refreshTick}
              onSelectFile={(id) => setSelectedFileId(id)}
              onSharesChanged={bumpRefresh}
              onNotify={notify}
            />
          )}

          {section === 'shared-by-me' && (
            <SharesView
              mode="by-me"
              refreshTick={refreshTick}
              onSelectFile={(id) => setSelectedFileId(id)}
              onSharesChanged={bumpRefresh}
              onNotify={notify}
            />
          )}

          {section === 'ai-search' && (
            <AiSearchView
              aiConsentGranted={Boolean(profile?.aiConsentGranted)}
              onGrantAiConsent={handleGrantAiConsent}
              onSelectFile={(id) => setSelectedFileId(id)}
              onNotify={notify}
            />
          )}

          {section === 'ai-assistant' && (
            <AiAssistantView
              aiConsentGranted={Boolean(profile?.aiConsentGranted)}
              onGrantAiConsent={handleGrantAiConsent}
              onSelectFile={(id) => setSelectedFileId(id)}
              onNotify={notify}
            />
          )}

          {section === 'analytics' && (
            <AnalyticsView
              refreshTick={refreshTick}
              onSelectFile={(id) => setSelectedFileId(id)}
              onNotify={notify}
            />
          )}

          {section === 'settings' && profile && (
            <SettingsView
              profile={profile}
              onProfileUpdated={(updated) => setProfile(updated)}
              onThemeChange={handleThemeSelect}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {/* Modals & Drawers */}
      <UploadModal
        open={uploadOpen}
        folders={folders}
        defaultFolderId={section === 'files' ? activeFolderId : null}
        serverEncryptionEnabled={Boolean(profile?.serverEncryptionEnabled)}
        onClose={() => setUploadOpen(false)}
        onComplete={() => bumpRefresh()}
        onNotify={notify}
      />

      <FileDetailDrawer
        fileId={selectedFileId}
        aiConsentGranted={Boolean(profile?.aiConsentGranted)}
        onClose={() => setSelectedFileId(null)}
        onFileUpdated={bumpRefresh}
        onGrantAiConsent={handleGrantAiConsent}
        onNotify={notify}
      />

      <ToastViewport toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
