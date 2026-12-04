import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Shield } from 'lucide-react';
import { apiFetch } from '../api/client.js';

const DEMO_ACCOUNTS = [
  { label: 'Contractor (Apex Infra)', email: 'contractor1@apexinfra.com' },
  { label: 'Contractor (Vanguard)', email: 'contractor2@vanguard.com' },
  { label: 'L1 Officer (Pkg 1 & 2)', email: 'l1.pkg1@rodic.in' },
  { label: 'L2 Project Director', email: 'l2.director@rodic.in' },
  { label: 'L3 Chief Engineer', email: 'l3.chief@rodic.in' },
  { label: 'System Admin', email: 'admin@rodic.in' }
];

export function LoginPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [email, setEmail] = useState('contractor1@apexinfra.com');
  const [password, setPassword] = useState('Password@123');
  const [error, setError] = useState(null);

  const loginMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password })
      }),
    onSuccess: () => {
      navigate('/', { replace: true });
      qc.invalidateQueries({ queryKey: ['me'] });
    },
    onError: (err) => setError(err.message)
  });

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-100 p-4">
      <div className="w-full max-w-4xl grid md:grid-cols-5 bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="md:col-span-2 bg-slate-900 text-white p-8 flex flex-col justify-between">
          <div>
            <div className="w-10 h-10 rounded-lg bg-indigo-600 flex items-center justify-center mb-4">
              <Shield className="w-6 h-6" />
            </div>
            <p className="text-xs font-semibold uppercase tracking-wider text-indigo-300">Rodic Case Study</p>
            <h1 className="text-2xl font-bold mt-2 leading-snug">Contractor Grievance Redressal Portal</h1>
            <p className="text-sm text-slate-300 mt-3 leading-relaxed">
              Working-day SLA tracking (IST), pause/resume support, and automatic multi-level escalation with immutable audit trails.
            </p>
          </div>
          <div className="mt-8 pt-6 border-t border-slate-800 text-xs text-slate-400">
            Demo Password for all seeded accounts: <span className="font-mono text-slate-200">Password@123</span>
          </div>
        </div>

        <div className="md:col-span-3 p-8">
          <h2 className="text-xl font-bold text-slate-900">Sign in to Portal</h2>
          <p className="text-sm text-slate-500 mt-1">Enter credentials or select a seeded role below.</p>

          {error && (
            <div className="mt-4 rounded-lg bg-red-50 border border-red-200 p-3 text-sm text-red-700">
              {error}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              setError(null);
              loginMutation.mutate();
            }}
            className="mt-5 space-y-4"
          >
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                required
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                required
              />
            </div>
            <button
              type="submit"
              disabled={loginMutation.isPending}
              className="w-full rounded-lg bg-slate-900 text-white py-2.5 text-sm font-medium hover:bg-slate-800 disabled:opacity-50"
            >
              {loginMutation.isPending ? 'Signing in...' : 'Sign In'}
            </button>
          </form>

          <div className="mt-6">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
              Quick-Fill Seeded Roles
            </p>
            <div className="grid grid-cols-2 gap-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => {
                    setEmail(acc.email);
                    setPassword('Password@123');
                  }}
                  className="text-left rounded-lg border border-slate-200 px-2.5 py-2 text-xs hover:bg-slate-50 transition-colors"
                >
                  <div className="font-semibold text-slate-800">{acc.label}</div>
                  <div className="text-slate-500 truncate">{acc.email}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
