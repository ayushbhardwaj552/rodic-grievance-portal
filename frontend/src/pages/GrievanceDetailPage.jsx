import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Clock,
  Download,
  FileText,
  History,
  Lock,
  MessageSquare,
  Paperclip,
  Star
} from 'lucide-react';
import { apiFetch, downloadFile, formatIst, validateSelectedFiles } from '../api/client.js';
import { StatusBadge } from '../components/StatusBadge.jsx';

export function GrievanceDetailPage({ user }) {
  const { id } = useParams();
  const qc = useQueryClient();
  const isContractor = user.role === 'contractor';

  const [actionMsg, setActionMsg] = useState('');
  const [replyFiles, setReplyFiles] = useState([]);
  const [noteBody, setNoteBody] = useState('');
  const [noteFiles, setNoteFiles] = useState([]);
  const [ratingVal, setRatingVal] = useState(5);
  const [ratingFeedback, setRatingFeedback] = useState('');
  const [actionError, setActionError] = useState(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['grievance', id],
    queryFn: () => apiFetch(`/api/grievances/${id}`)
  });

  const { data: notesData } = useQuery({
    queryKey: ['grievance-internal-notes', id],
    queryFn: () => apiFetch(`/api/grievances/${id}/internal-notes`),
    enabled: !isContractor
  });

  const { data: auditData } = useQuery({
    queryKey: ['grievance-audit', id],
    queryFn: () => apiFetch(`/api/grievances/${id}/audit`)
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['grievance', id] });
    qc.invalidateQueries({ queryKey: ['grievance-audit', id] });
    qc.invalidateQueries({ queryKey: ['grievances'] });
    if (!isContractor) qc.invalidateQueries({ queryKey: ['grievance-internal-notes', id] });
  };

  const transitionMutation = useMutation({
    mutationFn: ({ endpoint, body, formData }) => {
      setActionError(null);
      if (formData) {
        return apiFetch(`/api/grievances/${id}/${endpoint}`, { method: 'POST', body: formData });
      }
      return apiFetch(`/api/grievances/${id}/${endpoint}`, {
        method: 'POST',
        body: body ? JSON.stringify(body) : undefined
      });
    },
    onSuccess: () => {
      setActionMsg('');
      setReplyFiles([]);
      refresh();
    },
    onError: (err) => setActionError(err.message)
  });

  const addInternalNote = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      fd.append('body', noteBody);
      for (const f of noteFiles) fd.append('files', f);
      return apiFetch(`/api/grievances/${id}/internal-notes`, { method: 'POST', body: fd });
    },
    onSuccess: () => {
      setNoteBody('');
      setNoteFiles([]);
      refresh();
    },
    onError: (err) => setActionError(err.message)
  });

  const submitRating = useMutation({
    mutationFn: () =>
      apiFetch(`/api/export/grievances/${id}/rating`, {
        method: 'POST',
        body: JSON.stringify({ rating: Number(ratingVal), feedback: ratingFeedback || undefined })
      }),
    onSuccess: refresh,
    onError: (err) => setActionError(err.message)
  });

  if (isLoading) return <div className="p-8 text-center text-sm text-slate-500">Loading grievance...</div>;
  if (error) {
    return (
      <div className="max-w-3xl mx-auto bg-white rounded-xl border border-red-200 p-6 text-red-700 text-sm">
        {error.message}
      </div>
    );
  }

  const { grievance: g, events, replies, attachments, escalations, rating } = data;
  const internalNotes = notesData?.internalNotes || [];
  const audit = auditData?.audit || [];

  const canOfficerAct =
    !isContractor &&
    (user.role === 'admin' || g.currentOfficerId === user.id);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900">
          <ArrowLeft className="w-4 h-4" />
          Back to List
        </Link>
        <button
          type="button"
          onClick={() => {
            setActionError(null);
            downloadFile(
              `/api/export/grievances/${g.id}/ack-pdf`,
              `${g.grievanceNumber}-acknowledgement.pdf`
            ).catch((e) => setActionError(e.message));
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <Download className="w-4 h-4" />
          Download Ack PDF
        </button>
      </div>

      {/* Header & SLA Deadlines Card */}
      <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="font-mono text-sm font-bold text-indigo-700">{g.grievanceNumber}</span>
              <StatusBadge status={g.status} />
              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                Level {g.currentLevel}
              </span>
              {g.slaMode === 'hours' && (
                <span className="rounded-md bg-purple-100 px-2 py-0.5 text-xs font-semibold text-purple-800">
                  Variant B: Working-Hours SLA
                </span>
              )}
            </div>
            <h1 className="text-xl font-bold text-slate-900 mt-2">{g.subject}</h1>
            <p className="text-sm text-slate-600 mt-1">
              {g.companyName} · {g.packageCode} ({g.packageName}) · {g.categoryName}
              {g.referenceNo ? ` · Ref: ${g.referenceNo}` : ''}
              {g.amount != null ? ` · ₹${Number(g.amount).toLocaleString('en-IN')}` : ''}
            </p>
          </div>
          <div className="text-right text-xs text-slate-500">
            <div>Assigned Officer</div>
            <div className="text-sm font-semibold text-slate-900">{g.currentOfficerName}</div>
            <div className="mt-1">Reopens: {g.reopenCount}</div>
          </div>
        </div>

        <p className="text-sm text-slate-800 whitespace-pre-wrap bg-slate-50 rounded-lg p-4 border border-slate-200">
          {g.description}
        </p>

        {/* Both Original and Current Deadlines clearly shown */}
        <div className="grid sm:grid-cols-4 gap-3 pt-1">
          <div className="rounded-lg border border-slate-200 p-3">
            <div className="text-xs text-slate-500">SLA Start (IST)</div>
            <div className="text-sm font-semibold text-slate-900 mt-0.5">{formatIst(g.slaStartAt)}</div>
          </div>
          <div className="rounded-lg border border-slate-200 p-3">
            <div className="text-xs text-slate-500">Ack Due (2d)</div>
            <div className="text-sm font-semibold text-slate-900 mt-0.5">{formatIst(g.ackDue)}</div>
          </div>
          <div className="rounded-lg border border-slate-200 p-3">
            <div className="text-xs text-slate-500">Original Deadline</div>
            <div className="text-sm font-semibold text-slate-900 mt-0.5">{formatIst(g.deadlineOriginal)}</div>
          </div>
          <div className="rounded-lg border border-indigo-200 bg-indigo-50/40 p-3">
            <div className="text-xs text-indigo-700 font-medium flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" />
              Current Deadline
            </div>
            <div className="text-sm font-bold text-indigo-950 mt-0.5">{formatIst(g.deadlineCurrent)}</div>
            {g.slaMode === 'hours' && g.pausedWorkingMinutes > 0 ? (
              <div className="text-[11px] text-amber-800 mt-0.5">
                Includes +{(g.pausedWorkingMinutes / 60).toFixed(1)}h ({g.pausedWorkingMinutes}m) paused
              </div>
            ) : (
              g.pausedWorkingDays > 0 && (
                <div className="text-[11px] text-amber-800 mt-0.5">
                  Includes +{g.pausedWorkingDays} paused working day(s)
                </div>
              )
            )}
          </div>
        </div>

        {attachments.length > 0 && (
          <div className="pt-2">
            <div className="text-xs font-semibold uppercase text-slate-500 mb-2">Attachments</div>
            <div className="flex flex-wrap gap-2">
              {attachments.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => downloadFile(`/api/files/attachments/${a.id}`, a.originalName).catch((e) => setActionError(e.message))}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <Paperclip className="w-3.5 h-3.5" />
                  {a.originalName}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Role-Specific Actions */}
      {actionError && (
        <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-sm text-red-700">{actionError}</div>
      )}

      {canOfficerAct && !['Closed', 'Resolved', 'Breached', 'Awaiting contractor'].includes(g.status) && (
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-700">Officer Workflow Actions</h2>
          <div className="flex flex-wrap gap-2">
            {g.status === 'Submitted' && (
              <button
                onClick={() => transitionMutation.mutate({ endpoint: 'acknowledge' })}
                disabled={transitionMutation.isPending}
                className="rounded-lg bg-indigo-600 text-white px-4 py-2 text-sm font-medium hover:bg-indigo-700"
              >
                Acknowledge Grievance
              </button>
            )}
            {['Acknowledged', 'Reopened'].includes(g.status) && (
              <button
                onClick={() => transitionMutation.mutate({ endpoint: 'review' })}
                disabled={transitionMutation.isPending}
                className="rounded-lg bg-blue-600 text-white px-4 py-2 text-sm font-medium hover:bg-blue-700"
              >
                Move to Under Review
              </button>
            )}
          </div>

          {['Acknowledged', 'Under review', 'Reopened'].includes(g.status) && (
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <textarea
                rows={3}
                value={actionMsg}
                onChange={(e) => setActionMsg(e.target.value)}
                placeholder="Write information request to contractor OR written resolution reply..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <input
                  type="file"
                  multiple
                  onChange={(e) => {
                    const selected = Array.from(e.target.files || []);
                    const msg = validateSelectedFiles(selected);
                    if (msg) {
                      setActionError(msg);
                      e.target.value = '';
                      setReplyFiles([]);
                      return;
                    }
                    setActionError(null);
                    setReplyFiles(selected);
                  }}
                  className="text-xs text-slate-600"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!actionMsg.trim() || transitionMutation.isPending}
                    onClick={() =>
                      transitionMutation.mutate({
                        endpoint: 'request-info',
                        body: { message: actionMsg }
                      })
                    }
                    className="rounded-lg border border-amber-400 bg-amber-50 text-amber-900 px-4 py-2 text-sm font-medium hover:bg-amber-100 disabled:opacity-50"
                  >
                    Request Info (Pause Clock)
                  </button>
                  <button
                    type="button"
                    disabled={!actionMsg.trim() || transitionMutation.isPending}
                    onClick={() => {
                      const fd = new FormData();
                      fd.append('message', actionMsg);
                      for (const f of replyFiles) fd.append('files', f);
                      transitionMutation.mutate({ endpoint: 'resolve', formData: fd });
                    }}
                    className="rounded-lg bg-emerald-600 text-white px-4 py-2 text-sm font-medium hover:bg-emerald-700 disabled:opacity-50"
                  >
                    Resolve with Reply
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {isContractor && g.status === 'Awaiting contractor' && (
        <div className="bg-amber-50/60 rounded-xl border border-amber-300 p-5 space-y-3">
          <h2 className="text-sm font-bold text-amber-950">Reply Requested by Officer (SLA Clock Paused)</h2>
          <textarea
            rows={3}
            value={actionMsg}
            onChange={(e) => setActionMsg(e.target.value)}
            placeholder="Provide requested clarification or documents to resume SLA..."
            className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <input
              type="file"
              multiple
              onChange={(e) => {
                const selected = Array.from(e.target.files || []);
                const msg = validateSelectedFiles(selected);
                if (msg) {
                  setActionError(msg);
                  e.target.value = '';
                  setReplyFiles([]);
                  return;
                }
                setActionError(null);
                setReplyFiles(selected);
              }}
              className="text-xs text-slate-700"
            />
            <button
              type="button"
              disabled={!actionMsg.trim() || transitionMutation.isPending}
              onClick={() => {
                const fd = new FormData();
                fd.append('message', actionMsg);
                for (const f of replyFiles) fd.append('files', f);
                transitionMutation.mutate({ endpoint: 'reply', formData: fd });
              }}
              className="rounded-lg bg-slate-900 text-white px-4 py-2 text-sm font-medium hover:bg-slate-800 disabled:opacity-50"
            >
              Submit Reply &amp; Resume Clock
            </button>
          </div>
        </div>
      )}

      {isContractor && g.status === 'Resolved' && (
        <div className="bg-emerald-50/70 rounded-xl border border-emerald-300 p-5 space-y-3">
          <h2 className="text-sm font-bold text-emerald-950">
            Resolution Submitted — Accept or Dispute within 10 Working Days
          </h2>
          <p className="text-xs text-emerald-800">
            If no action is taken for 10 working days after resolution, this grievance auto-closes.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => transitionMutation.mutate({ endpoint: 'accept' })}
              disabled={transitionMutation.isPending}
              className="rounded-lg bg-emerald-700 text-white px-4 py-2 text-sm font-medium hover:bg-emerald-800"
            >
              Accept &amp; Close Grievance
            </button>
          </div>
          <div className="pt-2 border-t border-emerald-200 space-y-2">
            <textarea
              rows={2}
              value={actionMsg}
              onChange={(e) => setActionMsg(e.target.value)}
              placeholder="If unsatisfied, state reason to dispute and reopen..."
              className="w-full rounded-lg border border-emerald-300 bg-white px-3 py-2 text-sm"
            />
            <button
              type="button"
              disabled={!actionMsg.trim() || transitionMutation.isPending}
              onClick={() =>
                transitionMutation.mutate({ endpoint: 'dispute', body: { message: actionMsg } })
              }
              className="rounded-lg bg-orange-600 text-white px-4 py-2 text-sm font-medium hover:bg-orange-700 disabled:opacity-50"
            >
              Dispute &amp; Reopen
            </button>
          </div>
        </div>
      )}

      {g.status === 'Closed' && (isContractor || rating) && (
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <Star className="w-4 h-4 text-amber-500" />
            Contractor Closure Satisfaction Rating
          </h2>
          {rating ? (
            <div className="mt-2 text-sm text-slate-700">
              Rated <span className="font-bold">{rating.rating}/5</span>
              {rating.feedback ? ` — "${rating.feedback}"` : ''}
            </div>
          ) : (
            <div className="mt-3 space-y-2">
              <div className="flex items-center gap-2">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setRatingVal(n)}
                    className={`px-3 py-1 rounded border text-sm font-semibold ${
                      ratingVal === n ? 'bg-amber-500 text-white border-amber-600' : 'bg-white text-slate-700 border-slate-300'
                    }`}
                  >
                    {n} ★
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={ratingFeedback}
                onChange={(e) => setRatingFeedback(e.target.value)}
                placeholder="Optional feedback on resolution quality..."
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
              <button
                type="button"
                onClick={() => submitRating.mutate()}
                className="rounded-lg bg-slate-900 text-white px-4 py-1.5 text-sm font-medium"
              >
                Submit Rating
              </button>
            </div>
          )}
        </div>
      )}

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Public Replies */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-700 flex items-center gap-2">
            <MessageSquare className="w-4 h-4" />
            Official Correspondence
          </h2>
          {replies.length === 0 ? (
            <p className="text-sm text-slate-500">No replies exchanged yet.</p>
          ) : (
            <div className="space-y-3">
              {replies.map((r) => (
                <div
                  key={r.id}
                  className={`rounded-lg border p-3.5 text-sm ${
                    r.isResolution ? 'border-emerald-200 bg-emerald-50/50' : 'border-slate-200 bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                    <span className="font-semibold text-slate-800">
                      {r.authorName} ({r.authorRole}) {r.isResolution ? '· RESOLUTION' : ''}
                    </span>
                    <span>{formatIst(r.createdAt)}</span>
                  </div>
                  <p className="text-slate-800 whitespace-pre-wrap">{r.body}</p>
                  {r.attachments?.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {r.attachments.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => downloadFile(`/api/files/attachments/${a.id}`, a.originalName).catch((e) => setActionError(e.message))}
                          className="inline-flex items-center gap-1 text-xs text-indigo-700 hover:underline cursor-pointer"
                        >
                          <Paperclip className="w-3 h-3" />
                          {a.originalName}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Timeline & Escalations */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-700 flex items-center gap-2">
            <History className="w-4 h-4" />
            Status &amp; Escalation Timeline
          </h2>
          <div className="space-y-3">
            {events.map((ev) => (
              <div key={ev.id} className="border-l-2 border-indigo-200 pl-3 py-0.5 text-sm">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-semibold text-slate-800 uppercase">{ev.eventType.replace(/_/g, ' ')}</span>
                  <span>{formatIst(ev.createdAt)}</span>
                </div>
                <p className="text-slate-700 text-xs mt-0.5">{ev.notes}</p>
                {ev.originalOfficerName && ev.actualOfficerName && ev.originalOfficerId !== ev.actualOfficerId && (
                  <p className="text-[11px] text-amber-800 mt-0.5">
                    Leave Reroute: Primary {ev.originalOfficerName} → Alternate {ev.actualOfficerName}
                  </p>
                )}
              </div>
            ))}
          </div>
          {escalations.length > 0 && (
            <div className="pt-3 border-t border-slate-100">
              <div className="text-xs font-semibold uppercase text-red-700 mb-2">Escalation Records</div>
              {escalations.map((esc) => (
                <div key={esc.id} className="text-xs text-slate-700 bg-red-50/50 border border-red-100 rounded p-2 mb-1.5">
                  L{esc.fromLevel} → {esc.toLevel === 4 ? 'BREACHED' : `L${esc.toLevel}`} · {esc.reason} ({formatIst(esc.escalatedAt)})
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Visually Separated Internal Notes Panel — Officers & Admin ONLY */}
      {!isContractor && (
        <div className="bg-rose-50/60 rounded-xl border-2 border-rose-300 p-5 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 text-rose-900 font-bold text-sm">
              <Lock className="w-4 h-4" />
              Internal Officer Notes (Confidential — Never Visible to Contractor)
            </div>
            <span className="text-xs font-semibold px-2 py-0.5 rounded bg-rose-200 text-rose-900">
              Isolated Table &amp; Serializer
            </span>
          </div>

          <div className="space-y-2.5">
            {internalNotes.length === 0 ? (
              <p className="text-sm text-rose-800/80">No internal notes recorded.</p>
            ) : (
              internalNotes.map((n) => (
                <div key={n.id} className="bg-white rounded-lg border border-rose-200 p-3 text-sm">
                  <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                    <span className="font-semibold text-slate-800">{n.authorName} ({n.authorRole})</span>
                    <span>{formatIst(n.createdAt)}</span>
                  </div>
                  <p className="text-slate-800 whitespace-pre-wrap">{n.body}</p>
                  {n.attachments?.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {n.attachments.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => downloadFile(`/api/files/internal-attachments/${a.id}`, a.originalName).catch((e) => setActionError(e.message))}
                          className="inline-flex items-center gap-1 text-xs text-rose-700 hover:underline cursor-pointer"
                        >
                          <Paperclip className="w-3 h-3" />
                          {a.originalName}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="pt-2 border-t border-rose-200 space-y-2">
            <textarea
              rows={2}
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
              placeholder="Add confidential internal note (excluded from all contractor views, exports & notifications)..."
              className="w-full rounded-lg border border-rose-300 bg-white px-3 py-2 text-sm"
            />
            <div className="flex items-center justify-between gap-2">
              <input
                type="file"
                multiple
                onChange={(e) => {
                  const selected = Array.from(e.target.files || []);
                  const msg = validateSelectedFiles(selected);
                  if (msg) {
                    setActionError(msg);
                    e.target.value = '';
                    setNoteFiles([]);
                    return;
                  }
                  setActionError(null);
                  setNoteFiles(selected);
                }}
                className="text-xs text-rose-900"
              />
              <button
                type="button"
                disabled={!noteBody.trim() || addInternalNote.isPending}
                onClick={() => addInternalNote.mutate()}
                className="rounded-lg bg-rose-800 text-white px-4 py-1.5 text-sm font-medium hover:bg-rose-900 disabled:opacity-50"
              >
                Save Internal Note
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Audit Trail */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
        <h2 className="text-sm font-bold uppercase tracking-wider text-slate-700 flex items-center gap-2">
          <FileText className="w-4 h-4" />
          Append-Only Audit Trail
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
              <tr>
                <th className="px-3 py-2">When (IST)</th>
                <th className="px-3 py-2">Actor</th>
                <th className="px-3 py-2">Action</th>
                <th className="px-3 py-2">Field</th>
                <th className="px-3 py-2">Old → New</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {audit.map((a) => (
                <tr key={a.id}>
                  <td className="px-3 py-2 whitespace-nowrap">{formatIst(a.at)}</td>
                  <td className="px-3 py-2">{a.whoEmail || 'system'} ({a.role || 'system'})</td>
                  <td className="px-3 py-2 font-mono">{a.action}</td>
                  <td className="px-3 py-2 font-mono">{a.field || '—'}</td>
                  <td className="px-3 py-2">
                    {a.oldValue ?? '—'} → <span className="font-semibold">{a.newValue ?? '—'}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
