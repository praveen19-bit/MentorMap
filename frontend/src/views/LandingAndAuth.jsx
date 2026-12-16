import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, Moon, Sun, Target } from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { api } from '../lib/api.js';
import { Button, Card, Input, PasswordInput } from '../components/ui.jsx';
import { ErrorShake, LandingAppShowcase, OdometerNumber } from '../components/MotionPrimitives.jsx';

let cachedStats = null;
let cachedHelp = null;

export function LandingAndAuth() {
  const { authMode, setAuthMode, user, resolvedTheme, setTheme, signIn, say } = useApp();
  const [stats, setStats] = useState(cachedStats);
  const [help, setHelp] = useState(cachedHelp);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [loginShake, setLoginShake] = useState(0);

  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotMsg, setForgotMsg] = useState('');
  const [forgotErr, setForgotErr] = useState('');
  const [forgotShake, setForgotShake] = useState(0);

  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  const [firstErr, setFirstErr] = useState('');
  const [firstShake, setFirstShake] = useState(0);
  const [firstSaved, setFirstSaved] = useState(false);

  useEffect(() => {
    let active = true;
    const ac = new AbortController();
    if (!cachedStats) {
      api('/public/stats', { signal: ac.signal })
        .then((d) => {
          if (active && typeof d.total_students === 'number') {
            cachedStats = d;
            setStats(d);
          }
        })
        .catch(() => {});
    }
    if (!cachedHelp) {
      api('/auth/signin-help', { signal: ac.signal })
        .then((d) => {
          if (active) {
            cachedHelp = d;
            setHelp(d);
          }
        })
        .catch(() => {});
    }
    return () => {
      active = false;
      ac.abort();
    };
  }, []);

  if (authMode === 'landing') {
    return (
      <div className="min-h-[100dvh] flex flex-col w-full px-4 sm:px-8 lg:px-14 py-5 page-enter">
        <header className="flex items-center justify-between px-4 py-2.5 rounded-full bg-[var(--surface)] border border-[var(--border)] shadow-sm">
          <div className="flex items-center gap-2 font-display font-bold text-lg">
            <span className="w-9 h-9 rounded-xl bg-[var(--lime)] text-[#13171A] grid place-items-center">
              <Target className="w-4 h-4" />
            </span>
            <span>MentorMap</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Toggle theme"
              onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
              className="w-10 h-10 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] grid place-items-center cursor-pointer"
            >
              {resolvedTheme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <Button size="sm" onClick={() => setAuthMode('login')}>
              Sign in
            </Button>
          </div>
        </header>

        <main className="flex-1 py-10 md:py-16 flex flex-col gap-10">
          <section className="grid grid-cols-1 lg:grid-cols-[1.2fr_1fr] gap-8 items-center">
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
            >
              <h1 className="text-3xl sm:text-5xl font-semibold leading-[1.06] tracking-tight">
                From first wireframe to a working app, in one portal.
              </h1>
              <p className="text-base text-[var(--mut)] mt-4 mb-6 max-w-[52ch]">
                MentorMap keeps student teams, mentors, and department heads aligned on tasks, support tickets, submissions, and milestone reviews.
              </p>
              <div className="min-h-[20px] mb-6">
                {stats ? (
                  <p className="text-xs font-medium text-[var(--ink)]/80 tabular-nums">
                    <OdometerNumber value={stats.total_students} /> students ·{' '}
                    <OdometerNumber value={stats.total_teams} /> teams ·{' '}
                    <OdometerNumber value={stats.total_mentors} /> mentors ·{' '}
                    <OdometerNumber value={stats.total_departments} /> departments
                  </p>
                ) : (
                  <span className="inline-block h-3.5 w-64 rounded-full bg-[var(--track)] opacity-60" aria-hidden="true" />
                )}
              </div>
              <Button size="lg" onClick={() => setAuthMode('login')}>
                Sign in to portal
              </Button>
            </motion.div>

            <LandingAppShowcase />
          </section>

          <section aria-label="Portal roles" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {[
              ['Students', 'Track tasks, raise tickets, and submit your APK.'],
              ['Mentors', 'Review progress and unblock your assigned teams.'],
              ['Department heads', 'Monitor every team and escalation in your department.'],
              ['Admins', 'Manage rosters, teams, content, and portal reports.'],
            ].map(([title, desc], idx) => (
              <motion.div
                key={title}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.28, delay: 0.06 * idx, ease: [0.22, 1, 0.36, 1] }}
              >
                <Card className="h-full">
                  <h3 className="text-base font-semibold">{title}</h3>
                  <p className="text-sm text-[var(--mut)] mt-1">{desc}</p>
                </Card>
              </motion.div>
            ))}
          </section>
        </main>

        <footer className="pt-4 border-t border-[var(--border)] text-xs text-[var(--mut)] flex justify-between">
          <span>MentorMap · Mobile Development Coordination Portal</span>
        </footer>
      </div>
    );
  }

  if (authMode === 'forgot') {
    return (
      <main className="min-h-[100dvh] grid place-items-center p-4 page-enter">
        <Card className="w-full max-w-md p-6">
          <div className="flex items-center gap-2 font-display font-bold text-lg mb-4">
            <span className="w-9 h-9 rounded-xl bg-[var(--lime)] text-[#13171A] grid place-items-center">
              <Target className="w-4 h-4" />
            </span>
            <span>MentorMap</span>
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
            <ErrorShake shakeKey={forgotShake}>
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
                    setForgotErr(err.message || 'Could not process request');
                    setForgotShake((s) => s + 1);
                  }
                }}
              >
                <p className="text-xs text-[var(--mut)]">
                  Enter your registered name, email, or Student ID / roll number. Your request will be logged for administrators.
                </p>
                <Input
                  label="Name, Email, or Student ID"
                  value={forgotEmail}
                  onChange={(e) => {
                    setForgotEmail(e.target.value);
                    if (forgotErr) setForgotErr('');
                  }}
                  error={forgotErr}
                  required
                  placeholder="Name, you@college.edu, or 1RV23CS014"
                />
                <Button type="submit">Request password reset</Button>
                <Button type="button" variant="secondary" onClick={() => setAuthMode('login')}>
                  Back to sign in
                </Button>
              </form>
            </ErrorShake>
          )}
        </Card>
      </main>
    );
  }

  if (authMode === 'first_signin') {
    return (
      <main className="min-h-[100dvh] grid place-items-center p-4 page-enter">
        <Card className="w-full max-w-md p-6">
          <div className="inline-flex px-2.5 py-0.5 rounded-full bg-[var(--coral)] text-[#13171A] text-xs font-semibold mb-3">
            First sign-in
          </div>
          <h1 className="text-2xl font-semibold">Set new password</h1>
          <p className="text-sm text-[var(--mut)] mt-1 mb-4">
            Welcome, {user?.name}. Replace your temporary password to continue.
          </p>
          <ErrorShake shakeKey={firstShake}>
            <form
              className="flex flex-col gap-3.5"
              onSubmit={async (e) => {
                e.preventDefault();
                setFirstErr('');
                if (p1.length < 8) {
                  setFirstErr('Min 8 characters required');
                  setFirstShake((s) => s + 1);
                  return say('Min 8 characters required', 'error');
                }
                if (p1 !== p2) {
                  setFirstErr('Passwords do not match');
                  setFirstShake((s) => s + 1);
                  return say('Passwords do not match', 'error');
                }
                try {
                  await api('/auth/change-password', {
                    method: 'POST',
                    body: JSON.stringify({ new_password: p1 }),
                  });
                  setFirstSaved(true);
                  await signIn(user?.email || user?.id || user?.name, p1);
                } catch (err) {
                  setFirstErr(err.message || 'Could not update password');
                  setFirstShake((s) => s + 1);
                  say(err.message || 'Could not update password', 'error');
                }
              }}
            >
              <PasswordInput label="New password" value={p1} onChange={(e) => { setP1(e.target.value); setFirstErr(''); }} required minLength={8} />
              <PasswordInput label="Confirm password" value={p2} onChange={(e) => { setP2(e.target.value); setFirstErr(''); }} error={firstErr} required minLength={8} />
              <Button type="submit" success={firstSaved} successLabel="Password saved!">Save & continue</Button>
            </form>
          </ErrorShake>
        </Card>
      </main>
    );
  }

  return (
    <main className="min-h-[100dvh] grid place-items-center p-4 page-enter">
      <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-[1fr_440px] gap-8 items-center">
        <div className="hidden lg:block">
          <div className="flex items-center gap-2 font-display font-bold text-xl mb-6">
            <span className="w-10 h-10 rounded-xl bg-[var(--lime)] text-[#13171A] grid place-items-center">
              <Target className="w-5 h-5" />
            </span>
            <span>MentorMap</span>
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
              className="lg:hidden flex items-center gap-2 font-display font-bold text-lg min-h-[44px] cursor-pointer"
            >
              <span className="w-9 h-9 rounded-xl bg-[var(--lime)] text-[#13171A] grid place-items-center">
                <Target className="w-4 h-4" />
              </span>
              <span>MentorMap</span>
            </button>
            <button
              type="button"
              onClick={() => setAuthMode('landing')}
              className="hidden lg:inline-flex items-center gap-1.5 text-xs font-medium text-[var(--mut)] hover:text-[var(--ink)] min-h-[44px] cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to home
            </button>
            <button
              type="button"
              aria-label="Toggle theme"
              onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
              className="w-10 h-10 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] grid place-items-center cursor-pointer"
            >
              {resolvedTheme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>

          <h1 className="text-xl font-semibold">Sign in to MentorMap</h1>
          <div className="min-h-[18px] mt-1">
            {stats && (
              <p className="text-xs text-[var(--ink)]/75 tabular-nums">
                {Number(stats.total_students).toLocaleString()} students · {Number(stats.total_teams).toLocaleString()} teams ·{' '}
                {Number(stats.total_mentors).toLocaleString()} mentors · {Number(stats.total_departments).toLocaleString()} departments
              </p>
            )}
          </div>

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

          <ErrorShake shakeKey={loginShake}>
            <form
              className="flex flex-col gap-3.5 mt-4"
              onSubmit={async (e) => {
                e.preventDefault();
                setSubmitting(true);
                setLoginError('');
                try {
                  await signIn(email, password);
                } catch (err) {
                  const msg = err.message || 'Invalid credentials';
                  setLoginError(msg);
                  setLoginShake((s) => s + 1);
                  say(msg, 'error');
                } finally {
                  setSubmitting(false);
                }
              }}
            >
              <Input
                label="Name, Email, or Student ID"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (loginError) setLoginError('');
                }}
                placeholder="Name, email, or 1RV23CS014"
                required
              />
              <PasswordInput
                label="Password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (loginError) setLoginError('');
                }}
                error={loginError}
                placeholder="Your password"
                required
              />
              <div className="flex justify-between items-center">
                <button
                  type="button"
                  onClick={() => setAuthMode('forgot')}
                  className="text-xs text-[var(--mut)] hover:text-[var(--ink)] underline min-h-[44px] inline-flex items-center px-1 -ml-1 cursor-pointer"
                >
                  Forgot password?
                </button>
              </div>
              <Button type="submit" loading={submitting} className="w-full">
                {submitting ? 'Signing in…' : 'Sign in'}
              </Button>
            </form>
          </ErrorShake>
        </Card>
      </div>
    </main>
  );
}
