import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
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
  Bell,
  Sun,
  Moon,
  UploadCloud,
  Menu,
  X,
  LogOut,
  Loader2,
  CheckCheck,
  Brain,
  Layers,
  Network,
  ShieldAlert,
  ScanText,
  GitCompare,
  HardDrive,
  DatabaseBackup,
  Workflow,
  BrainCircuit,
  Bot,
  Radar,
  Shield,
  Lock,
  FileCheck2,
  TrendingUp,
  PlugZap,
  Sparkles,
} from 'lucide-react';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from './lib/firebase';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { reportClientError } from './lib/apiClient';
import {
  ensureUserProfile,
  markAllNotificationsRead,
  markNotificationRead,
  deleteNotification,
  updateUserPreferences,
  setFileTrashed,
} from './lib/vaultService';
import { formatBytes, formatRelativeDate } from './lib/validation';
import type {
  ActivityRecord,
  AgentTaskRecord,
  AiMemoryRecord,
  AutomationExecutionRecord,
  AutomationRuleRecord,
  BackupRecord,
  ChatMessageRecord,
  DocCommentRecord,
  DocumentComparisonRecord,
  FileIntelligenceRecord,
  FileShareRecord,
  FolderRecord,
  NotificationRecord,
  OcrResultRecord,
  SearchHistoryRecord,
  SecurityAlertRecord,
  SecurityScanRecord,
  UserProfile,
  VaultFileRecord,
  WorkspaceRecord,
  WorkspaceSection,
} from './lib/types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { BrandLogo } from './components/BrandLogo';
import { LandingPage } from './components/LandingPage';
import { ShareViewer } from './components/ShareViewer';
import { UploadModal } from './components/UploadModal';
import { ShareModal } from './components/ShareModal';
import { FileDetailDrawer } from './components/FileDetailDrawer';
import { ToastStack, type ToastItem, type ToastTone } from './components/Toast';
import { OverviewView } from './components/OverviewView';
import { FilesView } from './components/FilesView';
import { SharesView } from './components/SharesView';
import { AiSearchView } from './components/AiSearchView';
import { AiAssistantView } from './components/AiAssistantView';
import { AnalyticsView } from './components/AnalyticsView';
import { SettingsView } from './components/SettingsView';
import { FileIntelligenceView } from './components/FileIntelligenceView';
import { CrossFileView } from './components/CrossFileView';
import { KnowledgeGraphView } from './components/KnowledgeGraphView';
import { SecurityScannerView } from './components/SecurityScannerView';
import { OcrStudioView } from './components/OcrStudioView';
import { VersionIntelligenceView } from './components/VersionIntelligenceView';
import { StorageOptimizerView } from './components/StorageOptimizerView';
import { RecoveryVaultView } from './components/RecoveryVaultView';
import { AutomationsView } from './components/AutomationsView';
import { AiMemoryView } from './components/AiMemoryView';
import { AiAgentView } from './components/AiAgentView';
import { UniversalSearchView } from './components/UniversalSearchView';
import { DigitalTwinView } from './components/DigitalTwinView';
import { SecurityCenterView } from './components/SecurityCenterView';
import { PrivacyVaultView } from './components/PrivacyVaultView';
import { ComplianceCenterView } from './components/ComplianceCenterView';
import { PredictiveIntelligenceView } from './components/PredictiveIntelligenceView';
import { IntegrationsView } from './components/IntegrationsView';
import { CollaborationView } from './components/CollaborationView';

function createSessionProfile(activeUser: User): UserProfile {
  return {
    uid: activeUser.uid,
    email: activeUser.email || 'user@cloudvault.local',
    displayName: activeUser.displayName || activeUser.email?.split('@')[0] || 'Vault Member',
    photoURL: activeUser.photoURL || '',
    theme: 'dark',
    storageQuotaBytes: 5 * 1024 * 1024 * 1024,
    usedStorageBytes: 0,
    aiConsent: false,
    notificationsEnabled: true,
    shareAlertsEnabled: true,
  };
}

const NAV_GROUPS: Array<{
  label: string;
  items: Array<{ id: WorkspaceSection; label: string; icon: typeof LayoutDashboard }>;
}> = [
  {
    label: 'Main',
    items: [
      { id: 'overview', label: 'Overview', icon: LayoutDashboard },
      { id: 'my-files', label: 'My Files', icon: FolderOpen },
      { id: 'recent', label: 'Recent Files', icon: Clock },
      { id: 'starred', label: 'Starred', icon: Star },
      { id: 'trash', label: 'Trash', icon: Trash2 },
    ],
  },
  {
    label: 'AI Intelligence',
    items: [
      { id: 'ai-search', label: 'AI Search', icon: Search },
      { id: 'ai-assistant', label: 'AI Assistant', icon: MessageSquare },
      { id: 'file-intelligence', label: 'File Intelligence', icon: Brain },
      { id: 'cross-file', label: 'Cross-File Intel', icon: Layers },
      { id: 'ai-memory', label: 'AI Memory', icon: BrainCircuit },
      { id: 'ai-agent', label: 'AI Agent', icon: Bot },
      { id: 'universal-search', label: 'Universal Search', icon: Radar },
    ],
  },
  {
    label: 'Knowledge',
    items: [
      { id: 'knowledge-graph', label: 'Knowledge Graph', icon: Network },
      { id: 'digital-twin', label: 'Digital Twin', icon: Layers },
      { id: 'version-intelligence', label: 'Version Intelligence', icon: GitCompare },
      { id: 'ocr-studio', label: 'OCR Studio', icon: ScanText },
    ],
  },
  {
    label: 'Security & Privacy',
    items: [
      { id: 'security-center', label: 'Security Center', icon: Shield },
      { id: 'security-scanner', label: 'Security Scanner', icon: ShieldAlert },
      { id: 'privacy-vault', label: 'Privacy Vault', icon: Lock },
      { id: 'shared-with-me', label: 'Shared With Me', icon: Users },
      { id: 'shared-by-me', label: 'Smart Sharing', icon: Share2 },
      { id: 'compliance-center', label: 'Compliance Center', icon: FileCheck2 },
    ],
  },
  {
    label: 'Cloud Management',
    items: [
      { id: 'storage-optimizer', label: 'Storage Optimizer', icon: HardDrive },
      { id: 'recovery-vault', label: 'Recovery Vault', icon: DatabaseBackup },
      { id: 'predictive-intelligence', label: 'Predictive Intel', icon: TrendingUp },
      { id: 'automations', label: 'Automations', icon: Workflow },
      { id: 'integrations', label: 'Integration Hub', icon: PlugZap },
    ],
  },
  {
    label: 'Collaboration & Insights',
    items: [
      { id: 'collaboration', label: 'Collaboration', icon: Users },
      { id: 'analytics', label: 'Analytics', icon: BarChart3 },
      { id: 'settings', label: 'Settings', icon: Settings },
    ],
  },
];

