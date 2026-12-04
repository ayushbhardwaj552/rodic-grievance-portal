import React from 'react';
import {
  AlertOctagon,
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  PauseCircle,
  RotateCcw,
  ShieldCheck
} from 'lucide-react';

const STATUS_CONFIG = {
  Submitted: { bg: 'bg-sky-50 text-sky-800 border-sky-200', Icon: FileText },
  Acknowledged: { bg: 'bg-indigo-50 text-indigo-800 border-indigo-200', Icon: ShieldCheck },
  'Under review': { bg: 'bg-blue-50 text-blue-800 border-blue-200', Icon: Eye },
  'Awaiting contractor': { bg: 'bg-amber-50 text-amber-800 border-amber-200', Icon: PauseCircle },
  Resolved: { bg: 'bg-emerald-50 text-emerald-800 border-emerald-200', Icon: CheckCircle2 },
  Closed: { bg: 'bg-slate-100 text-slate-700 border-slate-300', Icon: CheckCircle2 },
  Reopened: { bg: 'bg-orange-50 text-orange-800 border-orange-200', Icon: RotateCcw },
  Breached: { bg: 'bg-red-50 text-red-800 border-red-200', Icon: AlertOctagon }
};

export function StatusBadge({ status }) {
  const cfg = STATUS_CONFIG[status] || { bg: 'bg-slate-100 text-slate-700 border-slate-200', Icon: Clock };
  const Icon = cfg.Icon;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${cfg.bg}`}>
      <Icon className="w-3.5 h-3.5" />
      {status}
    </span>
  );
}

export function UrgencyChip({ label, tone }) {
  const tones = {
    red: 'bg-red-100 text-red-800 border-red-200',
    amber: 'bg-amber-100 text-amber-800 border-amber-200',
    green: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    slate: 'bg-slate-100 text-slate-600 border-slate-200'
  };
  return (
    <span className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs font-medium ${tones[tone] || tones.slate}`}>
      <Clock className="w-3 h-3" />
      {label}
    </span>
  );
}
