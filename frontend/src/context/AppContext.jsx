import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  api,
  downloadFile,
  getStoredRefreshToken,
  hasSessionHint,
  setAuthTokens,
  setSessionExpiredHandler,
} from '../lib/api.js';

const AppContext = createContext(null);

const HOME_ROUTE = {
  student: 'home',
  mentor: 'dashboard',
  department_head: 'dept_overview',
  admin: 'overview',
};

const ADMIN_ROUTES = new Set([
  'overview',
  'adm_users',
  'adm_students',
  'adm_mentors',
  'adm_teams',
  'adm_problems',
  'adm_monitoring',
  'adm_tickets',
  'adm_content',
  'adm_submissions',
  'adm_reports',
  'adm_settings',
  'uploads',
  'profile',
  'notifications',
]);

const ROLE_ROUTES = {
  student: new Set(['home', 'team', 'brief', 'tasks', 'tickets', 'resources', 'submissions', 'profile', 'notifications', 'more']),
  mentor: new Set(['dashboard', 'mentor_teams', 'mentor_tickets', 'mentor_submissions', 'resources', 'uploads', 'profile', 'notifications']),
  department_head: new Set(['dept_overview', 'dept_teams', 'dept_submissions', 'dept_monitoring', 'dept_reports', 'resources', 'uploads', 'profile', 'notifications']),
  admin: ADMIN_ROUTES,
};

const INITIAL_WORKSPACE = {
  settings: { allowedTypes: 'jpg,jpeg,png,pdf,xlsx,csv,apk,aab', maxUploadMb: 10, teamSize: 4 },
  milestones: [],
  departments: [],
  mentors: [],
  problems: [],
  students: [],
  teams: [],
  tasks: [],
  tickets: [],
  resources: [],
  announcements: [],
  notifications: [],
  auditLogs: [],
};

