import React, { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { api } from '../lib/api.js';
import { Button, Card, Input, PasswordInput } from '../components/ui.jsx';

export function LandingAndAuth() {
  const { authMode, setAuthMode, user, theme, setTheme, signIn, say } = useApp();
  const [stats, setStats] = useState(null);
  const [help, setHelp] = useState(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotMsg, setForgotMsg] = useState('');
  const [forgotErr, setForgotErr] = useState('');

  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');

  useEffect(() => {
    api('/public/stats')
      .then((d) => typeof d.total_students === 'number' && setStats(d))
      .catch(() => {});
    api('/auth/signin-help')
      .then((d) => setHelp(d))
      .catch(() => {});
  }, []);

  if (authMode === 'landing') {
    return (
      <div className="min-h-[100dvh] flex flex-col max-w-[1120px] mx-auto px-4 sm:px-8 py-5 page-enter">
        <header className="flex items-center justify-between px-4 py-2.5 rounded-full bg-[var(--surface)] border border-[var(--border)] shadow-sm">
          <div className="flex items-center gap-2 font-display font-bold text-lg">
            <span className="w-9 h-9 rounded-xl bg-[var(--lime)] text-[#13171A] grid place-items-center">
              <Sun className="w-4 h-4" />
            </span>
            <span>mdcp</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Toggle theme"
              onClick={() => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark')}
              className="w-10 h-10 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] grid place-items-center cursor-pointer"
            >
              {document.documentElement.dataset.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <Button size="sm" onClick={() => setAuthMode('login')}>
              Sign in
            </Button>
          </div>
        </header>

        <main className="flex-1 py-10 md:py-16 flex flex-col gap-10">
          <section className="grid grid-cols-1 lg:grid-cols-[1.2fr_1fr] gap-8 items-center">
            <div>
              <h1 className="text-3xl sm:text-5xl font-semibold leading-[1.06] tracking-tight">
                From first wireframe to a working app, in one portal.
              </h1>
              <p className="text-base text-[var(--mut)] mt-4 mb-6 max-w-[52ch]">
                MDCP keeps student teams, mentors, and department heads aligned on tasks, support tickets, submissions, and milestone reviews.
              </p>
              {stats && (
                <p className="text-xs text-[var(--mut)] mb-6 tabular-nums">
                  {Number(stats.total_students).toLocaleString()} students · {Number(stats.total_teams).toLocaleString()} teams ·{' '}
                  {Number(stats.total_mentors).toLocaleString()} mentors · {Number(stats.total_departments).toLocaleString()} departments
                </p>
              )}
              <Button size="lg" onClick={() => setAuthMode('login')}>
                Sign in to portal
              </Button>
            </div>

            <Card className="p-6">
              <h2 className="text-lg font-semibold mb-4">Four-stage milestone workflow</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  ['1. Problem & Wireframes', '15% weight'],
                  ['2. Core UI & Navigation', '25% weight'],
                  ['3. Backend & APIs', '30% weight'],
                  ['4. Testing, APK & Demo', '30% weight'],
                ].map(([title, sub]) => (
                  <div key={title} className="p-3.5 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)]">
                    <div className="font-semibold text-sm">{title}</div>
                    <div className="text-xs text-[var(--mut)] mt-0.5">{sub}</div>
                  </div>
                ))}
              </div>
            </Card>
          </section>

          <section aria-label="Portal roles" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {[
              ['Students', 'Track tasks, raise tickets, and submit your APK.'],
              ['Mentors', 'Review progress and unblock your assigned teams.'],
              ['Department heads', 'Monitor every team and escalation in your department.'],
              ['Admins', 'Manage rosters, teams, content, and portal reports.'],
            ].map(([title, desc]) => (
              <Card key={title}>
                <h3 className="text-base font-semibold">{title}</h3>
                <p className="text-sm text-[var(--mut)] mt-1">{desc}</p>
              </Card>
            ))}
          </section>
        </main>

        <footer className="pt-4 border-t border-[var(--border)] text-xs text-[var(--mut)] flex justify-between">
          <span>MDCP · Mobile Development Coordination Portal</span>
        </footer>
      </div>
    );
  }

  if (authMode === 'forgot') {
    return (
      <div className="min-h-[100dvh] grid place-items-center p-4 page-enter">
        <Card className="w-full max-w-md p-6">
          <div className="flex items-center gap-2 font-display font-bold text-lg mb-4">
            <span className="w-9 h-9 rounded-xl bg-[var(--lime)] text-[#13171A] grid place-items-center">
              <Sun className="w-4 h-4" />
            </span>
            <span>mdcp</span>
          </div>
          <h1 className="text-2xl font-semibold mb-2">Forgot password</h1>
          {forgotMsg ? (
            <div className="flex flex-col gap-3">
              <div className="p-3.5 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-sm">
                <b>Request recorded</b>
                <p className="text-[var(--mut)] mt-1">{forgotMsg}</p>
              </div>
              <Button variant="secondary" onClick={() => { setForgotMsg(''); setAuthMode('login'); }}>
                Back to sign in
              </Button>
            </div>
          ) : (
            <form
              className="flex flex-col gap-3.5"
              onSubmit={async (e) => {
                e.preventDefault();
                setForgotErr('');
                try {
                  const res = await api('/auth/forgot-password', {
                    method: 'POST',
                    body: JSON.stringify({ email: forgotEmail }),
                  });
                  setForgotMsg(res.message || 'Request recorded.');
                } catch (err) {
                  setForgotErr(err.message);
                }
              }}
            >
              <p className="text-xs text-[var(--mut)]">
                Enter your registered email or Student ID / roll number. Your request will be logged for administrators.
              </p>
              {forgotErr && <div className="text-xs font-semibold text-[var(--danger)]">{forgotErr}</div>}
              <Input
                label="Email or Student ID"
                value={forgotEmail}
                onChange={(e) => setForgotEmail(e.target.value)}
                required
                placeholder="you@college.edu or 2426K0207"
              />
              <Button type="submit">Request password reset</Button>
              <Button type="button" variant="secondary" onClick={() => setAuthMode('login')}>
                Back to sign in
              </Button>
            </form>
          )}
        </Card>
      </div>
    );
  }

  if (authMode === 'first_signin') {
    return (
      <div className="min-h-[100dvh] grid place-items-center p-4 page-enter">
        <Card className="w-full max-w-md p-6">
          <div className="inline-flex px-2.5 py-0.5 rounded-full bg-[var(--coral)] text-[#13171A] text-xs font-semibold mb-3">
            First sign-in
          </div>
          <h1 className="text-2xl font-semibold">Set new password</h1>
          <p className="text-sm text-[var(--mut)] mt-1 mb-4">
            Welcome, {user?.name}. Replace your temporary password to continue.
          </p>
          <form
            className="flex flex-col gap-3.5"
            onSubmit={async (e) => {
              e.preventDefault();
              if (p1.length < 8) return say('Min 8 characters required', 'error');
              if (p1 !== p2) return say('Passwords do not match', 'error');
              try {
                await api('/auth/change-password', {
                  method: 'POST',
                  body: JSON.stringify({ new_password: p1 }),
                });
                await signIn(user?.email, p1);
              } catch (err) {
                say(err.message || 'Could not update password', 'error');
              }
            }}
          >
            <PasswordInput label="New password" value={p1} onChange={(e) => setP1(e.target.value)} required minLength={8} />
            <PasswordInput label="Confirm password" value={p2} onChange={(e) => setP2(e.target.value)} required minLength={8} />
            <Button type="submit">Save & continue</Button>
          </form>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] grid place-items-center p-4 page-enter">
      <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-[1fr_440px] gap-8 items-center">
        <div className="hidden lg:block">
          <div className="flex items-center gap-2 font-display font-bold text-xl mb-6">
            <span className="w-10 h-10 rounded-xl bg-[var(--lime)] text-[#13171A] grid place-items-center">
              <Sun className="w-5 h-5" />
            </span>
            <span>mdcp</span>
          </div>
          <h2 className="text-4xl font-semibold leading-tight">Ship your college mobile app, milestone by milestone.</h2>
          <p className="text-base text-[var(--mut)] mt-3 max-w-[38ch]">
            Tasks, support tickets, and deliverable submissions for students, mentors, and department heads.
          </p>
        </div>

        <Card className="p-6 w-full">
          <div className="flex items-center justify-between mb-4">
            <button
              type="button"
              onClick={() => setAuthMode('landing')}
              className="flex items-center gap-2 font-display font-bold text-lg cursor-pointer"
            >
              <span className="w-9 h-9 rounded-xl bg-[var(--lime)] text-[#13171A] grid place-items-center">
                <Sun className="w-4 h-4" />
              </span>
              <span>mdcp</span>
            </button>
            <button
              type="button"
              aria-label="Toggle theme"
              onClick={() => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark')}
              className="w-10 h-10 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] grid place-items-center cursor-pointer"
            >
              {document.documentElement.dataset.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>

          <h1 className="text-xl font-semibold">Mobile Development Coordination Portal</h1>
          {stats && (
            <p className="text-xs text-[var(--mut)] mt-1 tabular-nums">
              {Number(stats.total_students).toLocaleString()} students · {Number(stats.total_teams).toLocaleString()} teams ·{' '}
              {Number(stats.total_mentors).toLocaleString()} mentors · {Number(stats.total_departments).toLocaleString()} departments
            </p>
          )}

          {help && (
            <details className="mt-3 text-xs text-[var(--mut)] bg-[var(--surface-muted)] rounded-xl p-2.5 border border-[var(--border)]">
              <summary className="font-medium cursor-pointer text-[var(--ink)]">How do I sign in?</summary>
              <div className="mt-2 space-y-1">
                <p>Students — {help.student}</p>
                <p>Mentors — {help.mentor}</p>
                <p>Department heads — {help.department_head}</p>
                <p>Admins — {help.admin}</p>
              </div>
            </details>
          )}

          <form
            className="flex flex-col gap-3.5 mt-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setSubmitting(true);
              try {
                await signIn(email, password);
              } catch (err) {
                say(err.message || 'Invalid credentials', 'error');
              } finally {
                setSubmitting(false);
              }
            }}
          >
            <Input
              label="Email or Student ID"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="2426K0207 or you@college.edu"
              required
            />
            <PasswordInput
              label="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Your password"
              required
            />
            <div className="flex justify-between items-center">
              <button
                type="button"
                onClick={() => setAuthMode('forgot')}
                className="text-xs text-[var(--mut)] hover:text-[var(--ink)] underline cursor-pointer"
              >
                Forgot password?
              </button>
            </div>
            <Button type="submit" loading={submitting} className="w-full">
              {submitting ? 'Signing in…' : 'Sign in'}
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
