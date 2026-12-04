import React from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { apiFetch, formatIst } from '../api/client.js';

export function DashboardPage({ user }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => apiFetch('/api/dashboard')
  });

  if (isLoading) return <div className="p-8 text-center text-sm text-slate-500">Loading analytics...</div>;
  if (error) return <div className="p-6 text-sm text-red-700 bg-red-50 rounded-xl">{error.message}</div>;

  const { summary, openByLevelAndCategory, ageingBuckets, officerBreachRates, asOf } = data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">SLA &amp; Redressal Analytics</h1>
          <p className="text-sm text-slate-500">Computed in working days as of {formatIst(asOf)}</p>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-xs font-medium text-slate-500">Total Grievances</div>
          <div className="text-2xl font-bold text-slate-900 mt-1">{summary.totalGrievances}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-xs font-medium text-slate-500">Open Grievances</div>
          <div className="text-2xl font-bold text-indigo-700 mt-1">{summary.openCount}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-xs font-medium text-slate-500">Resolved</div>
          <div className="text-2xl font-bold text-emerald-700 mt-1">{summary.resolvedCount}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-xs font-medium text-slate-500">Breached (Past L3)</div>
          <div className="text-2xl font-bold text-red-700 mt-1">{summary.breachedCount}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-xs font-medium text-slate-500">Avg Resolution (Working Days)</div>
          <div className="text-2xl font-bold text-slate-900 mt-1">{summary.avgResolutionWorkingDays}d</div>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <h2 className="text-sm font-bold text-slate-900 mb-4">Open Grievances by Level &amp; Category</h2>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={openByLevelAndCategory}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="category" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend />
                <Bar dataKey="L1" stackId="a" fill="#4f46e5" />
                <Bar dataKey="L2" stackId="a" fill="#f59e0b" />
                <Bar dataKey="L3" stackId="a" fill="#dc2626" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <h2 className="text-sm font-bold text-slate-900 mb-4">Open Ageing Buckets (Working Days)</h2>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={ageingBuckets}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="bucket" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="count" name="Open Grievances" fill="#0f172a" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {user.role !== 'contractor' && (
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <h2 className="text-sm font-bold text-slate-900 mb-3">SLA Breach &amp; Escalation Rate per Officer</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Officer</th>
                  <th className="px-4 py-2.5">Role</th>
                  <th className="px-4 py-2.5">Grievances Handled</th>
                  <th className="px-4 py-2.5">Missed SLA / Escalated</th>
                  <th className="px-4 py-2.5">Breach Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {officerBreachRates.map((o) => (
                  <tr key={o.officerId}>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{o.officerName}</td>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-600">{o.role}</td>
                    <td className="px-4 py-2.5">{o.handledCount}</td>
                    <td className="px-4 py-2.5">{o.missedSlaCount}</td>
                    <td className="px-4 py-2.5 font-semibold">{o.breachRatePct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
