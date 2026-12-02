import React, { useMemo, useState } from 'react';
import {
  Activity,
  Briefcase,
  Clock,
  Eye,
  FileBarChart2,
  Fingerprint,
  History,
  ScanFace,
  ShieldBan,
} from 'lucide-react';
import type {
  AttendanceDataset,
  AttendanceRecord,
  OdRequestRecord,
  OdRequestStatus,
  UserRoleRecord,
} from '../types/attendance';
import { formatDisplayDate } from '../services/excelAttendanceService';
import { sortRecordsByLatestPunchDesc } from '../utils/attendanceHelpers';
import { usePersistedTab } from '../utils/sessionPersistence';
import { AppShell, type SidebarNavItem } from './AppShell';
import { AttendanceChartsPanel } from './AttendanceChartsPanel';
import { AttendanceKpiCards } from './AttendanceKpiCards';
import { EmployeeBlockPanel } from './EmployeeBlockPanel';
import { OdManagementPanel, type OdSubmitItem } from './OdManagementPanel';
import { StatusBadge } from './StatusBadge';
import { LogDetailsModal } from './LogDetailsModal';

interface Level1SupervisorViewProps {
  user: UserRoleRecord;
  dataset: AttendanceDataset;
  odRequests: OdRequestRecord[];
  onToggleEmployeeBlock: (
    employeeCode: string,
    blocked: boolean
  ) => Promise<{ persistedToDb: boolean; errorMessage?: string }>;
  onSubmitOdRequests: (items: OdSubmitItem[]) => Promise<void>;
  onUpdateOdStatus: (
    odId: string,
    nextStatus: OdRequestStatus,
    stage: 'SO' | 'MHO',
    rejectionReason?: string
  ) => Promise<void>;
  onOpenReports: () => void;
  onSignOut: () => void;
}

