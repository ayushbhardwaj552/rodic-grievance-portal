import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck, Mail } from 'lucide-react';
import { apiFetch, formatIst } from '../api/client.js';

export function NotificationsPage() {
  const qc = useQueryClient();
  const [channel, setChannel] = useState('');
  const [actionError, setActionError] = useState(null);

  const { data, isLoading } = useQuery({
    queryKey: ['notifications', channel],
    queryFn: () => apiFetch(`/api/notifications${channel ? `?channel=${channel}` : ''}`)
  });

  const markRead = useMutation({
    mutationFn: (id) => apiFetch(`/api/notifications/${id}/read`, { method: 'POST' }),
    onSuccess: () => {
      setActionError(null);
      qc.invalidateQueries({ queryKey: ['notifications'] });
      qc.invalidateQueries({ queryKey: ['notifications-unread-count'] });
    },
    onError: (err) => setActionError(err.message)
  });

  const markAllRead = useMutation({
    mutationFn: () => apiFetch('/api/notifications/read-all', { method: 'POST' }),
    onSuccess: () => {
      setActionError(null);
      qc.invalidateQueries({ queryKey: ['notifications'] });
      qc.invalidateQueries({ queryKey: ['notifications-unread-count'] });
    },
    onError: (err) => setActionError(err.message)
  });

  const items = data?.notifications || [];

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Notifications Outbox</h1>
          <p className="text-sm text-slate-500">
            Every status change and escalation writes transactional email and in-app notifications.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
          >
            <option value="">All Channels</option>
            <option value="in_app">In-App</option>
            <option value="email">Email Outbox</option>
          </select>
          <button
            onClick={() => markAllRead.mutate()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <CheckCheck className="w-4 h-4" />
            Mark All Read
          </button>
        </div>
      </div>

      {actionError && (
        <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-2.5 text-sm text-red-700">
          {actionError}
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-200">
        {isLoading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading outbox...</div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">No notifications yet.</div>
        ) : (
          items.map((n) => (
            <div key={n.id} className={`p-4 flex items-start justify-between gap-4 ${n.readAt ? 'bg-white' : 'bg-indigo-50/40'}`}>
              <div className="flex items-start gap-3">
                <div className={`mt-0.5 p-2 rounded-lg ${n.channel === 'email' ? 'bg-slate-100 text-slate-700' : 'bg-indigo-100 text-indigo-700'}`}>
                  {n.channel === 'email' ? <Mail className="w-4 h-4" /> : <Bell className="w-4 h-4" />}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                      {n.channel}
                    </span>
                    <span className="text-sm font-semibold text-slate-900">{n.subject}</span>
                  </div>
                  <div className="text-xs text-slate-500 mt-1">
                    To: {n.recipientEmail} · {formatIst(n.createdAt)}
                    {n.grievanceId && (
                      <>
                        {' · '}
                        <Link to={`/grievances/${n.grievanceId}`} className="text-indigo-700 hover:underline font-medium">
                          {n.grievanceNumber || `Grievance #${n.grievanceId}`}
                        </Link>
                      </>
                    )}
                  </div>
                </div>
              </div>
              {!n.readAt && (
                <button
                  onClick={() => markRead.mutate(n.id)}
                  className="text-xs font-medium text-indigo-700 hover:underline shrink-0"
                >
                  Mark read
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
