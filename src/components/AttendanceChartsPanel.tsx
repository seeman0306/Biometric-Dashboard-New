import React, { useMemo } from 'react';
import { BarChart3, Fingerprint, ScanFace } from 'lucide-react';
import type { AttendanceRecord, WorkerCategory } from '../types/attendance';

interface AttendanceChartsPanelProps {
  records: AttendanceRecord[];
  subtitle: string;
}

export const AttendanceChartsPanel: React.FC<AttendanceChartsPanelProps> = ({
  records,
  subtitle,
}) => {
  const analytics = useMemo(() => {
    const isPresent = (r: AttendanceRecord) =>
      r.status_code === 'P' || r.status_code === 'LATE' || r.status_code === 'HD';

    const presentCount = records.filter(isPresent).length;
    const absentCount = records.filter((r) => r.status_code === 'LOP').length;
    const total = records.length;
    const attendancePct =
      total > 0 ? Math.round((presentCount / total) * 1000) / 10 : 0;

    const categoryRows: { label: string; category: WorkerCategory }[] = [
      { label: 'Drivers', category: 'Driver' },
      { label: 'Sanitary Workers', category: 'Sanitary Worker' },
      { label: 'Supervisors', category: 'Supervisor' },
    ];

    const categoryStats = categoryRows.map((item) => {
      const subset = records.filter((r) => r.category === item.category);
      const present = subset.filter(isPresent).length;
      const absent = subset.filter((r) => r.status_code === 'LOP').length;
      return {
        label: item.label,
        total: subset.length,
        present,
        absent,
        pct: subset.length > 0 ? Math.round((present / subset.length) * 100) : 0,
      };
    });

    const divisions = Array.from(new Set(records.map((r) => r.division))).sort(
      (a, b) => a - b
    );
    const divisionStats = divisions.map((div) => {
      const subset = records.filter((r) => r.division === div);
      const present = subset.filter(isPresent).length;
      const absent = subset.filter((r) => r.status_code === 'LOP').length;
      return {
        division: div,
        total: subset.length,
        present,
        absent,
      };
    });

    const fingerCount = records.filter(
      (r) => r.attendance_method === 'Finger'
    ).length;
    const faceCount = records.filter(
      (r) => r.attendance_method === 'Face'
    ).length;

    return {
      total,
      presentCount,
      absentCount,
      attendancePct,
      categoryStats,
      divisionStats,
      fingerCount,
      faceCount,
    };
  }, [records]);

  const radius = 48;
  const circumference = 2 * Math.PI * radius;
  const donutTotal = analytics.presentCount + analytics.absentCount || 1;
  const presentArc = (analytics.presentCount / donutTotal) * circumference;
  const absentArc = (analytics.absentCount / donutTotal) * circumference;

  const maxCategoryTotal = Math.max(
    ...analytics.categoryStats.map((c) => c.total),
    1
  );
  const maxDivisionTotal = Math.max(
    ...analytics.divisionStats.map((d) => d.total),
    1
  );

  return (
    <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* 1. Attendance Rate Donut */}
      <div className="lg:col-span-4 bg-white rounded-xl border border-blue-200 p-5 shadow-xs flex flex-col justify-between">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-[#0F172A]">
              Attendance Overview
            </h3>
            <p className="text-xs font-medium text-slate-600 mt-0.5">
              {subtitle}
            </p>
          </div>
          <div className="h-9 w-9 rounded-lg bg-[#EFF6FF] flex items-center justify-center text-[#1D4ED8]">
            <BarChart3 className="h-5 w-5" />
          </div>
        </div>

        <div className="my-4 flex items-center justify-center gap-6 flex-wrap">
          <div className="relative h-32 w-32 flex items-center justify-center">
            <svg viewBox="0 0 120 120" className="h-32 w-32 -rotate-90">
              <circle
                cx="60"
                cy="60"
                r={radius}
                fill="none"
                stroke="#E2E8F0"
                strokeWidth="14"
              />
              {analytics.presentCount > 0 && (
                <circle
                  cx="60"
                  cy="60"
                  r={radius}
                  fill="none"
                  stroke="#059669"
                  strokeWidth="14"
                  strokeDasharray={`${presentArc} ${circumference - presentArc}`}
                  strokeDashoffset={0}
                />
              )}
              {analytics.absentCount > 0 && (
                <circle
                  cx="60"
                  cy="60"
                  r={radius}
                  fill="none"
                  stroke="#DC2626"
                  strokeWidth="14"
                  strokeDasharray={`${absentArc} ${circumference - absentArc}`}
                  strokeDashoffset={-presentArc}
                />
              )}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-xl font-bold text-[#0F172A]">
                {analytics.attendancePct}%
              </span>
              <span className="text-[11px] font-bold text-slate-600 uppercase">
                Present
              </span>
            </div>
          </div>

          <div className="space-y-2 text-sm min-w-[140px]">
            <div className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-2 font-semibold text-[#0F172A]">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />
                Present
              </span>
              <span className="font-bold tabular-nums text-emerald-700">
                {analytics.presentCount}
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-2 font-semibold text-[#0F172A]">
                <span className="h-2.5 w-2.5 rounded-full bg-red-600" />
                Absent
              </span>
              <span className="font-bold tabular-nums text-red-700">
                {analytics.absentCount}
              </span>
            </div>
            <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-3 text-xs text-slate-700">
              <span className="inline-flex items-center gap-1 font-semibold">
                <Fingerprint className="h-3.5 w-3.5 text-[#1D4ED8]" />
                {analytics.fingerCount}
              </span>
              <span className="inline-flex items-center gap-1 font-semibold">
                <ScanFace className="h-3.5 w-3.5 text-[#2563EB]" />
                {analytics.faceCount}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 2. Category Breakdown Bar Chart */}
      <div className="lg:col-span-4 bg-white rounded-xl border border-blue-200 p-5 shadow-xs flex flex-col justify-between">
        <div>
          <h3 className="text-base font-bold text-[#0F172A]">
            Category Breakdown
          </h3>
          <p className="text-xs font-medium text-slate-600 mt-0.5">
            Present vs Absent by Drivers, Sanitary Workers &amp; Supervisors
          </p>
        </div>

        <div className="mt-4 space-y-4">
          {analytics.categoryStats.map((item) => {
            const presentPct = Math.round(
              (item.present / maxCategoryTotal) * 100
            );
            const absentPct = Math.round(
              (item.absent / maxCategoryTotal) * 100
            );
            return (
              <div key={item.label} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[#0F172A]">{item.label}</span>
                  <span className="font-semibold text-slate-700 tabular-nums">
                    <span className="text-emerald-700 font-bold">
                      {item.present}
                    </span>{' '}
                    / {item.total} ({item.pct}%)
                  </span>
                </div>
                <div className="h-3 w-full rounded-full bg-slate-100 overflow-hidden flex">
                  {presentPct > 0 && (
                    <div
                      className="h-full bg-emerald-600 transition-all"
                      style={{ width: `${presentPct}%` }}
                    />
                  )}
                  {absentPct > 0 && (
                    <div
                      className="h-full bg-red-500 transition-all"
                      style={{ width: `${absentPct}%` }}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 3. Division-wise Chart */}
      <div className="lg:col-span-4 bg-white rounded-xl border border-blue-200 p-5 shadow-xs flex flex-col justify-between">
        <div>
          <h3 className="text-base font-bold text-[#0F172A]">
            Division Attendance Chart
          </h3>
          <p className="text-xs font-medium text-slate-600 mt-0.5">
            Present vs Absent across active divisions
          </p>
        </div>

        <div className="mt-4 space-y-2.5">
          {analytics.divisionStats.length === 0 ? (
            <p className="text-sm text-slate-600">No division records available.</p>
          ) : (
            analytics.divisionStats.map((d) => {
              const presentWidth = Math.round(
                (d.present / maxDivisionTotal) * 100
              );
              const absentWidth = Math.round(
                (d.absent / maxDivisionTotal) * 100
              );
              return (
                <div key={d.division} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-[#0F172A]">
                      Division {d.division}
                    </span>
                    <span className="text-slate-700 font-medium tabular-nums">
                      <strong className="text-[#1D4ED8]">{d.present}</strong> P •{' '}
                      <strong className="text-red-700">{d.absent}</strong> A
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden flex">
                    {presentWidth > 0 && (
                      <div
                        className="h-full bg-[#2563EB] transition-all"
                        style={{ width: `${presentWidth}%` }}
                      />
                    )}
                    {absentWidth > 0 && (
                      <div
                        className="h-full bg-red-500 transition-all"
                        style={{ width: `${absentWidth}%` }}
                      />
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </section>
  );
};
