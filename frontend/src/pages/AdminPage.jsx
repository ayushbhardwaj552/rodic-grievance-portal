import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Building2,
  Calendar,
  Clock,
  Play,
  RotateCcw,
  Settings2,
  UserPlus,
  Users
} from 'lucide-react';
import { apiFetch, formatIst } from '../api/client.js';

export function AdminPage() {
  const qc = useQueryClient();
  const [tab, setTab] = useState('clock');
  const [clockInput, setClockInput] = useState('2026-12-11T17:00:00+05:30');
  const [holidayDate, setHolidayDate] = useState('');
  const [holidayName, setHolidayName] = useState('');
  const [leaveForm, setLeaveForm] = useState({
    officerId: '',
    alternateOfficerId: '',
    startDate: '2026-12-10',
    endDate: '2026-12-18',
    reason: 'Annual leave'
  });
  const [userForm, setUserForm] = useState({
    fullName: '',
    email: '',
    password: 'Password@123',
    role: 'contractor',
    companyId: ''
  });
  const [companyForm, setCompanyForm] = useState({ name: '', code: '' });
  const [packageForm, setPackageForm] = useState({ code: '', name: '', location: '' });
  const [assignCompanyByPkg, setAssignCompanyByPkg] = useState({});
  const [statusMsg, setStatusMsg] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);

  const notifySuccess = (msg) => {
    setErrorMsg(null);
    setStatusMsg(msg);
  };
  const notifyError = (err) => {
    setStatusMsg(null);
    setErrorMsg(err?.message || 'Operation failed');
  };

  const { data: clock } = useQuery({ queryKey: ['clock'], queryFn: () => apiFetch('/api/clock') });
  const { data: variant } = useQuery({ queryKey: ['variant'], queryFn: () => apiFetch('/api/admin/variant') });
  const { data: routing } = useQuery({ queryKey: ['routing'], queryFn: () => apiFetch('/api/routing') });
  const { data: usersData } = useQuery({ queryKey: ['admin-users'], queryFn: () => apiFetch('/api/admin/users') });
  const { data: companiesData } = useQuery({ queryKey: ['admin-companies'], queryFn: () => apiFetch('/api/admin/companies') });
  const { data: packagesData } = useQuery({ queryKey: ['admin-packages'], queryFn: () => apiFetch('/api/admin/packages') });
  const { data: holidaysData } = useQuery({ queryKey: ['admin-holidays'], queryFn: () => apiFetch('/api/admin/holidays') });
  const { data: leavesData } = useQuery({ queryKey: ['admin-leaves'], queryFn: () => apiFetch('/api/admin/leaves') });

  const users = usersData?.users || [];
  const companies = companiesData?.companies || [];
  const packages = packagesData?.packages || [];
  const officers = users.filter((u) => ['l1_officer', 'l2_officer', 'l3_officer'].includes(u.role));

  const setClock = useMutation({
    mutationFn: (isoTime) => apiFetch('/api/clock/set', { method: 'POST', body: JSON.stringify({ isoTime }) }),
    onSuccess: (d) => {
      qc.invalidateQueries({ queryKey: ['clock'] });
      notifySuccess(`Clock set to ${formatIst(d.currentTime)}`);
    },
    onError: notifyError
  });

  const advanceClock = useMutation({
    mutationFn: (days) => apiFetch('/api/clock/advance', { method: 'POST', body: JSON.stringify({ days }) }),
    onSuccess: (d) => {
      qc.invalidateQueries({ queryKey: ['clock'] });
      notifySuccess(`Clock advanced to ${formatIst(d.currentTime)}`);
    },
    onError: notifyError
  });

  const resetClock = useMutation({
    mutationFn: () => apiFetch('/api/clock/reset', { method: 'POST' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['clock'] });
      notifySuccess('Clock reset to realtime');
    },
    onError: notifyError
  });

  const runSweep = useMutation({
    mutationFn: () => apiFetch('/api/admin/run-escalation-sweep', { method: 'POST' }),
    onSuccess: (d) => {
      qc.invalidateQueries({ queryKey: ['grievances'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      notifySuccess(`Sweep completed: escalated=${d.escalated}, breached=${d.breached}, autoClosed=${d.closed}`);
    },
    onError: notifyError
  });

  const setVariantMutation = useMutation({
    mutationFn: (v) => apiFetch('/api/admin/variant', { method: 'PUT', body: JSON.stringify({ variant: v }) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['variant'] });
      notifySuccess('Variant updated');
    },
    onError: notifyError
  });

  const updateRouting = useMutation({
    mutationFn: (payload) => apiFetch('/api/routing', { method: 'PUT', body: JSON.stringify(payload) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['routing'] });
      notifySuccess('Routing rule updated (applies to new grievances only)');
    },
    onError: notifyError
  });

  const addHoliday = useMutation({
    mutationFn: () =>
      apiFetch('/api/admin/holidays', {
        method: 'POST',
        body: JSON.stringify({ holidayDate, name: holidayName })
      }),
    onSuccess: () => {
      setHolidayDate('');
      setHolidayName('');
      qc.invalidateQueries({ queryKey: ['admin-holidays'] });
      notifySuccess('Holiday saved');
    },
    onError: notifyError
  });

  const deleteHoliday = useMutation({
    mutationFn: (id) => apiFetch(`/api/admin/holidays/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-holidays'] });
      notifySuccess('Holiday removed');
    },
    onError: notifyError
  });

  const addLeave = useMutation({
    mutationFn: () =>
      apiFetch('/api/admin/leaves', {
        method: 'POST',
        body: JSON.stringify({
          ...leaveForm,
          officerId: Number(leaveForm.officerId),
          alternateOfficerId: Number(leaveForm.alternateOfficerId)
        })
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-leaves'] });
      notifySuccess('Leave record added');
    },
    onError: notifyError
  });

  const deleteLeave = useMutation({
    mutationFn: (id) => apiFetch(`/api/admin/leaves/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-leaves'] });
      notifySuccess('Leave record deleted');
    },
    onError: notifyError
  });

  const createUser = useMutation({
    mutationFn: () =>
      apiFetch('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          fullName: userForm.fullName,
          email: userForm.email,
          password: userForm.password,
          role: userForm.role,
          companyId: userForm.role === 'contractor' ? Number(userForm.companyId) : null
        })
      }),
    onSuccess: () => {
      setUserForm({ fullName: '', email: '', password: 'Password@123', role: 'contractor', companyId: '' });
      qc.invalidateQueries({ queryKey: ['admin-users'] });
      notifySuccess('User created');
    },
    onError: notifyError
  });

  const toggleUserActive = useMutation({
    mutationFn: ({ id, active }) =>
      apiFetch(`/api/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify({ active }) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-users'] });
      notifySuccess('User status updated');
    },
    onError: notifyError
  });

  const createCompany = useMutation({
    mutationFn: () => apiFetch('/api/admin/companies', { method: 'POST', body: JSON.stringify(companyForm) }),
    onSuccess: () => {
      setCompanyForm({ name: '', code: '' });
      qc.invalidateQueries({ queryKey: ['admin-companies'] });
      notifySuccess('Company created');
    },
    onError: notifyError
  });

  const createPackage = useMutation({
    mutationFn: () => apiFetch('/api/admin/packages', { method: 'POST', body: JSON.stringify(packageForm) }),
    onSuccess: () => {
      setPackageForm({ code: '', name: '', location: '' });
      qc.invalidateQueries({ queryKey: ['admin-packages'] });
      notifySuccess('Package created');
    },
    onError: notifyError
  });

  const assignCompany = useMutation({
    mutationFn: ({ packageId, companyId }) =>
      apiFetch(`/api/admin/packages/${packageId}/assign-company`, {
        method: 'POST',
        body: JSON.stringify({ companyId: Number(companyId) })
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-packages'] });
      notifySuccess('Contractor assigned to package');
    },
    onError: notifyError
  });

  const unassignCompany = useMutation({
    mutationFn: ({ packageId, companyId }) =>
      apiFetch(`/api/admin/packages/${packageId}/assign-company/${companyId}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-packages'] });
      notifySuccess('Contractor removed from package');
    },
    onError: notifyError
  });

  const tabs = [
    { id: 'clock', label: 'Test Clock (DEV)', Icon: Clock },
    { id: 'variants', label: 'Variants A–D', Icon: Settings2 },
    { id: 'routing', label: 'Routing Table', Icon: Users },
    { id: 'holidays', label: 'Holidays & Leave', Icon: Calendar },
    { id: 'users', label: 'Users', Icon: UserPlus },
    { id: 'packages', label: 'Companies & Packages', Icon: Building2 }
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Admin Console</h1>
        <p className="text-sm text-slate-500">
          Manage test clock, variant policies, package/category routing, holidays, leaves, users, companies, and packages.
        </p>
      </div>

      {statusMsg && (
        <div className="rounded-lg bg-indigo-50 border border-indigo-200 px-4 py-2.5 text-sm text-indigo-900">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-2.5 text-sm text-red-800">
          {errorMsg}
        </div>
      )}

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {tabs.map(({ id, label, Icon }) => (
          <button
            key={id}
            onClick={() => {
              setErrorMsg(null);
              setTab(id);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium ${
              tab === id ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Icon className="w-4 h-4" />
            {label}
          </button>
        ))}
      </div>

      {tab === 'clock' && (
        <div className="bg-white rounded-xl border border-amber-300 p-6 space-y-5">
          <div className="flex items-center gap-2 text-amber-900 font-bold">
            <AlertTriangle className="w-5 h-5 text-amber-600" />
            DEV MODE TEST CLOCK (Shared across all replicas via PostgreSQL)
          </div>
          <div className="grid sm:grid-cols-2 gap-4 bg-slate-50 p-4 rounded-lg border border-slate-200 text-sm">
            <div>
              <div className="text-xs text-slate-500">Clock Mode</div>
              <div className="font-mono font-bold uppercase text-slate-900">{clock?.mode || 'realtime'}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Current Server Time (IST)</div>
              <div className="font-semibold text-slate-900">{formatIst(clock?.currentTime)}</div>
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <div className="flex-1 min-w-[260px]">
              <label className="block text-xs font-medium text-slate-700 mb-1">Set Exact ISO-8601 Time (IST +05:30)</label>
              <input
                type="text"
                value={clockInput}
                onChange={(e) => setClockInput(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </div>
            <button
              onClick={() => setClock.mutate(clockInput)}
              className="rounded-lg bg-slate-900 text-white px-4 py-2 text-sm font-medium hover:bg-slate-800"
            >
              Set Fixed Time
            </button>
            <button
              onClick={() => advanceClock.mutate(1)}
              className="rounded-lg bg-amber-500 text-slate-950 px-4 py-2 text-sm font-semibold hover:bg-amber-400"
            >
              +1 Day
            </button>
            <button
              onClick={() => advanceClock.mutate(7)}
              className="rounded-lg bg-amber-500 text-slate-950 px-4 py-2 text-sm font-semibold hover:bg-amber-400"
            >
              +1 Week
            </button>
            <button
              onClick={() => resetClock.mutate()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="w-4 h-4" />
              Reset Realtime
            </button>
          </div>

          <div className="pt-3 border-t border-slate-200 flex items-center justify-between flex-wrap gap-3">
            <p className="text-xs text-slate-600">
              Background workers sweep automatically; click to trigger an immediate deterministic sweep after jumping the clock.
            </p>
            <button
              onClick={() => runSweep.mutate()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 text-white px-4 py-2 text-sm font-medium hover:bg-indigo-700"
            >
              <Play className="w-4 h-4" />
              Run Escalation &amp; Auto-Close Sweep Now
            </button>
          </div>
        </div>
      )}

      {tab === 'variants' && (
        <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
          <h2 className="text-lg font-bold text-slate-900">Config-Driven Variant Switcher</h2>
          <p className="text-sm text-slate-600">
            Active Variant: <span className="font-mono font-bold text-indigo-700">{variant?.variant || 'NONE'}</span>
          </p>
          <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {[
              { code: 'NONE', title: 'Standard (Base)', desc: '7d L1, 5d L2/L3 working days' },
              { code: 'A', title: 'Variant A', desc: 'Amount > ₹25L skips L1 → starts at L2' },
              { code: 'B', title: 'Variant B', desc: 'Working HOURS (09:30–18:00 IST)' },
              { code: 'C', title: 'Variant C', desc: '1 reopen; 2nd dispute → L3 (3d)' },
              { code: 'D', title: 'Variant D', desc: 'Leave rerouting to alternate officer' }
            ].map((item) => (
              <button
                key={item.code}
                onClick={() => setVariantMutation.mutate(item.code)}
                className={`text-left rounded-xl border p-4 transition-colors ${
                  variant?.variant === item.code
                    ? 'border-indigo-600 bg-indigo-50/70'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="font-bold text-sm text-slate-900">{item.title}</div>
                <div className="text-xs text-slate-600 mt-1">{item.desc}</div>
              </button>
            ))}
          </div>
        </div>
      )}

      {tab === 'routing' && (
        <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
          <div className="rounded-lg bg-sky-50 border border-sky-200 px-4 py-2.5 text-xs font-medium text-sky-900">
            Notice: Routing changes apply strictly to NEW grievances. Existing grievances keep their snapshotted L1/L2/L3 officers.
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                <tr>
                  <th className="px-3 py-2">Package</th>
                  <th className="px-3 py-2">Category</th>
                  <th className="px-3 py-2">Level</th>
                  <th className="px-3 py-2">Assigned Officer</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(routing?.rules || []).map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2 font-medium">{r.package_code}</td>
                    <td className="px-3 py-2">{r.category_name}</td>
                    <td className="px-3 py-2 font-mono">L{r.level}</td>
                    <td className="px-3 py-2">
                      <select
                        value={r.officer_id}
                        onChange={(e) =>
                          updateRouting.mutate({
                            categoryId: r.category_id,
                            packageId: r.package_id,
                            level: r.level,
                            officerId: Number(e.target.value)
                          })
                        }
                        className="rounded border border-slate-300 px-2 py-1 bg-white"
                      >
                        {officers.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.full_name} ({o.role})
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'holidays' && (
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <h2 className="text-sm font-bold uppercase text-slate-800">Notified Holidays (IST)</h2>
            <div className="flex flex-wrap gap-2">
              <input
                type="date"
                value={holidayDate}
                onChange={(e) => setHolidayDate(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm min-w-0"
              />
              <input
                type="text"
                placeholder="Holiday name"
                value={holidayName}
                onChange={(e) => setHolidayName(e.target.value)}
                className="flex-1 min-w-[140px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
              <button
                onClick={() => addHoliday.mutate()}
                disabled={!holidayDate || !holidayName}
                className="rounded-lg bg-slate-900 text-white px-3 py-1.5 text-sm font-medium disabled:opacity-50"
              >
                Add
              </button>
            </div>
            <div className="divide-y divide-slate-100 text-sm">
              {(holidaysData?.holidays || []).map((h) => (
                <div key={h.id} className="py-2 flex items-center justify-between">
                  <div>
                    <span className="font-mono font-medium">{h.holiday_date}</span> — {h.name}
                  </div>
                  <button
                    onClick={() => deleteHoliday.mutate(h.id)}
                    className="text-xs text-red-600 hover:underline"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <h2 className="text-sm font-bold uppercase text-slate-800">Officer Leave Roster (Variant D)</h2>
            <div className="grid sm:grid-cols-2 gap-2 text-sm">
              <select
                value={leaveForm.officerId}
                onChange={(e) => setLeaveForm((p) => ({ ...p, officerId: e.target.value }))}
                className="w-full min-w-0 rounded-lg border border-slate-300 px-2.5 py-1.5"
              >
                <option value="">Officer on leave</option>
                {officers.map((o) => (
                  <option key={o.id} value={o.id}>{o.full_name}</option>
                ))}
              </select>
              <select
                value={leaveForm.alternateOfficerId}
                onChange={(e) => setLeaveForm((p) => ({ ...p, alternateOfficerId: e.target.value }))}
                className="w-full min-w-0 rounded-lg border border-slate-300 px-2.5 py-1.5"
              >
                <option value="">Alternate officer</option>
                {officers.map((o) => (
                  <option key={o.id} value={o.id}>{o.full_name}</option>
                ))}
              </select>
              <input
                type="date"
                value={leaveForm.startDate}
                onChange={(e) => setLeaveForm((p) => ({ ...p, startDate: e.target.value }))}
                className="w-full min-w-0 rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
              <input
                type="date"
                value={leaveForm.endDate}
                onChange={(e) => setLeaveForm((p) => ({ ...p, endDate: e.target.value }))}
                className="w-full min-w-0 rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
            </div>
            <button
              onClick={() => addLeave.mutate()}
              disabled={!leaveForm.officerId || !leaveForm.alternateOfficerId}
              className="rounded-lg bg-slate-900 text-white px-4 py-1.5 text-sm font-medium disabled:opacity-50"
            >
              Add Leave Record
            </button>
            <div className="divide-y divide-slate-100 text-xs">
              {(leavesData?.leaves || []).map((l) => (
                <div key={l.id} className="py-2 flex items-center justify-between">
                  <div>
                    <strong>{l.officer_name}</strong> → {l.alternate_officer_name} ({l.start_date} to {l.end_date})
                  </div>
                  <button onClick={() => deleteLeave.mutate(l.id)} className="text-red-600 hover:underline">
                    Delete
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'users' && (
        <div className="grid lg:grid-cols-3 gap-6">
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
            <h2 className="text-sm font-bold uppercase text-slate-800">Create User</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createUser.mutate();
              }}
              className="space-y-3 text-sm"
            >
              <input
                type="text"
                placeholder="Full Name"
                value={userForm.fullName}
                onChange={(e) => setUserForm((p) => ({ ...p, fullName: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                required
              />
              <input
                type="email"
                placeholder="Email"
                value={userForm.email}
                onChange={(e) => setUserForm((p) => ({ ...p, email: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                required
              />
              <input
                type="password"
                placeholder="Password (min 6)"
                value={userForm.password}
                onChange={(e) => setUserForm((p) => ({ ...p, password: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                minLength={6}
                required
              />
              <select
                value={userForm.role}
                onChange={(e) => setUserForm((p) => ({ ...p, role: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 bg-white"
              >
                <option value="contractor">Contractor</option>
                <option value="l1_officer">L1 Officer</option>
                <option value="l2_officer">L2 Officer</option>
                <option value="l3_officer">L3 Officer</option>
                <option value="admin">Admin</option>
              </select>
              {userForm.role === 'contractor' && (
                <select
                  value={userForm.companyId}
                  onChange={(e) => setUserForm((p) => ({ ...p, companyId: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 bg-white"
                  required
                >
                  <option value="">Select Contractor Company</option>
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>{c.name} ({c.code})</option>
                  ))}
                </select>
              )}
              <button
                type="submit"
                disabled={createUser.isPending}
                className="w-full rounded-lg bg-slate-900 text-white py-2 font-medium hover:bg-slate-800 disabled:opacity-50"
              >
                Create User
              </button>
            </form>
          </div>

          <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-5">
            <h2 className="text-sm font-bold uppercase text-slate-800 mb-3">Registered Users</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                  <tr>
                    <th className="px-3 py-2">Name &amp; Email</th>
                    <th className="px-3 py-2">Role</th>
                    <th className="px-3 py-2">Company</th>
                    <th className="px-3 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="px-3 py-2">
                        <div className="font-medium text-slate-900">{u.full_name}</div>
                        <div className="text-slate-500">{u.email}</div>
                      </td>
                      <td className="px-3 py-2 font-mono">{u.role}</td>
                      <td className="px-3 py-2">{u.company_name || '—'}</td>
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          onClick={() => toggleUserActive.mutate({ id: u.id, active: !u.active })}
                          className={`rounded px-2 py-0.5 font-semibold ${
                            u.active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {u.active ? 'Active' : 'Inactive'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'packages' && (
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4 min-w-0">
            <h2 className="text-sm font-bold uppercase text-slate-800">Contractor Companies</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createCompany.mutate();
              }}
              className="flex flex-wrap gap-2 text-sm"
            >
              <input
                type="text"
                placeholder="Company Name"
                value={companyForm.name}
                onChange={(e) => setCompanyForm((p) => ({ ...p, name: e.target.value }))}
                className="flex-1 min-w-[140px] rounded-lg border border-slate-300 px-3 py-1.5"
                required
              />
              <input
                type="text"
                placeholder="Code"
                value={companyForm.code}
                onChange={(e) => setCompanyForm((p) => ({ ...p, code: e.target.value }))}
                className="w-24 rounded-lg border border-slate-300 px-3 py-1.5 uppercase"
                required
              />
              <button type="submit" className="rounded-lg bg-slate-900 text-white px-3 py-1.5 font-medium">
                Add
              </button>
            </form>
            <div className="divide-y divide-slate-100 text-sm">
              {companies.map((c) => (
                <div key={c.id} className="py-2 flex items-center justify-between">
                  <span className="font-medium text-slate-900">{c.name}</span>
                  <span className="font-mono text-xs bg-slate-100 px-2 py-0.5 rounded">{c.code}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4 min-w-0">
            <h2 className="text-sm font-bold uppercase text-slate-800">Project Packages &amp; Assignments</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createPackage.mutate();
              }}
              className="grid sm:grid-cols-3 gap-2 text-sm"
            >
              <input
                type="text"
                placeholder="PKG-04"
                value={packageForm.code}
                onChange={(e) => setPackageForm((p) => ({ ...p, code: e.target.value }))}
                className="w-full min-w-0 rounded-lg border border-slate-300 px-2.5 py-1.5 uppercase"
                required
              />
              <input
                type="text"
                placeholder="Package Name"
                value={packageForm.name}
                onChange={(e) => setPackageForm((p) => ({ ...p, name: e.target.value }))}
                className="w-full min-w-0 rounded-lg border border-slate-300 px-2.5 py-1.5"
                required
              />
              <button type="submit" className="rounded-lg bg-slate-900 text-white px-3 py-1.5 font-medium">
                Create Package
              </button>
            </form>
            <div className="space-y-3">
              {packages.map((pkg) => (
                <div key={pkg.id} className="rounded-lg border border-slate-200 p-3 text-xs space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-bold text-slate-900">{pkg.code} — {pkg.name}</span>
                    <span className="text-slate-500">{pkg.location}</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(pkg.companies || []).map((c) => (
                      <span key={c.id} className="inline-flex items-center gap-1 rounded bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-indigo-900">
                        {c.code}
                        <button
                          type="button"
                          onClick={() => unassignCompany.mutate({ packageId: pkg.id, companyId: c.id })}
                          className="text-red-600 font-bold ml-1"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <select
                      value={assignCompanyByPkg[pkg.id] || ''}
                      onChange={(e) => setAssignCompanyByPkg((p) => ({ ...p, [pkg.id]: e.target.value }))}
                      className="flex-1 min-w-0 rounded border border-slate-300 px-2 py-1 bg-white"
                    >
                      <option value="">Assign contractor company...</option>
                      {companies.map((c) => (
                        <option key={c.id} value={c.id}>{c.name} ({c.code})</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!assignCompanyByPkg[pkg.id]}
                      onClick={() => assignCompany.mutate({ packageId: pkg.id, companyId: assignCompanyByPkg[pkg.id] })}
                      className="rounded bg-slate-800 text-white px-2.5 py-1 font-medium disabled:opacity-50"
                    >
                      Assign
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
