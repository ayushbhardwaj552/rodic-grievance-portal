import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Download, FilePlus2, Search } from 'lucide-react';
import { apiFetch, downloadFile, formatIst, getUrgency } from '../api/client.js';
import { StatusBadge, UrgencyChip } from '../components/StatusBadge.jsx';

export function GrievancesListPage({ user, clock }) {
  const isContractor = user.role === 'contractor';
  const [status, setStatus] = useState('');
  const [level, setLevel] = useState('');
  const [q, setQ] = useState('');
  const [scope, setScope] = useState(isContractor ? 'company' : 'mine');
  const [exportError, setExportError] = useState(null);

  const queryParams = new URLSearchParams();
  if (status) queryParams.set('status', status);
  if (level) queryParams.set('level', level);
  if (q) queryParams.set('q', q);
  if (!isContractor && scope === 'mine') queryParams.set('scope', 'mine');

  const { data, isLoading, error } = useQuery({
    queryKey: ['grievances', status, level, q, scope],
    queryFn: () => apiFetch(`/api/grievances?${queryParams.toString()}`)
  });

  const grievances = data?.grievances || [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            {isContractor ? 'My Company Grievances' : 'Officer Grievance Inbox'}
          </h1>
          <p className="text-sm text-slate-500">
            {isContractor
              ? 'Track submitted grievances, SLA deadlines, and officer responses.'
              : 'Sorted by deadline urgency. Escalations run automatically in the background.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setExportError(null);
              downloadFile('/api/export/register.xlsx', 'grievance-register.xlsx').catch((e) =>
                setExportError(e.message)
              );
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-4 h-4" />
            Export Excel
          </button>
          {isContractor && (
            <Link
              to="/raise"
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
            >
              <FilePlus2 className="w-4 h-4" />
              Raise Grievance
            </Link>
          )}
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder="Search by grievance no, subject, or reference..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-1.5 text-sm"
          />
        </div>

        {!isContractor && user.role !== 'admin' && (
          <select
            value={scope}
            onChange={(e) => setScope(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white"
          >
            <option value="mine">Assigned to Me</option>
            <option value="all">All Grievances</option>
          </select>
        )}

        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white"
        >
          <option value="">All Statuses</option>
          {['Submitted', 'Acknowledged', 'Under review', 'Awaiting contractor', 'Resolved', 'Closed', 'Reopened', 'Breached'].map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>

        <select
          value={level}
          onChange={(e) => setLevel(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white"
        >
          <option value="">All Levels</option>
          <option value="1">Level 1</option>
          <option value="2">Level 2</option>
          <option value="3">Level 3</option>
        </select>
      </div>

      {(error || exportError) && (
        <div className="rounded-lg bg-red-50 border border-red-200 p-4 text-sm text-red-700">
          {exportError || error.message}
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading grievances...</div>
        ) : grievances.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No grievances match your current filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Grievance</th>
                  <th className="px-4 py-3">Package &amp; Category</th>
                  <th className="px-4 py-3">Status &amp; Level</th>
                  <th className="px-4 py-3">Assigned Officer</th>
                  <th className="px-4 py-3">Current Deadline (IST)</th>
                  <th className="px-4 py-3">SLA Urgency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {grievances.map((g) => {
                  const urgency = getUrgency(g.deadlineCurrent, g.status, clock?.currentTime);
                  return (
                    <tr key={g.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <Link to={`/grievances/${g.id}`} className="font-semibold text-indigo-700 hover:underline">
                          {g.grievanceNumber}
                        </Link>
                        <div className="font-medium text-slate-900 mt-0.5 line-clamp-1">{g.subject}</div>
                        {!isContractor && (
                          <div className="text-xs text-slate-500">{g.companyName}</div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-800">{g.packageCode}</div>
                        <div className="text-xs text-slate-500">{g.categoryName}</div>
                      </td>
                      <td className="px-4 py-3 space-y-1">
                        <div><StatusBadge status={g.status} /></div>
                        <div className="text-xs text-slate-500">Level {g.currentLevel}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-700">{g.currentOfficerName}</td>
                      <td className="px-4 py-3">
                        <div className="text-slate-900 font-medium">{formatIst(g.deadlineCurrent)}</div>
                        {g.slaMode === 'hours' && g.pausedWorkingMinutes > 0 ? (
                          <div className="text-xs text-amber-700">
                            +{(g.pausedWorkingMinutes / 60).toFixed(1)}h paused
                          </div>
                        ) : (
                          g.pausedWorkingDays > 0 && (
                            <div className="text-xs text-amber-700">+{g.pausedWorkingDays}d paused</div>
                          )
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <UrgencyChip label={urgency.label} tone={urgency.tone} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
