import React from 'react';
import { MotionConfig } from 'motion/react';
import { AppProvider, useApp } from './context/AppContext.jsx';

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div className="min-h-[100dvh] grid place-items-center p-4">
          <div className="glass-card rounded-3xl p-6 max-w-md w-full text-center space-y-3">
            <h1 className="text-xl font-semibold">Something went wrong</h1>
            <p className="text-xs text-[var(--mut)]">{this.state.error.message || 'Unexpected render error'}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-full bg-[var(--lime)] text-[#13171A] text-sm font-semibold cursor-pointer"
            >
              Reload page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
import { AppShell } from './components/AppShell.jsx';
import { Toast } from './components/ui.jsx';
import { LandingAndAuth } from './views/LandingAndAuth.jsx';
import {
  NotificationsView,
  ResourcesView,
  StudentBrief,
  StudentHome,
  StudentMore,
  StudentProfile,
  StudentSubmissions,
  StudentTasks,
  StudentTeam,
  StudentTickets,
} from './views/StudentViews.jsx';
import {
  DeptHeadMonitoring,
  DeptHeadOverview,
  DeptHeadSubmissions,
  MentorDashboard,
  MentorSubmissions,
  MentorTeams,
  MentorTickets,
} from './views/MentorAndHodViews.jsx';
import {
  AdminContent,
  AdminMentorsDepts,
  AdminMonitoring,
  AdminOverview,
  AdminProblems,
  AdminSettings,
  AdminStudents,
  AdminSubmissions,
  AdminTeams,
  AdminTickets,
  AdminUsers,
  ReportsAndAudit,
  UploadsView,
} from './views/AdminViews.jsx';

function RouteView() {
  const { route, user, workspace } = useApp();
  if (route === 'home') return <StudentHome />;
  if (route === 'team') return <StudentTeam />;
  if (route === 'brief') return <StudentBrief />;
  if (route === 'profile') return <StudentProfile />;
  if (route === 'tasks') return <StudentTasks />;
  if (route === 'tickets') return <StudentTickets />;
  if (route === 'resources') return <ResourcesView canManage={user?.role === 'mentor' || user?.role === 'department_head'} />;
  if (route === 'submissions') return <StudentSubmissions />;
  if (route === 'notifications') return <NotificationsView />;
  if (route === 'more') return <StudentMore />;
  if (route === 'dashboard') return <MentorDashboard />;
  if (route === 'mentor_teams') return <MentorTeams />;
  if (route === 'mentor_tickets') return <MentorTickets />;
  if (route === 'mentor_submissions') return <MentorSubmissions />;
  if (route === 'overview') return <AdminOverview />;
  if (route === 'uploads') return <UploadsView />;
  if (route === 'adm_students') return <AdminStudents />;
  if (route === 'adm_users') return <AdminUsers />;
  if (route === 'adm_mentors') return <AdminMentorsDepts />;
  if (route === 'adm_teams') return <AdminTeams />;
  if (route === 'adm_problems') return <AdminProblems />;
  if (route === 'adm_monitoring') return <AdminMonitoring />;
  if (route === 'adm_tickets') return <AdminTickets />;
  if (route === 'adm_content') return <AdminContent />;
  if (route === 'adm_submissions') return <AdminSubmissions />;
  if (route === 'adm_reports') return <ReportsAndAudit />;
  if (route === 'adm_settings') return <AdminSettings />;
  if (route === 'dept_overview' || route === 'dept_teams') return <DeptHeadOverview />;
  if (route === 'dept_submissions') return <DeptHeadSubmissions />;
  if (route === 'dept_monitoring') return <DeptHeadMonitoring />;
  if (route === 'dept_reports') return <ReportsAndAudit dept={user?.dept || workspace.departments[0]?.id || 'IT'} />;
  return <StudentHome />;
}

function RootContent() {
  const { authMode, user, restoringSession, toast, dismissToast } = useApp();
  const isApp = authMode === 'app' && !!user;
  return (
    <>
      <div className="bgfx" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </div>
      {restoringSession ? (
        <div className="min-h-[100dvh] grid place-items-center p-4">
          <div className="glass-card rounded-full px-5 py-3 flex items-center gap-3 text-sm font-medium shadow-md">
            <span className="w-4 h-4 rounded-full border-2 border-[var(--ink)] border-t-transparent animate-spin" />
            <span>Restoring session…</span>
          </div>
        </div>
      ) : isApp ? (
        <AppShell>
          <RouteView />
        </AppShell>
      ) : (
        <LandingAndAuth />
      )}
      <Toast toast={toast} onDismiss={dismissToast} />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <AppProvider>
          <RootContent />
        </AppProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
}