export const Level1SupervisorView: React.FC<Level1SupervisorViewProps> = ({
  user,
  dataset,
  odRequests,
  onToggleEmployeeBlock,
  onSubmitOdRequests,
  onUpdateOdStatus,
  onOpenReports,
  onSignOut,
}) => {
  const [activeNav, setActiveNav] = usePersistedTab<
    'live' | 'history' | 'od' | 'block_unblock'
  >('l1', ['live', 'history', 'od', 'block_unblock'], 'live');
  const [showVisualization, setShowVisualization] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [selectedGender, setSelectedGender] = useState('ALL');
  const [selectedMethod, setSelectedMethod] = useState('ALL');
  const [historyDateFilter, setHistoryDateFilter] = useState('ALL');
  const [selectedRecord, setSelectedRecord] = useState<AttendanceRecord | null>(
    null
  );

  const supervisorDivision = user.assigned_division;

  const scopedRecords = useMemo(() => {
    return dataset.records.filter((rec) => {
      if (supervisorDivision === 'All') return true;
      return rec.division === supervisorDivision;
    });
  }, [dataset.records, supervisorDivision]);

  const liveRecords = useMemo(() => {
    return scopedRecords.filter((rec) => rec.date === dataset.latestDate);
  }, [scopedRecords, dataset.latestDate]);

  const kpis = useMemo(() => {
    const totalWorkers = liveRecords.length;
    const present = liveRecords.filter((l) => l.status_code === 'P').length;
    const absent = liveRecords.filter(
      (l) => l.status_code === 'LOP' || l.status_code === 'L'
    ).length;
    const late = liveRecords.filter(
      (l) => l.status_code === 'LATE' || l.status_code === 'HD'
    ).length;
    return { totalWorkers, present, absent, late };
  }, [liveRecords]);

  const filterRows = (rows: AttendanceRecord[]) => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((rec) => {
      const catOk =
        selectedCategory === 'ALL' || rec.category === selectedCategory;
      const genOk = selectedGender === 'ALL' || rec.gender === selectedGender;
      const methodOk =
        selectedMethod === 'ALL' || rec.attendance_method === selectedMethod;
      const queryOk =
        !q ||
        rec.name.toLowerCase().includes(q) ||
        rec.employee_code.toLowerCase().includes(q) ||
        String(rec.s_no).includes(q) ||
        rec.category.toLowerCase().includes(q);
      return catOk && genOk && methodOk && queryOk;
    });
  };

  const filteredLiveRecords = useMemo(
    () => sortRecordsByLatestPunchDesc(filterRows(liveRecords)),
    [liveRecords, selectedCategory, selectedGender, selectedMethod, searchQuery]
  );

  const filteredHistoryRecords = useMemo(() => {
    const dateFiltered =
      historyDateFilter === 'ALL'
        ? scopedRecords
        : scopedRecords.filter((r) => r.date === historyDateFilter);
    return sortRecordsByLatestPunchDesc(filterRows(dateFiltered));
  }, [
    scopedRecords,
    historyDateFilter,
    selectedCategory,
    selectedGender,
    selectedMethod,
    searchQuery,
  ]);

  const blockedCount = useMemo(() => {
    const blockedCodes = new Set(
      scopedRecords.filter((r) => r.is_blocked).map((r) => r.employee_code)
    );
    return blockedCodes.size;
  }, [scopedRecords]);

  const scopedOdCount = useMemo(
    () =>
      odRequests.filter(
        (r) => supervisorDivision === 'All' || r.division === supervisorDivision
      ).length,
    [odRequests, supervisorDivision]
  );

  const navItems: SidebarNavItem[] = [
    {
      id: 'live',
      label: 'Today Full-Day Attendance',
      icon: <Activity className="h-4 w-4" />,
      badge: liveRecords.length,
    },
    {
      id: 'history',
      label: 'Past Attendance',
      icon: <History className="h-4 w-4" />,
      badge: scopedRecords.length,
    },
    {
      id: 'od',
      label: 'On Duty (OD)',
      icon: <Briefcase className="h-4 w-4" />,
      badge: scopedOdCount,
    },
    {
      id: 'block_unblock',
      label: 'Block / Unblock',
      icon: <ShieldBan className="h-4 w-4" />,
      badge: blockedCount,
    },
    {
      id: 'reports',
      label: 'Attendance Reports',
      icon: <FileBarChart2 className="h-4 w-4" />,
    },
  ];

  const divisionLabel =
    supervisorDivision === 'All'
      ? 'All Divisions'
      : `Division ${supervisorDivision}`;
  const soRoleLabel =
    supervisorDivision === 'All' ? 'Div SI' : `Div ${supervisorDivision} SI`;

  const renderTable = (rows: AttendanceRecord[]) => (
    <div className="overflow-x-auto">
      <table className="w-full text-left border-collapse">
        <thead>
          <tr className="bg-[#DBEAFE]/70 text-[#0F172A] text-xs uppercase tracking-wide border-b border-blue-200">
            <th className="py-3 px-2.5 font-bold">S. No.</th>
            <th className="py-3 px-2.5 font-bold">Emp Id</th>
            <th className="py-3 px-2.5 font-bold">Division</th>
            <th className="py-3 px-2.5 font-bold">EMP NAME</th>
            <th className="py-3 px-2.5 font-bold">EMP Category</th>
            <th className="py-3 px-2.5 font-bold">Gender</th>
            <th className="py-3 px-2.5 font-bold">Date</th>
            <th className="py-3 px-2.5 font-bold">Punch In Time</th>
            <th className="py-3 px-2.5 font-bold">Punch Out Time</th>
            <th className="py-3 px-2.5 font-bold">Total Working Hours</th>
            <th className="py-3 px-2.5 font-bold">Scan Type</th>
            <th className="py-3 px-2.5 font-bold">Status</th>
            <th className="py-3 px-2.5 font-bold text-center">Action</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-blue-100 text-[13px] xl:text-sm font-medium text-[#0F172A]">
          {rows.length === 0 ? (
            <tr>
              <td
                colSpan={13}
                className="py-10 text-center text-[15px] font-medium text-slate-700"
              >
                No worker attendance records match your selected filter.
              </td>
            </tr>
          ) : (
            rows.map((rec, idx) => (
              <tr
                key={rec.log_id}
                className="hover:bg-[#EFF6FF]/70 transition-colors"
              >
                <td className="py-3 px-2.5 font-semibold text-[#0F172A]">
                  {idx + 1}
                </td>
                <td className="py-3 px-2.5 font-mono font-bold text-[#1D4ED8]">
                  {rec.employee_code}
                </td>
                <td className="py-3 px-2.5 font-semibold text-[#0F172A] whitespace-nowrap">
                  Division {rec.division}
                </td>
                <td className="py-3 px-2.5 font-bold text-[#0F172A] whitespace-nowrap">
                  <span className="inline-flex items-center gap-1.5">
                    <span>{rec.name}</span>
                    {rec.is_blocked && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-red-50 text-red-700 border border-red-200">
                        Blocked
                      </span>
                    )}
                  </span>
                </td>
                <td className="py-3 px-2.5 text-[#0F172A] whitespace-nowrap">
                  {rec.category}
                </td>
                <td className="py-3 px-2.5 text-[#0F172A]">{rec.gender}</td>
                <td className="py-3 px-2.5 text-[#0F172A] whitespace-nowrap">
                  {formatDisplayDate(rec.date)}
                </td>
                <td className="py-3 px-2.5 text-[#0F172A] whitespace-nowrap">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5 text-[#1D4ED8]" />
                    {rec.in_time}
                  </span>
                </td>
                <td className="py-3 px-2.5 text-[#0F172A] whitespace-nowrap">
                  {rec.out_time}
                </td>
                <td className="py-3 px-2.5 font-semibold text-[#0F172A] whitespace-nowrap">
                  {rec.total_duration}
                </td>
                <td className="py-3 px-2.5 font-semibold text-[#0F172A] whitespace-nowrap">
                  <span className="inline-flex items-center gap-1.5">
                    {rec.attendance_method === 'Face' ? (
                      <ScanFace className="h-4 w-4 text-[#2563EB]" />
                    ) : rec.attendance_method === 'Finger' ? (
                      <Fingerprint className="h-4 w-4 text-[#1D4ED8]" />
                    ) : null}
                    {rec.attendance_method === 'Finger'
                      ? 'Fingerprint'
                      : rec.attendance_method === 'Face'
                        ? 'Face Scan'
                        : '--'}
                  </span>
                </td>
                <td className="py-3 px-2.5 whitespace-nowrap">
                  <StatusBadge
                    statusCode={rec.status_code}
                    isOnDuty={rec.is_on_duty}
                  />
                </td>
                <td className="py-3 px-2.5 text-center whitespace-nowrap">
                  <button
                    type="button"
                    title="View Details"
                    aria-label="View Details"
                    onClick={() => setSelectedRecord(rec)}
                    className="inline-flex items-center justify-center p-2 rounded-lg border border-blue-300 bg-white hover:bg-[#DBEAFE] text-[#1D4ED8] transition-colors"
                  >
                    <Eye className="h-4 w-4" />
                  </button>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );

  return (
    <AppShell
      pageTitle={`Biometric Attendance - ${soRoleLabel} View`}
      user={user}
      profileSubtitle={`${soRoleLabel} • ${divisionLabel}`}
      navItems={navItems}
      activeNavId={activeNav}
      onSelectNav={(id) => {
        if (id === 'reports') {
          onOpenReports();
          return;
        }
        setActiveNav(id as 'live' | 'history' | 'od' | 'block_unblock');
      }}
      searchValue={searchQuery}
      onSearchChange={setSearchQuery}
      searchPlaceholder="Search Emp Id or name..."
      dateLabel={dataset.latestDate}
      sourceFile={dataset.sourceFile}
      syncedAt={dataset.syncedAt}
      dataSourceMode={dataset.dataSourceMode}
      dataSourceMessage={dataset.dataSourceMessage}
      notificationCount={kpis.absent + kpis.late}
      showVisualization={showVisualization}
      onToggleVisualization={() => setShowVisualization((prev) => !prev)}
      onSignOut={onSignOut}
    >
      {/* Full-Day Division Banner */}
      <div className="bg-white rounded-xl border border-blue-200 px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="inline-flex items-center gap-2.5 px-3.5 sm:px-4 py-1.5 rounded-xl sm:rounded-full bg-[#DBEAFE] text-[#0F172A] text-sm font-bold border border-blue-300">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-600 animate-pulse shrink-0" />
          <span>
            {divisionLabel} • Full-Day Total Data (00:00 – 23:59)
          </span>
        </div>

        <div className="text-sm text-slate-700 font-medium">
          Showing all workers for{' '}
          <span className="font-bold text-[#0F172A]">{divisionLabel}</span>{' '}
          • <span className="font-bold text-[#1D4ED8]">Full Day</span>
        </div>
      </div>

      {/* 3 KPI Cards */}
      <AttendanceKpiCards
        records={liveRecords}
        totalSubtitle={`Workers in ${divisionLabel}`}
      />

      {showVisualization && (
        <AttendanceChartsPanel
          records={liveRecords}
          subtitle={`${divisionLabel} • ${formatDisplayDate(dataset.latestDate)}`}
        />
      )}

      {activeNav === 'od' ? (
        <OdManagementPanel
          roleStage="SI"
          records={scopedRecords}
          odRequests={odRequests}
          scopedDivision={supervisorDivision}
          defaultDate={dataset.latestDate}
          actorName={user.full_name}
          onSubmitOdRequests={onSubmitOdRequests}
          onUpdateOdStatus={onUpdateOdStatus}
        />
      ) : activeNav === 'block_unblock' ? (
        <EmployeeBlockPanel
          records={scopedRecords}
          scopedDivision={supervisorDivision}
          onToggleEmployeeBlock={onToggleEmployeeBlock}
        />
      ) : (
        <div className="bg-white rounded-xl border border-blue-200 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-blue-200 bg-[#EFF6FF]/70 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-[#0F172A]">
                {activeNav === 'live'
                  ? 'Daily Worker Attendance List'
                  : `Past Attendance Records (${divisionLabel})`}
              </h3>
              <p className="text-sm font-medium text-[#1D4ED8] mt-0.5">
                {divisionLabel} • Driver &amp; Sanitary Worker Attendance
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {activeNav === 'history' && (
                <select
                  value={historyDateFilter}
                  onChange={(e) => setHistoryDateFilter(e.target.value)}
                  className="px-3.5 py-2 rounded-lg border border-blue-300 bg-white text-[15px] font-medium text-[#0F172A]"
                >
                  <option value="ALL">All Dates</option>
                  {dataset.availableDates.map((d) => (
                    <option key={d} value={d}>
                      {formatDisplayDate(d)}
                    </option>
                  ))}
                </select>
              )}

              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="px-3.5 py-2 rounded-lg border border-blue-300 bg-white text-[15px] font-medium text-[#0F172A]"
              >
                <option value="ALL">All Work Categories</option>
                <option value="Sanitary Worker">Sanitary Worker</option>
                <option value="Driver">Driver</option>
                <option value="Supervisor">Supervisor</option>
              </select>

              <select
                value={selectedGender}
                onChange={(e) => setSelectedGender(e.target.value)}
                className="px-3.5 py-2 rounded-lg border border-blue-300 bg-white text-[15px] font-medium text-[#0F172A]"
              >
                <option value="ALL">All Genders</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
              </select>

              <select
                value={selectedMethod}
                onChange={(e) => setSelectedMethod(e.target.value)}
                className="px-3.5 py-2 rounded-lg border border-blue-300 bg-white text-[15px] font-medium text-[#0F172A]"
              >
                <option value="ALL">All Scan Types</option>
                <option value="Finger">Fingerprint</option>
                <option value="Face">Face Scan</option>
              </select>
            </div>
          </div>

          {activeNav === 'live'
            ? renderTable(filteredLiveRecords)
            : renderTable(filteredHistoryRecords)}
        </div>
      )}

      <LogDetailsModal
        record={selectedRecord}
        onClose={() => setSelectedRecord(null)}
      />
    </AppShell>
  );
};
