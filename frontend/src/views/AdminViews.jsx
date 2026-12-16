import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  Check,
  Clock,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  Folder,
  Inbox,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  Shield,
  Trash2,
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
  PasswordInput,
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
  const { workspace, hydrateWorkspace, go, exportCsv, setActivityOpen, say } = useApp();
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
                await hydrateWorkspace();
                load();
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
  const [roleFilter, setRoleFilter] = useState('All');
  const [showPasswords, setShowPasswords] = useState(true);
  const [copiedId, setCopiedId] = useState(null);
  const [data, setData] = useState({ items: [], total: 0, page: 1 });
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);

  const [uId, setUId] = useState('');
  const [uName, setUName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uRole, setURole] = useState('student');
  const [uDept, setUDept] = useState(workspace.departments[0]?.id || 'IT');
  const [uPassword, setUPassword] = useState('');

  const [pwUser, setPwUser] = useState(null);
  const [newPw, setNewPw] = useState('');
  const [requireChange, setRequireChange] = useState(false);
  const [pwSaving, setPwSaving] = useState(false);
  const [resetInfo, setResetInfo] = useState(null);

  const [resetReqs, setResetReqs] = useState([]);
  const [editUser, setEditUser] = useState(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editDept, setEditDept] = useState('');
  const [editSaving, setEditSaving] = useState(false);

  const [delUser, setDelUser] = useState(null);
  const [delSaving, setDelSaving] = useState(false);

  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkRole, setBulkRole] = useState('All');
  const [bulkDept, setBulkDept] = useState('All');
  const [bulkYear, setBulkYear] = useState('All');
  const [bulkPreview, setBulkPreview] = useState(null);
  const [bulkResult, setBulkResult] = useState(null);
  const [bulkLoading, setBulkLoading] = useState(false);

  const loadResetReqs = () => {
    api('/admin/password-reset-requests')
      .then((d) => setResetReqs(d.items || []))
      .catch(() => {});
  };

  const load = (page = 1) => {
    setLoading(true);
    const params = new URLSearchParams({
      q: q.trim(),
      role: roleFilter,
      page: String(page),
      page_size: '10',
    });
    api('/admin/users?' + params.toString())
      .then((d) => setData({ items: d.items || [], total: d.total || 0, page: d.page || page }))
      .catch((e) => say(e.message || 'Could not load users', 'error'))
      .finally(() => setLoading(false));
    loadResetReqs();
  };

  const downloadBulkCsv = (rows) => {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['id', 'name', 'email', 'role', 'dept', 'temporary_password'].join(',');
    const lines = rows.map((r) => [r.id, r.name, r.email, r.role, r.dept, r.temporary_password].map(esc).join(','));
    const blob = new Blob([[header, ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bulk_password_reset_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const runBulkReset = async (dryRun) => {
    setBulkLoading(true);
    try {
      const payload = {
        role: bulkRole === 'All' ? null : bulkRole,
        dept: bulkDept === 'All' ? null : bulkDept,
        year: bulkYear === 'All' ? null : Number(bulkYear),
        dry_run: dryRun,
        limit: 100,
        offset: 0,
      };
      if (dryRun) {
        const res = await api('/admin/users/bulk-reset-password', { method: 'POST', body: JSON.stringify(payload) });
        setBulkPreview(res);
        setBulkResult(null);
      } else {
        let offset = 0;
        let allReset = [];
        let total = 0;
        do {
          const res = await api('/admin/users/bulk-reset-password', {
            method: 'POST',
            body: JSON.stringify({ ...payload, offset }),
          });
          total = res.total || 0;
          allReset = allReset.concat(res.reset || []);
          offset += 100;
          if (!res.reset || res.reset.length === 0) break;
        } while (allReset.length < total);
        setBulkResult({ total: allReset.length, reset: allReset });
        say(`Reset ${allReset.length} temporary password(s)`);
        load(data.page);
      }
    } catch (err) {
      say(err.message || 'Bulk reset failed', 'error');
    } finally {
      setBulkLoading(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(() => load(1), 200);
    return () => clearTimeout(t);
  }, [q, roleFilter]);

  const copyPw = async (userId, pw) => {
    try {
      await navigator.clipboard?.writeText(pw);
      setCopiedId(userId);
      setTimeout(() => setCopiedId((cur) => (cur === userId ? null : cur)), 1500);
      say('Password copied');
    } catch {
      say('Could not copy password', 'error');
    }
  };

  const pages = Math.max(1, Math.ceil((data.total || 0) / 10));

  return (
    <>
      <PageHeader
        title="User Accounts"
        stats={<StatCard icon={Users} value={loading && !data.total ? '…' : Number(data.total).toLocaleString()} label="Users" />}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                setBulkPreview(null);
                setBulkResult(null);
                setBulkOpen(true);
              }}
            >
              <KeyRound className="w-4 h-4" /> Bulk reset
            </Button>
            <Button onClick={() => setCreateOpen(true)}><Plus className="w-4 h-4" /> Create user</Button>
          </div>
        }
      />

      {resetReqs.length > 0 && (
        <Card className="mb-4 space-y-2 border-amber-300/60 bg-amber-50/40 dark:bg-amber-950/20">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              <span>Pending password reset requests ({resetReqs.length})</span>
            </div>
            <Button size="sm" variant="secondary" onClick={loadResetReqs}>Refresh</Button>
          </div>
          <div className="divide-y divide-[var(--border)]">
            {resetReqs.map((r, i) => (
              <div key={`${r.identifier}-${i}`} className="py-2 flex items-center justify-between gap-2 flex-wrap text-xs">
                <div className="min-w-0">
                  <b>{r.user_name || r.identifier}</b>
                  {r.user_id && <span className="text-[var(--mut)]"> · {r.user_id}</span>}
                  {r.email && <span className="text-[var(--mut)]"> · {r.email}</span>}
                  {r.requested_at && <span className="text-[var(--mut)]"> · {r.requested_at}</span>}
                </div>
                {r.user_id ? (
                  <Button
                    size="sm"
                    onClick={async () => {
                      try {
                        const res = await api(`/admin/users/${r.user_id}/reset-password`, { method: 'POST', body: JSON.stringify({}) });
                        setResetInfo({ user: { id: r.user_id, name: r.user_name || r.identifier }, temporaryPassword: res.temporaryPassword });
                        say(`Password reset for ${r.user_name || r.user_id}`);
                        load(data.page);
                      } catch (err) {
                        say(err.message, 'error');
                      }
                    }}
                  >
                    Reset password
                  </Button>
                ) : (
                  <span className="text-[var(--mut)]">Unknown identifier — follow up manually</span>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="flex items-center gap-2 px-3.5 min-h-[44px] rounded-full bg-[var(--surface)] border border-[var(--border)] flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-[var(--mut)]" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name, login, ID, or role…"
            className="w-full bg-transparent outline-none text-base md:text-sm"
          />
        </div>
        <FilterMenu
          label="Role"
          value={roleFilter}
          options={[
            { v: 'All', t: 'All roles' },
            { v: 'student', t: 'Student' },
            { v: 'mentor', t: 'Mentor' },
            { v: 'department_head', t: 'Department head' },
            { v: 'admin', t: 'Admin' },
          ]}
          onSelect={setRoleFilter}
        />
        <Button
          size="sm"
          variant="secondary"
          onClick={() => setShowPasswords((v) => !v)}
        >
          {showPasswords ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          {showPasswords ? 'Hide passwords' : 'Show passwords'}
        </Button>
      </div>

      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left min-w-[820px]">
            <thead>
              <tr className="text-xs text-[var(--mut)] border-b border-[var(--border)]">
                <th className="py-2 pr-3 font-medium">ID</th>
                <th className="py-2 pr-3 font-medium">User</th>
                <th className="py-2 pr-3 font-medium">Role</th>
                <th className="py-2 pr-3 font-medium">Dept</th>
                <th className="py-2 pr-3 font-medium">Current Password</th>
                <th className="py-2 pr-3 font-medium">Status</th>
                <th className="py-2 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {loading && data.items.length === 0 ? (
                <SkeletonTableRows rows={6} cols={7} />
              ) : data.items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-xs text-[var(--mut)]">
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
                            await api(`/admin/users/${u.id}/role`, { method: 'PATCH', body: JSON.stringify({ role }) });
                            say('Role updated');
                            load(data.page);
                          } catch (err) {
                            say(err.message, 'error');
                          }
                        }}
                      />
                    </td>
                    <td className="py-2.5 pr-3">{u.dept || '—'}</td>
                    <td className="py-2.5 pr-3">
                      {u.current_password ? (
                        <div className="inline-flex items-center gap-1.5">
                          <code className="px-2 py-0.5 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)] text-xs font-mono">
                            {showPasswords ? u.current_password : '••••••••'}
                          </code>
                          <button
                            type="button"
                            onClick={() => copyPw(u.id, u.current_password)}
                            aria-label={`Copy password for ${u.name}`}
                            className="w-7 h-7 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] grid place-items-center text-[var(--mut)] hover:text-[var(--ink)] cursor-pointer"
                          >
                            {copiedId === u.id ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs text-[var(--mut)]">Not recorded</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3"><StatusPill status={u.is_active ? 'Active' : 'Inactive'} /></td>
                    <td className="py-2.5 text-right">
                      <div className="flex justify-end gap-1.5 flex-wrap">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setEditUser(u);
                            setEditName(u.name || '');
                            setEditEmail(u.email || '');
                            setEditDept(u.dept || '');
                          }}
                        >
                          <Pencil className="w-3.5 h-3.5" /> Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setPwUser(u);
                            setNewPw('');
                            setRequireChange(false);
                          }}
                        >
                          <KeyRound className="w-3.5 h-3.5" /> Change password
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={async () => {
                            try {
                              const res = await api(`/admin/users/${u.id}/reset-password`, { method: 'POST', body: JSON.stringify({}) });
                              setResetInfo({ user: u, temporaryPassword: res.temporaryPassword });
                              say(`Password reset for ${u.name}`);
                              load(data.page);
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
                              await api(`/admin/users/${u.id}/${u.is_active ? 'deactivate' : 'activate'}`, { method: 'PATCH' });
                              say(u.is_active ? 'Deactivated' : 'Activated');
                              load(data.page);
                            } catch (err) {
                              say(err.message, 'error');
                            }
                          }}
                        >
                          {u.is_active ? 'Deactivate' : 'Activate'}
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          aria-label={`Delete ${u.name}`}
                          onClick={() => setDelUser(u)}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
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

      <Modal
        open={!!pwUser}
        onOpenChange={(o) => !o && setPwUser(null)}
        title={`Change password · ${pwUser?.name || ''}`}
        description={pwUser ? `${pwUser.id} · ${pwUser.role} · ${pwUser.email}` : ''}
      >
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!newPw.trim()) return;
            setPwSaving(true);
            try {
              await api(`/admin/users/${pwUser.id}/password`, {
                method: 'PATCH',
                body: JSON.stringify({ new_password: newPw, require_change: requireChange }),
              });
              say(`Password updated for ${pwUser.name}`);
              setPwUser(null);
              setNewPw('');
              load(data.page);
            } catch (err) {
              say(err.message, 'error');
            } finally {
              setPwSaving(false);
            }
          }}
        >
          <div className="p-3 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-xs flex items-center justify-between gap-2">
            <span className="text-[var(--mut)]">Current password</span>
            <code className="font-mono font-semibold">{pwUser?.current_password || 'Not recorded'}</code>
          </div>
          <PasswordInput
            label="New password"
            value={newPw}
            onChange={(e) => setNewPw(e.target.value)}
            placeholder="Enter new password"
            required
          />
          <label className="flex items-center gap-2 text-xs text-[var(--mut)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={requireChange}
              onChange={(e) => setRequireChange(e.target.checked)}
            />
            <span>Require user to change password on next sign-in</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setPwUser(null)}>Cancel</Button>
            <Button type="submit" loading={pwSaving}>Save password</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={!!resetInfo}
        onOpenChange={(o) => !o && setResetInfo(null)}
        title={`Temporary password · ${resetInfo?.user?.name || ''}`}
        description="Share this temporary password with the user. They will be asked to set a new password on next sign-in."
      >
        <div className="space-y-3">
          <Input id="temp-pw" label="Temporary password" value={resetInfo?.temporaryPassword || ''} readOnly />
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => copyPw(resetInfo?.user?.id, resetInfo?.temporaryPassword || '')}
            >
              <Copy className="w-4 h-4" /> Copy
            </Button>
            <Button type="button" onClick={() => setResetInfo(null)}>Done</Button>
          </div>
        </div>
      </Modal>

      <Modal open={createOpen} onOpenChange={setCreateOpen} title="Create user">
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api('/admin/users', {
                method: 'POST',
                body: JSON.stringify({
                  id: uId.trim() || undefined,
                  name: uName,
                  email: uEmail,
                  role: uRole,
                  dept: uDept,
                  password: uPassword.trim() || undefined,
                }),
              });
              setUId('');
              setUName('');
              setUEmail('');
              setUPassword('');
              setCreateOpen(false);
              say('User created');
              load(1);
            } catch (err) {
              say(err.message, 'error');
            }
          }}
        >
          <Input
            label={uRole === 'student' ? 'Student ID / Roll No' : 'User ID (optional)'}
            value={uId}
            onChange={(e) => setUId(e.target.value)}
            placeholder={uRole === 'student' ? 'e.g. 2426K0299' : 'Auto-generated if blank'}
            required={uRole === 'student'}
          />
          <Input label="Full name" value={uName} onChange={(e) => setUName(e.target.value)} required />
          <Input label="Username / Email" value={uEmail} onChange={(e) => setUEmail(e.target.value)} required />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <SelectField label="Role" value={uRole} onValueChange={setURole} options={['student', 'mentor', 'department_head', 'admin']} />
            <SelectField label="Department" value={uDept} onValueChange={setUDept} options={workspace.departments.map((d) => d.id)} />
          </div>
          <PasswordInput
            label="Initial password (optional)"
            value={uPassword}
            onChange={(e) => setUPassword(e.target.value)}
            placeholder="Defaults to full name if left blank"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit">Create user</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={!!editUser}
        onOpenChange={(o) => !o && setEditUser(null)}
        title={`Edit user · ${editUser?.name || ''}`}
        description={editUser ? `${editUser.id} · ${editUser.role}` : ''}
      >
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setEditSaving(true);
            try {
              await api(`/admin/users/${editUser.id}`, {
                method: 'PATCH',
                body: JSON.stringify({ name: editName, email: editEmail, dept: editDept }),
              });
              say(`Updated ${editName}`);
              setEditUser(null);
              load(data.page);
            } catch (err) {
              say(err.message, 'error');
            } finally {
              setEditSaving(false);
            }
          }}
        >
          <Input label="Full name" value={editName} onChange={(e) => setEditName(e.target.value)} required />
          <Input label="Username / Email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} required />
          <SelectField
            label="Department"
            value={editDept}
            onValueChange={setEditDept}
            options={[{ v: '', t: 'None' }, ...workspace.departments.map((d) => ({ v: d.id, t: `${d.id} · ${d.name}` }))]}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setEditUser(null)}>Cancel</Button>
            <Button type="submit" loading={editSaving}>Save changes</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={!!delUser}
        onOpenChange={(o) => !o && setDelUser(null)}
        title="Delete user account"
        description={delUser ? `Permanently delete ${delUser.name} (${delUser.id}) and revoke all active sessions?` : ''}
      >
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={() => setDelUser(null)}>Cancel</Button>
          <Button
            type="button"
            variant="danger"
            loading={delSaving}
            onClick={async () => {
              setDelSaving(true);
              try {
                await api(`/admin/users/${delUser.id}`, { method: 'DELETE' });
                say(`Deleted ${delUser.name}`);
                setDelUser(null);
                load(data.page);
              } catch (err) {
                say(err.message, 'error');
              } finally {
                setDelSaving(false);
              }
            }}
          >
            Delete user
          </Button>
        </div>
      </Modal>

      <Modal
        open={bulkOpen}
        onOpenChange={setBulkOpen}
        title="Bulk password reset"
        description="Reset active non-admin accounts to their initial temporary password and require change on next sign-in."
      >
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <SelectField
              label="Role"
              value={bulkRole}
              onValueChange={(v) => { setBulkRole(v); setBulkPreview(null); }}
              options={[
                { v: 'All', t: 'All non-admins' },
                { v: 'student', t: 'Students' },
                { v: 'mentor', t: 'Mentors' },
                { v: 'department_head', t: 'Department heads' },
              ]}
            />
            <SelectField
              label="Department"
              value={bulkDept}
              onValueChange={(v) => { setBulkDept(v); setBulkPreview(null); }}
              options={[{ v: 'All', t: 'All depts' }, ...workspace.departments.map((d) => ({ v: d.id, t: d.id }))]}
            />
            <SelectField
              label="Year"
              value={bulkYear}
              onValueChange={(v) => { setBulkYear(v); setBulkPreview(null); }}
              options={[
                { v: 'All', t: 'All years' },
                { v: '1', t: 'Year 1' },
                { v: '2', t: 'Year 2' },
                { v: '3', t: 'Year 3' },
                { v: '4', t: 'Year 4' },
              ]}
            />
          </div>
          {bulkPreview && (
            <div className="p-3 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-xs">
              Matched <b>{bulkPreview.matched}</b> active account(s) (skipped {bulkPreview.skipped?.admin || 0} admin, {bulkPreview.skipped?.inactive || 0} inactive).
            </div>
          )}
          {bulkResult && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs flex items-center justify-between gap-2 flex-wrap">
              <span>Reset <b>{bulkResult.total}</b> password(s). Download the CSV before closing — temporary passwords are shown once.</span>
              <Button size="sm" onClick={() => downloadBulkCsv(bulkResult.reset)}>
                <Download className="w-3.5 h-3.5" /> Download CSV
              </Button>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setBulkOpen(false)}>Close</Button>
            <Button type="button" variant="secondary" loading={bulkLoading} onClick={() => runBulkReset(true)}>
              Preview count
            </Button>
            <Button type="button" variant="danger" loading={bulkLoading} onClick={() => runBulkReset(false)}>
              Reset passwords
            </Button>
          </div>
        </div>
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
  const [eLeaderId, setELeaderId] = useState('');
  const [eAddIds, setEAddIds] = useState([]);
  const [eRemoveIds, setERemoveIds] = useState([]);
  const [eStuQ, setEStuQ] = useState('');
  const [name, setName] = useState('');
  const [dept, setDept] = useState(workspace.departments[0]?.id || 'IT');
  const [mnt, setMnt] = useState(workspace.mentors[0]?.id || '');
  const [ps, setPs] = useState(workspace.problems[0]?.id || '');
  const [stuQ, setStuQ] = useState('');
  const [selected, setSelected] = useState([]);

  const membersOf = (team) =>
    workspace.students
      .filter((s) => s.teamId === team.id)
      .sort((a, b) => (a.roleInTeam === 'Leader' ? 0 : 1) - (b.roleInTeam === 'Leader' ? 0 : 1));

  const openEditTeam = (t) => {
    const mems = membersOf(t);
    const currentLeader = mems.find((m) => m.roleInTeam === 'Leader')?.id || mems[0]?.id || '';
    setEditTeam(t);
    setEMentor(t.mentorId || '');
    setEProb(t.problemId || '');
    setEWa(t.whatsapp || '');
    setEGh(t.github || '');
    setELeaderId(currentLeader);
    setEAddIds([]);
    setERemoveIds([]);
    setEStuQ('');
  };

  const filteredTeams = workspace.teams.filter((t) => {
    if (deptFilter !== 'All' && t.dept !== deptFilter) return false;
    if (!q.trim()) return true;
    const memberText = membersOf(t).map((m) => `${m.name} ${m.id}`).join(' ');
    return `${t.id} ${t.name} ${t.milestone} ${myMentor(t)?.name || ''} ${memberText}`
      .toLowerCase()
      .includes(q.trim().toLowerCase());
  });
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

  const editExistingMembers = editTeam ? membersOf(editTeam) : [];
  const editDraftMembers = editTeam
    ? [
        ...editExistingMembers.filter((m) => !eRemoveIds.includes(m.id)),
        ...freeStudents.filter((s) => eAddIds.includes(s.id)),
      ]
    : [];
  const editPool = [
    ...editExistingMembers.filter((m) => eRemoveIds.includes(m.id)),
    ...freeStudents.filter((s) => !eAddIds.includes(s.id)),
  ];
  const editCandidateStudents = (
    eStuQ.trim()
      ? editPool.filter((s) => `${s.name} ${s.id} ${s.dept}`.toLowerCase().includes(eStuQ.trim().toLowerCase()))
      : editPool
  ).slice(0, 20);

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
            placeholder="Search team ID, name, member, mentor, or milestone…"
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
              membersOf={membersOf}
              actionLabel="Edit"
              onAction={openEditTeam}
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
          <table className="w-full text-sm text-left min-w-[780px]">
            <thead>
              <tr className="text-xs text-[var(--mut)] border-b border-[var(--border)]">
                <th className="py-2 pr-3 font-medium">Team</th>
                <th className="py-2 pr-3 font-medium">Members</th>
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
                  <td colSpan={8} className="py-8 text-center text-xs text-[var(--mut)]">No teams match.</td>
                </tr>
              ) : (
                shownTeams.map((t) => {
                  const mems = membersOf(t);
                  return (
                  <tr key={t.id}>
                    <td className="py-2.5 pr-3 font-semibold whitespace-nowrap">{t.id} · {t.name}</td>
                    <td className="py-2.5 pr-3">
                      {mems.length === 0 ? (
                        <span className="text-xs text-[var(--mut)]">No members</span>
                      ) : (
                        <div className="flex flex-wrap gap-1 max-w-[280px]">
                          {mems.map((m) => (
                            <span
                              key={m.id}
                              className={cn(
                                'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border',
                                m.roleInTeam === 'Leader'
                                  ? 'bg-[var(--lime)]/25 border-[var(--lime-deep)]/40 font-semibold'
                                  : 'bg-[var(--surface-muted)] border-[var(--border)]',
                              )}
                            >
                              <span>{m.name}</span>
                              <span className="opacity-65">({m.id})</span>
                              {m.roleInTeam === 'Leader' && <span className="text-[10px] uppercase">Lead</span>}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 pr-3">{t.dept}</td>
                    <td className="py-2.5 pr-3">{myMentor(t)?.name || '—'}</td>
                    <td className="py-2.5 pr-3">{t.milestone}</td>
                    <td className="py-2.5 pr-3 tabular-nums">{t.progress}%</td>
                    <td className="py-2.5 pr-3"><StatusPill status={t.status} /></td>
                    <td className="py-2.5 text-right">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => openEditTeam(t)}
                      >
                        Edit
                      </Button>
                    </td>
                  </tr>
                  );
                })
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

      <Modal open={!!editTeam} onOpenChange={(o) => !o && setEditTeam(null)} title={`Edit team ${editTeam?.id || ''}`} description={editTeam?.name} wide>
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const payload = {
                mentorId: eMentor,
                problemId: eProb,
                whatsapp: eWa,
                github: eGh,
                ...(eAddIds.length > 0 ? { addStudentIds: eAddIds } : {}),
                ...(eRemoveIds.length > 0 ? { removeStudentIds: eRemoveIds } : {}),
                ...(eLeaderId ? { leaderId: eLeaderId } : {}),
              };
              await api(`/teams/${editTeam.id}`, {
                method: 'PATCH',
                body: JSON.stringify(payload),
              });
              await hydrateWorkspace();
              setEditTeam(null);
              say(`Team ${editTeam.id} updated`);
            } catch (err) {
              say(err.message, 'error');
            }
          }}
        >
          <div className="space-y-2 p-3 rounded-2xl bg-[var(--surface-muted)] border border-[var(--border)]">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold">Team members</span>
              <span className="text-[var(--mut)] tabular-nums">{editDraftMembers.length} / {workspace.settings?.teamSize || 4}</span>
            </div>
            {editDraftMembers.length === 0 ? (
              <div className="text-xs text-[var(--mut)]">No members in this team yet.</div>
            ) : (
              <div className="divide-y divide-[var(--border)]">
                {editDraftMembers.map((m) => {
                  const isLeader = m.id === eLeaderId;
                  return (
                    <div key={m.id} className="flex items-center justify-between gap-2 py-2 flex-wrap">
                      <div className="min-w-0">
                        <div className="text-sm font-medium truncate">{m.name}</div>
                        <div className="text-xs text-[var(--mut)]">{m.id} · {m.dept} Y{m.year} {m.section}</div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {isLeader ? (
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[var(--lime)] text-[#13171A]">
                            Leader
                          </span>
                        ) : (
                          <Button type="button" size="sm" variant="secondary" onClick={() => setELeaderId(m.id)}>
                            Make leader
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={editDraftMembers.length <= 1}
                          onClick={() => {
                            if (eAddIds.includes(m.id)) {
                              setEAddIds((prev) => prev.filter((id) => id !== m.id));
                            } else {
                              setERemoveIds((prev) => [...prev, m.id]);
                            }
                            if (eLeaderId === m.id) {
                              const next = editDraftMembers.find((x) => x.id !== m.id);
                              setELeaderId(next?.id || '');
                            }
                          }}
                        >
                          Remove
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {(freeStudents.length > 0 || eRemoveIds.length > 0) && editDraftMembers.length < (workspace.settings?.teamSize || 4) && (
              <div className="pt-2 border-t border-[var(--border)] space-y-2">
                <Input
                  value={eStuQ}
                  onChange={(e) => setEStuQ(e.target.value)}
                  placeholder="Add unassigned student by name or ID…"
                />
                {editCandidateStudents.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                    {editCandidateStudents.map((s) => (
                      <Button
                        key={s.id}
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          if (eRemoveIds.includes(s.id)) {
                            setERemoveIds((prev) => prev.filter((id) => id !== s.id));
                          } else {
                            setEAddIds((prev) => [...prev, s.id]);
                          }
                          if (!eLeaderId) setELeaderId(s.id);
                        }}
                      >
                        + {s.name} ({s.id})
                      </Button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <SelectField label="Mentor" value={eMentor} onValueChange={setEMentor} options={workspace.mentors.map((m) => ({ v: m.id, t: m.name }))} />
            <SelectField label="Problem statement" value={eProb} onValueChange={setEProb} options={sortProblems(workspace.problems).map((p) => ({ v: p.id, t: `${p.id} · ${p.title}` }))} />
          </div>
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
  const [context, setContext] = useState('');
  const [problem, setProblem] = useState('');
  const [target, setTarget] = useState('');
  const [solution, setSolution] = useState('');
  const [outcome, setOutcome] = useState('');
  const [features, setFeatures] = useState('');

  const openModal = (p = null) => {
    setEditItem(p);
    setTitle(p?.title || '');
    setContext(p?.context || '');
    setProblem(p?.problem || '');
    setTarget(p?.target || '');
    setSolution(p?.solution || '');
    setOutcome(p?.outcome || '');
    setFeatures(p?.features || '');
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
              {p.context && <p className="text-xs text-[var(--mut)]">{p.context}</p>}
              <p className="text-xs text-[var(--mut)]">{p.problem}</p>
              <div className="text-xs">Target: {p.target}</div>
              {p.solution && <div className="text-xs text-[var(--mut)]">Solution: {p.solution}</div>}
              {p.outcome && <div className="text-xs text-[var(--mut)]">Outcome: {p.outcome}</div>}
              {p.features && <div className="text-xs text-[var(--mut)]">Features: {p.features}</div>}
            </Card>
          ))}
        </div>
      )}

      <Modal open={open} onOpenChange={setOpen} title={editItem ? 'Edit problem statement' : 'New problem statement'}>
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const payload = { title, context, problem, target, solution, outcome, features };
            try {
              if (editItem) await api(`/problems/${editItem.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
              else await api('/problems', { method: 'POST', body: JSON.stringify(payload) });
              await hydrateWorkspace();
              setOpen(false);
              say('Saved');
            } catch (err) {
              say(err.message, 'error');
            }
          }}
        >
          <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} required />
          <Textarea label="Context" value={context} onChange={(e) => setContext(e.target.value)} placeholder="Domain background or campus scenario" />
          <Textarea label="Problem" value={problem} onChange={(e) => setProblem(e.target.value)} required />
          <Input label="Target users" value={target} onChange={(e) => setTarget(e.target.value)} />
          <Textarea label="Expected solution" value={solution} onChange={(e) => setSolution(e.target.value)} />
          <Textarea label="Expected outcome" value={outcome} onChange={(e) => setOutcome(e.target.value)} />
          <Textarea label="Key features" value={features} onChange={(e) => setFeatures(e.target.value)} />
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
  const [remData, setRemData] = useState(null);
  const [sendingRem, setSendingRem] = useState(false);
  const [slaData, setSlaData] = useState(null);
  const [workloadData, setWorkloadData] = useState(null);

  const loadMonitoringData = () => {
    api('/admin/reminders').then(setRemData).catch(() => {});
    api('/admin/analytics/sla').then(setSlaData).catch(() => {});
    api('/admin/analytics/mentor-workload').then(setWorkloadData).catch(() => {});
  };

  useEffect(() => {
    loadMonitoringData();
  }, []);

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

        <Card className="space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h2 className="font-semibold text-base flex items-center gap-2">
                <Bell className="w-4 h-4" /> At-risk reminders
              </h2>
              <p className="text-xs text-[var(--mut)]">
                {remData
                  ? `${remData.total} pending · thresholds: ${remData.thresholds?.no_update_days ?? 7}d idle / ${remData.thresholds?.submission_deadline_days ?? 7}d deadline · email ${remData.email_configured ? 'enabled' : 'in-app only'}`
                  : 'Loading reminder queue…'}
              </p>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={loadMonitoringData}>Refresh</Button>
              <Button
                size="sm"
                loading={sendingRem}
                disabled={!remData || remData.total === 0}
                onClick={async () => {
                  setSendingRem(true);
                  try {
                    const res = await api('/admin/reminders/send', { method: 'POST' });
                    say(`Sent ${res.notifications_created} in-app notification(s)${res.email_configured ? ` & ${res.emails_sent} email(s)` : ''}`);
                  } catch (err) {
                    say(err.message || 'Could not send reminders', 'error');
                  } finally {
                    setSendingRem(false);
                  }
                }}
              >
                <Send className="w-3.5 h-3.5" /> Send reminders
              </Button>
            </div>
          </div>
          {remData && remData.items?.length > 0 ? (
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {remData.items.slice(0, 25).map((r) => (
                <div key={r.id} className="p-2.5 rounded-xl bg-[var(--surface-muted)] flex items-center justify-between gap-2 text-xs flex-wrap">
                  <div className="min-w-0">
                    <b>{r.teamId} · {r.teamName}</b> ({r.dept})
                    <div className="text-[var(--mut)]">{r.message}</div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-[var(--surface)] border border-[var(--border)]">
                    {r.mentorName ? `Mentor: ${r.mentorName}` : 'No mentor assigned'}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-xs text-[var(--mut)]">No pending at-risk reminders.</div>
          )}
        </Card>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold text-base flex items-center gap-2"><Clock className="w-4 h-4" /> Ticket SLA analytics</h2>
              {slaData?.targets && (
                <span className="text-xs text-[var(--mut)]">
                  Target: {slaData.targets.first_response_hours}h resp · {slaData.targets.resolution_hours}h res
                </span>
              )}
            </div>
            {slaData?.summary ? (
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="p-3 rounded-xl bg-[var(--surface-muted)]">
                  <div className="text-[var(--mut)]">Avg first response</div>
                  <b className="text-base tabular-nums">{slaData.summary.avg_first_response_hours ?? '—'}h</b>
                  <div className="text-[var(--mut)] mt-0.5">{slaData.summary.within_response_sla}/{slaData.summary.measured_response} within SLA</div>
                </div>
                <div className="p-3 rounded-xl bg-[var(--surface-muted)]">
                  <div className="text-[var(--mut)]">Avg resolution</div>
                  <b className="text-base tabular-nums">{slaData.summary.avg_resolution_hours ?? '—'}h</b>
                  <div className="text-[var(--mut)] mt-0.5">{slaData.summary.within_resolution_sla}/{slaData.summary.measured_resolution} within SLA</div>
                </div>
              </div>
            ) : (
              <div className="text-xs text-[var(--mut)]">Loading SLA metrics…</div>
            )}
          </Card>

          <Card className="space-y-3">
            <h2 className="font-semibold text-base">Mentor workload</h2>
            {workloadData?.items?.length ? (
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {workloadData.items.slice(0, 10).map((w) => (
                  <div key={w.id} className="p-2.5 rounded-xl bg-[var(--surface-muted)] flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 truncate">
                      <b>{w.name}</b> <span className="text-[var(--mut)]">({w.dept})</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 tabular-nums">
                      <span>{w.teams}{w.max_teams ? `/${w.max_teams}` : ''} teams</span>
                      <span>{w.open_tickets} open</span>
                      <span className={w.overdue_tasks > 0 ? 'text-rose-600 font-semibold' : ''}>{w.overdue_tasks} overdue</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs text-[var(--mut)]">Loading mentor workload…</div>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

export function AdminTickets() {
  const { workspace, setWorkspace, hydrateWorkspace, exportCsv, say } = useApp();
  const [viewMode, setViewMode] = useState('board');
  const [selectedTicketId, setSelectedTicketId] = useState(null);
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
            <Button variant="secondary" size="sm" onClick={refreshTickets} disabled={refreshing}>
              <RefreshCw className={cn('w-4 h-4', refreshing && 'animate-spin')} /> Refresh
            </Button>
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
  const { workspace, say, scheduleDelete } = useApp();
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
    scheduleDelete({
      label: `Moved "${u.filename || 'file'}" to trash`,
      runDelete: () => api(`/uploads/${u.id}`, { method: 'DELETE' }),
      onRestore: () => setItems(snapshot),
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
                    await api('/admin/restore', { method: 'POST', body: JSON.stringify({ snapshot: restoreSnap, confirm: true }) });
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
