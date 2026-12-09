import React, { useEffect, useState } from 'react';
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
  Trash2,
  TrendingUp,
  Upload,
  User,
  Users,
  Zap,
} from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { api, downloadFile } from '../lib/api.js';
import { atRiskReasons, cn, fmtDate, isAtRisk, sortProblems } from '../lib/utils.js';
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
  SelectField,
  StatCard,
  StatusPill,
  Textarea,
} from '../components/ui.jsx';
import { MilestoneReviewBlock } from './MentorAndHodViews.jsx';
import { ResourcesView } from './StudentViews.jsx';

export function AdminOverview() {
  const { workspace, go, exportCsv, say } = useApp();
  const [ov, setOv] = useState(null);
  const [err, setErr] = useState(false);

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
        <PageHeader title="Portal Overview" />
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
          <Card className="py-10 text-center text-sm text-[var(--mut)]">Loading overview…</Card>
        )}
      </>
    );
  }

  const submitted = workspace.teams.filter((x) => x.submission && ['Submitted', 'Accepted'].includes(x.submission.status)).length;
  const subRate = workspace.teams.length ? Math.round((submitted / workspace.teams.length) * 100) : 0;
  const atRiskCount = ov.at_risk_count ?? (Array.isArray(ov.at_risk_teams) ? ov.at_risk_teams.length : Number(ov.at_risk_teams || 0));
  const atRiskTeams = workspace.teams.filter(isAtRisk);
  const dist = workspace.milestones.map((m) => {
    const n = workspace.teams.filter((x) => x.milestone === m.name).length;
    return { name: m.name, weight: m.weight, n, pct: workspace.teams.length ? Math.round((n / workspace.teams.length) * 100) : 0 };
  });

  const ticketStatuses = [...new Set(workspace.tickets.map((t) => t.status))];
  const shownTeams = workspace.teams.slice(0, 6);
  const [purgeRunning, setPurgeRunning] = useState(false);
  const [purgeResult, setPurgeResult] = useState(null);
  const [purgeOpen, setPurgeOpen] = useState(false);
  const resetRequests = workspace.auditLogs.filter((l) => l.action === 'password_reset_requested').slice(0, 5);

  return (
    <>
      <PageHeader
        title="Portal Overview"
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
          <Button onClick={() => exportCsv('teams')}>
            <Download className="w-4 h-4" /> Export CSV
          </Button>
        }
      />

      {/* Balanced 2-Column Bento Grid (no giant empty column!) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <div className="space-y-4">
          <Card className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold text-base">Progress by team</h2>
              <span className="text-xs text-[var(--mut)]">Showing {shownTeams.length} of {workspace.teams.length}</span>
            </div>
            <div className="space-y-2.5">
              {shownTeams.map((t) => (
                <div key={t.id} className="grid grid-cols-[minmax(0,160px)_1fr_42px] items-center gap-3 text-xs">
                  <span className="truncate font-medium" title={t.name}>{t.name}</span>
                  <div className="h-2.5 rounded-full bg-[var(--track)] overflow-hidden">
                    <div className="h-full bg-[var(--lime-deep)]" style={{ width: `${t.progress}%` }} />
                  </div>
                  <b className="text-right tabular-nums">{t.progress}%</b>
                </div>
              ))}
            </div>
            {workspace.teams.length > shownTeams.length && (
              <div className="flex items-center justify-between pt-2 border-t border-[var(--border)]">
                <span className="text-xs text-[var(--mut)]">+{workspace.teams.length - shownTeams.length} more teams</span>
                <Button size="sm" variant="secondary" onClick={() => go('adm_teams')}>View all teams</Button>
              </div>
            )}
          </Card>

          <Card className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold text-base">Teams by milestone</h2>
              <span className="text-xs text-[var(--mut)]">{atRiskCount} at risk · {ov.overdue_tasks} overdue tasks</span>
            </div>
            <div className="flex gap-1 h-7 rounded-xl overflow-hidden">
              {dist.map((m, i) => (
                <div
                  key={m.name}
                  style={{
                    flex: Math.max(m.pct, 4),
                    backgroundColor: ['#5BA8F0', '#A8D83A', '#F47F5E', '#24292C'][i % 4],
                  }}
                  title={`${m.name}: ${m.n} teams (${m.pct}%)`}
                />
              ))}
            </div>
            <div className="space-y-1.5 text-sm">
              {dist.map((m) => (
                <div key={m.name} className="flex items-center justify-between">
                  <span className="text-[var(--mut)]">{m.name} ({m.weight}%)</span>
                  <b className="tabular-nums">{m.n} teams · {m.pct}%</b>
                </div>
              ))}
            </div>
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="space-y-3">
            <h2 className="font-semibold text-base">Tickets by status</h2>
            {ticketStatuses.length === 0 ? (
              <EmptyState icon={Inbox} title="No tickets yet" description="Support tickets raised by teams will be summarized here." />
            ) : (
              <div className="space-y-2">
                {ticketStatuses.map((s) => {
                  const cnt = workspace.tickets.filter((t) => t.status === s).length;
                  const pct = workspace.tickets.length ? (cnt / workspace.tickets.length) * 100 : 0;
                  return (
                    <div key={s} className="grid grid-cols-[110px_1fr_36px] items-center gap-3 text-xs">
                      <span className="truncate font-medium">{s}</span>
                      <div className="h-2.5 rounded-full bg-[var(--track)] overflow-hidden">
                        <div className="h-full bg-[var(--lime-deep)]" style={{ width: `${pct}%` }} />
                      </div>
                      <b className="text-right tabular-nums">{cnt}</b>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <Card className="space-y-2.5">
            <h2 className="font-semibold text-base">Departments</h2>
            {workspace.departments.map((d) => (
              <div key={d.id} className="flex items-center gap-3 py-1.5 border-b last:border-0 border-[var(--border)]">
                <Avatar label={d.id.slice(0, 4).toUpperCase()} title={d.name} className="w-11 h-11 text-[11px]" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <b className="truncate">{d.name}</b>
                    <span className="text-xs text-[var(--mut)] shrink-0 tabular-nums">{d.teams} teams</span>
                  </div>
                  <div className="text-xs text-[var(--mut)] truncate">Head: {d.head}</div>
                </div>
              </div>
            ))}
          </Card>

          <Card className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold text-base">At-risk teams</h2>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[var(--coral)] text-[#13171A]">{atRiskTeams.length}</span>
            </div>
            {atRiskTeams.length === 0 ? (
              <EmptyState icon={Shield} title="No teams flagged at risk" />
            ) : (
              <div className="divide-y divide-[var(--border)] max-h-64 overflow-y-auto pr-1">
                {atRiskTeams.slice(0, 8).map((t) => (
                  <div key={t.id} className="flex items-center justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <b className="text-sm block truncate">{t.id} · {t.name}</b>
                      <div className="text-xs text-[var(--mut)] truncate">
                        {atRiskReasons(t).join(' · ') || `${t.milestone} · ${t.progress}%`}
                      </div>
                    </div>
                    <StatusPill status="At risk" />
                  </div>
                ))}
              </div>
            )}
            {atRiskTeams.length > 8 && (
              <Button size="sm" variant="secondary" onClick={() => go('adm_monitoring')}>
                View all {atRiskTeams.length} at-risk teams
              </Button>
            )}
          </Card>

          <Card className="space-y-2.5">
            <h2 className="font-semibold text-base">Reset a user&apos;s password</h2>
            <p className="text-xs text-[var(--mut)]">
              Issue a temporary password for any student, mentor, or department head account.
              {resetRequests.length > 0 ? ` (${resetRequests.length} recent reset request(s) in audit log.)` : ''}
            </p>
            <div>
              <Button size="sm" onClick={() => go('adm_users')}>Open Users &amp; passwords</Button>
            </div>
          </Card>

          <Card className="space-y-2.5">
            <h2 className="font-semibold text-base">Clean up demo data</h2>
            <p className="text-xs text-[var(--mut)]">
              Removes demo announcements, resources, notifications, and audit entries. Real college data is never touched.
            </p>
            {purgeResult && (
              <div className="text-xs font-medium">
                Demo items removed: <b>{purgeResult.total_deleted}</b>
              </div>
            )}
            <div>
              <Button size="sm" variant="danger" disabled={purgeRunning} onClick={() => setPurgeOpen(true)}>
                {purgeRunning ? 'Cleaning up…' : 'Clean up demo data'}
              </Button>
            </div>
          </Card>
        </div>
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
            <Button variant="secondary" onClick={() => exportCsv('students', { q, dept, year })}>
              <Download className="w-4 h-4" /> Export
            </Button>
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
        <label className="flex items-center gap-2 text-xs text-[var(--mut)] px-2">
          <input type="checkbox" checked={exportIncludePhone} onChange={(e) => setExportIncludePhone(e.target.checked)} />
          Include phone in CSV
        </label>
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
              {data.items.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-xs text-[var(--mut)]">
                    {loading ? 'Loading students…' : 'No students match.'}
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
              {data.items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-xs text-[var(--mut)]">
                    {loading ? 'Loading users…' : 'No users match.'}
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
          <Button variant="secondary" onClick={() => exportCsv('mentors')}>
            <Download className="w-4 h-4" /> Export mentors
          </Button>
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
  const { workspace, hydrateWorkspace, myMentor, say } = useApp();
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
        stats={<StatCard icon={Folder} value={workspace.teams.length} label="Teams" />}
        actions={<Button onClick={() => setCreateOpen(true)}><Plus className="w-4 h-4" /> Create team</Button>}
      />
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
              {workspace.teams.map((t) => (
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
              ))}
            </tbody>
          </table>
        </div>
      </Card>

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
              <div className="flex items-center justify-between gap-2">
                <b className="text-sm">{p.id} · {p.title}</b>
                <Button size="sm" variant="secondary" onClick={() => openModal(p)}>Edit</Button>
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
            onClick={async () => {
              try {
                await api('/milestones', { method: 'PUT', body: JSON.stringify({ milestones: workspace.milestones }) });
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
  const assignees = [...new Set([...workspace.mentors.map((m) => m.name), ...workspace.departments.map((d) => d.head).filter(Boolean)])];

  return (
    <>
      <PageHeader
        title="Ticket Administration"
        stats={<StatCard icon={Inbox} value={workspace.tickets.length} label="All tickets" />}
        actions={<Button onClick={() => exportCsv('tickets')}><Download className="w-4 h-4" /> Export tickets</Button>}
      />
      {workspace.tickets.length === 0 ? (
        <Card><EmptyState icon={Inbox} title="No support tickets yet" description="Tickets raised by student teams will appear here." /></Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {workspace.tickets.map((t) => (
            <Card key={t.id} className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <b className="text-sm">{t.id} · {t.title}</b>
                <StatusPill status={t.status} />
              </div>
              <div className="text-xs text-[var(--mut)]">Team {t.teamId} · Assigned: {t.assignedTo}</div>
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
            </Card>
          ))}
        </div>
      )}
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
                {workspace.announcements.map((a) => (
                  <div key={a.id} className="flex items-start gap-3 py-2.5">
                    <Avatar label="AN" />
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <b className="text-sm">{a.title}</b>
                        <span className="px-2 py-0.5 rounded-full text-[11px] bg-[var(--surface-muted)] border border-[var(--border)]">{a.audience}</span>
                      </div>
                      <p className="text-xs text-[var(--mut)] mt-0.5">{a.body}</p>
                    </div>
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
            <div className="text-xs text-[var(--mut)] py-4">Loading…</div>
          ) : items.length === 0 ? (
            <EmptyState icon={Upload} title="No uploaded files yet" />
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {items.map((u) => (
                <div key={u.id} className="flex items-center justify-between gap-2 py-2.5 flex-wrap">
                  <div className="min-w-0">
                    <b className="text-sm block truncate">{u.filename || 'Untitled'}</b>
                    <span className="text-xs text-[var(--mut)]">
                      {u.size_bytes ? `${Math.round(u.size_bytes / 1024)} KB · ` : ''}Uploaded by {u.uploaded_by || '—'}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <a href={u.url || `/api/v1/uploads/${u.id}`} target="_blank" rel="noopener noreferrer">
                      <Button size="sm" variant="secondary">Download</Button>
                    </a>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={async () => {
                        try {
                          await api(`/uploads/${u.id}`, { method: 'DELETE' });
                          say('Deleted');
                          load();
                        } catch (err) {
                          say(err.message, 'error');
                        }
                      }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </>
  );
}

export function AdminSubmissions() {
  const { workspace, exportCsv } = useApp();
  return (
    <>
      <PageHeader
        title="Submission Tracking"
        stats={<StatCard icon={Upload} value={workspace.teams.length} label="Teams" />}
        actions={<Button onClick={() => exportCsv('submissions')}><Download className="w-4 h-4" /> Export submissions</Button>}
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
              {workspace.teams.map((t) => (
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
            <Button variant="secondary" onClick={() => exportCsv('teams')}><Download className="w-4 h-4" /> Teams CSV</Button>
            <Button onClick={() => exportCsv('students')}><Download className="w-4 h-4" /> Students CSV</Button>
          </>
        }
      />
      <div className="flex flex-wrap gap-2 mb-4">
        <Button size="sm" variant="secondary" onClick={() => exportCsv('mentors')}><Download className="w-3.5 h-3.5" /> Mentors CSV</Button>
        <Button size="sm" variant="secondary" onClick={() => exportCsv('tickets')}><Download className="w-3.5 h-3.5" /> Tickets CSV</Button>
        <Button size="sm" variant="secondary" onClick={() => exportCsv('submissions')}><Download className="w-3.5 h-3.5" /> Submissions CSV</Button>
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
            <Button type="submit">Save settings</Button>
          </form>
        </Card>

        <Card className="space-y-3">
          <h2 className="font-semibold text-base">Backup & restore</h2>
          <p className="text-xs text-[var(--mut)]">
            Download a full JSON backup of the portal data, or restore from a backup file.
          </p>
          <div>
            <Button
              onClick={async () => {
                try {
                  const name = await downloadFile('/admin/backup', 'mdcp-backup.json');
                  say(`Downloaded ${name}`);
                } catch (err) {
                  say(err.message, 'error');
                }
              }}
            >
              <Download className="w-4 h-4" /> Download backup
            </Button>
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
