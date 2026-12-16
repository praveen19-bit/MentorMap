import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  BarChart3,
  Bell,
  CheckSquare,
  ChevronDown,
  Command,
  Download,
  FileText,
  Folder,
  Home,
  Inbox,
  LogOut,
  Menu,
  Moon,
  Plus,
  Search,
  Settings,
  Shield,
  Star,
  Sun,
  Target,
  TrendingUp,
  Upload,
  User,
  Users,
  Zap,
} from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { api } from '../lib/api.js';
import { cn, fmtDate, ini } from '../lib/utils.js';
import { Avatar, Button, Drawer, EmptyState, Modal } from './ui.jsx';

const STUDENT_MORE_ROUTES = new Set(['more', 'team', 'brief', 'submissions', 'profile', 'notifications']);
const ADMIN_MORE_ROUTES = new Set(['adm_users', 'adm_mentors', 'adm_problems', 'adm_monitoring', 'uploads', 'adm_submissions', 'adm_reports']);

function getNavConfig(role) {
  if (role === 'student') {
    return {
      primary: [
        { id: 'home', label: 'Home', icon: Home },
        { id: 'tasks', label: 'Tasks', icon: CheckSquare },
        { id: 'tickets', label: 'Tickets', icon: Zap },
        { id: 'resources', label: 'Resources', icon: Folder },
        { id: 'more', label: 'More', icon: Menu },
      ],
      more: [],
    };
  }
  if (role === 'mentor') {
    return {
      primary: [
        { id: 'dashboard', label: 'Dashboard', icon: BarChart3 },
        { id: 'mentor_teams', label: 'Teams', icon: Users },
        { id: 'mentor_tickets', label: 'Tickets', icon: Zap },
        { id: 'resources', label: 'Resources', icon: Folder },
      ],
      more: [
        { id: 'mentor_submissions', label: 'Submissions', icon: Upload },
        { id: 'uploads', label: 'Uploads', icon: Folder },
      ],
    };
  }
  if (role === 'department_head') {
    return {
      primary: [
        { id: 'dept_overview', label: 'Overview', icon: BarChart3 },
        { id: 'dept_submissions', label: 'Submissions', icon: Upload },
        { id: 'dept_monitoring', label: 'Milestones', icon: TrendingUp },
        { id: 'resources', label: 'Resources', icon: Folder },
        { id: 'dept_reports', label: 'Reports', icon: Download },
      ],
      more: [
        { id: 'uploads', label: 'File Uploads', icon: Folder },
      ],
    };
  }
  return {
    primary: [
      { id: 'overview', label: 'Overview', icon: BarChart3 },
      { id: 'adm_students', label: 'Students', icon: Users },
      { id: 'adm_teams', label: 'Teams', icon: Folder },
      { id: 'adm_tickets', label: 'Tickets', icon: Zap },
      { id: 'adm_content', label: 'Content', icon: Bell },
      { id: 'adm_settings', label: 'Settings', icon: Settings },
    ],
    more: [
      { id: 'adm_users', label: 'Users & Passwords', icon: User },
      { id: 'adm_mentors', label: 'Mentors & Depts', icon: Shield },
      { id: 'adm_problems', label: 'Problem Statements', icon: FileText },
      { id: 'adm_monitoring', label: 'Progress Monitoring', icon: TrendingUp },
      { id: 'uploads', label: 'File Uploads', icon: Upload },
      { id: 'adm_submissions', label: 'Submission Tracking', icon: CheckSquare },
      { id: 'adm_reports', label: 'Reports & Audit Log', icon: Download },
    ],
  };
}

