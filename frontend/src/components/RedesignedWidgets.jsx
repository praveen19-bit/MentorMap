import React, { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowUpRight, Star, User } from 'lucide-react';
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
        const prog = Math.max(0, Math.min(100, Number(t.progress || 0)));
        return (
          <div
            key={t.id}
            onClick={() => onAction?.(t)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onAction?.(t);
              }
            }}
            className="mm-team-card cursor-pointer flex flex-col gap-3.5 group"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-[var(--ink)] text-[var(--on)] font-semibold text-xs tracking-wider grid place-items-center shrink-0 shadow-xs">
                  {(t.dept || t.id).slice(0, 3).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] font-semibold tracking-wide text-[var(--mut)] tabular-nums">{t.id}</span>
                    <span className="text-[var(--mut)] text-[11px]">·</span>
                    <span className="text-[11px] font-medium text-[var(--mut)]">{t.dept}</span>
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold',
                        atRisk
                          ? 'bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200'
                          : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200',
                      )}
                    >
                      <span className={cn('w-1.5 h-1.5 rounded-full', atRisk ? 'bg-red-600 dark:bg-red-400' : 'bg-emerald-600 dark:bg-emerald-400')} />
                      {atRisk ? 'At risk' : 'On track'}
                    </span>
                  </div>
                  <h3 className="text-[17px] leading-snug font-semibold tracking-tight truncate mt-0.5">{t.name}</h3>
                </div>
              </div>
              <button
                type="button"
                onClick={(e) => toggleFav(e, t.id)}
                aria-label={isFav ? `Unfavourite ${t.name}` : `Favourite ${t.name}`}
                className={cn(
                  'w-9 h-9 rounded-full border border-[var(--border)] grid place-items-center shrink-0 transition cursor-pointer',
                  isFav ? 'bg-[var(--lime)] text-[#13171A] border-transparent shadow-xs' : 'bg-[var(--surface-muted)] text-[var(--mut)] hover:text-[var(--ink)]',
                )}
              >
                <Star className={cn('w-4 h-4', isFav && 'fill-current')} />
              </button>
            </div>

            {/* Problem brief subtitle */}
            {problem && (
              <div className="text-xs text-[var(--mut)] truncate flex items-center gap-1.5 -mt-1">
                <span className="px-1.5 py-0.5 rounded-md bg-[var(--surface-muted)] border border-[var(--border)] text-[10px] font-semibold text-[var(--ink)] shrink-0">
                  {problem.id}
                </span>
                <span className="truncate">{problem.title}</span>
              </div>
            )}

            {/* Milestone Stage + Integrated Progress Panel */}
            <div className="rounded-2xl bg-[var(--surface-muted)] border border-[var(--border)] p-3 space-y-2">
              <div className="flex items-end justify-between gap-2">
                <div className="min-w-0">
                  <span className="block text-[10px] uppercase tracking-wider font-semibold text-[var(--mut)]">Milestone stage</span>
                  <b className="text-xs font-semibold text-[var(--ink)] block truncate mt-0.5">{t.milestone || 'Not started'}</b>
                </div>
                <span className="text-base font-bold tabular-nums tracking-tight shrink-0">{prog}%</span>
              </div>
              <div className="h-2 rounded-full bg-[var(--track)] overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${prog}%`,
                    backgroundColor: atRisk ? '#ef4444' : '#65a30d',
                  }}
                />
              </div>
            </div>

            {/* Symmetrical 2-column Team Roster */}
            {members !== null && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] text-[var(--mut)]">
                  <span className="font-medium">Team roster</span>
                  <span className="tabular-nums font-semibold">{members.length} members</span>
                </div>
                {members.length === 0 ? (
                  <div className="text-xs text-[var(--mut)] py-1">No members assigned</div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {members.map((m) => {
                      const isLead = m.roleInTeam === 'Leader';
                      return (
                        <div
                          key={m.id}
                          title={`${m.name} (${m.id}) · ${m.roleInTeam || 'Member'}`}
                          className={cn(
                            'flex items-center gap-2 px-2.5 py-1.5 rounded-xl border min-w-0',
                            isLead
                              ? 'bg-[var(--lime)]/22 border-[var(--lime-deep)]/45'
                              : 'bg-[var(--surface-muted)] border-[var(--border)]',
                          )}
                        >
                          <span
                            className={cn(
                              'w-6 h-6 rounded-full text-[10px] font-bold grid place-items-center shrink-0',
                              isLead ? 'bg-[var(--lime)] text-[#13171A]' : 'bg-[var(--track)] text-[var(--ink)]',
                            )}
                          >
                            {ini(m.name)}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1 min-w-0">
                              <span className="text-[11px] font-semibold truncate">{m.name}</span>
                              {isLead && (
                                <span className="px-1 rounded text-[9px] font-bold uppercase tracking-wider bg-[var(--ink)] text-[var(--on)] shrink-0">
                                  Lead
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-[var(--mut)] font-mono truncate">{m.id}</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Clean Footer */}
            <div className="mt-auto pt-3 border-t border-[var(--border)] flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0 text-xs text-[var(--mut)]">
                <User className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate font-medium text-[var(--ink)]">{mentor ? mentor.name : 'No mentor'}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <StatusPill status={t.status} />
                <Button
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    onAction?.(t);
                  }}
                >
                  {actionLabel}
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
