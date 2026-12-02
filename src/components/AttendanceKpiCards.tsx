import React, { useMemo } from 'react';
import { CheckCircle2, Users, XCircle } from 'lucide-react';
import type { AttendanceRecord } from '../types/attendance';

interface CategoryBreakdown {
  total: number;
  drivers: number;
  sanitaryWorkers: number;
  supervisors: number;
}

function summarizeByCategory(rows: AttendanceRecord[]): CategoryBreakdown {
  let drivers = 0;
  let sanitaryWorkers = 0;
  let supervisors = 0;

  for (const row of rows) {
    if (row.category === 'Driver') {
      drivers += 1;
    } else if (row.category === 'Supervisor') {
      supervisors += 1;
    } else {
      sanitaryWorkers += 1;
    }
  }

  return {
    total: rows.length,
    drivers,
    sanitaryWorkers,
    supervisors,
  };
}

interface AttendanceKpiCardsProps {
  records: AttendanceRecord[];
  totalSubtitle: string;
}

export const AttendanceKpiCards: React.FC<AttendanceKpiCardsProps> = ({
  records,
  totalSubtitle,
}) => {
  const stats = useMemo(() => {
    const presentRows = records.filter(
      (r) =>
        r.status_code === 'P' ||
        r.status_code === 'LATE' ||
        r.status_code === 'HD'
    );
    const absentRows = records.filter((r) => r.status_code === 'LOP');

    return {
      totalWorkers: summarizeByCategory(records),
      presentToday: summarizeByCategory(presentRows),
      absent: summarizeByCategory(absentRows),
    };
  }, [records]);

  const cards = [
    {
      title: 'Total Workers',
      subtitle: totalSubtitle,
      counts: stats.totalWorkers,
      valueClass: 'text-[#0F172A]',
      subtitleClass: 'text-slate-700',
      iconWrapClass: 'bg-[#EFF6FF] text-[#1D4ED8]',
      Icon: Users,
    },
    {
      title: 'Present Today',
      subtitle: 'Marked by Fingerprint & Face Scan',
      counts: stats.presentToday,
      valueClass: 'text-emerald-700',
      subtitleClass: 'text-emerald-800',
      iconWrapClass: 'bg-emerald-50 text-emerald-700',
      Icon: CheckCircle2,
    },
    {
      title: 'Absent',
      subtitle: 'Today Absent',
      counts: stats.absent,
      valueClass: 'text-red-700',
      subtitleClass: 'text-red-800',
      iconWrapClass: 'bg-red-50 text-red-700',
      Icon: XCircle,
    },
  ];

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
      {cards.map((card) => {
        const Icon = card.Icon;
        const breakdownRows = [
          { label: 'Drivers', count: card.counts.drivers },
          { label: 'Sanitary Workers', count: card.counts.sanitaryWorkers },
          { label: 'Supervisors', count: card.counts.supervisors },
        ];

        return (
          <div
            key={card.title}
            className="bg-white rounded-xl border border-blue-200 p-5 shadow-xs flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-[#0F172A]">
                  {card.title}
                </span>
                <div
                  className={`h-9 w-9 rounded-lg flex items-center justify-center ${card.iconWrapClass}`}
                >
                  <Icon className="h-5 w-5" />
                </div>
              </div>
              <p className={`text-3xl font-bold mt-2 ${card.valueClass}`}>
                {card.counts.total}
              </p>
              <p className={`text-sm font-medium mt-1 ${card.subtitleClass}`}>
                {card.subtitle}
              </p>
            </div>

            <div className="mt-3.5 rounded-lg border border-blue-100 bg-[#EFF6FF]/60 divide-y divide-blue-100 text-xs">
              {breakdownRows.map((item) => (
                <div
                  key={item.label}
                  className="flex items-center justify-between px-3 py-1.5"
                >
                  <span className="font-semibold text-slate-700">
                    {item.label}
                  </span>
                  <span
                    className={`font-bold tabular-nums text-sm ${card.valueClass}`}
                  >
                    {item.count}
                  </span>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
};