export function AppShell({ children }) {
  const {
    user,
    route,
    go,
    theme,
    resolvedTheme,
    setTheme,
    workspace,
    setWorkspace,
    signOut,
    exportCsv,
    say,
    searchOpen,
    setSearchOpen,
    activityOpen,
    setActivityOpen,
  } = useApp();

  const [searchQuery, setSearchQuery] = useState('');
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const nav = useMemo(() => getNavConfig(user?.role), [user?.role]);
  const unreadCount = workspace.notifications.filter((n) => n.unread).length;
  const initials = ini(user?.name || 'U');

  const isNavActive = (id) => {
    if (route === id) return true;
    if (user?.role === 'student' && id === 'more' && STUDENT_MORE_ROUTES.has(route)) return true;
    return false;
  };

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const role = user?.role;
    const teamRoute = role === 'student' ? 'team' : role === 'mentor' ? 'mentor_teams' : role === 'department_head' ? 'dept_overview' : 'adm_teams';
    const stuRoute = role === 'admin' ? 'adm_students' : teamRoute;
    const tckRoute = role === 'student' ? 'tickets' : role === 'mentor' ? 'mentor_tickets' : role === 'department_head' ? 'dept_overview' : 'adm_tickets';
    return [
      ...workspace.teams
        .filter((t) => `${t.id} ${t.name}`.toLowerCase().includes(q))
        .map((t) => ({ kind: 'Team', label: `${t.id} · ${t.name}`, route: teamRoute })),
      ...workspace.students
        .filter((s) => `${s.name} ${s.id}`.toLowerCase().includes(q))
        .map((s) => ({ kind: 'Student', label: `${s.name} · ${s.id}`, route: stuRoute })),
      ...workspace.tickets
        .filter((t) => `${t.id} ${t.title}`.toLowerCase().includes(q))
        .map((t) => ({ kind: 'Ticket', label: `${t.id} · ${t.title}`, route: tckRoute })),
    ].slice(0, 8);
  }, [searchQuery, workspace, user?.role]);

  const markAllRead = async () => {
    try {
      await api('/notifications/read-all', { method: 'POST' });
    } catch {}
    setWorkspace((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => ({ ...n, unread: false })),
    }));
    say('All notifications marked read');
  };

  // Mobile bottom nav: up to 4 primary items + More (if there are extra items or student)
  const mobileTabs = useMemo(() => {
    if (nav.more.length === 0) return nav.primary.slice(0, 5);
    return [
      ...nav.primary.slice(0, 4),
      { id: '__more__', label: 'More', icon: Menu, isSheet: true },
    ];
  }, [nav]);

  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);

  return (
    <div className="min-h-[100dvh] flex flex-col w-full px-3.5 sm:px-6 md:pl-[104px] md:pr-7 pt-4 sm:pt-5 pb-24 md:pb-10">
      {/* Desktop Left Floating Quick-Actions Rail (Solvik exact + Dock magnification) */}
      <aside
        aria-label="Quick actions"
        className="hidden md:flex fixed left-5 top-[150px] z-40 flex-col items-center gap-1.5 w-[64px] py-3 rounded-[34px] glass-card shadow-lg"
      >
        <motion.button
          whileHover={{ scale: 1.16 }}
          whileTap={{ scale: 0.94 }}
          transition={{ type: 'spring', duration: 0.25, bounce: 0 }}
          type="button"
          title="Search (⌘K)"
          aria-label="Search"
          onClick={() => setSearchOpen(true)}
          className="w-10 h-10 rounded-full grid place-items-center hover:bg-[var(--track)] transition-colors cursor-pointer"
        >
          <Search className="w-4 h-4" />
        </motion.button>

        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <motion.button
              whileHover={{ scale: 1.16 }}
              whileTap={{ scale: 0.94 }}
              transition={{ type: 'spring', duration: 0.25, bounce: 0 }}
              type="button"
              title="Quick create"
              aria-label="Create"
              className="w-10 h-10 rounded-full grid place-items-center hover:bg-[var(--track)] transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </motion.button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content side="right" sideOffset={12} className="z-[120] min-w-[180px] rounded-2xl bg-[var(--pop)] border border-[var(--border)] p-1.5 shadow-xl">
              {user?.role === 'student' && (
                <DropdownMenu.Item
                  onSelect={() => go('tickets')}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm hover:bg-[var(--track)] cursor-pointer outline-none"
                >
                  <Zap className="w-4 h-4" /> New ticket
                </DropdownMenu.Item>
              )}
              {user?.role === 'mentor' && (
                <>
                  <DropdownMenu.Item
                    onSelect={() => go('dashboard')}
                    className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm hover:bg-[var(--track)] cursor-pointer outline-none"
                  >
                    <CheckSquare className="w-4 h-4" /> Dashboard &amp; tasks
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    onSelect={() => go('resources')}
                    className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm hover:bg-[var(--track)] cursor-pointer outline-none"
                  >
                    <Folder className="w-4 h-4" /> Learning resources
                  </DropdownMenu.Item>
                </>
              )}
              {user?.role === 'department_head' && (
                <>
                  <DropdownMenu.Item
                    onSelect={() => go('dept_submissions')}
                    className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm hover:bg-[var(--track)] cursor-pointer outline-none"
                  >
                    <Upload className="w-4 h-4" /> Submission reviews
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    onSelect={() => go('dept_monitoring')}
                    className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm hover:bg-[var(--track)] cursor-pointer outline-none"
                  >
                    <TrendingUp className="w-4 h-4" /> Milestones
                  </DropdownMenu.Item>
                </>
              )}
              {user?.role === 'admin' && (
                <DropdownMenu.Item
                  onSelect={() => go('adm_teams')}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm hover:bg-[var(--track)] cursor-pointer outline-none"
                >
                  <Folder className="w-4 h-4" /> Teams &amp; Create
                </DropdownMenu.Item>
              )}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>

        <motion.button
          whileHover={{ scale: 1.16 }}
          whileTap={{ scale: 0.94 }}
          transition={{ type: 'spring', duration: 0.25, bounce: 0 }}
          type="button"
          title={
            user?.role === 'student'
              ? 'My team'
              : user?.role === 'mentor'
              ? 'My teams'
              : user?.role === 'department_head'
              ? 'Department overview'
              : 'Overview'
          }
          aria-label="Quick links"
          onClick={() =>
            go(
              user?.role === 'student'
                ? 'team'
                : user?.role === 'mentor'
                ? 'mentor_teams'
                : user?.role === 'department_head'
                ? 'dept_overview'
                : 'overview',
            )
          }
          className="w-10 h-10 rounded-full grid place-items-center hover:bg-[var(--track)] transition-colors cursor-pointer"
        >
          <Star className="w-4 h-4" />
        </motion.button>

        {(user?.role === 'admin' || user?.role === 'department_head') && (
          <motion.button
            whileHover={{ scale: 1.16 }}
            whileTap={{ scale: 0.94 }}
            transition={{ type: 'spring', duration: 0.25, bounce: 0 }}
            type="button"
            title="Export CSV"
            aria-label="Export CSV"
            onClick={() => exportCsv('teams')}
            className="w-10 h-10 rounded-full grid place-items-center hover:bg-[var(--track)] transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
          </motion.button>
        )}

        <hr className="w-6 border-t border-[var(--border)] my-1" />

        <motion.button
          whileHover={{ scale: 1.16 }}
          whileTap={{ scale: 0.94 }}
          transition={{ type: 'spring', duration: 0.25, bounce: 0 }}
          type="button"
          title="Toggle theme"
          aria-label="Toggle theme"
          onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
          className="w-10 h-10 rounded-full grid place-items-center hover:bg-[var(--track)] transition-colors cursor-pointer"
        >
          {resolvedTheme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </motion.button>
      </aside>

      {/* MentorMap Redesigned 3-column Sticky Header */}
      <header className="sticky top-2 z-40 flex items-center justify-between gap-3 px-1 sm:px-2 py-1.5 mb-2">
        <button
          type="button"
          onClick={() => go(nav.primary[0]?.id || 'home')}
          className="flex items-center gap-2.5 font-display font-semibold text-[21px] shrink-0 cursor-pointer"
        >
          <span className="w-[38px] h-[38px] rounded-[11px] bg-[var(--lime)] text-[#13171A] grid place-items-center shadow-xs">
            <Target className="w-4 h-4" />
          </span>
          <span>MentorMap</span>
        </button>

        {/* Desktop Centered Frosted Nav Pill */}
        <nav
          aria-label="Main navigation"
          className="hidden md:flex items-center gap-0.5 p-1 rounded-full bg-[var(--glass-bg)] backdrop-blur-md border border-[var(--border)] shadow-sm min-w-0 max-w-full overflow-x-auto"
        >
          {nav.primary.map((item) => {
            const active = isNavActive(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => go(item.id)}
                className={cn(
                  'relative px-4 py-2 rounded-full text-sm font-medium whitespace-nowrap transition-colors cursor-pointer shrink-0',
                  active ? 'text-[var(--on)]' : 'text-[var(--ink)] hover:bg-[var(--surface-muted)]',
                )}
              >
                {active && (
                  <motion.span
                    layoutId="desktopNavPill"
                    transition={{ type: 'spring', duration: 0.35, bounce: 0 }}
                    className="absolute inset-0 rounded-full bg-[var(--ink)] -z-10 shadow-xs"
                  />
                )}
                {item.label}
              </button>
            );
          })}
          {nav.more.length > 0 && (
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  className={cn(
                    'inline-flex items-center gap-1 px-4 py-2 rounded-full text-sm font-medium whitespace-nowrap transition cursor-pointer shrink-0',
                    ADMIN_MORE_ROUTES.has(route) || (user?.role === 'mentor' && ['mentor_submissions', 'uploads'].includes(route))
                      ? 'bg-[var(--ink)] text-[var(--on)] shadow-xs'
                      : 'text-[var(--ink)] hover:bg-[var(--surface-muted)]',
                  )}
                >
                  More <ChevronDown className="w-3.5 h-3.5 opacity-75" />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="center"
                  sideOffset={8}
                  className="z-[120] min-w-[220px] rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-1.5 shadow-xl"
                >
                  {nav.more.map((item) => {
                    const Icon = item.icon;
                    const active = route === item.id;
                    return (
                      <DropdownMenu.Item
                        key={item.id}
                        onSelect={() => go(item.id)}
                        className={cn(
                          'flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium cursor-pointer outline-none',
                          active
                            ? 'bg-[var(--lime)] text-[var(--ink-on-lime)] font-semibold'
                            : 'hover:bg-[var(--track)] focus:bg-[var(--track)]',
                        )}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{item.label}</span>
                      </DropdownMenu.Item>
                    );
                  })}
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          )}
        </nav>

        {/* Right Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            aria-label="Search"
            className="w-10 h-10 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] grid place-items-center hover:bg-[var(--track)] cursor-pointer"
          >
            <Search className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setActivityOpen(true)}
            aria-label="Activity"
            className="w-10 h-10 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] grid place-items-center hover:bg-[var(--track)] cursor-pointer"
          >
            <Inbox className="w-4 h-4" />
          </button>

          {/* Notifications Dropdown */}
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                aria-label="Notifications"
                className="relative w-10 h-10 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] grid place-items-center hover:bg-[var(--track)] cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                <AnimatePresence>
                  {unreadCount > 0 && (
                    <motion.span
                      key={unreadCount}
                      initial={{ scale: 0.3, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.3, opacity: 0 }}
                      transition={{ type: 'spring', duration: 0.32, bounce: 0 }}
                      className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#e53935] text-white text-[10px] font-bold grid place-items-center shadow-sm tabular-nums"
                    >
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </motion.span>
                  )}
                </AnimatePresence>
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                align="end"
                sideOffset={8}
                className="z-[120] w-[min(360px,92vw)] max-h-[70dvh] overflow-y-auto overscroll-contain rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-3 shadow-xl"
              >
                <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-[var(--border)]">
                  <b className="text-sm">Notifications</b>
                  <Button variant="secondary" size="sm" disabled={unreadCount === 0} onClick={markAllRead}>
                    Mark all read
                  </Button>
                </div>
                {workspace.notifications.length === 0 ? (
                  <div className="py-4 text-center text-xs text-[var(--mut)]">No notifications yet.</div>
                ) : (
                  <div className="flex flex-col gap-1">
                    {workspace.notifications.map((n) => (
                      <DropdownMenu.Item
                        key={n.id}
                        onSelect={() => go('notifications')}
                        className="flex items-start gap-2.5 p-2 rounded-xl text-left text-xs hover:bg-[var(--track)] focus:bg-[var(--track)] cursor-pointer outline-none"
                      >
                        <Bell className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[var(--mut)]" />
                        <div className="flex-1 min-w-0">
                          <div className="font-medium">{n.text}</div>
                          <div className="text-[var(--mut)] mt-0.5">{fmtDate(n.time)}</div>
                        </div>
                        {n.unread && <span className="w-2 h-2 rounded-full bg-[var(--coral)] mt-1 shrink-0" />}
                      </DropdownMenu.Item>
                    ))}
                  </div>
                )}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>

          {/* Account Menu */}
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                aria-label={`${initials} — Account`}
                className="w-10 h-10 rounded-full bg-[#E2EFBD] text-[#13171A] border border-[var(--border)] text-xs font-bold grid place-items-center hover:brightness-95 cursor-pointer"
              >
                {initials}
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                align="end"
                sideOffset={8}
                className="z-[120] w-64 rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-2 shadow-xl"
              >
                <div className="px-2.5 py-2 border-b border-[var(--border)] mb-1">
                  <div className="font-semibold text-sm truncate">{user?.name}</div>
                  <div className="text-xs text-[var(--mut)] capitalize">{user?.role?.replace('_', ' ')}</div>
                </div>
                <DropdownMenu.Item
                  onSelect={() => go('profile')}
                  className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-sm hover:bg-[var(--track)] focus:bg-[var(--track)] cursor-pointer outline-none"
                >
                  <User className="w-4 h-4" /> My profile & password
                </DropdownMenu.Item>
                {user?.role === 'admin' && (
                  <DropdownMenu.Item
                    onSelect={() => go('adm_users')}
                    className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-sm hover:bg-[var(--track)] focus:bg-[var(--track)] cursor-pointer outline-none"
                  >
                    <Shield className="w-4 h-4" /> Users & passwords
                  </DropdownMenu.Item>
                )}
                {(user?.role === 'admin' || user?.role === 'department_head') && (
                  <DropdownMenu.Item
                    onSelect={() => exportCsv('teams')}
                    className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-sm hover:bg-[var(--track)] focus:bg-[var(--track)] cursor-pointer outline-none"
                  >
                    <Download className="w-4 h-4" /> Export CSV
                  </DropdownMenu.Item>
                )}
                <DropdownMenu.Item
                  onSelect={() => setShortcutsOpen(true)}
                  className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-sm hover:bg-[var(--track)] focus:bg-[var(--track)] cursor-pointer outline-none"
                >
                  <Command className="w-4 h-4" /> Keyboard shortcuts
                </DropdownMenu.Item>
                <div className="my-1 border-t border-[var(--border)]" />
                {['light', 'dark', 'system'].map((t) => (
                  <DropdownMenu.Item
                    key={t}
                    onSelect={() => setTheme(t)}
                    className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-sm hover:bg-[var(--track)] focus:bg-[var(--track)] cursor-pointer outline-none"
                  >
                    <span className="flex items-center gap-2.5 capitalize">
                      {t === 'dark' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
                      {t === 'system' ? 'Match system' : t}
                    </span>
                    {theme === t && <span className="text-xs font-bold">✓</span>}
                  </DropdownMenu.Item>
                ))}
                <div className="my-1 border-t border-[var(--border)]" />
                <DropdownMenu.Item
                  onSelect={signOut}
                  className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-sm text-[var(--danger)] hover:bg-rose-500/10 focus:bg-rose-500/10 cursor-pointer outline-none font-medium"
                >
                  <LogOut className="w-4 h-4" /> Sign out
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>
      </header>

      {/* Main Content with smooth Framer Motion page transfer animation */}
      <AnimatePresence mode="wait">
        <motion.main
          key={route}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="flex-1 min-w-0"
        >
          {children}
        </motion.main>
      </AnimatePresence>

      {/* Footer */}
      <footer className="mt-8 pt-4 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--mut)]">
        <span>MentorMap · Mobile Development Coordination Portal</span>
        <Button variant="secondary" size="sm" onClick={() => say('Help: contact your mentor or portal admin')}>
          Need help?
        </Button>
      </footer>

      {/* Floating Frosted Mobile Rail (matching MentorMap-Frontend.zip mobile shell) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed left-1/2 -translate-x-1/2 bottom-[calc(10px+env(safe-area-inset-bottom,0px))] z-40 w-[calc(100%-24px)] max-w-md rounded-full glass-card shadow-[0_14px_36px_-10px_rgba(0,0,0,0.3)] px-2 py-1.5 grid grid-flow-col auto-cols-fr gap-1"
      >
        {mobileTabs.map((item) => {
          const Icon = item.icon;
          const active = item.isSheet
            ? nav.more.some((m) => m.id === route)
            : isNavActive(item.id);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => (item.isSheet ? setMobileMoreOpen(true) : go(item.id))}
              className={cn(
                'relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-full text-[10px] font-medium transition-colors cursor-pointer',
                active ? 'text-[var(--on)] font-semibold' : 'text-[var(--mut)]',
              )}
            >
              {active && (
                <motion.span
                  layoutId="mobileNavPill"
                  transition={{ type: 'spring', duration: 0.35, bounce: 0 }}
                  className="absolute inset-0 rounded-full bg-[var(--ink)] -z-10"
                />
              )}
              <Icon className="w-4 h-4" />
              <span className="truncate max-w-full px-1">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Mobile More Sheet (Admin / Mentor extra routes) */}
      <Modal open={mobileMoreOpen} onOpenChange={setMobileMoreOpen} title="More sections">
        <div className="grid grid-cols-1 gap-2">
          {[...nav.primary.slice(4), ...nav.more].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setMobileMoreOpen(false);
                  go(item.id);
                }}
                className={cn(
                  'flex items-center gap-3 p-3 rounded-xl border text-left text-sm font-medium cursor-pointer',
                  route === item.id
                    ? 'bg-[var(--lime)] text-[var(--ink-on-lime)] border-transparent font-semibold'
                    : 'bg-[var(--surface-muted)] border-[var(--border)]',
                )}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </Modal>

      {/* Search Modal */}
      <Modal open={searchOpen} onOpenChange={setSearchOpen} title="Search MentorMap" description="Find teams, students, and tickets.">
        <div className="flex items-center gap-2 px-3.5 min-h-[46px] rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] mb-3">
          <Search className="w-4 h-4 text-[var(--mut)]" />
          <input
            autoFocus
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Type team, student name, ID, or ticket…"
            className="w-full bg-transparent outline-none text-base md:text-sm"
          />
        </div>
        {!searchQuery.trim() ? (
          <div className="text-center text-xs text-[var(--mut)] py-4">Start typing to search…</div>
        ) : searchResults.length === 0 ? (
          <div className="text-center text-xs text-[var(--mut)] py-4">No results found.</div>
        ) : (
          <div className="flex flex-col gap-1.5">
            {searchResults.map((res, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  setSearchOpen(false);
                  go(res.route);
                }}
                className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[var(--surface-muted)] hover:bg-[var(--track)] text-left text-sm cursor-pointer"
              >
                <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-[var(--surface)] border border-[var(--border)]">
                  {res.kind}
                </span>
                <span className="truncate">{res.label}</span>
              </button>
            ))}
          </div>
        )}
      </Modal>

      {/* Activity Drawer */}
      <Drawer open={activityOpen} onOpenChange={setActivityOpen} title="Activity" description="Recent portal actions, newest first.">
        {workspace.auditLogs.length === 0 ? (
          <EmptyState icon={Inbox} title="No recent activity" description="Portal actions will appear here as teams and mentors work." />
        ) : (
          <div className="flex flex-col divide-y divide-[var(--border)]">
            {workspace.auditLogs.map((l, idx) => (
              <div key={idx} className="flex items-start gap-3 py-3">
                <Avatar label={ini(l.actor)} />
                <div className="min-w-0 text-sm">
                  <div>
                    <b>{l.actor}</b> {l.action} · {l.entity}
                  </div>
                  <div className="text-xs text-[var(--mut)] mt-0.5">
                    {l.summary} · {fmtDate(l.at)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Drawer>

      {/* Keyboard Shortcuts Modal */}
      <Modal open={shortcutsOpen} onOpenChange={setShortcutsOpen} title="Keyboard shortcuts" description="Move faster without the mouse.">
        <div className="flex flex-col gap-2.5 text-sm">
          <div className="flex items-center justify-between">
            <span>Quick search</span>
            <kbd className="px-2 py-1 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)] text-xs font-semibold">⌘ / Ctrl + K</kbd>
          </div>
          <div className="flex items-center justify-between">
            <span>Close dialogs</span>
            <kbd className="px-2 py-1 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)] text-xs font-semibold">Esc</kbd>
          </div>
        </div>
      </Modal>
    </div>
  );
}
