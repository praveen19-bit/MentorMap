import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Bell,
  Bookmark,
  Calendar,
  CheckSquare,
  Download,
  ExternalLink,
  Folder,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Sun,
  Upload,
  User,
  Users,
  Zap,
} from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { api, downloadFile } from '../lib/api.js';
import { atRiskReasons, cn, fmtDate, fmtHist, ini, isAtRisk } from '../lib/utils.js';
import {
  Avatar,
  Button,
  Card,
  Dropzone,
  EmptyState,
  FilterMenu,
  Input,
  Modal,
  PageHeader,
  PasswordInput,
  ProgressRing,
  SelectField,
  StatCard,
  StatusPill,
  Textarea,
} from '../components/ui.jsx';
import {
  AlertsStackPreview,
  CopyLinkPill,
  DownloadProgressButton,
  ErrorShake,
  LikeButton,
  MessageComposer,
  PinTrayButton,
  SegmentedTabs,
  ToggleSwitch,
  TrashDeleteButton,
} from '../components/MotionPrimitives.jsx';
import { TicketKanbanBoard } from '../components/RedesignedWidgets.jsx';

export function StudentHome() {
  const { user, workspace, myTeam, myMentor, go } = useApp();
  const tm = myTeam;

  if (!tm) {
    return (
      <>
        <PageHeader title={`Welcome, ${user?.name?.split(' ')[0] || 'Student'}`} />
        <Card>
          <EmptyState
            icon={Users}
            title="You are not assigned to a team yet"
            description="Ask your mentor or an admin to assign you to a team. Your tasks, tickets, and submissions will appear here once assigned."
          />
        </Card>
      </>
    );
  }

  const mn = myMentor(tm);
  const tks = workspace.tasks.filter((t) => t.teamId === tm.id);
  const due = tks.filter((t) => t.status !== 'Completed').length;
  const overdue = tks.filter((t) => t.status === 'Overdue').length;
  const openTck = workspace.tickets.filter(
    (t) => t.teamId === tm.id && ['Open', 'In progress', 'Escalated'].includes(t.status),
  ).length;
  const ix = workspace.milestones.findIndex((m) => m.name === tm.milestone);
  const reasons = atRiskReasons(tm);

  return (
    <>
      <PageHeader
        title={`Welcome, ${user?.name?.split(' ')[0] || ''}`}
        stats={
          <>
            <StatCard icon={Users} value={tm.id} label={tm.name} />
            <StatCard
              icon={CheckSquare}
              value={due}
              label="Tasks due"
              badge={overdue > 0 ? <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--coral)] text-[#13171A]">{overdue} overdue</span> : null}
            />
            <StatCard icon={Zap} value={openTck} label="Open tickets" />
          </>
        }
      />

      <div className="space-y-4">
        <Card>
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="font-semibold text-base">Your milestones</h2>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[var(--lime)] text-[#13171A] tabular-nums">
              {tm.progress}% overall
            </span>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {workspace.milestones.map((m, i) => (
              <div
                key={m.id}
                className={cn(
                  'p-3 rounded-xl border text-xs',
                  i === ix
                    ? 'bg-[var(--qb)] border-[var(--lime-deep)]'
                    : i < ix
                    ? 'bg-[var(--surface-muted)] border-[var(--border)]'
                    : 'bg-[var(--surface-muted)]/60 border-[var(--border)] opacity-80',
                )}
              >
                <div className="font-semibold truncate">{m.name}</div>
                <div className="text-[var(--mut)] mt-1">
                  {m.weight}%{i === ix ? ' · current' : i < ix ? ' · done' : ''}
                </div>
              </div>
            ))}
          </div>
        </Card>

        <div className="grid grid-cols-1 lg:grid-cols-[1.4fr_1fr] gap-4 items-start">
          <div className="space-y-4">
            <Card className="qcard-surface">
              <div className="flex items-center justify-between gap-2 mb-4 flex-wrap">
                <h2 className="font-semibold text-base">Milestone progress</h2>
                <div className="flex items-center gap-1.5">
                  <StatusPill status={tm.status} />
                  {isAtRisk(tm) && <StatusPill status="At risk" />}
                </div>
              </div>
              <div className="flex flex-col sm:flex-row items-center gap-5 text-center sm:text-left">
                <ProgressRing percent={tm.progress} />
                <div className="flex-1 min-w-0">
                  <div className="text-xs text-[var(--mut)]">Current milestone</div>
                  <div className="text-lg font-semibold mt-0.5">{tm.milestone}</div>
                  <div className="text-xs text-[var(--mut)] mt-1">
                    Mentor: <b className="text-[var(--ink)]">{mn ? mn.name : 'No mentor assigned'}</b>
                  </div>
                  {reasons.length > 0 && (
                    <div className="text-xs text-[var(--mut)] mt-1">{reasons.join(' · ')}</div>
                  )}
                  <div className="flex flex-wrap justify-center sm:justify-start gap-2 mt-3">
                    <Button size="sm" onClick={() => go('team')}>My team</Button>
                    <Button size="sm" variant="secondary" onClick={() => go('brief')}>Project brief</Button>
                  </div>
                </div>
              </div>
            </Card>

            <Card>
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="font-semibold text-base">Announcements</h2>
                <Button size="sm" variant="secondary" onClick={() => go('notifications')}>
                  View all
                </Button>
              </div>
              {workspace.announcements.length === 0 ? (
                <EmptyState icon={Bell} title="No announcements yet" description="Portal announcements from mentors and admins will appear here." />
              ) : (
                <div className="divide-y divide-[var(--border)]">
                  {workspace.announcements.map((a, idx) => (
                    <div key={a.id} className="flex items-start justify-between gap-3 py-2.5">
                      <div className="flex items-start gap-3 min-w-0">
                        <Avatar label="AN" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <b className="text-sm">{a.title}</b>
                            <span className="px-2 py-0.5 rounded-full text-[11px] bg-[var(--surface-muted)] border border-[var(--border)]">
                              {a.audience}
                            </span>
                          </div>
                          <p className="text-xs text-[var(--mut)] mt-0.5">{a.body}</p>
                        </div>
                      </div>
                      <LikeButton storageKey={`ann-${a.id}`} initialCount={12 + (idx % 5)} />
                    </div>
                  ))}
                </div>
              )}
              {workspace.notifications.length > 0 && (
                <div className="pt-3 mt-3 border-t border-[var(--border)] space-y-2">
                  <div className="text-xs font-semibold text-[var(--mut)]">Recent alerts</div>
                  <AlertsStackPreview notifications={workspace.notifications} onViewAll={() => go('notifications')} />
                </div>
              )}
            </Card>
          </div>

          <Card>
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="font-semibold text-base">Upcoming tasks</h2>
              <Button size="sm" onClick={() => go('tasks')}>View all</Button>
            </div>
            {tks.length === 0 ? (
              <EmptyState icon={CheckSquare} title="No tasks yet" description="Tasks assigned by your mentor will appear here." />
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
                {tks.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => go('tasks', { type: 'task', id: t.id })}
                    className="text-left p-4 rounded-2xl bg-[var(--dk)] text-[#F2F4F0] hover:opacity-95 transition cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span>Due {t.due}</span>
                      <StatusPill status={t.status} />
                    </div>
                    <div className="text-base font-semibold mt-2">{t.title}</div>
                    <div className="flex items-center justify-between mt-3 text-xs">
                      <b className="text-lg tabular-nums">{t.progress}%</b>
                      <Avatar label={ini(user?.name)} />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

export function StudentTeam() {
  const { workspace, myTeam, myMentor } = useApp();
  const tm = myTeam;
  if (!tm) {
    return (
      <>
        <PageHeader title="My Team" />
        <Card><EmptyState icon={Users} title="No team assigned yet" description="Ask your mentor or an admin to assign you to a team." /></Card>
      </>
    );
  }
  const mn = myMentor(tm);
  const members = workspace.students.filter((s) => s.teamId === tm.id);

  return (
    <>
      <PageHeader
        title={`${tm.id} · ${tm.name}`}
        stats={
          <>
            <StatCard icon={Users} value={`${members.length}/4`} label="Team members" />
            <StatCard icon={User} value={mn ? mn.name : 'Unassigned'} label="Assigned mentor" />
          </>
        }
      />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
        <Card className="space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="font-semibold text-base">Team links</h2>
            <div className="flex items-center gap-1.5">
              <StatusPill status={tm.status} />
              {isAtRisk(tm) && <StatusPill status="At risk" />}
            </div>
          </div>
          <p className="text-xs text-[var(--mut)]">
            Mentor: <b className="text-[var(--ink)]">{mn ? mn.name : 'No mentor assigned'}</b> {mn ? `(${mn.email})` : ''}
          </p>
          <div className="flex flex-wrap gap-2">
            <CopyLinkPill value={tm.id} label={`Team ID: ${tm.id}`} />
            {tm.github && <CopyLinkPill value={tm.github} label={tm.github} />}
            {tm.whatsapp && <CopyLinkPill value={tm.whatsapp} label="WhatsApp Invite Link" />}
          </div>
          {tm.whatsapp || tm.github ? (
            <div className="flex flex-wrap gap-2">
              {tm.whatsapp && (
                <a href={tm.whatsapp} target="_blank" rel="noopener noreferrer">
                  <Button>Join WhatsApp group</Button>
                </a>
              )}
              {tm.github && (
                <a href={tm.github} target="_blank" rel="noopener noreferrer">
                  <Button variant="secondary">GitHub repository</Button>
                </a>
              )}
            </div>
          ) : (
            <p className="text-xs text-[var(--mut)]">No WhatsApp or GitHub link recorded yet.</p>
          )}
        </Card>

        <Card className="space-y-2.5">
          <h2 className="font-semibold text-base">Team members ({members.length})</h2>
          {members.map((m) => (
            <div
              key={m.id}
              className={cn(
                'flex items-center gap-3 p-2.5 rounded-xl border',
                m.roleInTeam === 'Leader' ? 'bg-[var(--surface-muted)] border-[var(--lime-deep)]/40' : 'border-[var(--border)]',
              )}
            >
              <Avatar label={ini(m.name)} title={m.name} />
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <b className="text-sm truncate">{m.name}</b>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--surface)] border border-[var(--border)]">
                    {m.roleInTeam}
                  </span>
                </div>
                <div className="text-xs text-[var(--mut)] truncate">
                  {m.id} · {m.dept} Year {m.year} Sec {m.section}
                </div>
              </div>
            </div>
          ))}
        </Card>
      </div>
    </>
  );
}

export function StudentBrief() {
  const { myTeam, myProblem } = useApp();
  const tm = myTeam;
  if (!tm) {
    return (
      <>
        <PageHeader title="Project Brief" />
        <Card><EmptyState icon={Folder} title="No team assigned yet" description="Your project brief will appear here once you join a team." /></Card>
      </>
    );
  }
  const ps = myProblem(tm);
  if (!ps) {
    return (
      <>
        <PageHeader title="Project Brief" />
        <Card><EmptyState icon={Folder} title="No project brief assigned" description="Your team does not have a problem statement linked yet." /></Card>
      </>
    );
  }
  return (
    <>
      <PageHeader
        title="Project Brief"
        stats={
          <>
            <StatCard icon={Folder} value={ps.id} label="Assigned problem" />
            <StatCard icon={Users} value={tm.id} label={tm.name} />
          </>
        }
      />
      <Card className="space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h2 className="text-xl font-semibold">{ps.title}</h2>
          <div className="flex items-center gap-2 flex-wrap">
            <CopyLinkPill value={ps.id} label={`Code: ${ps.id}`} />
            <LikeButton storageKey={`ps-${ps.id}`} initialCount={8} variant="bookmark" label="Endorse" />
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
          <div><div className="text-xs text-[var(--mut)]">Context</div><p className="mt-1">{ps.context || '—'}</p></div>
          <div><div className="text-xs text-[var(--mut)]">Problem</div><p className="mt-1">{ps.problem || '—'}</p></div>
          <div><div className="text-xs text-[var(--mut)]">Target users</div><p className="mt-1">{ps.target || '—'}</p></div>
          <div><div className="text-xs text-[var(--mut)]">Proposed solution</div><p className="mt-1">{ps.solution || '—'}</p></div>
        </div>
        <div><div className="text-xs text-[var(--mut)]">Expected outcome</div><p className="text-sm mt-1">{ps.outcome || '—'}</p></div>
        {ps.features && (
          <div>
            <div className="text-xs text-[var(--mut)] mb-2">Required features</div>
            <div className="flex flex-wrap gap-1.5">
              {ps.features.split(',').map((f, i) => (
                <span key={i} className="px-3 py-1 rounded-full text-xs font-medium bg-[var(--surface-muted)] border border-[var(--border)]">
                  {f.trim()}
                </span>
              ))}
            </div>
          </div>
        )}
      </Card>
    </>
  );
}

export function StudentTasks() {
  const { workspace, setWorkspace, myTeam, subView, setSubView, say } = useApp();
  const tm = myTeam;
  const [st, setSt] = useState('Pending review');
  const [progVal, setProgVal] = useState(0);
  const [note, setNote] = useState('');
  const [ev, setEv] = useState('');
  const [taskSaved, setTaskSaved] = useState(false);

  useEffect(() => {
    if (subView?.type === 'task') {
      const tk = workspace.tasks.find((t) => t.id === subView.id);
      if (tk) {
        setSt(tk.status === 'Pending review' ? 'Pending review' : 'In progress');
        setProgVal(Number(tk.progress || 0));
        setEv(tk.evidence || '');
      }
    }
  }, [subView, workspace.tasks]);

  if (!tm && !subView) {
    return (
      <>
        <PageHeader title="Team Tasks" />
        <Card><EmptyState icon={CheckSquare} title="No team assigned yet" description="Your tasks will appear here once assigned to a team." /></Card>
      </>
    );
  }

  if (subView?.type === 'task') {
    const tk = workspace.tasks.find((t) => t.id === subView.id);
    if (!tk) {
      setSubView(null);
      return null;
    }
    return (
      <div className="space-y-4">
        <Button variant="secondary" size="sm" onClick={() => setSubView(null)}>
          ← Back to tasks
        </Button>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
          <Card className="space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h2 className="font-semibold text-lg">{tk.title}</h2>
              <StatusPill status={tk.status} />
            </div>
            <div className="text-xs text-[var(--mut)]">{tk.id} · Due {tk.due}</div>
            <div className="h-2 rounded-full bg-[var(--track)] overflow-hidden">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${tk.progress}%` }}
                transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                className="h-full bg-[var(--lime-deep)]"
              />
            </div>
            <form
              className="space-y-3"
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const u = await api(`/tasks/${tk.id}/progress`, {
                    method: 'POST',
                    body: JSON.stringify({ status: st, progress: Number(progVal), note, evidence: ev }),
                  });
                  setWorkspace((prev) => ({
                    ...prev,
                    tasks: prev.tasks.map((x) => (x.id === tk.id ? u : x)),
                  }));
                  setNote('');
                  setTaskSaved(true);
                  setTimeout(() => setTaskSaved(false), 1800);
                  say('Progress updated');
                } catch (err) {
                  say(err.message, 'error');
                }
              }}
            >
              <SelectField
                label="Status update"
                value={st}
                onValueChange={setSt}
                options={['Pending review', 'In progress']}
              />
              <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--mut)]">
                <span className="flex justify-between">
                  <span>Completion %</span>
                  <b className="text-[var(--ink)] tabular-nums">{progVal}%</b>
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={progVal}
                  onChange={(e) => setProgVal(Number(e.target.value))}
                  className="w-full accent-[var(--lime-deep)] cursor-pointer"
                />
              </label>
              <Textarea label="Progress note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="What did you complete?" />
              <Input label="Evidence URL / filename" value={ev} onChange={(e) => setEv(e.target.value)} placeholder="screenshot.png or build.apk" />
              <Dropzone teamId={tm?.id || ''} onUploaded={(res, f) => setEv(res?.url || f.name)} onError={(m) => say(m, 'error')} />
              <Button type="submit" success={taskSaved} successLabel="Updated!">Submit progress update</Button>
            </form>
          </Card>

          <div className="space-y-4">
            <Card>
              <h3 className="font-semibold text-base mb-3">Mentor comments</h3>
              {tk.comments?.length ? (
                <div className="space-y-3">
                  {tk.comments.map((c, i) => (
                    <div key={i} className="text-sm">
                      <b>{c.by}</b> {c.at && <span className="text-xs text-[var(--mut)]">· {fmtDate(c.at)}</span>}
                      <p className="mt-0.5 text-[var(--mut)]">{c.text}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-[var(--mut)]">No comments yet.</div>
              )}
            </Card>
            <Card>
              <h3 className="font-semibold text-base mb-3">History</h3>
              <div className="border-l-2 border-[var(--border)] pl-3 space-y-2">
                {(tk.history || []).map((h, i) => {
                  const item = fmtHist(h);
                  return (
                    <div key={i} className="text-xs">
                      {item.by && <b>{item.by} </b>}
                      {item.text}
                      {item.at && <span className="text-[var(--mut)]"> · {fmtDate(item.at)}</span>}
                    </div>
                  );
                })}
              </div>
            </Card>
          </div>
        </div>
      </div>
    );
  }

  const list = workspace.tasks.filter((t) => t.teamId === tm?.id);
  return (
    <>
      <PageHeader
        title="Team Tasks"
        stats={
          <>
            <StatCard icon={CheckSquare} value={list.length} label="Total tasks" />
            <StatCard icon={Zap} value={list.filter((t) => t.status === 'Overdue').length} label="Overdue" />
          </>
        }
      />
      {list.length === 0 ? (
        <Card><EmptyState icon={CheckSquare} title="No tasks yet" description="Tasks assigned by your mentor will appear here." /></Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {list.map((t) => (
            <Card key={t.id} onClick={() => setSubView({ type: 'task', id: t.id })} className="cursor-pointer hover:border-[var(--ink)]/30 transition space-y-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-[var(--mut)]">{t.id} · Due {t.due}</span>
                <StatusPill status={t.status} />
              </div>
              <h3 className="font-semibold text-base">{t.title}</h3>
              <div className="h-2 rounded-full bg-[var(--track)] overflow-hidden">
                <div className="h-full bg-[var(--lime-deep)]" style={{ width: `${t.progress}%` }} />
              </div>
              <div className="flex justify-between text-xs text-[var(--mut)]">
                <span>{t.progress}% complete</span>
                <span>Open detail →</span>
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

export function StudentTickets() {
  const { workspace, setWorkspace, hydrateWorkspace, myTeam, subView, setSubView, say } = useApp();
  const tm = myTeam;
  const [filter, setFilter] = useState('All');
  const [viewMode, setViewMode] = useState('board');
  const [createOpen, setCreateOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [title, setTitle] = useState('');
  const [cat, setCat] = useState('Mobile SDK');
  const [prio, setPrio] = useState('Low');
  const [desc, setDesc] = useState('');
  const [img, setImg] = useState('');
  const [ticketShake, setTicketShake] = useState(0);
  const [ticketErr, setTicketErr] = useState('');

  const refreshTickets = async () => {
    setRefreshing(true);
    try {
      await hydrateWorkspace();
      say('Tickets refreshed');
    } catch (err) {
      say(err.message || 'Could not refresh tickets', 'error');
    } finally {
      setRefreshing(false);
    }
  };

  if (!tm && !subView) {
    return (
      <>
        <PageHeader title="Support Tickets" />
        <Card><EmptyState icon={Zap} title="No team assigned yet" description="You can raise support tickets once assigned to a team." /></Card>
      </>
    );
  }

  if (subView?.type === 'ticket') {
    const t = workspace.tickets.find((x) => x.id === subView.id);
    if (!t) {
      setSubView(null);
      return null;
    }
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <Button variant="secondary" size="sm" onClick={() => setSubView(null)}>
            ← Back to tickets
          </Button>
          <Button variant="secondary" size="sm" onClick={refreshTickets} disabled={refreshing}>
            <RefreshCw className={cn('w-3.5 h-3.5', refreshing && 'animate-spin')} /> Refresh
          </Button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
          <Card className="space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h2 className="font-semibold text-lg">{t.title}</h2>
              <StatusPill status={t.status} />
            </div>
            <div className="text-xs text-[var(--mut)]">
              {t.id} · {t.category} · Priority: {t.priority}
            </div>
            <p className="text-sm">{t.desc}</p>
            {t.image && (
              <span className="inline-block px-3 py-1 rounded-full text-xs bg-[var(--surface-muted)] border border-[var(--border)]">
                Attachment: {t.image}
              </span>
            )}
            {t.status === 'Resolved' && (
              <Button
                onClick={async () => {
                  try {
                    const u = await api(`/tickets/${t.id}/confirm`, { method: 'POST' });
                    setWorkspace((prev) => ({
                      ...prev,
                      tickets: prev.tickets.map((x) => (x.id === t.id ? u : x)),
                    }));
                    say('Ticket closed');
                  } catch (err) {
                    say(err.message, 'error');
                  }
                }}
              >
                Confirm resolved
              </Button>
            )}
          </Card>
          <Card className="space-y-3">
            <h3 className="font-semibold text-base">Timeline & messages</h3>
            <div className="border-l-2 border-[var(--border)] pl-3 space-y-2 max-h-64 overflow-y-auto">
              {(t.timeline || []).map((h, i) => {
                const item = fmtHist(h);
                return (
                  <div key={i} className="text-xs">
                    {item.by && <b>{item.by} </b>}
                    {item.text}
                    {item.at && <span className="text-[var(--mut)]"> · {fmtDate(item.at)}</span>}
                  </div>
                );
              })}
            </div>
            <MessageComposer
              placeholder="Send follow-up message to your mentor…"
              onSend={async (text) => {
                try {
                  const u = await api(`/tickets/${t.id}/comments`, {
                    method: 'POST',
                    body: JSON.stringify({ text }),
                  });
                  setWorkspace((prev) => ({
                    ...prev,
                    tickets: prev.tickets.map((x) => (x.id === t.id ? u : x)),
                  }));
                  say('Message sent');
                } catch (err) {
                  say(err.message, 'error');
                  throw err;
                }
              }}
            />
          </Card>
        </div>
      </div>
    );
  }

  const statuses = ['All', 'Open', 'In progress', 'Escalated', 'Resolved', 'Closed'];
  const list = workspace.tickets.filter(
    (t) => t.teamId === tm?.id && (filter === 'All' || t.status === filter),
  );

  return (
    <>
      <PageHeader
        title="Support Tickets"
        stats={<StatCard icon={Zap} value={list.length} label="Matching tickets" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={refreshTickets} disabled={refreshing}>
              <RefreshCw className={cn('w-4 h-4', refreshing && 'animate-spin')} /> Refresh
            </Button>
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="w-4 h-4" /> Create ticket
            </Button>
          </div>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <SegmentedTabs
          layoutGroupId="studentTicketFilter"
          value={filter}
          onChange={setFilter}
          options={statuses}
        />
        <SegmentedTabs
          layoutGroupId="studentTicketView"
          value={viewMode}
          onChange={setViewMode}
          options={[
            { v: 'board', t: 'Board' },
            { v: 'list', t: 'List' },
          ]}
        />
      </div>

      {list.length === 0 && viewMode === 'list' ? (
        <Card>
          <EmptyState
            icon={Zap}
            title="No tickets in this status"
            description="Raise a support ticket whenever your team needs help from your mentor."
            action={<Button size="sm" onClick={() => setCreateOpen(true)}>Create ticket</Button>}
          />
        </Card>
      ) : viewMode === 'board' ? (
        <TicketKanbanBoard
          tickets={workspace.tickets.filter((t) => t.teamId === tm?.id)}
          onSelectTicket={(t) => setSubView({ type: 'ticket', id: t.id })}
          onMoveTicket={async (t, target) => {
            if (target === 'Closed' && t.status === 'Resolved') {
              try {
                const u = await api(`/tickets/${t.id}/confirm`, { method: 'POST' });
                setWorkspace((prev) => ({
                  ...prev,
                  tickets: prev.tickets.map((x) => (x.id === t.id ? u : x)),
                }));
                say('Ticket closed');
              } catch (err) {
                say(err.message, 'error');
              }
            } else {
              say('Students can drag Resolved tickets to Closed; mentors move Open → In progress → Resolved', 'error');
            }
          }}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {list.map((t) => (
            <Card key={t.id} onClick={() => setSubView({ type: 'ticket', id: t.id })} className="cursor-pointer hover:border-[var(--ink)]/30 transition space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-[var(--mut)]">{t.id} · {t.category}</span>
                <StatusPill status={t.status} />
              </div>
              <h3 className="font-semibold text-base">{t.title}</h3>
              <div className="text-xs text-[var(--mut)]">Priority: {t.priority}</div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={createOpen} onOpenChange={setCreateOpen} title="Create support ticket" description="Raised directly to your mentor.">
        <ErrorShake shakeKey={ticketShake}>
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              setTicketErr('');
              try {
                const t = await api('/tickets', {
                  method: 'POST',
                  body: JSON.stringify({ teamId: tm.id, title, category: cat, priority: prio, desc, image: img }),
                });
                setWorkspace((prev) => ({ ...prev, tickets: [t, ...prev.tickets] }));
                setTitle('');
                setDesc('');
                setImg('');
                setCreateOpen(false);
                say(`Ticket ${t.id} created`);
              } catch (err) {
                setTicketErr(err.message || 'Could not submit ticket');
                setTicketShake((s) => s + 1);
                say(err.message, 'error');
              }
            }}
          >
            <Input label="Title" value={title} onChange={(e) => { setTitle(e.target.value); setTicketErr(''); }} error={ticketErr} required placeholder="Brief summary" />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <SelectField
                label="Category"
                value={cat}
                onValueChange={setCat}
                options={['Mobile SDK', 'API / Backend', 'Hardware / Lab', 'Deployment']}
              />
              <SelectField
                label="Priority"
                value={prio}
                onValueChange={setPrio}
                options={['Low', 'Medium', 'High']}
              />
            </div>
            <Textarea label="Description" value={desc} onChange={(e) => setDesc(e.target.value)} required />
            <Input label="Image attachment" value={img} onChange={(e) => setImg(e.target.value)} placeholder="screenshot.png" />
            <Dropzone teamId={tm?.id || ''} accept="image/*" onUploaded={(res, f) => setImg(res?.url || f.name)} onError={(m) => say(m, 'error')} />
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button type="submit">Submit ticket</Button>
            </div>
          </form>
        </ErrorShake>
      </Modal>
    </>
  );
}

export function ResourcesView({ canManage = false, embedded = false }) {
  const { user, workspace, setWorkspace, hydrateWorkspace, pinnedResources, togglePinResource, scheduleDelete, say } = useApp();
  const [cat, setCat] = useState('All');
  const [stage, setStage] = useState('All');
  const [addOpen, setAddOpen] = useState(false);
  const [editRes, setEditRes] = useState(null);

  const [rTitle, setRTitle] = useState('');
  const [rCat, setRCat] = useState('Mobile SDK');
  const [rStage, setRStage] = useState('Foundation');
  const [rUrl, setRUrl] = useState('https://');
  const [rStatus, setRStatus] = useState('published');
  const [rUploadId, setRUploadId] = useState('');

  const canEditResource = (r) =>
    user?.role === 'admin' ||
    (canManage && (r.created_by === user?.id || r.by === user?.name));

  const openResModal = (r = null) => {
    setEditRes(r);
    setRTitle(r?.title || '');
    setRCat(r?.category || 'Mobile SDK');
    setRStage(r?.stage || 'Foundation');
    setRUrl(r?.url || 'https://');
    setRStatus(r?.status || 'published');
    setRUploadId(r?.uploadId || '');
    setAddOpen(true);
  };

  const deleteResourceWithUndo = (r) => {
    setWorkspace((prev) => ({
      ...prev,
      resources: prev.resources.filter((x) => x.id !== r.id),
    }));
    scheduleDelete({
      label: `Removed "${r.title}"`,
      runDelete: async () => {
        await api(`/resources/${r.id}`, { method: 'DELETE' });
        await hydrateWorkspace();
      },
      onRestore: () => {
        setWorkspace((prev) => ({
          ...prev,
          resources: prev.resources.some((x) => x.id === r.id) ? prev.resources : [r, ...prev.resources],
        }));
      },
    });
  };

  const cats = ['All', 'Mobile SDK', 'API / Backend', 'Architecture', 'Deployment'];
  const stages = ['All', 'Foundation', 'UI & State', 'Backend & API', 'Testing & Release'];
  const list = workspace.resources.filter(
    (r) => (cat === 'All' || r.category === cat) && (stage === 'All' || r.stage === stage),
  );
  const pinnedBadge = (
    <motion.span
      key={pinnedResources.length}
      initial={{ scale: 0.7 }}
      animate={{ scale: 1 }}
      transition={{ type: 'spring', duration: 0.3, bounce: 0 }}
      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[var(--surface)] border border-[var(--border)] shadow-xs"
    >
      <Bookmark className="w-3.5 h-3.5 text-[var(--coral)] fill-current" />
      <span>Pinned tray</span>
      <b className="px-1.5 py-0.5 rounded-full bg-[var(--coral)] text-[#13171A] text-[10px] tabular-nums">
        {pinnedResources.length}
      </b>
    </motion.span>
  );

  return (
    <>
      {!embedded ? (
        <PageHeader
          title="Learning Resources"
          stats={<StatCard icon={Folder} value={list.length} label="Resources available" badge={pinnedBadge} />}
          actions={
            canManage && (
              <Button onClick={() => openResModal(null)}>
                <Plus className="w-4 h-4" /> Add resource
              </Button>
            )
          }
        />
      ) : (
        <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-lg font-semibold">Learning Resources ({list.length})</h2>
            {pinnedBadge}
          </div>
          {canManage && (
            <Button size="sm" onClick={() => openResModal(null)}>
              <Plus className="w-4 h-4" /> Add resource
            </Button>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-2 mb-4">
        <FilterMenu label="Category" value={cat} options={cats} onSelect={setCat} />
        <FilterMenu label="Stage" value={stage} options={stages} onSelect={setStage} />
      </div>

      {list.length === 0 ? (
        <Card>
          <EmptyState
            icon={Folder}
            title="No resources available"
            description="Learning guides and starter kits published by mentors or admins will appear here."
            action={canManage ? <Button size="sm" onClick={() => setAddOpen(true)}>Add resource</Button> : null}
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {list.map((r) => (
            <Card key={r.id} className="flex flex-col gap-3">
              <div className="flex flex-wrap gap-1.5">
                <span className="px-2.5 py-0.5 rounded-full text-xs bg-[var(--surface-muted)] border border-[var(--border)]">{r.category}</span>
                <span className="px-2.5 py-0.5 rounded-full text-xs bg-[var(--surface-muted)] border border-[var(--border)]">{r.stage}</span>
                {r.status === 'draft' && (
                  <span className="px-2.5 py-0.5 rounded-full text-xs bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 font-semibold">
                    Draft
                  </span>
                )}
              </div>
              <h3 className="font-semibold text-base">{r.title}</h3>
              <div className="mt-auto flex items-center justify-between gap-2 pt-2 flex-wrap">
                <span className="text-xs text-[var(--mut)]">By {r.by}</span>
                <div className="flex items-center gap-2 flex-wrap">
                  <PinTrayButton
                    pinned={pinnedResources.includes(r.id)}
                    onToggle={() => togglePinResource(r.id)}
                  />
                  {canEditResource(r) && (
                    <>
                      <Button size="sm" variant="secondary" onClick={() => openResModal(r)}>Edit</Button>
                      <TrashDeleteButton
                        title="Delete resource"
                        onClick={() => deleteResourceWithUndo(r)}
                      />
                    </>
                  )}
                  {r.uploadId && (
                    <DownloadProgressButton
                      size="sm"
                      variant="secondary"
                      onDownload={(onP) => downloadFile(`/uploads/${r.uploadId}`, `${r.title || 'resource'}.bin`, onP)}
                    >
                      <Download className="w-3.5 h-3.5" /> File
                    </DownloadProgressButton>
                  )}
                  {r.url && r.url !== '#' && (
                    <a href={r.url} target="_blank" rel="noopener noreferrer">
                      <Button size="sm" variant="dark">
                        Open <ExternalLink className="w-3.5 h-3.5" />
                      </Button>
                    </a>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={addOpen} onOpenChange={setAddOpen} title={editRes ? 'Edit resource' : 'Add resource'} description="Publish to students.">
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const payload = {
                title: rTitle,
                category: rCat,
                stage: rStage,
                url: rUrl || '#',
                status: rStatus,
                uploadId: rUploadId || '',
              };
              if (editRes) {
                await api(`/resources/${editRes.id}`, {
                  method: 'PATCH',
                  body: JSON.stringify(payload),
                });
                await hydrateWorkspace();
                say('Resource updated');
              } else {
                const r = await api('/resources', {
                  method: 'POST',
                  body: JSON.stringify(payload),
                });
                setWorkspace((prev) => ({ ...prev, resources: [r, ...prev.resources] }));
                say('Resource published');
              }
              setRTitle('');
              setRUploadId('');
              setEditRes(null);
              setAddOpen(false);
            } catch (err) {
              say(err.message, 'error');
            }
          }}
        >
          <Input label="Title" value={rTitle} onChange={(e) => setRTitle(e.target.value)} required />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <SelectField label="Category" value={rCat} onValueChange={setRCat} options={['Mobile SDK', 'API / Backend', 'Architecture', 'Deployment']} />
            <SelectField label="Stage" value={rStage} onValueChange={setRStage} options={['Foundation', 'UI & State', 'Backend & API', 'Testing & Release']} />
            <SelectField
              label="Visibility"
              value={rStatus}
              onValueChange={setRStatus}
              options={[
                { v: 'published', t: 'Published' },
                { v: 'draft', t: 'Draft (only me & admin)' },
              ]}
            />
          </div>
          <Input label="URL" value={rUrl} onChange={(e) => setRUrl(e.target.value)} />
          <div className="space-y-1">
            <span className="text-xs font-medium text-[var(--mut)]">Attach file (optional)</span>
            <Dropzone onUploaded={(res) => setRUploadId(res?.id || '')} onError={(m) => say(m, 'error')} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button type="submit">{editRes ? 'Save changes' : 'Publish'}</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function StudentSubmissions() {
  const { workspace, setWorkspace, myTeam, say } = useApp();
  const tm = myTeam;
  const sub = tm?.submission || {};
  const isAccepted = sub.status === 'Accepted';

  const [gh, setGh] = useState(sub?.githubUrl || '');
  const [source, setSource] = useState(!!sub?.source);
  const [apk, setApk] = useState(!!sub?.apk);
  const [aab, setAab] = useState(!!sub?.aab);
  const [docs, setDocs] = useState(!!sub?.docs);
  const [demoVideo, setDemoVideo] = useState(sub?.demoVideo || '');
  const [apkFileId, setApkFileId] = useState(sub?.apkFileId || '');
  const [aabFileId, setAabFileId] = useState(sub?.aabFileId || '');
  const [docsFileId, setDocsFileId] = useState(sub?.docsFileId || '');
  const [subSaved, setSubSaved] = useState(false);
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    const s = tm?.submission || {};
    setGh(s.githubUrl || '');
    setSource(!!s.source);
    setApk(!!s.apk);
    setAab(!!s.aab);
    setDocs(!!s.docs);
    setDemoVideo(s.demoVideo || '');
    setApkFileId(s.apkFileId || '');
    setAabFileId(s.aabFileId || '');
    setDocsFileId(s.docsFileId || '');
  }, [tm?.id, tm?.submission]);

  if (!tm) {
    return (
      <>
        <PageHeader title="Project Submissions" />
        <Card><EmptyState icon={Upload} title="No team assigned yet" description="Your submission checklist will appear here once assigned to a team." /></Card>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Project Submissions" stats={<StatCard icon={Upload} value={sub?.status || 'Missing'} label="Current status" />} />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
        <Card className="space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h2 className="font-semibold text-base">Deliverables checklist</h2>
              {sub.version && (
                <div className="text-[11px] text-[var(--mut)]">
                  Version v{sub.version}{sub.submitted_at ? ` · Updated ${fmtDate(sub.submitted_at)}` : ''}
                </div>
              )}
            </div>
            <StatusPill status={sub?.status || 'Missing'} />
          </div>
          {isAccepted && (
            <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs font-medium text-emerald-800 dark:text-emerald-200">
              Submission Accepted — this checklist is locked. Contact your mentor if you need to open a new revision.
            </div>
          )}
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              if (isAccepted) return;
              try {
                const u = await api(`/submissions/${tm.id}`, {
                  method: 'PUT',
                  body: JSON.stringify({
                    githubUrl: gh,
                    source,
                    apk,
                    aab,
                    docs,
                    demoVideo,
                    apkFileId: apkFileId || undefined,
                    aabFileId: aabFileId || undefined,
                    docsFileId: docsFileId || undefined,
                  }),
                });
                setWorkspace((prev) => ({
                  ...prev,
                  teams: prev.teams.map((x) => (x.id === tm.id ? { ...x, submission: u } : x)),
                }));
                setSubSaved(true);
                setTimeout(() => setSubSaved(false), 1800);
                say('Submission updated');
              } catch (err) {
                say(err.message, 'error');
              }
            }}
          >
            <div className="space-y-2">
              <Input label="GitHub repository URL" value={gh} onChange={(e) => setGh(e.target.value)} disabled={isAccepted} placeholder="https://github.com/…" />
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  loading={verifying}
                  disabled={!gh.trim()}
                  onClick={async () => {
                    setVerifying(true);
                    try {
                      const check = await api(`/submissions/${tm.id}/verify-github`, {
                        method: 'POST',
                        body: JSON.stringify({ githubUrl: gh.trim() }),
                      });
                      setWorkspace((prev) => ({
                        ...prev,
                        teams: prev.teams.map((x) =>
                          x.id === tm.id ? { ...x, submission: { ...x.submission, githubCheck: check } } : x,
                        ),
                      }));
                      if (check.verified) {
                        setSource(true);
                        say('GitHub repository verified');
                      } else {
                        say(`GitHub check: ${check.reason || 'not verified'}`, 'error');
                      }
                    } catch (err) {
                      say(err.message, 'error');
                    } finally {
                      setVerifying(false);
                    }
                  }}
                >
                  Verify GitHub repo
                </Button>
                {sub.githubCheck && (
                  <span
                    className={cn(
                      'px-2.5 py-0.5 rounded-full text-[11px] font-semibold border',
                      sub.githubCheck.verified
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                        : 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30',
                    )}
                  >
                    {sub.githubCheck.verified ? 'GitHub Verified ✓' : sub.githubCheck.reason || 'Unverified'}
                  </span>
                )}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <ToggleSwitch checked={source} onCheckedChange={setSource} disabled={isAccepted} label="Source link verified" />
              <ToggleSwitch checked={apk} onCheckedChange={setApk} disabled={isAccepted} label="Release APK uploaded" />
              <ToggleSwitch checked={aab} onCheckedChange={setAab} disabled={isAccepted} label="Signed AAB uploaded" />
              <ToggleSwitch checked={docs} onCheckedChange={setDocs} disabled={isAccepted} label="Technical docs (PDF)" />
            </div>
            <Input label="Demo video URL" value={demoVideo} onChange={(e) => setDemoVideo(e.target.value)} disabled={isAccepted} placeholder="https://…" />
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--mut)]">Release APK</span>
                {apkFileId && (
                  <DownloadProgressButton size="sm" variant="secondary" onDownload={(onP) => downloadFile(`/uploads/${apkFileId}`, `${tm.id}-release.apk`, onP)}>
                    <Download className="w-3 h-3" /> Current APK
                  </DownloadProgressButton>
                )}
              </div>
              {!isAccepted && <Dropzone teamId={tm.id} accept=".apk" onUploaded={(res) => { setApkFileId(res?.id || ''); setApk(true); }} onError={(m) => say(m, 'error')} />}
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--mut)]">Signed AAB</span>
                {aabFileId && (
                  <DownloadProgressButton size="sm" variant="secondary" onDownload={(onP) => downloadFile(`/uploads/${aabFileId}`, `${tm.id}-release.aab`, onP)}>
                    <Download className="w-3 h-3" /> Current AAB
                  </DownloadProgressButton>
                )}
              </div>
              {!isAccepted && <Dropzone teamId={tm.id} accept=".aab" onUploaded={(res) => { setAabFileId(res?.id || ''); setAab(true); }} onError={(m) => say(m, 'error')} />}
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--mut)]">Documentation (PDF)</span>
                {docsFileId && (
                  <DownloadProgressButton size="sm" variant="secondary" onDownload={(onP) => downloadFile(`/uploads/${docsFileId}`, `${tm.id}-docs.pdf`, onP)}>
                    <Download className="w-3 h-3" /> Current PDF
                  </DownloadProgressButton>
                )}
              </div>
              {!isAccepted && <Dropzone teamId={tm.id} accept=".pdf,.doc,.docx" onUploaded={(res) => { setDocsFileId(res?.id || ''); setDocs(true); }} onError={(m) => say(m, 'error')} />}
            </div>
            <Button type="submit" disabled={isAccepted} success={subSaved} successLabel="Saved!">
              {isAccepted ? 'Accepted & locked' : 'Update submission'}
            </Button>
          </form>
        </Card>

        <Card className="space-y-2">
          <h2 className="font-semibold text-base">Review feedback</h2>
          <p className="text-sm text-[var(--mut)]">{sub?.feedback || 'No feedback recorded yet.'}</p>
        </Card>
      </div>
    </>
  );
}

export function StudentProfile() {
  const { user, workspace, setWorkspace, theme, setTheme, go, setSearchOpen, signOut, say } = useApp();
  const isStudent = user?.role === 'student';
  const me = workspace.students.find((s) => s.id === user?.id) || {
    id: user?.id,
    name: user?.name,
    email: user?.email || '',
    phone: '',
    dept: user?.dept || '',
    year: '',
    section: '',
    github: '',
  };

  const [phone, setPhone] = useState(me.phone || '');
  const [email, setEmail] = useState(me.email || '');
  const [github, setGithub] = useState(me.github || '');

  const [cur, setCur] = useState('');
  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  const [profileSaved, setProfileSaved] = useState(false);
  const [pwErr, setPwErr] = useState('');
  const [pwShake, setPwShake] = useState(0);

  return (
    <>
      <PageHeader
        title="My Profile"
        stats={<StatCard icon={User} value={me.id} label={isStudent ? `${me.dept} · Year ${me.year} Sec ${me.section}` : `${user?.role?.replace('_', ' ')}`} />}
      />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        {isStudent ? (
          <>
            <Card>
              <h2 className="font-semibold text-base mb-3">Contact details</h2>
              <form
                className="space-y-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    const u = await api('/students/me/profile', {
                      method: 'PATCH',
                      body: JSON.stringify({ phone, email, github }),
                    });
                    setWorkspace((prev) => ({
                      ...prev,
                      students: prev.students.map((x) => (x.id === me.id ? { ...x, ...u } : x)),
                    }));
                    setProfileSaved(true);
                    setTimeout(() => setProfileSaved(false), 1800);
                    say('Profile updated');
                  } catch (err) {
                    say(err.message, 'error');
                  }
                }}
              >
                <Input label="Phone number" value={phone} onChange={(e) => setPhone(e.target.value)} />
                <Input label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                <Input label="GitHub username" value={github} onChange={(e) => setGithub(e.target.value)} />
                <Button type="submit" success={profileSaved} successLabel="Saved!">Save contact details</Button>
              </form>
            </Card>

            <Card className="space-y-2">
              <h2 className="font-semibold text-base mb-1">Quick actions</h2>
              {[
                { icon: Search, title: 'Search', sub: 'Find teams, students and tickets', onClick: () => setSearchOpen(true) },
                { icon: Zap, title: 'New ticket', sub: 'Raise an issue with your mentor', onClick: () => go('tickets') },
                { icon: Users, title: 'My team', sub: 'Members, progress and links', onClick: () => go('team') },
                { icon: Calendar, title: 'Milestones', sub: 'See where your team stands', onClick: () => go('home') },
                { icon: Moon, title: 'Toggle theme', sub: 'Switch light / dark mode', onClick: () => setTheme(theme === 'dark' ? 'light' : 'dark') },
              ].map((qa) => {
                const Icon = qa.icon;
                return (
                  <button
                    key={qa.title}
                    type="button"
                    onClick={qa.onClick}
                    className="w-full flex items-center gap-3 p-2.5 rounded-xl bg-[var(--surface-muted)] hover:bg-[var(--track)] text-left transition cursor-pointer"
                  >
                    <span className="w-11 h-11 rounded-full bg-[var(--surface)] border border-[var(--border)] grid place-items-center shrink-0">
                      <Icon className="w-4 h-4" />
                    </span>
                    <div className="flex-1 min-w-0">
                      <b className="text-sm block">{qa.title}</b>
                      <span className="text-xs text-[var(--mut)] block truncate">{qa.sub}</span>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[var(--mut)] shrink-0" />
                  </button>
                );
              })}
            </Card>
          </>
        ) : (
          <Card className="space-y-2 text-sm">
            <h2 className="font-semibold text-base mb-2">Account</h2>
            <div className="flex justify-between py-1 border-b border-[var(--border)]"><span className="text-[var(--mut)]">Name</span><b>{user?.name}</b></div>
            <div className="flex justify-between py-1 border-b border-[var(--border)]"><span className="text-[var(--mut)]">Login</span><b>{user?.email || user?.id}</b></div>
            <div className="flex justify-between py-1"><span className="text-[var(--mut)]">Role</span><b className="capitalize">{user?.role?.replace('_', ' ')}</b></div>
          </Card>
        )}

        <Card>
          <h2 className="font-semibold text-base mb-1">Change password</h2>
          <p className="text-xs text-[var(--mut)] mb-3">After changing your password, you will sign in again.</p>
          <ErrorShake shakeKey={pwShake}>
            <form
              className="space-y-3"
              onSubmit={async (e) => {
                e.preventDefault();
                setPwErr('');
                if (p1.length < 8) {
                  setPwErr('Min 8 characters required');
                  setPwShake((s) => s + 1);
                  return say('Min 8 characters required', 'error');
                }
                if (p1 !== p2) {
                  setPwErr('Passwords do not match');
                  setPwShake((s) => s + 1);
                  return say('Passwords do not match', 'error');
                }
                try {
                  const res = await api('/auth/change-password', {
                    method: 'POST',
                    body: JSON.stringify({ old_password: cur, new_password: p1 }),
                  });
                  say(res.message || 'Password updated');
                  await signOut();
                } catch (err) {
                  setPwErr(err.message || 'Could not update password');
                  setPwShake((s) => s + 1);
                  say(err.message, 'error');
                }
              }}
            >
              <PasswordInput label="Current password" value={cur} onChange={(e) => { setCur(e.target.value); setPwErr(''); }} required />
              <PasswordInput label="New password" value={p1} onChange={(e) => { setP1(e.target.value); setPwErr(''); }} required />
              <PasswordInput label="Confirm new password" value={p2} onChange={(e) => { setP2(e.target.value); setPwErr(''); }} error={pwErr} required />
              <Button type="submit">Change password</Button>
            </form>
          </ErrorShake>
        </Card>
      </div>
    </>
  );
}

export function NotificationsView() {
  const { workspace, setWorkspace, resolvedTheme, setTheme, say } = useApp();
  const unread = workspace.notifications.filter((n) => n.unread).length;

  useEffect(() => {
    api('/notifications')
      .then((d) => {
        if (d && Array.isArray(d.items)) {
          setWorkspace((prev) => ({ ...prev, notifications: d.items }));
        }
      })
      .catch(() => {});
  }, [setWorkspace]);

  return (
    <>
      <PageHeader title="Notifications & Settings" stats={<StatCard icon={Bell} value={unread} label="Unread" />} />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
        <Card className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold text-base">Notifications</h2>
            <Button
              size="sm"
              variant="secondary"
              disabled={unread === 0}
              onClick={async () => {
                try {
                  await api('/notifications/read-all', { method: 'POST' });
                  setWorkspace((prev) => ({
                    ...prev,
                    notifications: prev.notifications.map((n) => ({ ...n, unread: false })),
                  }));
                  say('All marked read');
                } catch (err) {
                  say(err.message, 'error');
                }
              }}
            >
              Mark all read
            </Button>
          </div>
          {workspace.notifications.length === 0 ? (
            <EmptyState icon={Bell} title="No notifications yet" description="Updates from mentors and portal announcements will appear here." />
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {workspace.notifications.map((n) => (
                <div key={n.id} className="flex items-start gap-3 py-2.5">
                  <Avatar label="NT" />
                  <div className="min-w-0 text-sm">
                    <b>{n.text}</b>
                    <div className="text-xs text-[var(--mut)]">
                      {fmtDate(n.time)} · {n.unread ? 'Unread' : 'Read'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="space-y-3">
          <h2 className="font-semibold text-base">Settings</h2>
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="text-[var(--mut)]">Upload limits</span>
            <span className="px-2.5 py-0.5 rounded-full text-xs bg-[var(--surface-muted)] border border-[var(--border)]">
              {workspace.settings.allowedTypes} · {workspace.settings.maxUploadMb} MB
            </span>
          </div>
          <ToggleSwitch
            checked={resolvedTheme === 'dark'}
            onCheckedChange={(on) => setTheme(on ? 'dark' : 'light')}
            label="Dark mode"
            description={resolvedTheme === 'dark' ? 'On · Dark frosted surface' : 'Off · Light frosted surface'}
            iconOn={Moon}
            iconOff={Sun}
          />
        </Card>
      </div>
    </>
  );
}

export function StudentMore() {
  const { go } = useApp();
  const items = [
    ['team', 'My team', 'Members, mentor & repository links'],
    ['brief', 'Project brief', 'Assigned problem statement & features'],
    ['submissions', 'Submissions & checklist', 'APK, AAB, docs & demo video'],
    ['profile', 'My profile', 'Contact details & password'],
    ['notifications', 'Notifications & settings', 'Alerts & appearance'],
  ];
  return (
    <>
      <PageHeader title="More Options" stats={<StatCard icon={Folder} value={items.length} label="Quick sections" />} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {items.map(([id, title, sub]) => (
          <Card key={id} onClick={() => go(id)} className="cursor-pointer hover:border-[var(--ink)]/30 transition flex items-center justify-between gap-3">
            <div>
              <div className="font-semibold text-base">{title}</div>
              <div className="text-xs text-[var(--mut)] mt-0.5">{sub}</div>
            </div>
            <ArrowRight className="w-4 h-4 text-[var(--mut)] shrink-0" />
          </Card>
        ))}
      </div>
    </>
  );
}