export function AppProvider({ children }) {
  const [theme, setThemeState] = useState(() => {
    try {
      return localStorage.getItem('mdcp-theme') || 'system';
    } catch {
      return 'system';
    }
  });
  const resolveThemeValue = useCallback(
    (t) =>
      t === 'system'
        ? window.matchMedia?.('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light'
        : t,
    [],
  );
  const [resolvedTheme, setResolvedTheme] = useState(() => resolveThemeValue(theme));
  const [restoringSession, setRestoringSession] = useState(() => hasSessionHint());
  const [authMode, setAuthMode] = useState('landing'); // 'landing' | 'login' | 'forgot' | 'first_signin' | 'app'
  const [user, setUser] = useState(null);
  const [route, setRoute] = useState('home');
  const [subView, setSubView] = useState(null);
  const [workspace, setWorkspace] = useState(INITIAL_WORKSPACE);
  const [toast, setToast] = useState(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [exportIncludePhone, setExportIncludePhone] = useState(false);
  const [pinnedResources, setPinnedResources] = useState(() => {
    try {
      const raw = localStorage.getItem('mdcp-pinned-resources');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const togglePinResource = useCallback((id) => {
    setPinnedResources((prev) => {
      const exists = prev.includes(id);
      const next = exists ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        localStorage.setItem('mdcp-pinned-resources', JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const applyTheme = useCallback(
    (t) => {
      setThemeState(t);
      try {
        localStorage.setItem('mdcp-theme', t);
      } catch {}
      const resolved = resolveThemeValue(t);
      setResolvedTheme(resolved);
      document.documentElement.dataset.theme = resolved;
    },
    [resolveThemeValue],
  );

  useEffect(() => {
    applyTheme(theme);
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const onChange = () => {
      if (theme === 'system') applyTheme('system');
    };
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, [theme, applyTheme]);

  const say = useCallback((message, kind = undefined, opts = undefined) => {
    const isErr =
      kind === 'error' ||
      (!opts?.onUndo &&
        /\b(not authorized|do not have access|failed|error|invalid|unable|missing|blocked|required|not found|cannot|expired)\b/i.test(
          String(message || ''),
        ));
    setToast({
      id: Date.now(),
      message: String(message || ''),
      isError: isErr,
      onUndo: opts?.onUndo || null,
      durationMs: opts?.durationMs || 4500,
    });
  }, []);

  const dismissToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.durationMs || 4200);
    return () => clearTimeout(timer);
  }, [toast]);

  const hydrateWorkspace = useCallback(async () => {
    const data = await api('/bootstrap');
    setWorkspace((prev) => ({ ...prev, ...data }));
    return data;
  }, []);

  const signOut = useCallback(async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
    } catch {}
    setAuthTokens(null, null);
    try {
      sessionStorage.removeItem('mdcp-nav');
    } catch {}
    setUser(null);
    setWorkspace(INITIAL_WORKSPACE);
    setAuthMode('landing');
    setSubView(null);
  }, []);

  useEffect(() => {
    setSessionExpiredHandler(() => {
      try {
        sessionStorage.removeItem('mdcp-nav');
      } catch {}
      setUser(null);
      setWorkspace(INITIAL_WORKSPACE);
      setAuthMode('login');
      say('Session expired — please sign in again', 'error');
    });
  }, [say]);

  useEffect(() => {
    if (authMode === 'app' && user) {
      try {
        sessionStorage.setItem('mdcp-nav', JSON.stringify({ route, subView }));
      } catch {}
    }
  }, [authMode, user, route, subView]);

  useEffect(() => {
    if (!hasSessionHint()) {
      setRestoringSession(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const rr = await fetch('/api/v1/auth/refresh', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh_token: getStoredRefreshToken() || undefined }),
        });
        const data = await rr.json().catch(() => ({}));
        if (!rr.ok || !data.access_token || !data.user) {
          setAuthTokens(null, null);
          try {
            sessionStorage.removeItem('mdcp-nav');
          } catch {}
          return;
        }
        if (cancelled) return;
        setAuthTokens(data.access_token, data.refresh_token);
        const nextUser = { ...data.user, mustChange: data.user.must_change_password };
        setUser(nextUser);
        if (nextUser.mustChange) {
          setAuthMode('first_signin');
          return;
        }
        await hydrateWorkspace();
        if (cancelled) return;
        const allowed = ROLE_ROUTES[nextUser.role];
        let restoredRoute = HOME_ROUTE[nextUser.role] || 'home';
        let restoredSubView = null;
        try {
          const savedNav = JSON.parse(sessionStorage.getItem('mdcp-nav') || 'null');
          if (savedNav?.route && (!allowed || allowed.has(savedNav.route))) {
            restoredRoute = savedNav.route;
            restoredSubView = savedNav.subView || null;
          }
        } catch {}
        setRoute(restoredRoute);
        setSubView(restoredSubView);
        setAuthMode('app');
      } catch {
        setAuthTokens(null, null);
      } finally {
        if (!cancelled) setRestoringSession(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [hydrateWorkspace]);

  const signIn = useCallback(
    async (email, password) => {
      const res = await api('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password: password || '' }),
      });
      setAuthTokens(res.access_token, res.refresh_token);
      const nextUser = { ...res.user, mustChange: res.user.must_change_password };
      setUser(nextUser);
      if (nextUser.mustChange) {
        setAuthMode('first_signin');
        return nextUser;
      }
      await hydrateWorkspace();
      setAuthMode('app');
      setRoute(HOME_ROUTE[nextUser.role] || 'home');
      setSubView(null);
      say(`Signed in as ${nextUser.name}`);
      return nextUser;
    },
    [hydrateWorkspace, say],
  );

  const go = useCallback(
    (nextRoute, nextSubView = null) => {
      if (user) {
        const allowed = ROLE_ROUTES[user.role];
        if (allowed && !allowed.has(nextRoute)) {
          say('You do not have access to that page', 'error');
          setRoute(HOME_ROUTE[user.role] || 'home');
          setSubView(null);
          return;
        }
      }
      setRoute(nextRoute);
      setSubView(nextSubView);
      window.scrollTo?.({ top: 0, behavior: 'auto' });
    },
    [user, say],
  );

  const scheduleDelete = useCallback(
    ({ label, runDelete, onRestore, delayMs = 4500 }) => {
      let undone = false;
      const timer = setTimeout(async () => {
        if (undone) return;
        try {
          await runDelete?.();
        } catch (err) {
          onRestore?.();
          say(err?.message || 'Delete failed', 'error');
        }
      }, delayMs);

      say(label, 'info', {
        durationMs: delayMs,
        onUndo: () => {
          undone = true;
          clearTimeout(timer);
          onRestore?.();
        },
      });
    },
    [say],
  );

  const exportCsv = useCallback(
    async (kind, filters = {}, onProgress = undefined) => {
      const params = new URLSearchParams();
      if (exportIncludePhone) params.set('include_phone', 'true');
      let path;
      if (kind === 'students') {
        if ((filters.q || '').trim()) params.set('q', filters.q.trim());
        if (filters.dept && filters.dept !== 'All') params.set('dept', filters.dept);
        if (filters.year && filters.year !== 'All') params.set('year', filters.year);
        path = '/students/export';
      } else if (kind === 'teams') path = '/reports/teams/export';
      else if (kind === 'mentors') path = '/admin/export/mentors';
      else if (kind === 'tickets') path = '/admin/export/tickets';
      else if (kind === 'submissions') path = '/admin/export/submissions';
      else {
        say(`Unknown export: ${kind}`, 'error');
        return;
      }
      const qs = params.toString();
      try {
        const name = await downloadFile(path + (qs ? '?' + qs : ''), `mdcp-${kind}.csv`, onProgress);
        say(`Exported ${name}`);
      } catch (err) {
        say(err.message || 'Export failed', 'error');
        throw err;
      }
    },
    [exportIncludePhone, say],
  );

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (authMode === 'app') setSearchOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [authMode]);

  const myTeam = user?.teamId ? workspace.teams.find((t) => t.id === user.teamId) || null : null;
  const myMentor = (t) => (t ? workspace.mentors.find((m) => m.id === t.mentorId) || null : null);
  const myProblem = (t) => (t ? workspace.problems.find((p) => p.id === t.problemId) || null : null);

  return (
    <AppContext.Provider
      value={{
        theme,
        resolvedTheme,
        setTheme: applyTheme,
        restoringSession,
        authMode,
        setAuthMode,
        user,
        setUser,
        route,
        subView,
        setSubView,
        go,
        workspace,
        setWorkspace,
        hydrateWorkspace,
        signIn,
        signOut,
        toast,
        say,
        dismissToast,
        scheduleDelete,
        pinnedResources,
        togglePinResource,
        searchOpen,
        setSearchOpen,
        activityOpen,
        setActivityOpen,
        exportCsv,
        exportIncludePhone,
        setExportIncludePhone,
        myTeam,
        myMentor,
        myProblem,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
