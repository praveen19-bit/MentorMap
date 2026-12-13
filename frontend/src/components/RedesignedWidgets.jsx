import React, { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowUpRight, Star } from 'lucide-react';
import { cn, ini, isAtRisk } from '../lib/utils.js';
import { Avatar, Button, StatusPill } from './ui.jsx';

const PIPELINE_COLS = [
  { key: 'Open', label: 'Open', dot: '#5BA8F0', cardClass: 'k1', match: (s) => s === 'Open' },
  { key: 'In progress', label: 'In progress / Escalated', dot: '#A8D83A', cardClass: 'k2', match: (s) => s === 'In progress' || s === 'Escalated' },
  { key: 'Resolved', label: 'Resolved', dot: '#F47F5E', cardClass: 'k3', match: (s) => s === 'Resolved' },
  { key: 'Closed', label: 'Closed', dot: '#13171A', cardClass: 'k4', match: (s) => s === 'Closed' },
];

/**
 * Redesigned 4-column MentorMap Kanban Ticket Board with drag-and-drop & click-to-open.
 */
export function TicketKanbanBoard({ tickets, onSelectTicket, onMoveTicket }) {
  const [dragId, setDragId] = useState(null);
  const [overCol, setOverCol] = useState(null);

  return (
    <div className="mm-board">
      {PIPELINE_COLS.map((col) => {
        const colItems = tickets.filter((t) => col.match(t.status));
        return (
          <div
            key={col.key}
            onDragOver={(e) => {
              if (!onMoveTicket) return;
              e.preventDefault();
              setOverCol(col.key);
            }}
            onDragLeave={() => setOverCol((c) => (c === col.key ? null : c))}
            onDrop={(e) => {
              if (!onMoveTicket) return;
              e.preventDefault();
              setOverCol(null);
              if (dragId) {
                const t = tickets.find((x) => x.id === dragId);
                setDragId(null);
                if (t && !col.match(t.status)) {
                  onMoveTicket(t, col.key);
                }
              }
            }}
            className={cn('mm-col', overCol === col.key && 'over')}
          >
            <div className="flex items-center gap-2 px-1 pt-0.5 text-sm font-medium">
              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: col.dot }} />
              <span className="truncate">{col.label}</span>
              <span className="px-2 py-0.5 rounded-full bg-[var(--track)] text-xs font-semibold tabular-nums ml-auto">
                {colItems.length}
              </span>
            </div>

            <div className="mm-col-cards">
              {colItems.length === 0 ? (
                <div className="py-10 text-center text-xs text-[var(--mut)] border border-dashed border-[var(--border)] rounded-2xl">
                  Nothing here
                </div>
              ) : (
                colItems.map((t) => (
                  <motion.div
                    key={t.id}
                    draggable={!!onMoveTicket}
                    onDragStart={() => setDragId(t.id)}
                    onDragEnd={() => {
                      setDragId(null);
                      setOverCol(null);
                    }}
                    whileTap={{ scale: 0.98 }}
                    onClick={() => onSelectTicket?.(t)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => e.key === 'Enter' && onSelectTicket?.(t)}
                    className={cn('mm-tcard', col.cardClass, dragId === t.id && 'opacity-50')}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs font-medium">
                      <span className="opacity-80">{t.category || t.id}</span>
                      <span
                        className={cn(
                          'px-2.5 py-0.5 rounded-full text-[11px] font-semibold',
                          t.priority === 'High'
                            ? 'bg-[var(--coral)] text-[#13171A]'
                            : t.priority === 'Medium'
                            ? 'bg-[var(--blue)] text-[#13171A]'
                            : 'bg-white/75 text-[#13171A]',
                        )}
                      >
                        {t.priority || 'Normal'}
                      </span>
                    </div>

                    <h4 className="text-base font-semibold leading-snug mt-2.5 line-clamp-2">{t.title}</h4>
                    <div className="text-xs opacity-75 mt-1 truncate">
                      {t.id} · {t.teamId} {t.status === 'Escalated' ? '· Escalated' : ''}
                    </div>

                    <div className="mt-auto pt-3 flex items-center justify-between gap-2 text-xs">
                      <span className="truncate opacity-85 font-medium">
                        {t.assignedTo || 'Unassigned'}
                      </span>
                      <span className="w-8 h-8 rounded-full border border-current/20 grid place-items-center shrink-0">
                        <ArrowUpRight className="w-4 h-4" />
                      </span>
                    </div>
                  </motion.div>
                ))
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Redesigned MentorMap Team Card Grid matching .cg / .cc from MentorMap-Frontend.zip.
 */
export function TeamCardsGrid({
  teams,
  myMentor,
  myProblem,
  membersOf,
  onAction,
  actionLabel = 'Open',
}) {
  const [favs, setFavs] = useState(() => {
    try {
      const raw = localStorage.getItem('mdcp-fav-teams');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const toggleFav = (e, id) => {
    e.stopPropagation();
    setFavs((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        localStorage.setItem('mdcp-fav-teams', JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  return (
    <div className="mm-team-grid">
      {teams.map((t) => {
        const isFav = favs.includes(t.id);
        const mentor = myMentor?.(t);
        const problem = myProblem?.(t);
        const members = membersOf ? membersOf(t) : null;
        const atRisk = isAtRisk(t);
        return (
          <div
            key={t.id}
            onClick={() => onAction?.(t)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => e.key === 'Enter' && onAction?.(t)}
            className="mm-team-card cursor-pointer flex flex-col"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <Avatar label={(t.dept || t.id).slice(0, 3).toUpperCase()} className="w-11 h-11 text-xs" />
                <div className="min-w-0">
                  <div className="text-xs text-[var(--mut)] font-medium">{t.id} · {t.dept}</div>
                  <h3 className="text-base font-semibold truncate">{t.name}</h3>
                </div>
              </div>
              <button
                type="button"
                onClick={(e) => toggleFav(e, t.id)}
                aria-label={isFav ? `Unfavourite ${t.name}` : `Favourite ${t.name}`}
                className={cn(
                  'w-9 h-9 rounded-full border border-[var(--border)] grid place-items-center shrink-0 transition cursor-pointer',
                  isFav ? 'bg-[var(--lime)] text-[#13171A] border-transparent' : 'bg-[var(--surface-muted)] text-[var(--mut)] hover:text-[var(--ink)]',
                )}
              >
                <Star className={cn('w-4 h-4', isFav && 'fill-current')} />
              </button>
            </div>

            <p className="text-xs text-[var(--mut)] mt-2.5 line-clamp-1">
              {problem ? `${problem.id} · ${problem.title}` : t.milestone}
            </p>

            <div className="mm-kv">
              <div>
                <span>Progress</span>
                <b className="tabular-nums">{t.progress}%</b>
              </div>
              <div>
                <span>Stage</span>
                <b className="truncate">{t.milestone}</b>
              </div>
              <div>
                <span>Health</span>
                <b className={atRisk ? 'text-[var(--danger)]' : 'text-emerald-700 dark:text-emerald-300'}>
                  {atRisk ? 'At risk' : 'On track'}
                </b>
              </div>
            </div>

            <div className="h-1.5 rounded-full bg-[var(--track)] overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{ width: `${t.progress}%`, backgroundColor: atRisk ? 'var(--coral)' : 'var(--lime-deep)' }}
              />
            </div>

            {members !== null && (
              <div className="pt-2 border-t border-[var(--border)]/60">
                <div className="flex items-center justify-between text-[11px] text-[var(--mut)] mb-1.5">
                  <span>Team members</span>
                  <span className="tabular-nums font-medium">{members.length}</span>
                </div>
                {members.length === 0 ? (
                  <span className="text-xs text-[var(--mut)]">No members assigned</span>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {members.map((m) => (
                      <span
                        key={m.id}
                        title={`${m.name} (${m.id}) · ${m.roleInTeam || 'Member'}`}
                        className={cn(
                          'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border max-w-full',
                          m.roleInTeam === 'Leader'
                            ? 'bg-[var(--lime)]/25 border-[var(--lime-deep)]/40 text-[var(--ink)] font-semibold'
                            : 'bg-[var(--surface-muted)] border-[var(--border)] text-[var(--ink)]',
                        )}
                      >
                        <span className="truncate max-w-[125px]">{m.name}</span>
                        <span className="opacity-65 shrink-0">· {m.id}</span>
                        {m.roleInTeam === 'Leader' && (
                          <span className="text-[10px] uppercase tracking-wide opacity-80 shrink-0">Lead</span>
                        )}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="mt-auto pt-3 flex items-center justify-between gap-2 flex-wrap">
              <span className="px-3 py-1 rounded-full bg-[var(--surface)] border border-[var(--border)] text-xs font-medium truncate max-w-[160px]">
                {mentor ? mentor.name : 'No mentor'}
              </span>
              <div className="flex items-center gap-1.5">
                <StatusPill status={t.status} />
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={(e) => {
                    e.stopPropagation();
                    onAction?.(t);
                  }}
                >
                  {actionLabel}
                </Button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
