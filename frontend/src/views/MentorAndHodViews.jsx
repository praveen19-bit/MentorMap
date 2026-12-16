import React, { useState } from 'react';
import { Download, Folder, Inbox, Plus, RefreshCw, TrendingUp, Upload, User, Users, Zap } from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { api, downloadFile } from '../lib/api.js';
import { atRiskReasons, cn, fmtDate, fmtHist, isAtRisk } from '../lib/utils.js';
import {
  Button,
  Card,
  EmptyState,
  FilterMenu,
  Input,
  Modal,
  PageHeader,
  SelectField,
  StatCard,
  StatusPill,
} from '../components/ui.jsx';
import {
  CopyLinkPill,
  DownloadProgressButton,
  MessageComposer,
  SegmentedTabs,
} from '../components/MotionPrimitives.jsx';
import { TeamCardsGrid, TicketKanbanBoard } from '../components/RedesignedWidgets.jsx';

export function MilestoneReviewBlock({ team }) {
  const { workspace, setWorkspace, say } = useApp();
  const [notes, setNotes] = useState({});

  const reviewFor = (mid) => {
    const mr = team?.milestoneReviews || team?.milestone_reviews || team?.milestones;
    if (!mr) return null;
    if (Array.isArray(mr)) return mr.find((x) => x.id === mid || x.milestoneId === mid) || null;
    return mr[mid] || null;
  };

  const submitReview = async (mid, decision) => {
    try {
      const u = await api(`/milestones/${mid}/review`, {
        method: 'POST',
        body: JSON.stringify({ teamId: team.id, decision, comment: notes[mid] || '' }),
      });
      setWorkspace((prev) => ({
        ...prev,
        teams: prev.teams.map((t) => (t.id === team.id ? { ...t, ...u } : t)),
      }));
      say(`Milestone ${mid}: ${decision}`);
    } catch (err) {
      say(err.message, 'error');
    }
  };

  return (
    <div className="space-y-3">
      {workspace.milestones.map((m) => {
        const rev = reviewFor(m.id);
        const raw = rev && typeof rev === 'object' ? rev.status : rev;
        const st =
          raw === 'approved' || raw === 'Approved'
            ? 'Approved'
            : raw === 'rejected' || raw === 'Rejected'
            ? 'Rejected'
            : raw === 'changes_requested'
            ? 'Changes requested'
            : 'Pending';
        const note = rev && typeof rev === 'object' ? (rev.comment ?? rev.note ?? '') : '';
        return (
          <div key={m.id} className="p-3 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <b className="text-sm">{m.name}</b>
                <span className="text-xs text-[var(--mut)] ml-2">{m.weight}% weight</span>
              </div>
              <StatusPill status={st} />
            </div>
            {note && <div className="text-xs text-[var(--mut)]">Comment: {note}</div>}
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={notes[m.id] || ''}
                onChange={(e) => setNotes((p) => ({ ...p, [m.id]: e.target.value }))}
                placeholder="Review comment (optional)"
                className="flex-1 min-w-[160px] min-h-[38px] px-3 py-1.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs outline-none"
              />
              <Button size="sm" onClick={() => submitReview(m.id, 'approve')}>Approve</Button>
              <Button size="sm" variant="secondary" onClick={() => submitReview(m.id, 'request_changes')}>Request changes</Button>
              <Button size="sm" variant="danger" onClick={() => submitReview(m.id, 'reject')}>Reject</Button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function SubmissionReviewCard({ team }) {
  const { setWorkspace, say } = useApp();
  const sub = team.submission || {};
  const status = sub.status || 'Missing';
  const [feedback, setFeedback] = useState(sub.feedback || '');
  const canReview = status === 'Submitted';
  const review = async (decision) => {
    try {
      const u = await api(`/submissions/${team.id}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, feedback }),
      });
      setWorkspace((prev) => ({
        ...prev,
        teams: prev.teams.map((t) => (t.id === team.id ? { ...t, submission: u } : t)),
      }));
      say(decision === 'accept' ? 'Accepted' : decision === 'reject' ? 'Rejected' : 'Requested changes');
    } catch (err) {
      say(err.message, 'error');
    }
  };
  return (
    <Card className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <b className="text-sm">{team.id} · {team.name}</b>
        <StatusPill status={status} />
      </div>
      <div className="text-xs text-[var(--mut)] truncate">{sub.githubUrl || 'No repository URL'}</div>
      <div className="flex flex-wrap gap-1.5 text-xs">
        <span className="px-2 py-0.5 rounded-full bg-[var(--surface-muted)] border border-[var(--border)]">Source: {sub.source ? 'Yes' : 'No'}</span>
        <span className="px-2 py-0.5 rounded-full bg-[var(--surface-muted)] border border-[var(--border)]">APK: {sub.apk ? 'Yes' : 'No'}</span>
        <span className="px-2 py-0.5 rounded-full bg-[var(--surface-muted)] border border-[var(--border)]">AAB: {sub.aab ? 'Yes' : 'No'}</span>
        <span className="px-2 py-0.5 rounded-full bg-[var(--surface-muted)] border border-[var(--border)]">Docs: {sub.docs ? 'Yes' : 'No'}</span>
        {sub.githubCheck && (
          <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-600/40 dark:bg-emerald-500/20 dark:text-emerald-200 dark:border-emerald-400/40">
            {sub.githubCheck.verified ? 'GitHub Verified' : sub.githubCheck.reason || 'Unverified'}
          </span>
        )}
      </div>
      {(sub.apkFileId || sub.aabFileId || sub.docsFileId) && (
        <div className="flex flex-wrap gap-1.5">
          {sub.apkFileId && (
            <DownloadProgressButton size="sm" variant="secondary" onDownload={(onP) => downloadFile(`/uploads/${sub.apkFileId}`, `${team.id}.apk`, onP)}>
              <Download className="w-3 h-3" /> APK
            </DownloadProgressButton>
          )}
          {sub.aabFileId && (
            <DownloadProgressButton size="sm" variant="secondary" onDownload={(onP) => downloadFile(`/uploads/${sub.aabFileId}`, `${team.id}.aab`, onP)}>
              <Download className="w-3 h-3" /> AAB
            </DownloadProgressButton>
          )}
          {sub.docsFileId && (
            <DownloadProgressButton size="sm" variant="secondary" onDownload={(onP) => downloadFile(`/uploads/${sub.docsFileId}`, `${team.id}-docs.pdf`, onP)}>
              <Download className="w-3 h-3" /> Docs
            </DownloadProgressButton>
          )}
        </div>
      )}
      {canReview ? (
        <>
          <input
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            placeholder="Review feedback for the team (optional)"
            className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-xs outline-none"
          />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => review('accept')}>Accept</Button>
            <Button size="sm" variant="secondary" onClick={() => review('changes_requested')}>Request changes</Button>
            <Button size="sm" variant="danger" onClick={() => review('reject')}>Reject</Button>
          </div>
        </>
      ) : status === 'Missing' ? (
        <div className="text-xs text-[var(--mut)]">Waiting for student submission.</div>
      ) : (
        <div className="text-xs text-[var(--mut)]">
          {status === 'Accepted'
            ? 'Accepted (final).'
            : `Reviewed (${status}). Waiting for student resubmission before next review.`}
          {sub.feedback ? ` Feedback: "${sub.feedback}"` : ''}
        </div>
      )}
    </Card>
  );
}

export function MentorDashboard() {
  const { user, workspace, setWorkspace, myProblem, go, say } = useApp();
  const [taskOpen, setTaskOpen] = useState(false);

  const teams = workspace.teams.filter((t) => t.mentorId === user?.id);
  const ids = new Set(teams.map((t) => t.id));
  const studs = workspace.students.filter((s) => ids.has(s.teamId));
  const overdue = workspace.tasks.filter((t) => ids.has(t.teamId) && t.status === 'Overdue');
  const queue = workspace.tickets.filter((t) => ids.has(t.teamId) && t.status !== 'Closed');
  const attnTickets = workspace.tickets.filter((t) => ids.has(t.teamId) && /open|escalated/i.test(t.status));

  const [tmId, setTmId] = useState(teams[0]?.id || '');
  const [title, setTitle] = useState('');
  const [due, setDue] = useState(() => new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10));
  const [ms, setMs] = useState('');
  const [asg, setAsg] = useState([]);

  return (
    <>
      <PageHeader
        title="Mentor Dashboard"
        stats={
          <>
            <StatCard icon={Users} value={teams.length} label="Assigned teams" />
            <StatCard icon={User} value={studs.length} label="Students" />
            <StatCard icon={Zap} value={overdue.length} label="Overdue tasks" />
            <StatCard icon={Inbox} value={queue.length} label="Ticket queue" />
          </>
        }
        actions={
          <Button onClick={() => { setTmId(teams[0]?.id || ''); setTaskOpen(true); }}>
            <Plus className="w-4 h-4" /> Create task
          </Button>
        }
      />

      <div className="space-y-4">
        <Card className="space-y-2.5">
          <h2 className="font-semibold text-base">Needs attention</h2>
          {overdue.length + attnTickets.length === 0 ? (
            <p className="text-xs text-[var(--mut)]">All clear. No overdue tasks or open tickets.</p>
          ) : (
            <div className="space-y-2">
              {overdue.map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="truncate">{t.title}</span>
                  <StatusPill status="Overdue" />
                </div>
              ))}
              {attnTickets.map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="truncate">{t.title}</span>
                  <StatusPill status={t.status} />
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <h2 className="font-semibold text-base mb-3">Assigned teams</h2>
          {teams.length === 0 ? (
            <EmptyState icon={Users} title="No teams assigned yet" description="Teams assigned to you will appear here." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left min-w-[560px]">
                <thead>
                  <tr className="text-xs text-[var(--mut)] border-b border-[var(--border)]">
                    <th className="py-2 pr-3 font-medium">Team</th>
                    <th className="py-2 pr-3 font-medium">Problem</th>
                    <th className="py-2 pr-3 font-medium">Milestone</th>
                    <th className="py-2 pr-3 font-medium">Progress</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {teams.map((t) => (
                    <tr key={t.id}>
                      <td className="py-3 pr-3 font-semibold">{t.id} · {t.name}</td>
                      <td className="py-3 pr-3">{myProblem(t)?.title || '—'}</td>
                      <td className="py-3 pr-3">{t.milestone}</td>
                      <td className="py-3 pr-3 tabular-nums">{t.progress}%</td>
                      <td className="py-3 pr-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <StatusPill status={t.status} />
                          {isAtRisk(t) && <StatusPill status="At risk" />}
                        </div>
                      </td>
                      <td className="py-3 text-right">
                        <Button size="sm" variant="secondary" onClick={() => go('mentor_teams', { type: 'mteam', id: t.id, tab: 'members' })}>
                          Open
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <Modal open={taskOpen} onOpenChange={setTaskOpen} title="Create task" description="Assign work to one or more students.">
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const tk = await api('/tasks', {
                method: 'POST',
                body: JSON.stringify({ teamId: tmId, title, due, assignees: asg, milestoneId: ms || undefined }),
              });
              setWorkspace((prev) => ({ ...prev, tasks: [tk, ...prev.tasks] }));
              setTitle('');
              setAsg([]);
              setTaskOpen(false);
              say(`Task assigned to ${asg.length} student(s)`);
            } catch (err) {
              say(err.message, 'error');
            }
          }}
        >
          <SelectField label="Team" value={tmId} onValueChange={setTmId} options={teams.map((t) => ({ v: t.id, t: `${t.id} · ${t.name}` }))} />
          <Input label="Task title" value={title} onChange={(e) => setTitle(e.target.value)} required />
          <Input label="Due date" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          <SelectField
            label="Milestone (optional)"
            value={ms}
            onValueChange={setMs}
            options={[{ v: '', t: '— No milestone —' }, ...workspace.milestones.map((m) => ({ v: m.id, t: `${m.name} · ${m.weight}%` }))]}
          />
          <div>
            <div className="text-xs font-medium text-[var(--mut)] mb-1.5">Assignees</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto">
              {studs.map((s) => (
                <label key={s.id} className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={asg.includes(s.id)}
                    onChange={(e) => setAsg((prev) => (e.target.checked ? [...prev, s.id] : prev.filter((x) => x !== s.id)))}
                  />
                  <span>{s.name} ({s.teamId})</span>
                </label>
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setTaskOpen(false)}>Cancel</Button>
            <Button type="submit">Create task</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function MentorTeams() {
  const { user, workspace, setWorkspace, subView, setSubView, myMentor, myProblem, say } = useApp();
  const [viewMode, setViewMode] = useState('cards');
  const [notes, setNotes] = useState({});
  const teams = workspace.teams.filter((t) => t.mentorId === user?.id);

  if (subView?.type === 'student') {
    const st = workspace.students.find((s) => s.id === subView.id);
    if (!st) {
      setSubView(null);
      return null;
    }
    return (
      <div className="space-y-4">
        <Button size="sm" variant="secondary" onClick={() => setSubView({ type: 'mteam', id: st.teamId, tab: 'members' })}>
          ← Back to team
        </Button>
        <Card className="space-y-2">
          <h2 className="text-xl font-semibold">{st.name}</h2>
          <div className="text-sm text-[var(--mut)]">{st.id} · {st.dept} Year {st.year} Sec {st.section}</div>
          <div className="text-sm">Email: {st.email} · Phone: {st.phone} · GitHub: @{st.github}</div>
        </Card>
      </div>
    );
  }

  if (subView?.type === 'mteam') {
    const tm = workspace.teams.find((t) => t.id === subView.id) || teams[0];
    if (!tm) {
      return (
        <div className="space-y-4">
          <Button size="sm" variant="secondary" onClick={() => setSubView(null)}>← All assigned teams</Button>
          <Card><EmptyState icon={Users} title="No team found" /></Card>
        </div>
      );
    }
    const tab = subView.tab || 'members';
    const members = workspace.students.filter((s) => s.teamId === tm.id);
    const tks = workspace.tasks.filter((t) => t.teamId === tm.id);
    const tcks = workspace.tickets.filter((t) => t.teamId === tm.id);
    const tabs = ['members', 'brief', 'tasks', 'progress', 'milestones', 'tickets', 'repository'];
    const reasons = atRiskReasons(tm);

    return (
      <div className="space-y-4">
        <Button size="sm" variant="secondary" onClick={() => setSubView(null)}>← All assigned teams</Button>
        <Card className="space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="text-xl font-semibold">{tm.id} · {tm.name}</h2>
            <div className="flex items-center gap-1.5">
              <StatusPill status={tm.status} />
              {isAtRisk(tm) && <StatusPill status="At risk" />}
            </div>
          </div>
          <div className="text-xs text-[var(--mut)]">{tm.progress}% complete — weighted by approved milestones.</div>
          {reasons.length > 0 && <div className="text-xs text-[var(--mut)]">{reasons.join(' · ')}</div>}

          <SegmentedTabs
            layoutGroupId="mentorTeamTabs"
            value={tab}
            onChange={(x) => setSubView({ ...subView, tab: x })}
            options={tabs.map((x) => ({ v: x, t: x.charAt(0).toUpperCase() + x.slice(1) }))}
          />

          {tab === 'members' && (
            <div className="divide-y divide-[var(--border)]">
              {members.map((m) => (
                <div key={m.id} className="flex items-center justify-between gap-2 py-2.5 flex-wrap">
                  <div><b>{m.name}</b> <span className="text-xs text-[var(--mut)]">{m.id}</span></div>
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-full text-xs bg-[var(--surface-muted)] border border-[var(--border)]">{m.roleInTeam}</span>
                    <Button size="sm" variant="secondary" onClick={() => setSubView({ type: 'student', id: m.id })}>Student detail</Button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === 'brief' && (
            <div className="space-y-2 text-sm">
              <b>{myProblem(tm)?.title || 'No problem assigned'}</b>
              <p>{myProblem(tm)?.problem}</p>
              <p className="text-xs text-[var(--mut)]">{myProblem(tm)?.solution}</p>
            </div>
          )}

          {tab === 'tasks' && (
            <div className="divide-y divide-[var(--border)]">
              {tks.length === 0 ? <EmptyState icon={Folder} title="No tasks yet" /> : tks.map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-2 py-2.5">
                  <div><b>{t.title}</b><div className="text-xs text-[var(--mut)]">Due {t.due} · {t.progress}%</div></div>
                  <StatusPill status={t.status} />
                </div>
              ))}
            </div>
          )}

          {tab === 'progress' && (
            <div className="divide-y divide-[var(--border)]">
              {tks.length === 0 ? <EmptyState icon={Folder} title="No tasks to review" /> : tks.map((t) => {
                const reviewable = t.status === 'Pending review';
                return (
                  <div key={t.id} className="py-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div><b>{t.title} ({t.progress}%)</b><div><StatusPill status={t.status} /></div></div>
                      {reviewable ? (
                        <div className="flex flex-wrap gap-1.5 items-center">
                          <input
                            value={notes[`task-${t.id}`] || ''}
                            onChange={(e) => setNotes((p) => ({ ...p, [`task-${t.id}`]: e.target.value }))}
                            placeholder="Comment (optional)"
                            className="min-w-[140px] min-h-[34px] px-2.5 py-1 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-xs outline-none"
                          />
                          {['approve', 'request_changes', 'reject'].map((d) => (
                            <Button
                              key={d}
                              size="sm"
                              variant={d === 'approve' ? 'primary' : d === 'reject' ? 'danger' : 'secondary'}
                              onClick={async () => {
                                try {
                                  const u = await api(`/tasks/${t.id}/review`, {
                                    method: 'POST',
                                    body: JSON.stringify({ decision: d, comment: notes[`task-${t.id}`] || '' }),
                                  });
                                  setWorkspace((prev) => ({ ...prev, tasks: prev.tasks.map((x) => (x.id === t.id ? u : x)) }));
                                  setNotes((p) => ({ ...p, [`task-${t.id}`]: '' }));
                                  say('Updated');
                                } catch (err) {
                                  say(err.message, 'error');
                                }
                              }}
                            >
                              {d === 'approve' ? 'Approve' : d === 'reject' ? 'Reject' : 'Request changes'}
                            </Button>
                          ))}
                        </div>
                      ) : (
                        <span className="text-xs text-[var(--mut)]">
                          {t.status === 'Completed' ? 'Completed' : 'Awaiting student submission for review'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'milestones' && <MilestoneReviewBlock team={tm} />}

          {tab === 'tickets' && (
            <div className="divide-y divide-[var(--border)]">
              {tcks.length === 0 ? <EmptyState icon={Zap} title="No tickets for this team" /> : tcks.map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-2 py-2.5">
                  <div><b>{t.title}</b><div className="text-xs text-[var(--mut)]">{t.id}</div></div>
                  <StatusPill status={t.status} />
                </div>
              ))}
            </div>
          )}

          {tab === 'repository' && (
            <div className="space-y-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                {tm.github ? (
                  <>
                    <CopyLinkPill value={tm.github} label={tm.github} />
                    <a href={tm.github} target="_blank" rel="noopener noreferrer">
                      <Button size="sm" variant="secondary">Open repo</Button>
                    </a>
                  </>
                ) : (
                  <span className="text-xs text-[var(--mut)]">No repository link recorded yet.</span>
                )}
              </div>
              <div>Submission: <StatusPill status={tm.submission?.status || 'Missing'} /></div>
            </div>
          )}
        </Card>
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title="My Teams"
        stats={<StatCard icon={Users} value={teams.length} label="Assigned teams" />}
        actions={
          <SegmentedTabs
            layoutGroupId="mentorTeamsView"
            value={viewMode}
            onChange={setViewMode}
            options={[
              { v: 'cards', t: 'Cards' },
              { v: 'table', t: 'Table' },
            ]}
          />
        }
      />
      {teams.length === 0 ? (
        <Card><EmptyState icon={Users} title="No assigned teams yet" /></Card>
      ) : viewMode === 'cards' ? (
        <TeamCardsGrid
          teams={teams}
          myMentor={myMentor}
          myProblem={myProblem}
          membersOf={(t) =>
            workspace.students
              .filter((s) => s.teamId === t.id)
              .sort((a, b) => (a.roleInTeam === 'Leader' ? 0 : 1) - (b.roleInTeam === 'Leader' ? 0 : 1))
          }
          actionLabel="Open"
          onAction={(t) => setSubView({ type: 'mteam', id: t.id, tab: 'members' })}
        />
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left min-w-[560px]">
              <thead>
                <tr className="text-xs text-[var(--mut)] border-b border-[var(--border)]">
                  <th className="py-2 pr-3 font-medium">Team</th>
                  <th className="py-2 pr-3 font-medium">Dept</th>
                  <th className="py-2 pr-3 font-medium">Milestone</th>
                  <th className="py-2 pr-3 font-medium">Progress</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {teams.map((t) => (
                  <tr key={t.id}>
                    <td className="py-3 pr-3 font-semibold">{t.id} · {t.name}</td>
                    <td className="py-3 pr-3">{t.dept}</td>
                    <td className="py-3 pr-3">{t.milestone}</td>
                    <td className="py-3 pr-3 tabular-nums">{t.progress}%</td>
                    <td className="py-3 pr-3"><StatusPill status={t.status} /></td>
                    <td className="py-3 text-right">
                      <Button size="sm" variant="secondary" onClick={() => setSubView({ type: 'mteam', id: t.id, tab: 'members' })}>Open</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}

export function MentorTickets() {
  const { user, workspace, setWorkspace, hydrateWorkspace, say } = useApp();
  const [viewMode, setViewMode] = useState('board');
  const [drawerTicketId, setDrawerTicketId] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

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
  const ids = new Set(workspace.teams.filter((t) => t.mentorId === user?.id).map((t) => t.id));
  const list = workspace.tickets.filter((t) => ids.has(t.teamId));
  const activeDrawerTicket = list.find((t) => t.id === drawerTicketId) || null;

  const moveTicket = async (t, target) => {
    try {
      let u;
      if (target === 'In progress') u = await api(`/tickets/${t.id}/start`, { method: 'POST' });
      else if (target === 'Resolved') u = await api(`/tickets/${t.id}/resolve`, { method: 'POST' });
      else if (target === 'Open') u = await api(`/tickets/${t.id}/reopen`, { method: 'POST' });
      else return say('Students close tickets once resolved', 'error');
      setWorkspace((p) => ({ ...p, tickets: p.tickets.map((x) => (x.id === t.id ? u : x)) }));
      say(`Ticket moved to ${target}`);
    } catch (err) {
      say(err.message, 'error');
    }
  };

  return (
    <>
      <PageHeader
        title="Ticket Queue"
        stats={<StatCard icon={Inbox} value={list.length} label="Tickets" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={refreshTickets} disabled={refreshing}>
              <RefreshCw className={cn('w-4 h-4', refreshing && 'animate-spin')} /> Refresh
            </Button>
            <SegmentedTabs
              layoutGroupId="mentorTicketView"
              value={viewMode}
              onChange={setViewMode}
              options={[
                { v: 'board', t: 'Board' },
                { v: 'queue', t: 'Queue' },
              ]}
            />
          </div>
        }
      />
      {list.length === 0 ? (
        <Card><EmptyState icon={Inbox} title="No tickets in queue" description="Tickets raised by your assigned teams will appear here." /></Card>
      ) : viewMode === 'board' ? (
        <TicketKanbanBoard
          tickets={list}
          onSelectTicket={(t) => setDrawerTicketId(t.id)}
          onMoveTicket={moveTicket}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {list.map((t) => (
            <Card key={t.id} className="space-y-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-[var(--mut)]">{t.id} · {t.teamId}</span>
                <StatusPill status={t.status} />
              </div>
              <h3 className="font-semibold text-base">{t.title}</h3>
              <p className="text-xs text-[var(--mut)]">{t.desc}</p>
              {t.timeline?.length > 0 && (
                <div className="border-l-2 border-[var(--border)] pl-3 space-y-1 max-h-28 overflow-y-auto">
                  {t.timeline.slice(-3).map((h, i) => {
                    const item = fmtHist(h);
                    return (
                      <div key={i} className="text-[11px] text-[var(--mut)]">
                        {item.by && <b className="text-[var(--ink)]">{item.by} </b>}
                        {item.text}
                        {item.at && <span> · {fmtDate(item.at)}</span>}
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  onClick={async () => {
                    try {
                      const u = await api(`/tickets/${t.id}/resolve`, { method: 'POST' });
                      setWorkspace((p) => ({ ...p, tickets: p.tickets.map((x) => (x.id === t.id ? u : x)) }));
                      say('Resolved');
                    } catch (err) {
                      say(err.message, 'error');
                    }
                  }}
                >
                  Resolve
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={async () => {
                    try {
                      const u = await api(`/tickets/${t.id}/escalate`, { method: 'POST' });
                      setWorkspace((p) => ({ ...p, tickets: p.tickets.map((x) => (x.id === t.id ? u : x)) }));
                      say('Escalated');
                    } catch (err) {
                      say(err.message, 'error');
                    }
                  }}
                >
                  Escalate
                </Button>
              </div>
              <MessageComposer
                placeholder={`Reply to ${t.teamId}…`}
                onSend={async (text) => {
                  try {
                    const u = await api(`/tickets/${t.id}/comments`, {
                      method: 'POST',
                      body: JSON.stringify({ text }),
                    });
                    setWorkspace((p) => ({ ...p, tickets: p.tickets.map((x) => (x.id === t.id ? u : x)) }));
                    say('Reply sent');
                  } catch (err) {
                    say(err.message, 'error');
                    throw err;
                  }
                }}
              />
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={!!activeDrawerTicket}
        onOpenChange={(o) => !o && setDrawerTicketId(null)}
        title={activeDrawerTicket ? `${activeDrawerTicket.id} · ${activeDrawerTicket.title}` : ''}
        description={activeDrawerTicket ? `Team ${activeDrawerTicket.teamId} · ${activeDrawerTicket.category} · ${activeDrawerTicket.priority}` : ''}
      >
        {activeDrawerTicket && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <StatusPill status={activeDrawerTicket.status} />
              <div className="flex gap-2">
                <Button size="sm" onClick={() => moveTicket(activeDrawerTicket, 'Resolved')}>Resolve</Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={async () => {
                    try {
                      const u = await api(`/tickets/${activeDrawerTicket.id}/escalate`, { method: 'POST' });
                      setWorkspace((p) => ({ ...p, tickets: p.tickets.map((x) => (x.id === activeDrawerTicket.id ? u : x)) }));
                      say('Escalated');
                    } catch (err) {
                      say(err.message, 'error');
                    }
                  }}
                >
                  Escalate
                </Button>
              </div>
            </div>
            <p className="text-sm">{activeDrawerTicket.desc}</p>
            <MessageComposer
              placeholder={`Reply to ${activeDrawerTicket.teamId}…`}
              onSend={async (text) => {
                try {
                  const u = await api(`/tickets/${activeDrawerTicket.id}/comments`, {
                    method: 'POST',
                    body: JSON.stringify({ text }),
                  });
                  setWorkspace((p) => ({ ...p, tickets: p.tickets.map((x) => (x.id === activeDrawerTicket.id ? u : x)) }));
                  say('Reply sent');
                } catch (err) {
                  say(err.message, 'error');
                  throw err;
                }
              }}
            />
          </div>
        )}
      </Modal>
    </>
  );
}

function SubmissionsReviewSection({ title, teams, emptyTitle, statLabel, layoutGroupId }) {
  const { hydrateWorkspace, say } = useApp();
  const [filter, setFilter] = useState('Submitted');
  const [refreshing, setRefreshing] = useState(false);

  const statusOf = (t) => t.submission?.status || 'Missing';
  const submittedCount = teams.filter((t) => statusOf(t) === 'Submitted').length;
  const missingCount = teams.filter((t) => statusOf(t) === 'Missing').length;
  const reviewedCount = teams.filter((t) => ['Accepted', 'Changes requested', 'Rejected'].includes(statusOf(t))).length;

  const filtered = teams.filter((t) => {
    const st = statusOf(t);
    if (filter === 'Submitted') return st === 'Submitted';
    if (filter === 'Missing') return st === 'Missing';
    if (filter === 'Reviewed') return ['Accepted', 'Changes requested', 'Rejected'].includes(st);
    return true;
  });

  const refreshSubmissions = async () => {
    setRefreshing(true);
    try {
      await hydrateWorkspace();
      say('Submissions refreshed');
    } catch (err) {
      say(err.message || 'Could not refresh submissions', 'error');
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <>
      <PageHeader
        title={title}
        stats={<StatCard icon={Upload} value={submittedCount} label="Ready for review" />}
        actions={
          <Button variant="secondary" size="sm" onClick={refreshSubmissions} disabled={refreshing}>
            <RefreshCw className={cn('w-4 h-4', refreshing && 'animate-spin')} /> Refresh
          </Button>
        }
      />
      {teams.length === 0 ? (
        <Card><EmptyState icon={Upload} title={emptyTitle} /></Card>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <SegmentedTabs
              layoutGroupId={layoutGroupId}
              value={filter}
              onChange={setFilter}
              options={[
                { v: 'Submitted', t: `Submitted (${submittedCount})` },
                { v: 'Missing', t: `Missing (${missingCount})` },
                { v: 'Reviewed', t: `Reviewed (${reviewedCount})` },
                { v: 'All', t: `All ${statLabel} (${teams.length})` },
              ]}
            />
          </div>
          {filtered.length === 0 ? (
            <Card>
              <EmptyState
                icon={Upload}
                title={filter === 'Submitted' ? 'No submissions waiting for review' : `No teams in "${filter}"`}
                description={
                  filter === 'Submitted'
                    ? 'Teams will appear here as soon as students submit their repository, APK/AAB, or documentation.'
                    : undefined
                }
                action={
                  filter === 'Submitted' && missingCount > 0 ? (
                    <Button size="sm" variant="secondary" onClick={() => setFilter('Missing')}>
                      View missing ({missingCount})
                    </Button>
                  ) : null
                }
              />
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filtered.map((t) => <SubmissionReviewCard key={t.id} team={t} />)}
            </div>
          )}
        </>
      )}
    </>
  );
}

export function MentorSubmissions() {
  const { user, workspace } = useApp();
  const teams = workspace.teams.filter((t) => t.mentorId === user?.id);
  return (
    <SubmissionsReviewSection
      title="Submission Reviews"
      teams={teams}
      emptyTitle="No teams assigned yet"
      statLabel="teams"
      layoutGroupId="mentorSubFilter"
    />
  );
}

export function DeptHeadOverview() {
  const { user, workspace, setWorkspace, hydrateWorkspace, myMentor, exportCsv, say } = useApp();
  const [refreshing, setRefreshing] = useState(false);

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
  const dept = user?.dept || workspace.departments[0]?.id || 'IT';
  const teams = workspace.teams.filter((t) => t.dept === dept);
  const teamIds = new Set(teams.map((t) => t.id));
  const mentors = workspace.mentors.filter((m) => m.dept === dept);
  const mentorOptions = [...new Set((mentors.length ? mentors : workspace.mentors).map((m) => m.name))];
  const escT = workspace.tickets.filter((t) => teamIds.has(t.teamId) && t.status === 'Escalated');

  return (
    <>
      <PageHeader
        title={`${dept} Department`}
        stats={
          <>
            <StatCard icon={Folder} value={teams.length} label={`${dept} Teams`} />
            <StatCard icon={Users} value={mentors.length} label={`${dept} Mentors`} />
            <StatCard icon={Zap} value={escT.length} label="Escalated tickets" />
          </>
        }
        actions={
          <DownloadProgressButton onDownload={(onP) => exportCsv('teams', {}, onP)}>
            <Download className="w-4 h-4" /> Export {dept} CSV
          </DownloadProgressButton>
        }
      />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <Card>
          <h2 className="font-semibold text-base mb-3">{dept} Teams & Progress</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left min-w-[480px]">
              <thead>
                <tr className="text-xs text-[var(--mut)] border-b border-[var(--border)]">
                  <th className="py-2 pr-3 font-medium">Team</th>
                  <th className="py-2 pr-3 font-medium">Mentor</th>
                  <th className="py-2 pr-3 font-medium">Progress</th>
                  <th className="py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {teams.map((t) => (
                  <tr key={t.id}>
                    <td className="py-2.5 pr-3 font-semibold">{t.id} · {t.name}</td>
                    <td className="py-2.5 pr-3">{myMentor(t)?.name || '—'}</td>
                    <td className="py-2.5 pr-3 tabular-nums">{t.progress}%</td>
                    <td className="py-2.5"><StatusPill status={t.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold text-base">Escalated Tickets</h2>
            <Button size="sm" variant="secondary" onClick={refreshTickets} disabled={refreshing}>
              <RefreshCw className={cn('w-3.5 h-3.5', refreshing && 'animate-spin')} /> Refresh
            </Button>
          </div>
          {escT.length === 0 ? (
            <EmptyState icon={Zap} title="No escalated tickets" />
          ) : (
            escT.map((t) => (
              <div key={t.id} className="p-3 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] space-y-2">
                <div><b>{t.id} · {t.title}</b><div className="text-xs text-[var(--mut)]">{t.desc}</div></div>
                <div className="flex flex-wrap gap-2 items-center">
                  {mentorOptions.length > 0 && (
                    <FilterMenu
                      label="Assign"
                      value={t.assignedTo || mentorOptions[0]}
                      options={mentorOptions}
                      onSelect={async (to) => {
                        try {
                          const u = await api(`/tickets/${t.id}/reassign`, { method: 'POST', body: JSON.stringify({ assignedTo: to }) });
                          setWorkspace((p) => ({ ...p, tickets: p.tickets.map((x) => (x.id === t.id ? u : x)) }));
                          say(`Reassigned to ${to}`);
                        } catch (err) {
                          say(err.message, 'error');
                        }
                      }}
                    />
                  )}
                  <Button
                    size="sm"
                    onClick={async () => {
                      try {
                        const u = await api(`/tickets/${t.id}/resolve`, { method: 'POST' });
                        setWorkspace((p) => ({ ...p, tickets: p.tickets.map((x) => (x.id === t.id ? u : x)) }));
                        say('Resolved');
                      } catch (err) {
                        say(err.message, 'error');
                      }
                    }}
                  >
                    Resolve
                  </Button>
                </div>
              </div>
            ))
          )}
        </Card>
      </div>
    </>
  );
}

export function DeptHeadSubmissions() {
  const { user, workspace } = useApp();
  const dept = user?.dept || workspace.departments[0]?.id || 'IT';
  const teams = workspace.teams.filter((t) => t.dept === dept);
  return (
    <SubmissionsReviewSection
      title={`${dept} Submission Reviews`}
      teams={teams}
      emptyTitle="No teams in department yet"
      statLabel="teams"
      layoutGroupId="hodSubFilter"
    />
  );
}

export function DeptHeadMonitoring() {
  const { user, workspace } = useApp();
  const dept = user?.dept || workspace.departments[0]?.id || 'IT';
  const teams = workspace.teams.filter((t) => t.dept === dept);
  const [teamId, setTeamId] = useState(teams[0]?.id || '');
  const selTeam = teams.find((t) => t.id === teamId) || teams[0];
  return (
    <>
      <PageHeader title={`${dept} Milestones`} stats={<StatCard icon={TrendingUp} value={teams.length} label="Department teams" />} />
      <Card className="space-y-3">
        <SelectField
          label="Team"
          value={selTeam?.id || ''}
          onValueChange={setTeamId}
          options={teams.map((t) => ({ v: t.id, t: `${t.id} · ${t.name}` }))}
        />
        {selTeam ? <MilestoneReviewBlock team={selTeam} /> : <EmptyState icon={Folder} title="No teams yet" />}
      </Card>
    </>
  );
}
