import React, { Suspense, lazy } from 'react';
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from './api/client.js';
import { Layout } from './components/Layout.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { GrievancesListPage } from './pages/GrievancesListPage.jsx';
import { RaiseGrievancePage } from './pages/RaiseGrievancePage.jsx';
import { GrievanceDetailPage } from './pages/GrievanceDetailPage.jsx';
import { NotificationsPage } from './pages/NotificationsPage.jsx';

const DashboardPage = lazy(() =>
  import('./pages/DashboardPage.jsx').then((m) => ({ default: m.DashboardPage }))
);
const AdminPage = lazy(() =>
  import('./pages/AdminPage.jsx').then((m) => ({ default: m.AdminPage }))
);

async function fetchMe() {
  try {
    const data = await apiFetch('/api/auth/me');
    return data.user;
  } catch (err) {
    if (err.status === 401) return null;
    throw err;
  }
}

export default function App() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data: user, isLoading } = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const { data: clock } = useQuery({
    queryKey: ['clock'],
    queryFn: () => apiFetch('/api/clock'),
    enabled: Boolean(user),
    refetchInterval: 15000
  });

  const logoutMutation = useMutation({
    mutationFn: () => apiFetch('/api/auth/logout', { method: 'POST' }),
    onSuccess: () => {
      qc.clear();
      navigate('/', { replace: true });
    }
  });

  if (isLoading) {
    return <div className="min-h-screen flex items-center justify-center text-slate-600 text-sm">Loading portal...</div>;
  }

  if (!user) {
    return <LoginPage />;
  }

  return (
    <Layout user={user} clock={clock} onLogout={() => logoutMutation.mutate()}>
      <Suspense fallback={<div className="p-8 text-center text-sm text-slate-500">Loading view...</div>}>
        <Routes>
          <Route path="/" element={<GrievancesListPage user={user} clock={clock} />} />
          <Route
            path="/raise"
            element={user.role === 'contractor' ? <RaiseGrievancePage /> : <Navigate to="/" replace />}
          />
          <Route path="/grievances/:id" element={<GrievanceDetailPage user={user} />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/dashboard" element={<DashboardPage user={user} />} />
          <Route
            path="/admin"
            element={user.role === 'admin' ? <AdminPage /> : <Navigate to="/" replace />}
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </Layout>
  );
}
