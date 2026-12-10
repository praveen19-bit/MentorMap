import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  BarChart3,
  Bell,
  Download,
  FileText,
  Folder,
  Inbox,
  Plus,
  Search,
  Settings,
  Shield,
  TrendingUp,
  Upload,
  User,
  Users,
  Zap,
} from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { api, downloadFile } from '../lib/api.js';
import { atRiskReasons, cn, fmtDate, fmtHist, isAtRisk, sortProblems } from '../lib/utils.js';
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
  ProgressRing,
  SelectField,
  StatCard,
  StatusPill,
  Textarea,
} from '../components/ui.jsx';
import {
  CopyLinkPill,
  DownloadProgressButton,
  LikeButton,
  MessageComposer,
  OdometerNumber,
  SegmentedTabs,
  SkeletonCard,
  SkeletonTableRows,
  ToggleSwitch,
  TrashDeleteButton,
} from '../components/MotionPrimitives.jsx';
import { TeamCardsGrid, TicketKanbanBoard } from '../components/RedesignedWidgets.jsx';
import { MilestoneReviewBlock } from './MentorAndHodViews.jsx';
import { ResourcesView } from './StudentViews.jsx';

export function AdminOverview() {
  const { workspace, go, exportCsv, setActivityOpen, say } = useApp();
  const [ov, setOv] = useState(null);
  const [err, setErr] = useState(false);
  const [chartCount, setChartCount] = useState(8);
  const [purgeRunning, setPurgeRunning] = useState(false);
  const [purgeResult, setPurgeResult] = useState(null);
  const [purgeOpen, setPurgeOpen] = useState(false);

  const load = () => {
    setErr(false);
    api('/overview')
      .then((d) => setOv(d))
      .catch((e) => {
        setErr(true);
        say(e.message || 'Could not load overview', 'error');
      });
  };

  useEffect(() => {
    load();
  }, []);

  if (!ov) {
    return (
      <>
        <PageHeader title={<>Portal<br className="hidden md:inline" /> Overview</>} />
        {err ? (
          <Card>
            <EmptyState
              icon={BarChart3}
              title="Could not load overview"
              description="Check your connection and try again."
              action={<Button size="sm" onClick={load}>Retry</Button>}
            />
          </Card>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-[1.55fr_1fr] gap-4">
            <SkeletonCard lines={4} />
            <SkeletonCard lines={3} />
          </div>
        )}
      </>
    );
  }

  const submitted = workspace.teams.filter((x) => x.submission && ['Submitted', 'Accepted'].includes(x.submission.status)).length;
  const subRate = workspace.teams.length ? Math.round((submitted / workspace.teams.length) * 100) : 0;
  const avgProg = workspace.teams.length
    ? Math.round(workspace.teams.reduce((a, t) => a + Number(t.progress || 0), 0) / workspace.teams.length)
    : 0;
  const atRiskCount = ov.at_risk_count ?? (Array.isArray(ov.at_risk_teams) ? ov.at_risk_teams.length : Number(ov.at_risk_teams || 0));
  const dist = workspace.milestones.map((m, i) => {
    const n = workspace.teams.filter((x) => x.milestone === m.name).length;
    return {
      name: m.name,
      weight: m.weight,
      n,
      pct: workspace.teams.length ? Math.round((n / workspace.teams.length) * 100) : 0,
      color: ['#5BA8F0', '#A8D83A', '#F47F5E', '#13171A'][i % 4],
    };
  });

  const ticketStatuses = [...new Set(workspace.tickets.map((t) => t.status))];
  const hotTeams = workspace.teams.slice(0, 6);
  const chartTeams = workspace.teams.slice(0, chartCount);

  // Build smooth Solvik SVG curve for team progress
  const W = 680;
  const H = 175;
  const padL = 36;
  const padR = 14;
  const padT = 14;
  const padB = 26;
  const pts = chartTeams.map((t, i) => {
    const x = chartTeams.length > 1 ? padL + (i * (W - padL - padR)) / (chartTeams.length - 1) : padL;
    const y = H - padB - (Math.min(100, Math.max(0, Number(t.progress || 0))) / 100) * (H - padT - padB);
    return [x, y];
  });
  let curvePath = '';
  if (pts.length) {
    curvePath = `M${pts[0][0]} ${pts[0][1]}`;
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1];
      const [bx, by] = pts[i];
      const mx = (ax + bx) / 2;
      curvePath += ` C${mx} ${ay} ${mx} ${by} ${bx} ${by}`;
    }
  }

  return (
    <>
      <PageHeader
        title={<>Portal<br className="hidden md:inline" /> Overview</>}
        stats={
          <>
            <StatCard icon={Users} value={Number(ov.total_students).toLocaleString()} label="Total students" />
            <StatCard icon={Folder} value={ov.total_teams} label="Teams of 4" />
            <StatCard
              icon={Zap}
              value={ov.open_tickets}
              label="Open tickets"
              badge={<span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--coral)] text-[#13171A]">{ov.escalated_tickets} escalated</span>}
            />
            <StatCard icon={BarChart3} value={`${subRate}%`} label="Submission rate" />
          </>
        }
        actions={
          <DownloadProgressButton onDownload={(onP) => exportCsv('teams', {}, onP)}>
            <Download className="w-4 h-4" /> Export CSV
          </DownloadProgressButton>
        }
      />

      {/* Top Row: Solvik .g-ov (1.55fr left + 1fr dark hot-cards right) */}
      <div className="grid grid-cols-1 xl:grid-cols-[1.55fr_1fr] gap-4 items-start">
        <div className="space-y-4">
          {/* Progress Curve Card */}
          <Card className="space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h2 className="text-base font-medium">Team Progress</h2>
              <div className="flex items-center gap-2">
                <SegmentedTabs
                  layoutGroupId="overviewChartCount"
                  value={String(chartCount)}
                  onChange={(n) => setChartCount(Number(n))}
                  options={[6, 8, 12].map((n) => ({ v: String(n), t: `${n}T` }))}
                />
                <button
                  type="button"
                  onClick={() => go('adm_monitoring')}
                  aria-label="Open monitoring"
                  className="w-9 h-9 rounded-full border border-[var(--border)] grid place-items-center hover:bg-[var(--track)] cursor-pointer"
                >
                  ↗
                </button>
              </div>
            </div>

            <div className="text-3xl md:text-4xl font-medium tabular-nums leading-none">
              <OdometerNumber value={avgProg} suffix="%" />{' '}
              <small className="text-xs text-[var(--mut)] font-normal ml-1">average progress across {ov.total_teams} teams</small>
            </div>

            {pts.length > 0 && (
              <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label="Team progress chart">
                <defs>
                  <linearGradient id="mdcpChartGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#F47F5E" stopOpacity="0.28" />
                    <stop offset="100%" stopColor="#F47F5E" stopOpacity="0" />
                  </linearGradient>
                </defs>
                {[0, 50, 100].map((v) => {
                  const y = H - padB - (v / 100) * (H - padT - padB);
                  return (
                    <g key={v}>
                      <line x1={padL} x2={W - padR} y1={y} y2={y} stroke="currentColor" opacity="0.14" strokeDasharray="3 4" />
                      <text x="0" y={y + 4} fontSize="11" fill="currentColor" opacity="0.65">{v}%</text>
                    </g>
                  );
                })}
                <motion.path
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.6 }}
                  d={`${curvePath} L${pts[pts.length - 1][0]} ${H - padB} L${pts[0][0]} ${H - padB} Z`}
                  fill="url(#mdcpChartGrad)"
                />
                <motion.path
                  key={`curve-${chartCount}`}
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
                  d={curvePath}
                  fill="none"
                  stroke="#F47F5E"
                  strokeWidth="3"
                  strokeLinecap="round"
                />
                {chartTeams.map((t, i) => (
                  <text key={t.id} x={pts[i][0]} y={H - 6} fontSize="11" textAnchor="middle" fill="currentColor" opacity="0.7">
                    {t.id}
                  </text>
                ))}
              </svg>
            )}
          </Card>

          {/* .sub2: Sage Ring Card + Stage Mix Card */}
          <div className="grid grid-cols-1 md:grid-cols-[1fr_1.25fr] gap-4">
            <Card className="qcard-surface flex flex-col items-center text-center justify-between gap-4">
              <div className="w-full flex items-center justify-between">
                <h2 className="text-base font-medium">Portal health</h2>
              </div>
              <ProgressRing percent={Math.max(avgProg, subRate)} size={152} />
              <div className="w-full flex justify-around text-xs">
                <div><span className="text-[var(--mut)] block">Teams</span><b className="text-sm tabular-nums">{ov.total_teams}</b></div>
                <div><span className="text-[var(--mut)] block">At risk</span><b className="text-sm tabular-nums">{atRiskCount}</b></div>
                <div><span className="text-[var(--mut)] block">Overdue</span><b className="text-sm tabular-nums">{ov.overdue_tasks}</b></div>
              </div>
            </Card>

            <Card className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-medium">Teams by milestone</h2>
                <button
                  type="button"
                  onClick={() => go('adm_monitoring')}
                  aria-label="Open monitoring"
                  className="w-9 h-9 rounded-full border border-[var(--border)] grid place-items-center hover:bg-[var(--track)] cursor-pointer"
                >
                  ↗
                </button>
              </div>
              <div className="text-2xl font-medium tabular-nums">
                {ov.total_teams} <small className="text-xs text-[var(--mut)] font-normal">teams across {dist.length} stages</small>
              </div>
              <div className="flex gap-1 h-10 my-2">
                {dist.map((m) => (
                  <div
                    key={m.name}
                    style={{ flex: Math.max(m.n, 0.3), backgroundColor: m.color }}
                    className="rounded-xl"
                    title={`${m.name}: ${m.n}`}
                  />
                ))}
              </div>
              <div className="divide-y divide-[var(--border)] text-xs">
                {dist.map((m) => (
                  <div key={m.name} className="grid grid-cols-[14px_1fr_42px_38px] items-center gap-2 py-2">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: m.color }} />
                    <span className="truncate">{m.name}</span>
                    <b className="text-right tabular-nums">{m.n}</b>
                    <span className="text-right text-[var(--mut)] tabular-nums">{m.pct}%</span>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </div>

        {/* Right Column: Hot / Active Teams in Solvik Dark Cards */}
        <Card className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-medium">Teams snapshot</h2>
            <Button size="sm" variant="secondary" onClick={() => go('adm_teams')}>View all</Button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {hotTeams.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => go('adm_teams')}
                className="dcard text-left cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2 text-xs opacity-85">
                  <span>{t.id} · {t.dept}</span>
                  <StatusPill status={t.status} />
                </div>
                <h3 className="text-lg font-medium mt-2.5 leading-snug line-clamp-2">{t.name}</h3>
                <div className="text-xs opacity-75 mt-1 truncate">{t.milestone}</div>
                <div className="mt-auto pt-3 flex items-end justify-between">
                  <div>
                    <b className="text-xl font-medium tabular-nums block leading-none">{t.progress}%</b>
                    <span className="text-[11px] opacity-80">progress</span>
                  </div>
                  <Avatar label={t.dept.slice(0, 3).toUpperCase()} />
                </div>
              </button>
            ))}
          </div>
        </Card>
      </div>

      {/* Bottom Row: Solvik .g3 (Departments Leaderboard + Action Ops + Recent Activity) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mt-4 items-start">
        <Card className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-medium">Departments</h2>
            <span className="text-xs text-[var(--mut)]">{workspace.departments.length} total</span>
          </div>
          {workspace.departments.map((d, i) => {
            const pct = ov.total_teams ? Math.min(100, Math.round((d.teams / ov.total_teams) * 100)) : 0;
            return (
              <div
                key={d.id}
                className={cn(
                  'grid grid-cols-[16px_40px_minmax(0,1fr)] items-center gap-2.5 p-2 rounded-2xl',
                  i === 0 && 'bg-[var(--surface-muted)]',
                )}
              >
                <span className="text-xs text-[var(--mut)] tabular-nums">{i + 1}</span>
                <Avatar label={d.id.slice(0, 4).toUpperCase()} title={d.name} />
                <div className="min-w-0">
                  <div className="flex justify-between gap-2 text-sm font-medium">
                    <span className="truncate">{d.name}</span>
                    <span className="shrink-0 tabular-nums">{d.teams}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[var(--track)] overflow-hidden my-1">
                    <div className="h-full bar-grow" style={{ width: `${pct}%`, backgroundColor: i === 0 ? 'var(--coral)' : 'var(--ink)' }} />
                  </div>
                  <span className="text-xs text-[var(--mut)] block truncate">Head: {d.head}</span>
                </div>
              </div>
            );
          })}
        </Card>

        <Card className="space-y-3">
          <h2 className="text-base font-medium">Tickets &amp; Portal Ops</h2>
          {ticketStatuses.length === 0 ? (
            <EmptyState icon={Inbox} title="No tickets yet" description="Support tickets will appear here." />
          ) : (
            <div className="space-y-2">
              {ticketStatuses.map((s) => (
                <div key={s} className="flex items-center justify-between text-sm">
                  <span>{s}</span>
                  <b className="tabular-nums">{workspace.tickets.filter((t) => t.status === s).length}</b>
                </div>
              ))}
            </div>
          )}
          <div className="pt-2 border-t border-[var(--border)] space-y-2">
            <div className="text-xs text-[var(--mut)]">Quick admin actions</div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => go('adm_users')}>Users &amp; passwords</Button>
              <Button size="sm" variant="danger" disabled={purgeRunning} onClick={() => setPurgeOpen(true)}>
                {purgeRunning ? 'Cleaning…' : 'Clean up demo'}
              </Button>
            </div>
            {purgeResult && (
              <div className="text-xs text-[var(--mut)]">Removed {purgeResult.total_deleted} demo item(s).</div>
            )}
          </div>
        </Card>

        <Card className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-medium">Recent activity</h2>
            <button
              type="button"
              onClick={() => setActivityOpen(true)}
              aria-label="Open activity"
              className="w-9 h-9 rounded-full border border-[var(--border)] grid place-items-center hover:bg-[var(--track)] cursor-pointer"
            >
              ↗
            </button>
          </div>
          {workspace.auditLogs.length === 0 ? (
            <EmptyState icon={Inbox} title="No recent activity" />
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {workspace.auditLogs.slice(0, 5).map((l, idx) => (
                <div key={idx} className="flex items-start gap-2.5 py-2 text-xs">
                  <Avatar label={l.actor?.slice(0, 2).toUpperCase() || 'SY'} className="w-8 h-8 text-[10px]" />
                  <div className="min-w-0">
                    <div><b>{l.actor}</b> {l.action}</div>
                    <div className="text-[var(--mut)] truncate">{l.summary}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Modal
        open={purgeOpen}
        onOpenChange={setPurgeOpen}
        title="Clean up demo data"
        description="This permanently deletes demo seed rows left over from initial setup. Real college data is never touched."
      >
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setPurgeOpen(false)}>Cancel</Button>
          <Button
            variant="danger"
            disabled={purgeRunning}
            onClick={async () => {
              setPurgeOpen(false);
              setPurgeRunning(true);
              try {
                const d = await api('/admin/purge-demo-data', { method: 'POST' });
                setPurgeResult(d);
                say(`Demo data cleaned up — ${d.total_deleted} item(s) removed`);
              } catch (err) {
                say(err.message || 'Clean-up failed', 'error');
              } finally {
                setPurgeRunning(false);
              }
            }}
          >
            Delete demo data
          </Button>
        </div>
      </Modal>
    </>
  );
}

export function AdminStudents() {
  const { workspace, hydrateWorkspace, exportCsv, exportIncludePhone, setExportIncludePhone, say } = useApp();
  const [q, setQ] = useState('');
  const [dept, setDept] = useState('All');
  const [year, setYear] = useState('All');
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ items: [], total: 0, page: 1 });
  const [loading, setLoading] = useState(true);

  const [editStudent, setEditStudent] = useState(null);
  const [addOpen, setAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importPreview, setImportPreview] = useState(null);

  const load = (nextPage = page) => {
    setLoading(true);
    const params = new URLSearchParams({ q: q.trim(), dept, year, page: String(nextPage), page_size: '10' });
    api('/students?' + params.toString())
      .then((d) => {
        setData({ items: d.items || [], total: d.total || 0, page: d.page || nextPage });
      })
      .catch((e) => say(e.message || 'Could not load students', 'error'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    const t = setTimeout(() => load(1), 200);
    return () => clearTimeout(t);
  }, [q, dept, year]);

  const pages = Math.max(1, Math.ceil((data.total || 0) / 10));
  const depts = ['All', ...workspace.departments.map((d) => d.id)];
  const years = [
    { v: 'All', t: 'All years' },
    { v: '1', t: 'Year 1' },
    { v: '2', t: 'Year 2' },
    { v: '3', t: 'Year 3' },
    { v: '4', t: 'Year 4' },
  ];

  return (
    <>
      <PageHeader
        title="Student Directory"
        stats={<StatCard icon={Users} value={loading && !data.total ? '…' : Number(data.total).toLocaleString()} label="Students" />}
        actions={
          <>
            <Button variant="secondary" onClick={() => { setImportPreview(null); setImportOpen(true); }}>
              <Upload className="w-4 h-4" /> Import CSV
            </Button>
            <DownloadProgressButton variant="secondary" onDownload={(onP) => exportCsv('students', { q, dept, year }, onP)}>
              <Download className="w-4 h-4" /> Export
            </DownloadProgressButton>
            <Button onClick={() => { setEditStudent(null); setAddOpen(true); }}>
              <Plus className="w-4 h-4" /> Add student
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="flex items-center gap-2 px-3.5 min-h-[44px] rounded-full bg-[var(--surface)] border border-[var(--border)] flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-[var(--mut)]" />
          <input
            type="search"
            value={q}
            onChange={(e) => { setQ(e.target.value); setPage(1); }}
            placeholder="Search name or ID…"
            className="w-full bg-transparent outline-none text-base md:text-sm"
          />
        </div>
        <FilterMenu label="Dept" value={dept} options={depts} onSelect={(v) => { setDept(v); setPage(1); }} />
        <FilterMenu label="Year" value={year} options={years} onSelect={(v) => { setYear(v); setPage(1); }} />
        <ToggleSwitch
          checked={exportIncludePhone}
          onCheckedChange={setExportIncludePhone}
          label="Include phone"
          className="py-1.5 px-3"
        />
      </div>

      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left min-w-[560px]">
            <thead>
              <tr className="text-xs text-[var(--mut)] border-b border-[var(--border)]">
                <th className="py-2 pr-3 font-medium">ID</th>
                <th className="py-2 pr-3 font-medium">Student</th>
                <th className="py-2 pr-3 font-medium">Dept / Year</th>
                <th className="py-2 pr-3 font-medium">Team</th>
                <th className="py-2 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {loading && data.items.length === 0 ? (
                <SkeletonTableRows rows={6} cols={5} />
              ) : data.items.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-xs text-[var(--mut)]">
                    No students match.
                  </td>
                </tr>
              ) : (
                data.items.map((s) => (
                  <tr key={s.id}>
                    <td className="py-2.5 pr-3 tabular-nums">{s.id}</td>
                    <td className="py-2.5 pr-3">
                      <b>{s.name}</b>
                      <div className="text-xs text-[var(--mut)]">{s.email}</div>
                    </td>
                    <td className="py-2.5 pr-3">{s.dept} · Y{s.year} {s.section}</td>
                    <td className="py-2.5 pr-3">
                      {s.teamId ? <span className="px-2.5 py-0.5 rounded-full text-xs bg-[var(--surface-muted)] border border-[var(--border)]">{s.teamId}</span> : <StatusPill status="Missing" />}
                    </td>
                    <td className="py-2.5 text-right">
                      <Button size="sm" variant="secondary" onClick={() => { setEditStudent(s); setAddOpen(true); }}>Edit</Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between gap-2 pt-3 mt-3 border-t border-[var(--border)]">
          <span className="text-xs text-[var(--mut)] tabular-nums">Page {data.page} of {pages} · {Number(data.total).toLocaleString()} students</span>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" disabled={data.page <= 1} onClick={() => { const np = data.page - 1; setPage(np); load(np); }}>Prev</Button>
            <Button size="sm" variant="secondary" disabled={data.page >= pages} onClick={() => { const np = data.page + 1; setPage(np); load(np); }}>Next</Button>
          </div>
        </div>
      </Card>

      <StudentModal
        open={addOpen}
        onOpenChange={setAddOpen}
        student={editStudent}
        departments={workspace.departments}
        onSaved={async () => {
          await hydrateWorkspace();
          load(data.page);
        }}
      />

      <Modal open={importOpen} onOpenChange={setImportOpen} title="Import Students (CSV / Excel)" description="Upload a roster file to preview and confirm." wide>
        {!importPreview ? (
          <div className="space-y-3">
            <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--mut)]">
              <span>Choose .csv or .xlsx file</span>
              <input
                type="file"
                accept=".csv,.xlsx,.xls"
                className="w-full px-3 py-2.5 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-xs text-[var(--ink)]"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    const fd = new FormData();
                    fd.append('file', file);
                    const res = await api('/students/import/preview', { method: 'POST', body: fd });
                    setImportPreview(res);
                  } catch (err) {
                    say(err.message, 'error');
                  }
                }}
              />
            </label>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="text-xs font-semibold">
              {importPreview.valid_count} valid · {importPreview.error_count} row error(s)
            </div>
            <div className="max-h-60 overflow-y-auto overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[var(--mut)]">
                    <th className="py-1.5 pr-2">Row</th>
                    <th className="py-1.5 pr-2">ID</th>
                    <th className="py-1.5 pr-2">Name</th>
                    <th className="py-1.5">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {(importPreview.rows || []).map((r) => (
                    <tr key={r.row}>
                      <td className="py-1.5 pr-2">{r.row}</td>
                      <td className="py-1.5 pr-2">{r.id}</td>
                      <td className="py-1.5 pr-2">{r.name}</td>
                      <td className="py-1.5"><StatusPill status={r.error ? 'Rejected' : 'Active'} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setImportPreview(null)}>Back</Button>
              <Button
                onClick={async () => {
                  try {
                    const d = await api(`/students/import/confirm/${importPreview.batch_id}`, { method: 'POST' });
                    setImportOpen(false);
                    setImportPreview(null);
                    await hydrateWorkspace();
                    load(1);
                    say(`Imported ${d.imported} student(s)`);
                  } catch (err) {
                    say(err.message, 'error');
                  }
                }}
              >
                Confirm {importPreview.valid_count} valid rows
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

function StudentModal({ open, onOpenChange, student, departments, onSaved }) {
  const { say } = useApp();
  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [dept, setDept] = useState(departments[0]?.id || 'IT');
  const [year, setYear] = useState('1');
  const [section, setSection] = useState('A');

  useEffect(() => {
    setId(student?.id || '');
    setName(student?.name || '');
    setEmail(student?.email || '');
    setPhone(student?.phone || '');
    setDept(student?.dept || departments[0]?.id || 'IT');
    setYear(String(student?.year || 1));
    setSection(student?.section || 'A');
  }, [student, open, departments]);

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={student ? 'Edit student' : 'Add student'} description="Student profile & department assignment.">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            const payload = { id, name, email, phone, dept, year: Number(year), section };
            if (student) await api(`/students/${student.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
            else await api('/students', { method: 'POST', body: JSON.stringify(payload) });
            onOpenChange(false);
            say('Student saved');
            await onSaved();
          } catch (err) {
            say(err.message, 'error');
          }
        }}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input label="USN / ID" value={id} onChange={(e) => setId(e.target.value)} readOnly={!!student} required />
          <Input label="Full name" value={name} onChange={(e) => setName(e.target.value)} required />
          <Input label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <Input label="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <SelectField label="Dept" value={dept} onValueChange={setDept} options={departments.map((d) => d.id)} />
          <Input label="Year" type="number" min="1" max="4" value={year} onChange={(e) => setYear(e.target.value)} />
        </div>
        <Input label="Section" value={section} onChange={(e) => setSection(e.target.value)} />
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="submit">Save</Button>
        </div>
      </form>
    </Modal>
  );
}

export function AdminUsers() {
  const { workspace, say } = useApp();
  const [q, setQ] = useState('');
  const [data, setData] = useState({ items: [], total: 0, page: 1 });
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);

  const [uName, setUName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uRole, setURole] = useState('student');
  const [uDept, setUDept] = useState(workspace.departments[0]?.id || 'IT');

  const load = (page = 1) => {
    setLoading(true);
    api('/admin/users?' + new URLSearchParams({ q: q.trim(), page: String(page), page_size: '10' }).toString())
      .then((d) => setData({ items: d.items || [], total: d.total || 0, page: d.page || page }))
      .catch((e) => say(e.message || 'Could not load users', 'error'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    const t = setTimeout(() => load(1), 200);
    return () => clearTimeout(t);
  }, [q]);

  const pages = Math.max(1, Math.ceil((data.total || 0) / 10));

  return (
    <>
      <PageHeader
        title="User Accounts"
        stats={<StatCard icon={Users} value={loading && !data.total ? '…' : Number(data.total).toLocaleString()} label="Users" />}
        actions={<Button onClick={() => setCreateOpen(true)}><Plus className="w-4 h-4" /> Create user</Button>}
      />

      <div className="flex items-center gap-2 px-3.5 min-h-[44px] rounded-full bg-[var(--surface)] border border-[var(--border)] mb-4">
        <Search className="w-4 h-4 text-[var(--mut)]" />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search name, login, ID, or role…"
          className="w-full bg-transparent outline-none text-base md:text-sm"
        />
      </div>

      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left min-w-[680px]">
            <thead>
              <tr className="text-xs text-[var(--mut)] border-b border-[var(--border)]">
                <th className="py-2 pr-3 font-medium">ID</th>
                <th className="py-2 pr-3 font-medium">User</th>
                <th className="py-2 pr-3 font-medium">Role</th>
                <th className="py-2 pr-3 font-medium">Dept</th>
                <th className="py-2 pr-3 font-medium">Status</th>
                <th className="py-2 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {loading && data.items.length === 0 ? (
                <SkeletonTableRows rows={6} cols={6} />
              ) : data.items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-xs text-[var(--mut)]">
                    No users match.
                  </td>
                </tr>
              ) : (
                data.items.map((u) => (
                  <tr key={u.id}>
                    <td className="py-2.5 pr-3 tabular-nums">{u.id}</td>
                    <td className="py-2.5 pr-3">
                      <b>{u.name}</b>
                      <div className="text-xs text-[var(--mut)]">{u.email}</div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <FilterMenu
                        value={u.role}
                        options={['student', 'mentor', 'department_head', 'admin']}
                        onSelect={async (role) => {
                          try {
                            await api(`/admin/users/${u.id}`, { method: 'PATCH', body: JSON.stringify({ role }) });
                            say('Role updated');
                            load(data.page);
                          } catch (err) {
                            say(err.message, 'error');
                          }
                        }}
                      />
                    </td>
                    <td className="py-2.5 pr-3">{u.dept || '—'}</td>
                    <td className="py-2.5 pr-3"><StatusPill status={u.is_active ? 'Active' : 'Inactive'} /></td>
                    <td className="py-2.5 text-right">
                      <div className="flex justify-end gap-1.5 flex-wrap">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={async () => {
                            try {
                              await api(`/admin/users/${u.id}/reset-password`, { method: 'POST', body: JSON.stringify({}) });
                              say(`Password reset for ${u.name}`);
                            } catch (err) {
                              say(err.message, 'error');
                            }
                          }}
                        >
                          Reset password
                        </Button>
                        <Button
                          size="sm"
                          variant={u.is_active ? 'secondary' : 'primary'}
                          onClick={async () => {
                            try {
                              await api(`/admin/users/${u.id}`, { method: 'PATCH', body: JSON.stringify({ is_active: !u.is_active }) });
                              say(u.is_active ? 'Deactivated' : 'Activated');
                              load(data.page);
                            } catch (err) {
                              say(err.message, 'error');
                            }
                          }}
                        >
                          {u.is_active ? 'Deactivate' : 'Activate'}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between gap-2 pt-3 mt-3 border-t border-[var(--border)]">
          <span className="text-xs text-[var(--mut)] tabular-nums">Page {data.page} of {pages} · {Number(data.total).toLocaleString()} users</span>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" disabled={data.page <= 1} onClick={() => load(data.page - 1)}>Prev</Button>
            <Button size="sm" variant="secondary" disabled={data.page >= pages} onClick={() => load(data.page + 1)}>Next</Button>
          </div>
        </div>
      </Card>

      <Modal open={createOpen} onOpenChange={setCreateOpen} title="Create user">
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api('/admin/users', { method: 'POST', body: JSON.stringify({ name: uName, email: uEmail, role: uRole, dept: uDept }) });
              setUName('');
              setUEmail('');
              setCreateOpen(false);
              say('User created');
              load(1);
            } catch (err) {
              say(err.message, 'error');
            }
          }}
        >
          <Input label="Full name" value={uName} onChange={(e) => setUName(e.target.value)} required />
          <Input label="Username / Email" value={uEmail} onChange={(e) => setUEmail(e.target.value)} required />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <SelectField label="Role" value={uRole} onValueChange={setURole} options={['student', 'mentor', 'department_head', 'admin']} />
            <SelectField label="Department" value={uDept} onValueChange={setUDept} options={workspace.departments.map((d) => d.id)} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit">Create user</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function AdminMentorsDepts() {
  const { workspace, setWorkspace, exportCsv, say } = useApp();
  const heads = [...new Set(workspace.departments.map((d) => d.head).filter(Boolean))];
  return (
    <>
      <PageHeader
        title="Mentors & Departments"
        stats={
          <>
            <StatCard icon={Shield} value={workspace.mentors.length} label="Mentors" />
            <StatCard icon={Folder} value={workspace.departments.length} label="Departments" />
          </>
        }
        actions={
          <DownloadProgressButton variant="secondary" onDownload={(onP) => exportCsv('mentors', {}, onP)}>
            <Download className="w-4 h-4" /> Export mentors
          </DownloadProgressButton>
        }
      />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <Card>
          <h2 className="font-semibold text-base mb-3">Mentors & workload</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left min-w-[420px]">
              <thead>
                <tr className="text-xs text-[var(--mut)] border-b border-[var(--border)]">
                  <th className="py-2 pr-3 font-medium">Mentor</th>
                  <th className="py-2 pr-3 font-medium">Dept</th>
                  <th className="py-2 pr-3 font-medium">Workload</th>
                  <th className="py-2 font-medium">Tickets</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {workspace.mentors.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2.5 pr-3 font-semibold">{m.name}</td>
                    <td className="py-2.5 pr-3">{m.dept}</td>
                    <td className="py-2.5 pr-3 tabular-nums">{m.assignedTeams}/{m.maxTeams}</td>
                    <td className="py-2.5 tabular-nums">{m.openTickets}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="space-y-3">
          <h2 className="font-semibold text-base">Departments & head assignment</h2>
          {workspace.departments.map((d) => (
            <div key={d.id} className="flex items-center justify-between gap-2 py-2 border-t border-[var(--border)] first:border-0 flex-wrap">
              <div>
                <b className="text-sm">{d.id} · {d.name}</b>
                <div className="text-xs text-[var(--mut)]">{d.teams} teams</div>
              </div>
              <FilterMenu
                label="Head"
                value={d.head}
                options={heads}
                onSelect={async (head) => {
                  try {
                    await api(`/departments/${d.id}/head`, { method: 'PATCH', body: JSON.stringify({ head }) });
                    setWorkspace((p) => ({
                      ...p,
                      departments: p.departments.map((x) => (x.id === d.id ? { ...x, head } : x)),
                    }));
                    say('Head updated');
                  } catch (err) {
                    say(err.message, 'error');
                  }
                }}
              />
            </div>
          ))}
        </Card>
      </div>
    </>
  );
}

export function AdminTeams() {
  const { workspace, hydrateWorkspace, myMentor, myProblem, say } = useApp();
  const [q, setQ] = useState('');
  const [deptFilter, setDeptFilter] = useState('All');
  const [viewMode, setViewMode] = useState('cards');
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [editTeam, setEditTeam] = useState(null);
  const [eMentor, setEMentor] = useState('');
  const [eProb, setEProb] = useState('');
  const [eWa, setEWa] = useState('');
  const [eGh, setEGh] = useState('');
  const [name, setName] = useState('');
  const [dept, setDept] = useState(workspace.departments[0]?.id || 'IT');
  const [mnt, setMnt] = useState(workspace.mentors[0]?.id || '');
  const [ps, setPs] = useState(workspace.problems[0]?.id || '');
  const [stuQ, setStuQ] = useState('');
  const [selected, setSelected] = useState([]);

  const filteredTeams = workspace.teams.filter(
    (t) =>
      (deptFilter === 'All' || t.dept === deptFilter) &&
      (!q.trim() || `${t.id} ${t.name} ${t.milestone} ${myMentor(t)?.name || ''}`.toLowerCase().includes(q.trim().toLowerCase())),
  );
  const per = 15;
  const pages = Math.max(1, Math.ceil(filteredTeams.length / per));
  const pg = Math.min(page, pages);
  const shownTeams = filteredTeams.slice((pg - 1) * per, pg * per);

  const freeStudents = workspace.students.filter((s) => !s.teamId);
  const filteredFree = (
    stuQ.trim()
      ? freeStudents.filter((s) => `${s.name} ${s.id} ${s.dept}`.toLowerCase().includes(stuQ.trim().toLowerCase()))
      : freeStudents
  ).slice(0, 40);

  return (
    <>
      <PageHeader
        title="Teams Management"
        stats={<StatCard icon={Folder} value={filteredTeams.length} label="Teams" />}
        actions={<Button onClick={() => setCreateOpen(true)}><Plus className="w-4 h-4" /> Create team</Button>}
      />
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="flex items-center gap-2 px-3.5 min-h-[44px] rounded-full bg-[var(--surface)] border border-[var(--border)] flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-[var(--mut)]" />
          <input
            type="search"
            value={q}
            onChange={(e) => { setQ(e.target.value); setPage(1); }}
            placeholder="Search team ID, name, mentor, or milestone…"
            className="w-full bg-transparent outline-none text-base md:text-sm"
          />
        </div>
        <FilterMenu
          label="Dept"
          value={deptFilter}
          options={['All', ...workspace.departments.map((d) => d.id)]}
          onSelect={(v) => { setDeptFilter(v); setPage(1); }}
        />
        <SegmentedTabs
          layoutGroupId="adminTeamsView"
          value={viewMode}
          onChange={setViewMode}
          options={[
            { v: 'cards', t: 'Cards' },
            { v: 'table', t: 'Table' },
          ]}
        />
      </div>
      {viewMode === 'cards' ? (
        <div className="space-y-4">
          {shownTeams.length === 0 ? (
            <Card><EmptyState icon={Folder} title="No teams match." /></Card>
          ) : (
            <TeamCardsGrid
              teams={shownTeams}
              myMentor={myMentor}
              myProblem={myProblem}
              actionLabel="Edit"
              onAction={(t) => {
                setEditTeam(t);
                setEMentor(t.mentorId || '');
                setEProb(t.problemId || '');
                setEWa(t.whatsapp || '');
                setEGh(t.github || '');
              }}
            />
          )}
          <Card className="py-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-[var(--mut)] tabular-nums">Page {pg} of {pages} · {filteredTeams.length} teams</span>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" disabled={pg <= 1} onClick={() => setPage(pg - 1)}>Prev</Button>
                <Button size="sm" variant="secondary" disabled={pg >= pages} onClick={() => setPage(pg + 1)}>Next</Button>
              </div>
            </div>
          </Card>
        </div>
      ) : (
        <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left min-w-[600px]">
            <thead>
              <tr className="text-xs text-[var(--mut)] border-b border-[var(--border)]">
                <th className="py-2 pr-3 font-medium">Team</th>
                <th className="py-2 pr-3 font-medium">Dept</th>
                <th className="py-2 pr-3 font-medium">Mentor</th>
                <th className="py-2 pr-3 font-medium">Milestone</th>
                <th className="py-2 pr-3 font-medium">Progress</th>
                <th className="py-2 pr-3 font-medium">Status</th>
                <th className="py-2 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {shownTeams.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-xs text-[var(--mut)]">No teams match.</td>
                </tr>
              ) : (
                shownTeams.map((t) => (
                  <tr key={t.id}>
                    <td className="py-2.5 pr-3 font-semibold">{t.id} · {t.name}</td>
                    <td className="py-2.5 pr-3">{t.dept}</td>
                    <td className="py-2.5 pr-3">{myMentor(t)?.name || '—'}</td>
                    <td className="py-2.5 pr-3">{t.milestone}</td>
                    <td className="py-2.5 pr-3 tabular-nums">{t.progress}%</td>
                    <td className="py-2.5 pr-3"><StatusPill status={t.status} /></td>
                    <td className="py-2.5 text-right">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setEditTeam(t);
                          setEMentor(t.mentorId || '');
                          setEProb(t.problemId || '');
                          setEWa(t.whatsapp || '');
                          setEGh(t.github || '');
                        }}
                      >
                        Edit
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between gap-2 pt-3 mt-3 border-t border-[var(--border)]">
          <span className="text-xs text-[var(--mut)] tabular-nums">Page {pg} of {pages} · {filteredTeams.length} teams</span>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" disabled={pg <= 1} onClick={() => setPage(pg - 1)}>Prev</Button>
            <Button size="sm" variant="secondary" disabled={pg >= pages} onClick={() => setPage(pg + 1)}>Next</Button>
          </div>
        </div>
      </Card>
      )}

      <Modal open={createOpen} onOpenChange={setCreateOpen} title="Create team" description="Up to 4 unassigned students; duplicate membership is blocked.">
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!selected.length || selected.length > 4) return say('Select 1 to 4 students', 'error');
            try {
              const tm = await api('/teams', {
                method: 'POST',
                body: JSON.stringify({ name, dept, mentorId: mnt, problemId: ps, student_ids: selected }),
              });
              await hydrateWorkspace();
              setName('');
              setSelected([]);
              setCreateOpen(false);
              say(`Team ${tm.id} created`);
            } catch (err) {
              say(err.message, 'error');
            }
          }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Team name" value={name} onChange={(e) => setName(e.target.value)} required />
            <SelectField label="Department" value={dept} onValueChange={setDept} options={workspace.departments.map((d) => d.id)} />
            <SelectField label="Mentor" value={mnt} onValueChange={setMnt} options={workspace.mentors.map((m) => ({ v: m.id, t: m.name }))} />
            <SelectField label="Problem" value={ps} onValueChange={setPs} options={sortProblems(workspace.problems).map((p) => ({ v: p.id, t: `${p.id} · ${p.title}` }))} />
          </div>
          <div>
            <div className="flex items-center justify-between text-xs text-[var(--mut)] mb-1.5">
              <span>Select up to 4 unassigned students</span>
              <span>{freeStudents.length} available</span>
            </div>
            {freeStudents.length === 0 ? (
              <div className="p-3 rounded-xl bg-[var(--surface-muted)] text-xs text-[var(--mut)] text-center">
                All students are currently assigned to teams.
              </div>
            ) : (
              <>
                <Input value={stuQ} onChange={(e) => setStuQ(e.target.value)} placeholder="Filter unassigned students by name or ID…" />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-44 overflow-y-auto mt-2">
                  {filteredFree.map((s) => (
                    <label key={s.id} className="flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={selected.includes(s.id)}
                        onChange={(e) => setSelected((prev) => (e.target.checked ? [...prev, s.id] : prev.filter((x) => x !== s.id)))}
                      />
                      <span className="truncate">{s.name} ({s.id})</span>
                    </label>
                  ))}
                </div>
              </>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={freeStudents.length === 0}>Create team</Button>
          </div>
        </form>
      </Modal>

      <Modal open={!!editTeam} onOpenChange={(o) => !o && setEditTeam(null)} title={`Edit team ${editTeam?.id || ''}`} description={editTeam?.name}>
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api(`/teams/${editTeam.id}`, {
                method: 'PATCH',
                body: JSON.stringify({ mentorId: eMentor, problemId: eProb, whatsapp: eWa, github: eGh }),
              });
              await hydrateWorkspace();
              setEditTeam(null);
              say(`Team ${editTeam.id} updated`);
            } catch (err) {
              say(err.message, 'error');
            }
          }}
        >
          <SelectField label="Mentor" value={eMentor} onValueChange={setEMentor} options={workspace.mentors.map((m) => ({ v: m.id, t: m.name }))} />
          <SelectField label="Problem statement" value={eProb} onValueChange={setEProb} options={sortProblems(workspace.problems).map((p) => ({ v: p.id, t: `${p.id} · ${p.title}` }))} />
          <Input label="WhatsApp group URL" value={eWa} onChange={(e) => setEWa(e.target.value)} placeholder="https://chat.whatsapp.com/…" />
          <Input label="GitHub repository URL" value={eGh} onChange={(e) => setEGh(e.target.value)} placeholder="https://github.com/…" />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setEditTeam(null)}>Cancel</Button>
            <Button type="submit">Save changes</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function AdminProblems() {
  const { workspace, hydrateWorkspace, say } = useApp();
  const sorted = sortProblems(workspace.problems);
  const [editItem, setEditItem] = useState(null);
  const [open, setOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [problem, setProblem] = useState('');
  const [target, setTarget] = useState('');

  const openModal = (p = null) => {
    setEditItem(p);
    setTitle(p?.title || '');
    setProblem(p?.problem || '');
    setTarget(p?.target || '');
    setOpen(true);
  };

  return (
    <>
      <PageHeader
        title="Problem Statements"
        stats={<StatCard icon={FileText} value={sorted.length} label="Statements" />}
        actions={<Button onClick={() => openModal(null)}><Plus className="w-4 h-4" /> New problem</Button>}
      />
      {sorted.length === 0 ? (
        <Card><EmptyState icon={FileText} title="No problem statements yet" /></Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {sorted.map((p) => (
            <Card key={p.id} className="space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <b className="text-sm">{p.id} · {p.title}</b>
                <div className="flex items-center gap-1.5">
                  <CopyLinkPill value={p.id} label={p.id} compact />
                  <Button size="sm" variant="secondary" onClick={() => openModal(p)}>Edit</Button>
                </div>
              </div>
              <p className="text-xs text-[var(--mut)]">{p.problem}</p>
              <div className="text-xs">Target: {p.target}</div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={open} onOpenChange={setOpen} title={editItem ? 'Edit problem statement' : 'New problem statement'}>
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              if (editItem) await api(`/problems/${editItem.id}`, { method: 'PATCH', body: JSON.stringify({ title, problem, target }) });
              else await api('/problems', { method: 'POST', body: JSON.stringify({ title, problem, target }) });
              await hydrateWorkspace();
              setOpen(false);
              say('Saved');
            } catch (err) {
              say(err.message, 'error');
            }
          }}
        >
          <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} required />
          <Textarea label="Problem" value={problem} onChange={(e) => setProblem(e.target.value)} required />
          <Input label="Target users" value={target} onChange={(e) => setTarget(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit">Save</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function AdminMonitoring() {
  const { workspace, setWorkspace, say } = useApp();
  const [teamId, setTeamId] = useState(workspace.teams.find(isAtRisk)?.id || workspace.teams[0]?.id || '');
  const [weightsSaved, setWeightsSaved] = useState(false);
  const selTeam = workspace.teams.find((t) => t.id === teamId) || workspace.teams[0];
  const weightSum = workspace.milestones.reduce((a, b) => a + Number(b.weight || 0), 0);

  return (
    <>
      <PageHeader
        title="Progress Monitoring"
        stats={
          <>
            <StatCard icon={Zap} value={workspace.teams.filter(isAtRisk).length} label="At-risk teams" />
            <StatCard icon={TrendingUp} value={`${weightSum}%`} label="Milestone weight sum" />
          </>
        }
      />
      <div className="space-y-4">
        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-base">Milestone weight settings</h2>
            <span className={cn('px-2.5 py-0.5 rounded-full text-xs font-semibold', weightSum === 100 ? 'bg-[var(--lime)] text-[#13171A]' : 'bg-[var(--coral)] text-[#13171A]')}>
              Total: {weightSum}%
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {workspace.milestones.map((m, i) => (
              <Input
                key={m.id}
                label={m.name}
                type="number"
                value={m.weight}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setWorkspace((p) => ({
                    ...p,
                    milestones: p.milestones.map((x, idx) => (idx === i ? { ...x, weight: val } : x)),
                  }));
                }}
              />
            ))}
          </div>
          <Button
            size="sm"
            success={weightsSaved}
            successLabel="Saved!"
            onClick={async () => {
              try {
                await api('/milestones', { method: 'PUT', body: JSON.stringify({ milestones: workspace.milestones }) });
                setWeightsSaved(true);
                setTimeout(() => setWeightsSaved(false), 1800);
                say('Weights saved');
              } catch (err) {
                say(err.message, 'error');
              }
            }}
          >
            Save weights
          </Button>
        </Card>

        <Card className="space-y-3">
          <h2 className="font-semibold text-base">Milestone reviews</h2>
          <SelectField
            label="Team"
            value={selTeam?.id || ''}
            onValueChange={setTeamId}
            options={workspace.teams.map((t) => ({ v: t.id, t: `${t.id} · ${t.name}` }))}
          />
          {selTeam ? <MilestoneReviewBlock team={selTeam} /> : <EmptyState icon={Folder} title="No teams yet" />}
        </Card>
      </div>
    </>
  );
}

export function AdminTickets() {
  const { workspace, setWorkspace, exportCsv, say } = useApp();
  const [viewMode, setViewMode] = useState('board');
  const [selectedTicketId, setSelectedTicketId] = useState(null);
  const assignees = [...new Set([...workspace.mentors.map((m) => m.name), ...workspace.departments.map((d) => d.head).filter(Boolean)])];
  const activeTicket = workspace.tickets.find((t) => t.id === selectedTicketId) || null;

  const moveTicket = async (t, target) => {
    try {
      let u;
      if (target === 'In progress') u = await api(`/tickets/${t.id}/start`, { method: 'POST' });
      else if (target === 'Resolved') u = await api(`/tickets/${t.id}/resolve`, { method: 'POST' });
      else if (target === 'Open') u = await api(`/tickets/${t.id}/reopen`, { method: 'POST' });
      else return say('Students close tickets once resolved', 'error');
      setWorkspace((p) => ({ ...p, tickets: p.tickets.map((x) => (x.id === t.id ? u : x)) }));
      say(`Moved to ${target}`);
    } catch (err) {
      say(err.message, 'error');
    }
  };

  return (
    <>
      <PageHeader
        title="Ticket Administration"
        stats={<StatCard icon={Inbox} value={workspace.tickets.length} label="All tickets" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedTabs
              layoutGroupId="adminTicketView"
              value={viewMode}
              onChange={setViewMode}
              options={[
                { v: 'board', t: 'Board' },
                { v: 'cards', t: 'Cards' },
              ]}
            />
            <DownloadProgressButton onDownload={(onP) => exportCsv('tickets', {}, onP)}>
              <Download className="w-4 h-4" /> Export tickets
            </DownloadProgressButton>
          </div>
        }
      />
      {workspace.tickets.length === 0 ? (
        <Card><EmptyState icon={Inbox} title="No support tickets yet" description="Tickets raised by student teams will appear here." /></Card>
      ) : viewMode === 'board' ? (
        <TicketKanbanBoard
          tickets={workspace.tickets}
          onSelectTicket={(t) => setSelectedTicketId(t.id)}
          onMoveTicket={moveTicket}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {workspace.tickets.map((t) => (
            <Card key={t.id} className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <b className="text-sm">{t.id} · {t.title}</b>
                <StatusPill status={t.status} />
              </div>
              <div className="text-xs text-[var(--mut)]">Team {t.teamId} · Assigned: {t.assignedTo}</div>
              {t.timeline?.length > 0 && (
                <div className="border-l-2 border-[var(--border)] pl-3 space-y-1 max-h-24 overflow-y-auto">
                  {t.timeline.slice(-2).map((h, i) => {
                    const item = fmtHist(h);
                    return (
                      <div key={i} className="text-[11px] text-[var(--mut)]">
                        {item.by && <b className="text-[var(--ink)]">{item.by} </b>}
                        {item.text}
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="flex items-center gap-2 flex-wrap">
                <FilterMenu
                  label="Assignee"
                  value={t.assignedTo}
                  options={assignees}
                  onSelect={async (assignedTo) => {
                    try {
                      const u = await api(`/tickets/${t.id}/reassign`, { method: 'POST', body: JSON.stringify({ assignedTo }) });
                      setWorkspace((p) => ({ ...p, tickets: p.tickets.map((x) => (x.id === t.id ? u : x)) }));
                      say('Reassigned');
                    } catch (err) {
                      say(err.message, 'error');
                    }
                  }}
                />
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
                placeholder={`Admin note on ${t.id}…`}
                onSend={async (text) => {
                  try {
                    const u = await api(`/tickets/${t.id}/comments`, {
                      method: 'POST',
                      body: JSON.stringify({ text }),
                    });
                    setWorkspace((p) => ({ ...p, tickets: p.tickets.map((x) => (x.id === t.id ? u : x)) }));
                    say('Note sent');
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
        open={!!activeTicket}
        onOpenChange={(o) => !o && setSelectedTicketId(null)}
        title={activeTicket ? `${activeTicket.id} · ${activeTicket.title}` : ''}
        description={activeTicket ? `Team ${activeTicket.teamId} · Assigned: ${activeTicket.assignedTo}` : ''}
      >
        {activeTicket && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <StatusPill status={activeTicket.status} />
              <div className="flex items-center gap-2 flex-wrap">
                <FilterMenu
                  label="Assignee"
                  value={activeTicket.assignedTo}
                  options={assignees}
                  onSelect={async (assignedTo) => {
                    try {
                      const u = await api(`/tickets/${activeTicket.id}/reassign`, { method: 'POST', body: JSON.stringify({ assignedTo }) });
                      setWorkspace((p) => ({ ...p, tickets: p.tickets.map((x) => (x.id === activeTicket.id ? u : x)) }));
                      say('Reassigned');
                    } catch (err) {
                      say(err.message, 'error');
                    }
                  }}
                />
                <Button
                  size="sm"
                  variant="danger"
                  onClick={async () => {
                    try {
                      const u = await api(`/tickets/${activeTicket.id}/escalate`, { method: 'POST' });
                      setWorkspace((p) => ({ ...p, tickets: p.tickets.map((x) => (x.id === activeTicket.id ? u : x)) }));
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
            <p className="text-sm">{activeTicket.desc}</p>
            <MessageComposer
              placeholder={`Admin note on ${activeTicket.id}…`}
              onSend={async (text) => {
                try {
                  const u = await api(`/tickets/${activeTicket.id}/comments`, {
                    method: 'POST',
                    body: JSON.stringify({ text }),
                  });
                  setWorkspace((p) => ({ ...p, tickets: p.tickets.map((x) => (x.id === activeTicket.id ? u : x)) }));
                  say('Note sent');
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

export function AdminContent() {
  const { workspace, setWorkspace, go, say } = useApp();
  const [annOpen, setAnnOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [aud, setAud] = useState('All');
  const [body, setBody] = useState('');

  return (
    <>
      <PageHeader
        title="Resources & Announcements"
        stats={<StatCard icon={Bell} value={workspace.announcements.length} label="Announcements" />}
        actions={<Button onClick={() => setAnnOpen(true)}><Plus className="w-4 h-4" /> New announcement</Button>}
      />
      <div className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
          <Card className="space-y-3">
            <h2 className="font-semibold text-base">Announcements</h2>
            {workspace.announcements.length === 0 ? (
              <EmptyState
                icon={Bell}
                title="No announcements yet"
                description="Publish a portal-wide or department announcement."
                action={<Button size="sm" onClick={() => setAnnOpen(true)}>New announcement</Button>}
              />
            ) : (
              <div className="divide-y divide-[var(--border)]">
                {workspace.announcements.map((a, idx) => (
                  <div key={a.id} className="flex items-start justify-between gap-3 py-2.5">
                    <div className="flex items-start gap-3 min-w-0">
                      <Avatar label="AN" />
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <b className="text-sm">{a.title}</b>
                          <span className="px-2 py-0.5 rounded-full text-[11px] bg-[var(--surface-muted)] border border-[var(--border)]">{a.audience}</span>
                        </div>
                        <p className="text-xs text-[var(--mut)] mt-0.5">{a.body}</p>
                      </div>
                    </div>
                    <LikeButton storageKey={`ann-${a.id}`} initialCount={12 + (idx % 5)} />
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold text-base">Uploads</h2>
              <Button size="sm" variant="secondary" onClick={() => go('uploads')}>Open uploads</Button>
            </div>
            <p className="text-xs text-[var(--mut)]">Manage uploaded APK builds, PDFs, and screenshots stored in Cloudflare R2.</p>
          </Card>
        </div>

        <ResourcesView canManage embedded />
      </div>

      <Modal open={annOpen} onOpenChange={setAnnOpen} title="New announcement" description="Target by role or department.">
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const a = await api('/announcements', { method: 'POST', body: JSON.stringify({ title, audience: aud, body }) });
              setWorkspace((p) => ({ ...p, announcements: [a, ...p.announcements] }));
              setTitle('');
              setBody('');
              setAnnOpen(false);
              say('Published');
            } catch (err) {
              say(err.message, 'error');
            }
          }}
        >
          <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} required />
          <SelectField
            label="Audience"
            value={aud}
            onValueChange={setAud}
            options={['All', 'Role: Student', 'Role: Mentor', ...workspace.departments.map((d) => `Department: ${d.id}`)]}
          />
          <Textarea label="Message" value={body} onChange={(e) => setBody(e.target.value)} required />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setAnnOpen(false)}>Cancel</Button>
            <Button type="submit">Publish</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function UploadsView() {
  const { workspace, say } = useApp();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    api('/uploads')
      .then((d) => setItems(d.items || []))
      .catch((e) => say(e.message || 'Could not load uploads', 'error'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const deleteUploadWithUndo = (u) => {
    const snapshot = items;
    setItems((prev) => prev.filter((x) => x.id !== u.id));
    let undone = false;
    const timer = setTimeout(async () => {
      if (undone) return;
      try {
        await api(`/uploads/${u.id}`, { method: 'DELETE' });
      } catch (err) {
        setItems(snapshot);
        say(err.message || 'Delete failed', 'error');
      }
    }, 4500);

    say(`Moved "${u.filename || 'file'}" to trash`, 'info', {
      durationMs: 4500,
      onUndo: () => {
        undone = true;
        clearTimeout(timer);
        setItems(snapshot);
      },
    });
  };

  return (
    <>
      <PageHeader title="File Uploads" stats={<StatCard icon={Folder} value={items.length} label="Uploaded files" />} />
      <div className="space-y-4">
        <Card className="space-y-2">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="font-semibold text-base">Upload a file</h2>
            <span className="text-xs text-[var(--mut)]">Allowed: {workspace.settings.allowedTypes} · max {workspace.settings.maxUploadMb} MB</span>
          </div>
          <Dropzone onUploaded={() => { say('Uploaded'); load(); }} onError={(m) => say(m, 'error')} />
        </Card>

        <Card className="space-y-3">
          <h2 className="font-semibold text-base">Uploaded files</h2>
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <SkeletonCard lines={2} />
              <SkeletonCard lines={2} />
            </div>
          ) : items.length === 0 ? (
            <EmptyState icon={Upload} title="No uploaded files yet" />
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {items.map((u) => {
                const fileUrl = u.url || `${window.location.origin}/api/v1/uploads/${u.id}`;
                return (
                  <div key={u.id} className="flex items-center justify-between gap-2 py-2.5 flex-wrap">
                    <div className="min-w-0">
                      <b className="text-sm block truncate">{u.filename || 'Untitled'}</b>
                      <span className="text-xs text-[var(--mut)]">
                        {u.size_bytes ? `${Math.round(u.size_bytes / 1024)} KB · ` : ''}Uploaded by {u.uploaded_by || '—'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <CopyLinkPill value={fileUrl} label="Copy link" />
                      <DownloadProgressButton
                        size="sm"
                        variant="secondary"
                        onDownload={(onP) =>
                          downloadFile(`/uploads/${u.id}`, u.filename || `upload-${u.id}`, onP)
                        }
                      >
                        <Download className="w-3.5 h-3.5" /> Download
                      </DownloadProgressButton>
                      <TrashDeleteButton
                        title="Move to trash"
                        onClick={() => deleteUploadWithUndo(u)}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>
    </>
  );
}

export function AdminSubmissions() {
  const { workspace, exportCsv } = useApp();
  const [page, setPage] = useState(1);
  const per = 15;
  const pages = Math.max(1, Math.ceil(workspace.teams.length / per));
  const pg = Math.min(page, pages);
  const shown = workspace.teams.slice((pg - 1) * per, pg * per);

  return (
    <>
      <PageHeader
        title="Submission Tracking"
        stats={<StatCard icon={Upload} value={workspace.teams.length} label="Teams" />}
        actions={
          <DownloadProgressButton onDownload={(onP) => exportCsv('submissions', {}, onP)}>
            <Download className="w-4 h-4" /> Export submissions
          </DownloadProgressButton>
        }
      />
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left min-w-[560px]">
            <thead>
              <tr className="text-xs text-[var(--mut)] border-b border-[var(--border)]">
                <th className="py-2 pr-3 font-medium">Team</th>
                <th className="py-2 pr-3 font-medium">GitHub</th>
                <th className="py-2 pr-3 font-medium">APK</th>
                <th className="py-2 pr-3 font-medium">AAB</th>
                <th className="py-2 pr-3 font-medium">Docs</th>
                <th className="py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {shown.map((t) => (
                <tr key={t.id}>
                  <td className="py-2.5 pr-3 font-semibold">{t.id} · {t.name}</td>
                  <td className="py-2.5 pr-3">{t.submission?.source ? 'Yes' : 'No'}</td>
                  <td className="py-2.5 pr-3">{t.submission?.apk ? 'Yes' : 'No'}</td>
                  <td className="py-2.5 pr-3">{t.submission?.aab ? 'Yes' : 'No'}</td>
                  <td className="py-2.5 pr-3">{t.submission?.docs ? 'Yes' : 'No'}</td>
                  <td className="py-2.5"><StatusPill status={t.submission?.status || 'Missing'} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between gap-2 pt-3 mt-3 border-t border-[var(--border)]">
          <span className="text-xs text-[var(--mut)] tabular-nums">Page {pg} of {pages} · {workspace.teams.length} teams</span>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" disabled={pg <= 1} onClick={() => setPage(pg - 1)}>Prev</Button>
            <Button size="sm" variant="secondary" disabled={pg >= pages} onClick={() => setPage(pg + 1)}>Next</Button>
          </div>
        </div>
      </Card>
    </>
  );
}

export function ReportsAndAudit({ dept = null }) {
  const { workspace, exportCsv } = useApp();
  return (
    <>
      <PageHeader
        title={`${dept ? dept + ' ' : ''}Reports & Audit Log`}
        stats={<StatCard icon={BarChart3} value={workspace.auditLogs.length} label="Audit entries" />}
        actions={
          <>
            <DownloadProgressButton variant="secondary" onDownload={(onP) => exportCsv('teams', {}, onP)}>
              <Download className="w-4 h-4" /> Teams CSV
            </DownloadProgressButton>
            <DownloadProgressButton onDownload={(onP) => exportCsv('students', {}, onP)}>
              <Download className="w-4 h-4" /> Students CSV
            </DownloadProgressButton>
          </>
        }
      />
      <div className="flex flex-wrap gap-2 mb-4">
        <DownloadProgressButton size="sm" variant="secondary" onDownload={(onP) => exportCsv('mentors', {}, onP)}>
          <Download className="w-3.5 h-3.5" /> Mentors CSV
        </DownloadProgressButton>
        <DownloadProgressButton size="sm" variant="secondary" onDownload={(onP) => exportCsv('tickets', {}, onP)}>
          <Download className="w-3.5 h-3.5" /> Tickets CSV
        </DownloadProgressButton>
        <DownloadProgressButton size="sm" variant="secondary" onDownload={(onP) => exportCsv('submissions', {}, onP)}>
          <Download className="w-3.5 h-3.5" /> Submissions CSV
        </DownloadProgressButton>
      </div>
      <Card>
        {workspace.auditLogs.length === 0 ? (
          <EmptyState icon={BarChart3} title="No audit log entries yet" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left min-w-[600px]">
              <thead>
                <tr className="text-xs text-[var(--mut)] border-b border-[var(--border)]">
                  <th className="py-2 pr-3 font-medium">Timestamp</th>
                  <th className="py-2 pr-3 font-medium">Actor</th>
                  <th className="py-2 pr-3 font-medium">Action</th>
                  <th className="py-2 pr-3 font-medium">Entity</th>
                  <th className="py-2 font-medium">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {workspace.auditLogs.map((l, idx) => (
                  <tr key={idx}>
                    <td className="py-2.5 pr-3 text-xs">{fmtDate(l.at)}</td>
                    <td className="py-2.5 pr-3 font-semibold">{l.actor}</td>
                    <td className="py-2.5 pr-3"><span className="px-2 py-0.5 rounded-full text-xs bg-[var(--surface-muted)] border border-[var(--border)]">{l.action}</span></td>
                    <td className="py-2.5 pr-3">{l.entity}</td>
                    <td className="py-2.5 text-xs text-[var(--mut)]">{l.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

export function AdminSettings() {
  const { workspace, setWorkspace, hydrateWorkspace, say } = useApp();
  const [allowedTypes, setAllowedTypes] = useState(workspace.settings.allowedTypes || '');
  const [maxUploadMb, setMaxUploadMb] = useState(String(workspace.settings.maxUploadMb || 10));
  const [teamSize, setTeamSize] = useState(String(workspace.settings.teamSize || 4));
  const [settingsSaved, setSettingsSaved] = useState(false);

  const [restoreSnap, setRestoreSnap] = useState(null);
  const [restoreName, setRestoreName] = useState('');

  return (
    <>
      <PageHeader title="Portal Settings" stats={<StatCard icon={Settings} value="4 roles" label="Student, Mentor, HOD, Admin" />} />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <Card>
          <h2 className="font-semibold text-base mb-3">Upload & team limits</h2>
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                const s = await api('/settings', {
                  method: 'PUT',
                  body: JSON.stringify({ allowedTypes, maxUploadMb: Number(maxUploadMb), teamSize: Number(teamSize) }),
                });
                setWorkspace((p) => ({ ...p, settings: s }));
                setSettingsSaved(true);
                setTimeout(() => setSettingsSaved(false), 1800);
                say('Settings saved');
              } catch (err) {
                say(err.message, 'error');
              }
            }}
          >
            <Input label="Allowed file types" value={allowedTypes} onChange={(e) => setAllowedTypes(e.target.value)} />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Max upload (MB)" type="number" value={maxUploadMb} onChange={(e) => setMaxUploadMb(e.target.value)} />
              <Input label="Team size" type="number" value={teamSize} onChange={(e) => setTeamSize(e.target.value)} />
            </div>
            <Button type="submit" success={settingsSaved} successLabel="Saved!">Save settings</Button>
          </form>
        </Card>

        <Card className="space-y-3">
          <h2 className="font-semibold text-base">Backup & restore</h2>
          <p className="text-xs text-[var(--mut)]">
            Download a full JSON backup of the portal data, or restore from a backup file.
          </p>
          <div>
            <DownloadProgressButton
              onDownload={async (onP) => {
                try {
                  const name = await downloadFile('/admin/backup', 'mdcp-backup.json', onP);
                  say(`Downloaded ${name}`);
                } catch (err) {
                  say(err.message, 'error');
                  throw err;
                }
              }}
            >
              <Download className="w-4 h-4" /> Download backup
            </DownloadProgressButton>
          </div>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--mut)]">
            <span>Restore from backup file</span>
            <input
              type="file"
              accept=".json,application/json"
              className="w-full px-3 py-2.5 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-xs text-[var(--ink)]"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = () => {
                  try {
                    setRestoreSnap(JSON.parse(String(reader.result || '{}')));
                    setRestoreName(file.name);
                  } catch {
                    say('Invalid JSON backup file', 'error');
                  }
                };
                reader.readAsText(file);
              }}
            />
          </label>
          {restoreSnap && (
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border)]">
              <span className="text-xs font-medium truncate">{restoreName}</span>
              <Button
                size="sm"
                variant="danger"
                onClick={async () => {
                  try {
                    await api('/admin/restore', { method: 'POST', body: JSON.stringify(restoreSnap) });
                    await hydrateWorkspace();
                    setRestoreSnap(null);
                    setRestoreName('');
                    say('Backup restored');
                  } catch (err) {
                    say(err.message, 'error');
                  }
                }}
              >
                Restore this backup
              </Button>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