function CloudVaultApp() {
  // Check if opening a shared link URL directly
  const [shareToken, setShareToken] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('share') || '';
  });

  // Auth state
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');

  // Theme state synced with document.documentElement
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem('cv-theme');
      return saved === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  // Workspace data
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [folders, setFolders] = useState<FolderRecord[]>([]);
  const [files, setFiles] = useState<VaultFileRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [activities, setActivities] = useState<ActivityRecord[]>([]);
  const [searchHistory, setSearchHistory] = useState<SearchHistoryRecord[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessageRecord[]>([]);
  const [sharedByMe, setSharedByMe] = useState<FileShareRecord[]>([]);
  const [sharedWithMe, setSharedWithMe] = useState<FileShareRecord[]>([]);
  const [fileIntelligence, setFileIntelligence] = useState<FileIntelligenceRecord[]>([]);
  const [securityScans, setSecurityScans] = useState<SecurityScanRecord[]>([]);
  const [securityAlerts, setSecurityAlerts] = useState<SecurityAlertRecord[]>([]);
  const [comparisons, setComparisons] = useState<DocumentComparisonRecord[]>([]);
  const [ocrResults, setOcrResults] = useState<OcrResultRecord[]>([]);
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [automationRules, setAutomationRules] = useState<AutomationRuleRecord[]>([]);
  const [automationExecutions, setAutomationExecutions] = useState<AutomationExecutionRecord[]>([]);
  const [aiMemory, setAiMemory] = useState<AiMemoryRecord[]>([]);
  const [agentTasks, setAgentTasks] = useState<AgentTaskRecord[]>([]);
  const [workspaces, setWorkspaces] = useState<WorkspaceRecord[]>([]);
  const [docComments, setDocComments] = useState<DocCommentRecord[]>([]);
  const [virusTotalConfigured, setVirusTotalConfigured] = useState(false);
  const [dataLoading, setDataLoading] = useState(false);

  // Navigation & UI state
  const [section, setSection] = useState<WorkspaceSection>('overview');
  const [currentFolderId, setCurrentFolderId] = useState('root');
  const [globalSearch, setGlobalSearch] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  const [moduleFocusFileId, setModuleFocusFileId] = useState<string | null>(null);
  const [shareTarget, setShareTarget] = useState<VaultFileRecord | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const notifRef = useRef<HTMLDivElement | null>(null);
  const pendingAuthenticatedUserRef = useRef<User | null>(null);

  // Apply .dark class to <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('cv-theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  // Close notifications dropdown on outside click
  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    }
    if (notifOpen) {
      document.addEventListener('mousedown', handleOutside);
      return () => document.removeEventListener('mousedown', handleOutside);
    }
  }, [notifOpen]);

  const notify = useCallback((tone: ToastTone, title: string, message?: string) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, tone, title, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
  }, []);

  const toast = useCallback(
    (message: string, type: 'success' | 'error' | 'info' = 'info') => {
      notify(type, type === 'error' ? 'Error' : type === 'success' ? 'Done' : 'Notice', message);
    },
    [notify],
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const loadWorkspaceData = useCallback(async (activeUser: User) => {
    const uid = activeUser.uid;
    setDataLoading(true);
    const sessionProfile = createSessionProfile(activeUser);
    // Auth success should enter the workspace immediately. Replace this
    // session-only profile with Firestore data as soon as it is available.
    setProfile(sessionProfile);
    try {
      let userProfile;
      try {
        userProfile = await ensureUserProfile();
      } catch (error) {
        // Firestore can be unavailable even after Firebase Auth succeeds. Keep
        // the authenticated user inside the workspace and let them retry data.
        setProfile(sessionProfile);
        notify(
          'error',
          'Signed in, but vault data is unavailable',
          error instanceof Error ? error.message : 'Check Firestore access, then choose Retry.',
        );
        return;
      }
      setProfile(userProfile);
      setTheme(userProfile.theme === 'light' ? 'light' : 'dark');

      const [
        foldersSnap,
        filesSnap,
        notifsSnap,
        actsSnap,
        searchSnap,
        chatSnap,
        ownedSharesSnap,
      ] = await Promise.all([
        getDocs(query(collection(db, 'users', uid, 'folders'), where('ownerId', '==', uid), limit(100))),
        getDocs(
          query(
            collection(db, 'users', uid, 'files'),
            where('ownerId', '==', uid),
            orderBy('updatedAt', 'desc'),
            limit(200),
          ),
        ),
        getDocs(
          query(
            collection(db, 'users', uid, 'notifications'),
            where('ownerId', '==', uid),
            orderBy('createdAt', 'desc'),
            limit(40),
          ),
        ),
        getDocs(
          query(
            collection(db, 'users', uid, 'activity'),
            where('ownerId', '==', uid),
            orderBy('createdAt', 'desc'),
            limit(40),
          ),
        ),
        getDocs(
          query(
            collection(db, 'users', uid, 'searchHistory'),
            where('ownerId', '==', uid),
            orderBy('createdAt', 'desc'),
            limit(20),
          ),
        ),
        getDocs(
          query(
            collection(db, 'users', uid, 'chatMessages'),
            where('ownerId', '==', uid),
            orderBy('createdAt', 'asc'),
            limit(100),
          ),
        ),
        getDocs(query(collection(db, 'shares'), where('ownerId', '==', uid), limit(100))),
      ]);

      setFolders(foldersSnap.docs.map((d) => d.data() as FolderRecord));
      setFiles(filesSnap.docs.map((d) => d.data() as VaultFileRecord));
      setNotifications(notifsSnap.docs.map((d) => d.data() as NotificationRecord));
      setActivities(actsSnap.docs.map((d) => d.data() as ActivityRecord));
      setSearchHistory(searchSnap.docs.map((d) => d.data() as SearchHistoryRecord));
      setChatMessages(chatSnap.docs.map((d) => d.data() as ChatMessageRecord));
      setSharedByMe(ownedSharesSnap.docs.map((d) => d.data() as FileShareRecord));

      // Load Enterprise AI Intelligence collections gracefully (isolated so one failure never blocks workspace)
      const [
        intelRes,
        scansRes,
        alertsRes,
        compRes,
        ocrRes,
        bkpRes,
        rulesRes,
        execRes,
        memRes,
        agtRes,
        wsRes,
        cmtRes,
      ] = await Promise.allSettled([
        getDocs(query(collection(db, 'users', uid, 'fileIntelligence'), where('ownerId', '==', uid), limit(150))),
        getDocs(query(collection(db, 'users', uid, 'securityScans'), where('ownerId', '==', uid), orderBy('createdAt', 'desc'), limit(100))),
        getDocs(query(collection(db, 'users', uid, 'securityAlerts'), where('ownerId', '==', uid), orderBy('createdAt', 'desc'), limit(80))),
        getDocs(query(collection(db, 'users', uid, 'comparisons'), where('ownerId', '==', uid), orderBy('createdAt', 'desc'), limit(50))),
        getDocs(query(collection(db, 'users', uid, 'ocrResults'), where('ownerId', '==', uid), orderBy('createdAt', 'desc'), limit(50))),
        getDocs(query(collection(db, 'users', uid, 'backups'), where('ownerId', '==', uid), orderBy('createdAt', 'desc'), limit(80))),
        getDocs(query(collection(db, 'users', uid, 'automationRules'), where('ownerId', '==', uid), limit(50))),
        getDocs(query(collection(db, 'users', uid, 'automationExecutions'), where('ownerId', '==', uid), orderBy('createdAt', 'desc'), limit(60))),
        getDocs(query(collection(db, 'users', uid, 'aiMemory'), where('ownerId', '==', uid), orderBy('updatedAt', 'desc'), limit(150))),
        getDocs(query(collection(db, 'users', uid, 'agentTasks'), where('ownerId', '==', uid), orderBy('createdAt', 'desc'), limit(40))),
        getDocs(query(collection(db, 'users', uid, 'workspaces'), where('ownerId', '==', uid), orderBy('updatedAt', 'desc'), limit(40))),
        getDocs(query(collection(db, 'users', uid, 'docComments'), where('ownerId', '==', uid), orderBy('createdAt', 'desc'), limit(120))),
      ]);
      if (intelRes.status === 'fulfilled') setFileIntelligence(intelRes.value.docs.map((d) => d.data() as FileIntelligenceRecord));
      if (scansRes.status === 'fulfilled') setSecurityScans(scansRes.value.docs.map((d) => d.data() as SecurityScanRecord));
      if (alertsRes.status === 'fulfilled') setSecurityAlerts(alertsRes.value.docs.map((d) => d.data() as SecurityAlertRecord));
      if (compRes.status === 'fulfilled') setComparisons(compRes.value.docs.map((d) => d.data() as DocumentComparisonRecord));
      if (ocrRes.status === 'fulfilled') setOcrResults(ocrRes.value.docs.map((d) => d.data() as OcrResultRecord));
      if (bkpRes.status === 'fulfilled') setBackups(bkpRes.value.docs.map((d) => d.data() as BackupRecord));
      if (rulesRes.status === 'fulfilled') setAutomationRules(rulesRes.value.docs.map((d) => d.data() as AutomationRuleRecord));
      if (execRes.status === 'fulfilled') setAutomationExecutions(execRes.value.docs.map((d) => d.data() as AutomationExecutionRecord));
      if (memRes.status === 'fulfilled') setAiMemory(memRes.value.docs.map((d) => d.data() as AiMemoryRecord));
      if (agtRes.status === 'fulfilled') setAgentTasks(agtRes.value.docs.map((d) => d.data() as AgentTaskRecord));
      if (wsRes.status === 'fulfilled') setWorkspaces(wsRes.value.docs.map((d) => d.data() as WorkspaceRecord));
      if (cmtRes.status === 'fulfilled') setDocComments(cmtRes.value.docs.map((d) => d.data() as DocCommentRecord));

      fetch('/api/health')
        .then((r) => r.json() as Promise<{ virusTotalConfigured?: boolean }>)
        .then((h) => setVirusTotalConfigured(Boolean(h?.virusTotalConfigured)))
        .catch(() => {});

      if (activeUser.email && activeUser.emailVerified) {
        try {
          const incomingSharesSnap = await getDocs(
            query(
              collection(db, 'shares'),
              where('sharedWithEmail', '==', activeUser.email.toLowerCase()),
              where('revoked', '==', false),
              limit(50),
            ),
          );
          setSharedWithMe(incomingSharesSnap.docs.map((d) => d.data() as FileShareRecord));
        } catch (err) {
          console.warn('Incoming shares query skipped:', err);
          setSharedWithMe([]);
        }
      } else {
        setSharedWithMe([]);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, `users/${uid}`);
    } finally {
      setDataLoading(false);
    }
  }, []);

  // Global runtime error monitoring listeners
  useEffect(() => {
    const onWindowError = (event: ErrorEvent) => {
      if (!event.message) return;
      reportClientError({
        source: 'window-error',
        message: event.message,
      });
    };
    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason instanceof Error ? event.reason.message : String(event.reason || 'Unhandled rejection');
      reportClientError({
        source: 'unhandled-rejection',
        message: reason,
      });
    };
    window.addEventListener('error', onWindowError);
    window.addEventListener('unhandledrejection', onUnhandledRejection);
    return () => {
      window.removeEventListener('error', onWindowError);
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
    };
  }, []);

  // Auth listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      // Firebase can deliver an initial null observer event while a popup or
      // redirect result has already populated auth.currentUser. Do not let that
      // stale event clear a valid session and send the user back to the landing page.
      const resolvedUser = currentUser ?? auth.currentUser ?? pendingAuthenticatedUserRef.current;
      if (currentUser) pendingAuthenticatedUserRef.current = null;
      if (!currentUser && resolvedUser) {
        setUser(resolvedUser);
        setProfile((previous) => previous ?? createSessionProfile(resolvedUser));
        setAuthReady(true);
        return;
      }
      setUser(resolvedUser);
      setAuthReady(true);
      if (resolvedUser) {
        void loadWorkspaceData(resolvedUser).catch((err) => {
          notify('error', 'Failed to load vault', err instanceof Error ? err.message : 'Please reload.');
        });
      } else {
        setProfile(null);
        setFolders([]);
        setFiles([]);
        setNotifications([]);
        setActivities([]);
        setSearchHistory([]);
        setChatMessages([]);
        setSharedByMe([]);
        setSharedWithMe([]);
        setFileIntelligence([]);
        setSecurityScans([]);
        setSecurityAlerts([]);
        setComparisons([]);
        setOcrResults([]);
        setBackups([]);
        setAutomationRules([]);
        setAutomationExecutions([]);
        setAiMemory([]);
        setAgentTasks([]);
        setWorkspaces([]);
        setDocComments([]);
      }
    });
    return unsubscribe;
  }, [loadWorkspaceData, notify]);

  // When Google popup windows are blocked, signInWithRedirect is used instead.
  // Resolve its result on return so Firebase errors are shown instead of silently
  // dropping the user back onto the landing page.
  useEffect(() => {
    let active = true;
    void getRedirectResult(auth).then((credential) => {
      if (active && credential) {
        pendingAuthenticatedUserRef.current = credential.user;
        setUser(credential.user);
        setProfile(createSessionProfile(credential.user));
        setAuthReady(true);
        notify('success', 'Signed In', 'Welcome to your private CLOUDVAULT SM workspace.');
      }
    }).catch((error: unknown) => {
      if (active) {
        const code = (error as { code?: string })?.code || '';
        setAuthError(getSignInErrorMessage(code, error));
      }
    });
    return () => { active = false; };
  }, [notify]);

  const handleRefresh = useCallback(() => {
    if (user) {
      void loadWorkspaceData(user).catch((err) => {
        notify('error', 'Refresh failed', err instanceof Error ? err.message : '');
      });
    }
  }, [user, loadWorkspaceData, notify]);

  async function handleSignIn() {
    setAuthLoading(true);
    setAuthError('');
    try {
      // Open the popup directly in the click handler. Awaiting Firebase's
      // persistence setup first loses the browser's user activation and makes
      // Chrome block the popup, forcing the less reliable redirect flow.
      const credential = await signInWithPopup(auth, googleProvider);
      pendingAuthenticatedUserRef.current = credential.user;
      setUser(credential.user);
      setProfile(createSessionProfile(credential.user));
      setAuthReady(true);
      notify('success', 'Signed In', 'Welcome to your private CLOUDVAULT SM workspace.');
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user') {
        setAuthError('Sign-in window was closed before completing authentication.');
      } else if (code === 'auth/popup-blocked') {
        try {
          await signInWithRedirect(auth, googleProvider);
        } catch (redirectError) {
          const redirectCode = (redirectError as { code?: string })?.code || '';
          setAuthError(getSignInErrorMessage(redirectCode, redirectError));
        }
      } else {
        setAuthError(getSignInErrorMessage(code, err));
      }
    } finally {
      setAuthLoading(false);
    }
  }

  function getSignInErrorMessage(code: string, error: unknown): string {
    if (code === 'auth/unauthorized-domain') {
      return `This site (${window.location.hostname}) is not authorized for Firebase sign-in. Add it under Firebase Authentication → Settings → Authorized domains.`;
    }
    if (code === 'auth/operation-not-allowed') {
      return 'Google sign-in is disabled for this Firebase project. Enable Google under Firebase Authentication → Sign-in method.';
    }
    if (code === 'auth/network-request-failed') {
      return 'Firebase could not reach Google. Check your connection and try again.';
    }
    if (code === 'auth/popup-blocked') return 'Google sign-in was blocked. Redirect sign-in could not start; please try again.';
    return error instanceof Error ? error.message : 'Unable to sign in right now.';
  }

  async function handleSignOut() {
    try {
      pendingAuthenticatedUserRef.current = null;
      await signOut(auth);
      setSection('overview');
      setCurrentFolderId('root');
      setSelectedFileId(null);
      notify('info', 'Signed Out', 'Your vault session has been closed securely.');
    } catch (err) {
      notify('error', 'Sign out error', err instanceof Error ? err.message : '');
    }
  }

  async function handleToggleTheme(next?: 'light' | 'dark') {
    const resolved = next ?? (theme === 'dark' ? 'light' : 'dark');
    setTheme(resolved);
    if (user) {
      try {
        await updateUserPreferences({ theme: resolved });
      } catch {
        // non-blocking theme preference persistence
      }
    }
  }

  async function handleGrantAiConsent() {
    if (!user) return;
    try {
      await updateUserPreferences({ aiConsent: true });
      setProfile((prev) => (prev ? { ...prev, aiConsent: true } : prev));
      notify('success', 'AI Features Enabled', 'Semantic search, summaries, and assistant are active.');
    } catch (err) {
      notify('error', 'Could not update consent', err instanceof Error ? err.message : '');
    }
  }

  const selectedFile = useMemo(
    () => files.find((f) => f.id === selectedFileId) ?? null,
    [files, selectedFileId],
  );

  const folderNameMap = useMemo(
    () => new Map(folders.map((f) => [f.id, f.name])),
    [folders],
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications],
  );

  const usedBytes = useMemo(
    () => Math.max(profile?.usedStorageBytes || 0, files.reduce((s, f) => s + (f.sizeBytes || 0), 0)),
    [profile?.usedStorageBytes, files],
  );
  const quotaBytes = profile?.storageQuotaBytes || 5 * 1024 * 1024 * 1024;
  const usagePct = Math.min(100, Math.round((usedBytes / quotaBytes) * 100));
  // auth.currentUser may already be populated one render before the observer
  // callback. Use it to keep the workspace route stable during that handoff.
  const activeUser = user ?? auth.currentUser;

  // Route 1: Direct share viewer
  if (shareToken) {
    return (
      <ShareViewer
        token={shareToken}
        viewerEmail={activeUser?.email}
        onExit={() => {
          const url = new URL(window.location.href);
          url.searchParams.delete('share');
          window.history.replaceState({}, '', url.pathname + url.search);
          setShareToken('');
        }}
      />
    );
  }

  // Boot loading gate
  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#020144] text-white">
        <div className="flex flex-col items-center gap-4">
          <img
            src="/assets/aistudio/image_f601e179.png"
            alt="CLOUDVAULT SM"
            referrerPolicy="no-referrer"
            className="w-32 h-32 rounded-2xl object-contain bg-black/80 shadow-[0_0_40px_rgba(56,189,248,0.25)]"
          />
          <Loader2 className="w-6 h-6 animate-spin text-sky-400" />
          <p className="text-sm text-slate-300">Initializing CLOUDVAULT SM...</p>
        </div>
      </div>
    );
  }

  // Route 2: Starting Page (uses the uploaded artwork seamlessly)
  if (!activeUser) {
    return (
      <>
        <LandingPage
          authLoading={authLoading}
          authError={authError}
          onSignIn={() => void handleSignIn()}
          onClearAuthError={() => setAuthError('')}
        />
        <ToastStack items={toasts} onDismiss={dismissToast} />
        <OfflineIndicator />
      </>
    );
  }

  // Route 3: Authenticated Workspace
  function navigateTo(next: WorkspaceSection) {
    setSection(next);
    setSidebarOpen(false);
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#05091B] text-slate-900 dark:text-slate-100 flex">
      {/* Mobile sidebar backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/60 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 lg:z-20 h-screen w-64 shrink-0 border-r border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#070D24] flex flex-col transition-transform duration-200 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="h-16 px-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <button
            type="button"
            onClick={() => navigateTo('overview')}
            className="cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-md"
          >
            <BrandLogo tone="auto" />
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden p-1.5 text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
            aria-label="Close sidebar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Vault navigation">
          {NAV_GROUPS.map((group) => (
            <div key={group.label} className="space-y-1">
              <p className="px-3 text-[11px] font-medium text-slate-400 dark:text-slate-500 mb-1.5">
                {group.label}
              </p>
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateTo(item.id)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-blue-600 text-white dark:bg-sky-500/20 dark:text-sky-300'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Bottom Storage Meter */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-700 dark:text-slate-200">Vault Storage</span>
            <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">{usagePct}%</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${usagePct >= 80 ? 'bg-amber-500' : 'bg-blue-600 dark:bg-sky-400'}`}
              style={{ width: `${usagePct}%` }}
            />
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {formatBytes(usedBytes)} of {formatBytes(quotaBytes)} used
          </p>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-16 px-4 md:px-6 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#070D24]/95 backdrop-blur-sm flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-200 cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (globalSearch.trim()) {
                  setSection('my-files');
                }
              }}
              className="relative flex-1 max-w-md hidden sm:block"
            >
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Search files across your vault..."
                className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B122E] text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </form>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton variant="topbar" />

            <button
              type="button"
              onClick={() => navigateTo('ai-assistant')}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 text-sky-600 dark:text-sky-300 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              title="Open AI Assistant"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>AI Assistant</span>
            </button>

            <button
              type="button"
              onClick={() => setUploadOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <UploadCloud className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Upload</span>
            </button>

            <button
              type="button"
              onClick={() => void handleToggleTheme()}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
              aria-label="Toggle light or dark theme"
              title="Switch theme"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* Notifications */}
            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                className="relative p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] shadow-xl overflow-hidden z-50">
                  <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                    <span className="text-xs font-semibold">Notifications</span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          void markAllNotificationsRead(notifications.filter((n) => !n.isRead).map((n) => n.id)).then(handleRefresh);
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-sky-400 hover:underline cursor-pointer"
                      >
                        <CheckCheck className="w-3.5 h-3.5" /> Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {notifications.length === 0 ? (
                      <p className="p-6 text-center text-xs text-slate-500">No notifications yet.</p>
                    ) : (
                      notifications.map((n) => (
                        <div
                          key={n.id}
                          className={`p-3.5 text-xs ${n.isRead ? 'opacity-70' : 'bg-blue-50/40 dark:bg-sky-950/20'}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-semibold text-slate-900 dark:text-white">{n.title}</p>
                            <button
                              type="button"
                              onClick={() => void deleteNotification(n.id).then(handleRefresh)}
                              className="text-slate-400 hover:text-rose-500 cursor-pointer"
                              aria-label="Delete notification"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                          <p className="text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">{n.message}</p>
                          <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-400">
                            <span className="tabular-nums">{formatRelativeDate(n.createdAt)}</span>
                            {!n.isRead && (
                              <button
                                type="button"
                                onClick={() => void markNotificationRead(n.id).then(handleRefresh)}
                                className="text-blue-600 dark:text-sky-400 font-medium cursor-pointer"
                              >
                                Mark read
                              </button>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Profile & Sign Out */}
            <button
              type="button"
              onClick={() => navigateTo('settings')}
              className="hidden md:flex items-center gap-2 pl-1 pr-2.5 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              title="Account settings"
            >
              {activeUser.photoURL ? (
                <img
                  src={activeUser.photoURL}
                  alt={profile?.displayName || 'User'}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-full object-cover"
                />
              ) : (
                <span className="w-7 h-7 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center">
                  {(profile?.displayName || activeUser.email || 'U')[0].toUpperCase()}
                </span>
              )}
              <span className="text-xs font-medium max-w-[110px] truncate">
                {profile?.displayName || 'Account'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-rose-500 cursor-pointer"
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 md:p-6 lg:p-8 max-w-[1380px] w-full mx-auto">
          {dataLoading && !profile ? (
            <div className="space-y-4 animate-pulse">
              <div className="h-8 w-56 rounded-lg bg-slate-200 dark:bg-slate-800" />
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-28 rounded-xl bg-slate-200 dark:bg-slate-800" />
                ))}
              </div>
              <div className="h-72 rounded-xl bg-slate-200 dark:bg-slate-800" />
            </div>
          ) : !profile ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] p-10 text-center space-y-3">
              <p className="font-semibold text-base">Unable to load your vault profile.</p>
              <button
                type="button"
                onClick={handleRefresh}
                className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold cursor-pointer"
              >
                Retry
              </button>
            </div>
          ) : section === 'overview' ? (
            <OverviewView
              profile={profile}
              files={files}
              shares={sharedByMe}
              activities={activities}
              onOpenUpload={() => setUploadOpen(true)}
              onSelectFile={(f) => setSelectedFileId(f.id)}
              onNavigate={navigateTo}
            />
          ) : section === 'my-files' || section === 'recent' || section === 'starred' || section === 'trash' ? (
            <FilesView
              mode={section}
              files={files}
              folders={folders}
              currentFolderId={currentFolderId}
              searchFilter={globalSearch}
              onChangeFolder={setCurrentFolderId}
              onOpenUpload={() => setUploadOpen(true)}
              onSelectFile={(f) => setSelectedFileId(f.id)}
              onOpenShare={(f) => setShareTarget(f)}
              onNotify={notify}
              onRefresh={handleRefresh}
            />
          ) : section === 'shared-by-me' ? (
            <SharesView
              mode="shared-by-me"
              shares={sharedByMe}
              onNotify={notify}
              onRefresh={handleRefresh}
            />
          ) : section === 'shared-with-me' ? (
            <SharesView
              mode="shared-with-me"
              shares={sharedWithMe}
              onNotify={notify}
              onRefresh={handleRefresh}
            />
          ) : section === 'ai-search' ? (
            <AiSearchView
              files={files}
              folders={folders}
              searchHistory={searchHistory}
              aiConsent={profile.aiConsent}
              onGrantAiConsent={handleGrantAiConsent}
              onSelectFile={(f) => setSelectedFileId(f.id)}
              onNotify={notify}
              onRefresh={handleRefresh}
            />
          ) : section === 'ai-assistant' ? (
            <AiAssistantView
              profile={profile}
              files={files}
              folders={folders}
              shares={sharedByMe}
              scans={securityScans}
              intelligenceRecords={fileIntelligence}
              messages={chatMessages}
              onGrantAiConsent={handleGrantAiConsent}
              onSelectFile={(f) => setSelectedFileId(f.id)}
              onNotify={notify}
              onRefresh={handleRefresh}
            />
          ) : section === 'file-intelligence' ? (
            <FileIntelligenceView
              files={files}
              folders={folders}
              intelligenceRecords={fileIntelligence}
              aiConsent={profile.aiConsent}
              initialFileId={moduleFocusFileId}
              onSelectFileDetail={(f) => setSelectedFileId(f.id)}
              onRecordUpdated={(rec) =>
                setFileIntelligence((prev) => [rec, ...prev.filter((r) => r.fileId !== rec.fileId)])
              }
              onNavigateSettings={() => navigateTo('settings')}
              onRefreshWorkspace={handleRefresh}
              onToast={toast}
            />
          ) : section === 'cross-file' ? (
            <CrossFileView
              files={files}
              comparisons={comparisons}
              aiConsent={profile.aiConsent}
              onSelectFileDetail={(f) => setSelectedFileId(f.id)}
              onComparisonCreated={(rec) => setComparisons((prev) => [rec, ...prev])}
              onComparisonDeleted={(id) => setComparisons((prev) => prev.filter((c) => c.id !== id))}
              onNavigateSettings={() => navigateTo('settings')}
              onToast={toast}
            />
          ) : section === 'knowledge-graph' ? (
            <KnowledgeGraphView
              files={files}
              folders={folders}
              intelligenceRecords={fileIntelligence}
              memories={aiMemory}
              workspaces={workspaces}
              aiConsent={profile.aiConsent}
              focusFileId={moduleFocusFileId}
              onSelectFileDetail={(f) => setSelectedFileId(f.id)}
              onInspectInDigitalTwin={(fileId) => {
                setModuleFocusFileId(fileId);
                navigateTo('digital-twin');
              }}
              onToast={toast}
            />
          ) : section === 'security-scanner' ? (
            <SecurityScannerView
              files={files}
              scans={securityScans}
              alerts={securityAlerts}
              virusTotalConfigured={virusTotalConfigured}
              initialFileId={moduleFocusFileId}
              onSelectFileDetail={(f) => setSelectedFileId(f.id)}
              onRefreshWorkspace={handleRefresh}
              onToast={toast}
            />
          ) : section === 'ocr-studio' ? (
            <OcrStudioView
              files={files}
              ocrResults={ocrResults}
              aiConsent={profile.aiConsent}
              initialFileId={moduleFocusFileId}
              onRefreshWorkspace={handleRefresh}
              onNavigateSettings={() => navigateTo('settings')}
              onToast={toast}
            />
          ) : section === 'version-intelligence' ? (
            <VersionIntelligenceView
              files={files}
              aiConsent={profile.aiConsent}
              initialFileId={moduleFocusFileId}
              onRefreshWorkspace={handleRefresh}
              onToast={toast}
            />
          ) : section === 'storage-optimizer' ? (
            <StorageOptimizerView
              files={files}
              folders={folders}
              intelligenceRecords={fileIntelligence}
              storageQuotaBytes={quotaBytes}
              usedStorageBytes={usedBytes}
              onSelectFileDetail={(f) => setSelectedFileId(f.id)}
              onRefreshWorkspace={handleRefresh}
              onToast={toast}
            />
          ) : section === 'recovery-vault' ? (
            <RecoveryVaultView
              files={files}
              backups={backups}
              initialFileId={moduleFocusFileId}
              onRefreshWorkspace={handleRefresh}
              onToast={toast}
            />
          ) : section === 'automations' ? (
            <AutomationsView
              files={files}
              folders={folders}
              rules={automationRules}
              executions={automationExecutions}
              aiConsent={profile.aiConsent}
              onRefreshWorkspace={handleRefresh}
              onToast={toast}
            />
          ) : section === 'ai-memory' ? (
            <AiMemoryView
              files={files}
              intelligenceRecords={fileIntelligence}
              memories={aiMemory}
              onMemoryCreated={(rec) => setAiMemory((prev) => [rec, ...prev])}
              onMemoryUpdated={(id, updates) =>
                setAiMemory((prev) => prev.map((m) => (m.id === id ? { ...m, ...updates } : m)))
              }
              onMemoryDeleted={(id) => setAiMemory((prev) => prev.filter((m) => m.id !== id))}
              onSelectFileDetail={(f) => setSelectedFileId(f.id)}
              onToast={toast}
            />
          ) : section === 'ai-agent' ? (
            <AiAgentView
              files={files}
              folders={folders}
              scans={securityScans}
              tasks={agentTasks}
              aiConsent={profile.aiConsent}
              onTaskCreated={(t) => setAgentTasks((prev) => [t, ...prev])}
              onTaskUpdated={(id, updates) =>
                setAgentTasks((prev) => prev.map((t) => (t.id === id ? { ...t, ...updates } : t)))
              }
              onTaskDeleted={(id) => setAgentTasks((prev) => prev.filter((t) => t.id !== id))}
              onNavigateSettings={() => navigateTo('settings')}
              onRefreshWorkspace={handleRefresh}
              onToast={toast}
            />
          ) : section === 'universal-search' ? (
            <UniversalSearchView
              files={files}
              intelligenceRecords={fileIntelligence}
              ocrResults={ocrResults}
              memories={aiMemory}
              aiConsent={profile.aiConsent}
              onSelectFileDetail={(f) => setSelectedFileId(f.id)}
              onNavigateSection={(target) => navigateTo(target)}
              onToast={toast}
            />
          ) : section === 'digital-twin' ? (
            <DigitalTwinView
              userId={profile.uid}
              profile={profile}
              files={files}
              folders={folders}
              intelligenceRecords={fileIntelligence}
              securityScans={securityScans}
              backups={backups}
              activities={activities}
              focusFileId={moduleFocusFileId}
              onSelectFileDetail={(f) => setSelectedFileId(f.id)}
              onNavigateFolder={(folderId) => {
                setCurrentFolderId(folderId);
                navigateTo('my-files');
              }}
              onExploreInKnowledgeGraph={(fileId) => {
                setModuleFocusFileId(fileId);
                navigateTo('knowledge-graph');
              }}
              onToast={toast}
            />
          ) : section === 'security-center' ? (
            <SecurityCenterView
              profile={profile}
              files={files}
              sharesByMe={sharedByMe}
              securityScans={securityScans}
              securityAlerts={securityAlerts}
              activities={activities}
              onNavigateSection={(target) => navigateTo(target)}
              onToast={toast}
            />
          ) : section === 'privacy-vault' ? (
            <PrivacyVaultView
              files={files}
              backups={backups}
              onOpenUpload={() => setUploadOpen(true)}
              onSelectFileDetail={(f) => setSelectedFileId(f.id)}
              onShareFile={(f) => setShareTarget(f)}
              onTrashFile={(f) => {
                void setFileTrashed(f, true)
                  .then(() => {
                    toast(`Moved "${f.name}" to Trash.`, 'success');
                    handleRefresh();
                  })
                  .catch((err) => toast(err instanceof Error ? err.message : 'Failed to move to trash.', 'error'));
              }}
              onCreateBackup={(f) => {
                setModuleFocusFileId(f.id);
                navigateTo('recovery-vault');
              }}
            />
          ) : section === 'compliance-center' ? (
            <ComplianceCenterView
              files={files}
              securityScans={securityScans}
              activities={activities}
              onNavigateSection={(target) => navigateTo(target)}
              onToast={toast}
            />
          ) : section === 'predictive-intelligence' ? (
            <PredictiveIntelligenceView
              profile={profile}
              files={files}
              activities={activities}
              aiConsent={profile.aiConsent}
              onNavigateSettings={() => navigateTo('settings')}
              onToast={toast}
            />
          ) : section === 'integrations' ? (
            <IntegrationsView />
          ) : section === 'collaboration' ? (
            <CollaborationView
              files={files}
              intelligenceRecords={fileIntelligence}
              workspaces={workspaces}
              comments={docComments}
              onWorkspaceCreated={(ws) => setWorkspaces((prev) => [ws, ...prev])}
              onWorkspaceUpdated={(id, updates) =>
                setWorkspaces((prev) => prev.map((w) => (w.id === id ? { ...w, ...updates } : w)))
              }
              onWorkspaceDeleted={(id) => setWorkspaces((prev) => prev.filter((w) => w.id !== id))}
              onCommentCreated={(c) => setDocComments((prev) => [c, ...prev])}
              onCommentDeleted={(id) => setDocComments((prev) => prev.filter((c) => c.id !== id))}
              onSelectFileDetail={(f) => setSelectedFileId(f.id)}
              onToast={toast}
            />
          ) : section === 'analytics' ? (
            <AnalyticsView
              profile={profile}
              files={files}
              activities={activities}
              onSelectFile={(f) => setSelectedFileId(f.id)}
            />
          ) : (
            <SettingsView
              profile={profile}
              theme={theme}
              onToggleTheme={(next) => void handleToggleTheme(next)}
              onProfileUpdated={handleRefresh}
              onSignOut={() => void handleSignOut()}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {/* Modals & Drawers */}
      <UploadModal
        open={uploadOpen}
        folders={folders}
        defaultFolderId={currentFolderId}
        usedStorageBytes={usedBytes}
        storageQuotaBytes={quotaBytes}
        aiConsent={profile?.aiConsent ?? false}
        onClose={() => setUploadOpen(false)}
        onComplete={(count) => {
          notify('success', 'Upload Complete', `${count} file(s) saved securely to your vault.`);
          handleRefresh();
        }}
      />

      <ShareModal
        file={shareTarget}
        onClose={() => setShareTarget(null)}
        onShared={() => {
          notify('success', 'Share Link Created', 'Your expiring share link is ready to copy.');
          handleRefresh();
        }}
      />

      <FileDetailDrawer
        file={selectedFile}
        folderName={selectedFile ? folderNameMap.get(selectedFile.folderId) || 'My Files' : 'My Files'}
        aiConsent={profile?.aiConsent ?? false}
        onGrantAiConsent={handleGrantAiConsent}
        onClose={() => setSelectedFileId(null)}
        onOpenShare={(f) => setShareTarget(f)}
        onLaunchModule={(target, fileId) => {
          setSelectedFileId(null);
          setModuleFocusFileId(fileId);
          navigateTo(target);
        }}
        onNotify={notify}
        onFileUpdated={handleRefresh}
      />

      {section !== 'ai-assistant' && (
        <button
          type="button"
          onClick={() => navigateTo('ai-assistant')}
          className="fixed bottom-5 right-5 z-30 inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-blue-600 to-sky-500 px-4 py-3 text-xs font-semibold text-white shadow-lg shadow-sky-500/25 transition hover:scale-105 cursor-pointer"
          aria-label="Open AI Assistant"
        >
          <Sparkles className="h-4 w-4" />
          <span className="hidden sm:inline">Ask AI</span>
        </button>
      )}

      <ToastStack items={toasts} onDismiss={dismissToast} />
      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <CloudVaultApp />
    </ErrorBoundary>
  );
}
