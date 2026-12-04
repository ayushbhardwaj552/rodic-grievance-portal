import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Link2 } from 'lucide-react';
import { apiFetch, formatIst, validateSelectedFiles } from '../api/client.js';

export function RaiseGrievancePage() {
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [packageId, setPackageId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [referenceNo, setReferenceNo] = useState('');
  const [linkedGrievanceId, setLinkedGrievanceId] = useState(null);
  const [files, setFiles] = useState([]);
  const [duplicates, setDuplicates] = useState([]);
  const [error, setError] = useState(null);

  const { data: meta } = useQuery({
    queryKey: ['grievance-meta'],
    queryFn: () => apiFetch('/api/grievances/meta')
  });

  useEffect(() => {
    if (meta?.packages?.length && !packageId) {
      setPackageId(String(meta.packages[0].id));
    }
    if (meta?.categories?.length && !categoryId) {
      setCategoryId(String(meta.categories[0].id));
    }
  }, [meta, packageId, categoryId]);

  useEffect(() => {
    if (!packageId || !categoryId || subject.trim().length < 4) {
      setDuplicates([]);
      return;
    }
    const handle = setTimeout(async () => {
      try {
        const res = await apiFetch(
          `/api/grievances/check-duplicates?packageId=${packageId}&categoryId=${categoryId}&subject=${encodeURIComponent(subject)}`
        );
        setDuplicates(res.duplicates || []);
      } catch {
        setDuplicates([]);
      }
    }, 350);
    return () => clearTimeout(handle);
  }, [packageId, categoryId, subject]);

  const submitMutation = useMutation({
    mutationFn: async () => {
      const fd = new FormData();
      fd.append('packageId', packageId);
      fd.append('categoryId', categoryId);
      fd.append('subject', subject);
      fd.append('description', description);
      if (amount) fd.append('amount', amount);
      if (referenceNo) fd.append('referenceNo', referenceNo);
      if (linkedGrievanceId) fd.append('linkedGrievanceId', String(linkedGrievanceId));
      for (const f of files) {
        fd.append('files', f);
      }
      return apiFetch('/api/grievances', { method: 'POST', body: fd });
    },
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ['grievances'] });
      navigate(`/grievances/${data.grievance.id}`);
    },
    onError: (err) => setError(err.message)
  });

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <Link to="/" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900">
        <ArrowLeft className="w-4 h-4" />
        Back to My Grievances
      </Link>

      <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm">
        <h1 className="text-xl font-bold text-slate-900">Raise New Grievance</h1>
        <p className="text-sm text-slate-500 mt-1">
          Deadlines are counted in IST working days (excluding Sundays, 2nd &amp; 4th Saturdays, and notified holidays). Submissions at or after 18:00 IST start next working day.
        </p>

        {error && (
          <div className="mt-4 rounded-lg bg-red-50 border border-red-200 p-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            submitMutation.mutate();
          }}
          className="mt-5 space-y-4"
        >
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Package</label>
              <select
                value={packageId}
                onChange={(e) => setPackageId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                required
              >
                {(meta?.packages || []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Category</label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                required
              >
                {(meta?.categories || []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Subject</label>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Concise summary of the grievance"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              minLength={5}
              required
            />
          </div>

          {duplicates.length > 0 && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-amber-900">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                Possible duplicate grievance found within last 30 days
              </div>
              <div className="space-y-2">
                {duplicates.map((d) => (
                  <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 bg-white rounded-lg border border-amber-200 px-3 py-2 text-xs">
                    <div>
                      <Link to={`/grievances/${d.id}`} className="font-semibold text-indigo-700 hover:underline">
                        {d.grievanceNumber}
                      </Link>{' '}
                      — {d.subject} ({d.status}, {formatIst(d.submittedAt)})
                    </div>
                    <button
                      type="button"
                      onClick={() => setLinkedGrievanceId(d.id)}
                      className={`inline-flex items-center gap-1 rounded px-2.5 py-1 font-medium ${
                        linkedGrievanceId === d.id
                          ? 'bg-emerald-600 text-white'
                          : 'bg-amber-100 text-amber-900 hover:bg-amber-200'
                      }`}
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      {linkedGrievanceId === d.id ? 'Linked' : 'Link to Existing'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Detailed Description</label>
            <textarea
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Provide site chainage, bill/RFI details, impact, and requested action..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              minLength={10}
              required
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Claim / Impact Amount (INR, optional)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="e.g. 2600000"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Related Bill / RFI / Drawing Ref</label>
              <input
                type="text"
                value={referenceNo}
                onChange={(e) => setReferenceNo(e.target.value)}
                placeholder="e.g. IPC-15 or RFI-402"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Supporting Attachments (PDF, Image, Office docs; max 5)</label>
            <input
              type="file"
              multiple
              onChange={(e) => {
                const selected = Array.from(e.target.files || []);
                const msg = validateSelectedFiles(selected);
                if (msg) {
                  setError(msg);
                  e.target.value = '';
                  setFiles([]);
                  return;
                }
                setError(null);
                setFiles(selected);
              }}
              className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-xs file:font-semibold hover:file:bg-slate-200"
            />
          </div>

          <div className="pt-2 flex items-center justify-end gap-3">
            <Link to="/" className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700">
              Cancel
            </Link>
            <button
              type="submit"
              disabled={submitMutation.isPending}
              className="rounded-lg bg-slate-900 text-white px-5 py-2 text-sm font-medium hover:bg-slate-800 disabled:opacity-50"
            >
              {submitMutation.isPending ? 'Submitting...' : 'Submit Grievance'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
