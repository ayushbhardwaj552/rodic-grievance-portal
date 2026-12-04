import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  BarChart3,
  Bell,
  Clock,
  FilePlus2,
  Inbox,
  LogOut,
  Settings,
  Shield
} from 'lucide-react';
import { apiFetch, formatIst } from '../api/client.js';

export function Layout({ user, clock, onLogout, children }) {
  const location = useLocation();
  const isContractor = user.role === 'contractor';
  const isAdmin = user.role === 'admin';

  const { data: unreadData } = useQuery({
    queryKey: ['notifications-unread-count'],
    queryFn: () => apiFetch('/api/notifications?channel=in_app&unreadOnly=true'),
    refetchInterval: 20000
  });
  const unreadCount = unreadData?.notifications?.length || 0;

  const navItems = [
    { to: '/', label: isContractor ? 'My Grievances' : 'Officer Inbox', Icon: Inbox },
    ...(isContractor ? [{ to: '/raise', label: 'Raise Grievance', Icon: FilePlus2 }] : []),
    { to: '/dashboard', label: 'Analytics', Icon: BarChart3 },
    { to: '/notifications', label: 'Notifications', Icon: Bell, badge: unreadCount },
    ...(isAdmin ? [{ to: '/admin', label: 'Admin & Test Clock', Icon: Settings }] : [])
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      {clock?.mode === 'fixed' && (
        <div className="bg-amber-500 text-slate-950 px-4 py-1.5 text-xs font-semibold flex items-center justify-center gap-2">
          <Clock className="w-4 h-4" />
          <span>
            DEV TEST CLOCK ACTIVE — Server Simulated Time: {formatIst(clock.currentTime)}
          </span>
        </div>
      )}

      <header className="bg-slate-900 text-white border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-indigo-600 flex items-center justify-center">
              <Shield className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight">RODIC INFRASTRUCTURE</div>
              <div className="text-[11px] text-slate-300">Contractor Grievance Redressal &amp; SLA Portal</div>
            </div>
          </div>

          <nav className="hidden md:flex items-center gap-1">
            {navItems.map(({ to, label, Icon, badge }) => {
              const active = location.pathname === to || (to !== '/' && location.pathname.startsWith(to));
              return (
                <Link
                  key={to}
                  to={to}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                    active ? 'bg-slate-800 text-white' : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {label}
                  {badge > 0 && (
                    <span className="ml-1 rounded-full bg-indigo-500 px-1.5 py-0.2 text-[10px] font-bold text-white">
                      {badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-3">
            <div className="text-right hidden sm:block">
              <div className="text-sm font-medium leading-tight">{user.fullName}</div>
              <div className="text-xs text-slate-300">
                <span className="uppercase font-mono">{user.role}</span>
                {user.companyName ? ` · ${user.companyName}` : ''}
              </div>
            </div>
            <button
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>
        <div className="md:hidden border-t border-slate-800 px-4 py-2 flex items-center gap-2 overflow-x-auto">
          {navItems.map(({ to, label, Icon }) => {
            const active = location.pathname === to;
            return (
              <Link
                key={to}
                to={to}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium whitespace-nowrap ${
                  active ? 'bg-slate-800 text-white' : 'text-slate-300'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </Link>
            );
          })}
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full min-w-0 mx-auto px-4 sm:px-6 py-6">{children}</main>
    </div>
  );
}
