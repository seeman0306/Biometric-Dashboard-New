import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Briefcase,
  Calendar,
  CheckCircle2,
  Plus,
  Send,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  AttendanceRecord,
  DivisionNumber,
  OdRequestRecord,
  OdRequestStatus,
  OdWorkerCategory,
  WorkerGender,
} from '../types/attendance';
import { formatDisplayDate } from '../services/excelAttendanceService';

export interface OdSubmitItem {
  employee_code: string;
  employee_name: string;
  division: DivisionNumber;
  category: OdWorkerCategory;
  gender: WorkerGender;
  od_date: string;
  reason: string;
}

interface OdManagementPanelProps {
  roleStage: 'SI' | 'SO' | 'MHO';
  records: AttendanceRecord[];
  odRequests: OdRequestRecord[];
  scopedDivision: number | 'All';
  defaultDate: string;
  actorName: string;
  onSubmitOdRequests: (items: OdSubmitItem[]) => Promise<void>;
  onUpdateOdStatus: (
    odId: string,
    nextStatus: OdRequestStatus,
    stage: 'SO' | 'MHO',
    rejectionReason?: string
  ) => Promise<void>;
}

function normalizeLookup(raw: string): string {
  const digits = raw.replace(/\D/g, '').replace(/^0+/, '');
  return digits || raw.trim().toLowerCase();
}

const STATUS_BADGE: Record<OdRequestStatus, string> = {
  'Pending SO': 'bg-amber-50 text-amber-900 border-amber-300',
  'Pending MHO': 'bg-blue-50 text-[#1D4ED8] border-blue-300',
  Approved: 'bg-emerald-50 text-emerald-800 border-emerald-300',
  Rejected: 'bg-red-50 text-red-800 border-red-300',
};

export const OdManagementPanel: React.FC<OdManagementPanelProps> = ({
  roleStage,
  records,
  odRequests,
  scopedDivision,
  defaultDate,
  onSubmitOdRequests,
  onUpdateOdStatus,
}) => {
  const [empIdInput, setEmpIdInput] = useState('');
  const [odDate, setOdDate] = useState(
    /^\d{4}-\d{2}-\d{2}$/.test(defaultDate)
      ? defaultDate
      : new Date().toISOString().slice(0, 10)
  );
  const [reason, setReason] = useState('');
  const [stagedItems, setStagedItems] = useState<OdSubmitItem[]>([]);
  const [isBusy, setIsBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const allUniqueEmployees = useMemo(() => {
    const byCode = new Map<string, AttendanceRecord>();
    for (const rec of records) {
      if (!byCode.has(rec.employee_code)) {
        byCode.set(rec.employee_code, rec);
      }
    }
    return Array.from(byCode.values()).sort((a, b) =>
      a.employee_code.localeCompare(b.employee_code)
    );
  }, [records]);

  // Only Sanitary Workers and Drivers (and in SI's division when scoped)
  const eligibleWorkers = useMemo(() => {
    return allUniqueEmployees.filter((rec) => {
      const isWorker =
        rec.category === 'Sanitary Worker' || rec.category === 'Driver';
      const divOk =
        scopedDivision === 'All' || rec.division === scopedDivision;
      return isWorker && divOk;
    });
  }, [allUniqueEmployees, scopedDivision]);

  const rawMatchedEmployee = useMemo(() => {
    const trimmed = empIdInput.trim();
    if (!trimmed) return null;
    const norm = normalizeLookup(trimmed);
    return (
      allUniqueEmployees.find(
        (emp) =>
          emp.employee_code.toLowerCase() === trimmed.toLowerCase() ||
          normalizeLookup(emp.employee_code) === norm
      ) ?? null
    );
  }, [empIdInput, allUniqueEmployees]);

  const validateAndBuildCandidate = (): OdSubmitItem | null => {
    if (!empIdInput.trim()) {
      setErrorMsg('Please enter an Emp Id.');
      return null;
    }
    if (!rawMatchedEmployee) {
      setErrorMsg(`No employee found with Emp Id "${empIdInput.trim()}".`);
      return null;
    }
    if (
      scopedDivision !== 'All' &&
      rawMatchedEmployee.division !== scopedDivision
    ) {
      setErrorMsg(
        `${rawMatchedEmployee.name} (${rawMatchedEmployee.employee_code}) belongs to Division ${rawMatchedEmployee.division}. Only Division ${scopedDivision} workers can be added here.`
      );
      return null;
    }
    if (
      rawMatchedEmployee.category !== 'Sanitary Worker' &&
      rawMatchedEmployee.category !== 'Driver'
    ) {
      setErrorMsg(
        `OD is only for Sanitary Workers and Drivers. ${rawMatchedEmployee.name} (${rawMatchedEmployee.employee_code}) is a ${rawMatchedEmployee.category}.`
      );
      return null;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(odDate)) {
      setErrorMsg('Please select a valid OD date from the calendar.');
      return null;
    }
    if (!reason.trim()) {
      setErrorMsg('Please enter a reason for On Duty (OD).');
      return null;
    }

    return {
      employee_code: rawMatchedEmployee.employee_code,
      employee_name: rawMatchedEmployee.name,
      division: rawMatchedEmployee.division,
      category: rawMatchedEmployee.category,
      gender: rawMatchedEmployee.gender,
      od_date: odDate,
      reason: reason.trim(),
    };
  };

  const handleAddToOdList = () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    const candidate = validateAndBuildCandidate();
    if (!candidate) return;

    const alreadyStaged = stagedItems.some(
      (item) =>
        item.employee_code === candidate.employee_code &&
        item.od_date === candidate.od_date
    );
    if (alreadyStaged) {
      setErrorMsg(
        `${candidate.employee_name} (${candidate.employee_code}) is already added for ${formatDisplayDate(candidate.od_date)}.`
      );
      return;
    }

    setStagedItems((prev) => [...prev, candidate]);
    setEmpIdInput('');
    setSuccessMsg(
      `Added ${candidate.employee_name} (${candidate.employee_code} • ${candidate.category}) to OD list. Add more workers or click Submit to SO.`
    );
  };

  const handleSubmitAll = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    let itemsToSubmit = [...stagedItems];
    if (itemsToSubmit.length === 0 || empIdInput.trim()) {
      if (empIdInput.trim()) {
        const candidate = validateAndBuildCandidate();
        if (!candidate) return;
        const dup = itemsToSubmit.some(
          (i) =>
            i.employee_code === candidate.employee_code &&
            i.od_date === candidate.od_date
        );
        if (!dup) {
          itemsToSubmit.push(candidate);
        }
      }
    }

    if (itemsToSubmit.length === 0) {
      setErrorMsg('Please add at least one Sanitary Worker or Driver for OD.');
      return;
    }

    setIsBusy(true);
    try {
      await onSubmitOdRequests(itemsToSubmit);
      setStagedItems([]);
      setEmpIdInput('');
      setReason('');
      setSuccessMsg(
        `Submitted ${itemsToSubmit.length} OD request(s) to Sanitary Officer (SO) for review.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to submit OD request.'
      );
    } finally {
      setIsBusy(false);
    }
  };

  const visibleRequests = useMemo(() => {
    if (roleStage === 'SI' && scopedDivision !== 'All') {
      return odRequests.filter((r) => r.division === scopedDivision);
    }
    return odRequests;
  }, [odRequests, roleStage, scopedDivision]);

  const pendingActionRequests = useMemo(() => {
    if (roleStage === 'SO') {
      return visibleRequests.filter((r) => r.status === 'Pending SO');
    }
    if (roleStage === 'MHO') {
      return visibleRequests.filter((r) => r.status === 'Pending MHO');
    }
    return [];
  }, [visibleRequests, roleStage]);

  const handleSingleAction = async (
    od: OdRequestRecord,
    nextStatus: OdRequestStatus
  ) => {
    if (roleStage === 'SI') return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsBusy(true);
    try {
      await onUpdateOdStatus(
        od.od_id,
        nextStatus,
        roleStage,
        nextStatus === 'Rejected' ? `Rejected by ${roleStage}` : undefined
      );
      setSuccessMsg(
        nextStatus === 'Pending MHO'
          ? `OD for ${od.employee_name} (${od.employee_code}) accepted by SO and forwarded to MHO.`
          : nextStatus === 'Approved'
            ? `OD approved by MHO for ${od.employee_name} (${od.employee_code}) on ${formatDisplayDate(od.od_date)}. Attendance is marked as Present (On Duty).`
            : `OD request rejected for ${od.employee_name} (${od.employee_code}).`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to update OD request.'
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleAcceptAllPending = async () => {
    if (roleStage === 'SI' || pendingActionRequests.length === 0) return;
    const nextStatus: OdRequestStatus =
      roleStage === 'SO' ? 'Pending MHO' : 'Approved';
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsBusy(true);
    try {
      for (const od of pendingActionRequests) {
        await onUpdateOdStatus(od.od_id, nextStatus, roleStage);
      }
      setSuccessMsg(
        roleStage === 'SO'
          ? `Accepted ${pendingActionRequests.length} OD request(s) and forwarded to MHO.`
          : `Approved ${pendingActionRequests.length} OD request(s). Workers are marked Present (On Duty).`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to process OD approvals.'
      );
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Feedback Banners */}
      {errorMsg && (
        <div className="rounded-xl px-4 py-3 border border-red-300 bg-red-50 text-red-900 text-sm font-semibold flex items-center gap-2">
          <AlertCircle className="h-5 w-5 text-red-700 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
      {successMsg && (
        <div className="rounded-xl px-4 py-3 border border-emerald-300 bg-emerald-50 text-emerald-900 text-sm font-semibold flex items-center gap-2">
          <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Stage 1: Div SI Apply OD Form */}
      {roleStage === 'SI' && (
        <div className="bg-white rounded-xl border border-blue-200 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-blue-200 bg-[#EFF6FF]/70 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-[#0F172A] flex items-center gap-2">
                <Briefcase className="h-5 w-5 text-[#1D4ED8]" />
                Apply On Duty (OD) — Workers Only (Sanitary Worker &amp; Driver)
              </h3>
              <p className="text-sm font-medium text-slate-700 mt-0.5">
                Workflow: Div SI Applies → SO Accepts → MHO Approves → Marked Present (On Duty)
              </p>
            </div>
            <span className="text-xs font-bold px-3 py-1 rounded-full bg-[#DBEAFE] text-[#1D4ED8]">
              {scopedDivision === 'All'
                ? 'All Divisions'
                : `Division ${scopedDivision}`}
            </span>
          </div>

          <form onSubmit={handleSubmitAll} className="p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
              <div className="md:col-span-3">
                <label
                  htmlFor="od-emp-id"
                  className="block text-sm font-bold text-[#0F172A] mb-1.5"
                >
                  Emp Id
                </label>
                <input
                  id="od-emp-id"
                  type="text"
                  value={empIdInput}
                  onChange={(e) => {
                    setEmpIdInput(e.target.value);
                    setErrorMsg(null);
                  }}
                  placeholder="e.g. 000051 or 51"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-blue-300 bg-white font-mono text-[15px] font-medium text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                />
              </div>

              <div className="md:col-span-3">
                <label
                  htmlFor="od-emp-select"
                  className="block text-sm font-bold text-[#0F172A] mb-1.5"
                >
                  Select Worker (Sanitary / Driver)
                </label>
                <select
                  id="od-emp-select"
                  value={
                    rawMatchedEmployee &&
                    (rawMatchedEmployee.category === 'Sanitary Worker' ||
                      rawMatchedEmployee.category === 'Driver')
                      ? rawMatchedEmployee.employee_code
                      : ''
                  }
                  onChange={(e) => {
                    setEmpIdInput(e.target.value);
                    setErrorMsg(null);
                  }}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-blue-300 bg-white text-[15px] font-medium text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                >
                  <option value="">-- Choose Worker --</option>
                  {eligibleWorkers.map((emp) => (
                    <option key={emp.employee_code} value={emp.employee_code}>
                      {emp.employee_code} — {emp.name} ({emp.category})
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <label
                  htmlFor="od-date-input"
                  className="block text-sm font-bold text-[#0F172A] mb-1.5"
                >
                  OD Date
                </label>
                <div className="relative">
                  <Calendar className="h-4 w-4 text-[#1D4ED8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="od-date-input"
                    type="date"
                    value={odDate}
                    onChange={(e) => setOdDate(e.target.value)}
                    className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-blue-300 bg-white text-[15px] font-medium text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                    required
                  />
                </div>
              </div>

              <div className="md:col-span-3">
                <label
                  htmlFor="od-reason-input"
                  className="block text-sm font-bold text-[#0F172A] mb-1.5"
                >
                  Reason
                </label>
                <input
                  id="od-reason-input"
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Enter OD reason..."
                  className="w-full px-3.5 py-2.5 rounded-lg border border-blue-300 bg-white text-[15px] font-medium text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                />
              </div>

              <div className="md:col-span-1">
                <button
                  type="button"
                  onClick={handleAddToOdList}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-blue-400 bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1D4ED8] text-sm font-bold transition-colors"
                >
                  <Plus className="h-4 w-4" />
                  <span>Add</span>
                </button>
              </div>
            </div>

            {/* Live Matched Worker Preview */}
            {rawMatchedEmployee && (
              <div
                className={`px-4 py-2.5 rounded-lg border text-sm font-medium flex flex-wrap items-center justify-between gap-2 ${
                  rawMatchedEmployee.category === 'Supervisor'
                    ? 'bg-red-50 border-red-200 text-red-800'
                    : 'bg-[#EFF6FF] border-blue-200 text-[#0F172A]'
                }`}
              >
                <span>
                  <strong className="font-mono text-[#1D4ED8]">
                    {rawMatchedEmployee.employee_code}
                  </strong>{' '}
                  • <strong>{rawMatchedEmployee.name}</strong> • Division{' '}
                  {rawMatchedEmployee.division} •{' '}
                  <strong>{rawMatchedEmployee.category}</strong>
                </span>
                {rawMatchedEmployee.category === 'Supervisor' && (
                  <span className="text-xs font-bold text-red-700">
                    Not eligible (Workers only)
                  </span>
                )}
              </div>
            )}

            {/* Staged Employees Queue */}
            {stagedItems.length > 0 && (
              <div className="rounded-xl border border-blue-200 overflow-hidden">
                <div className="px-4 py-2.5 bg-[#DBEAFE]/60 border-b border-blue-200 flex items-center justify-between">
                  <span className="text-sm font-bold text-[#0F172A]">
                    Employees Added for OD ({stagedItems.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setStagedItems([])}
                    className="text-xs font-bold text-red-700 hover:underline"
                  >
                    Clear All
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="bg-slate-50 text-slate-700 text-xs uppercase border-b border-blue-100">
                        <th className="py-2.5 px-4 font-bold">Emp Id</th>
                        <th className="py-2.5 px-4 font-bold">EMP Name</th>
                        <th className="py-2.5 px-4 font-bold">EMP Category</th>
                        <th className="py-2.5 px-4 font-bold">Date</th>
                        <th className="py-2.5 px-4 font-bold">Reason</th>
                        <th className="py-2.5 px-4 font-bold text-right">
                          Remove
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-blue-100">
                      {stagedItems.map((item) => (
                        <tr key={`${item.employee_code}-${item.od_date}`}>
                          <td className="py-2.5 px-4 font-mono font-bold text-[#1D4ED8]">
                            {item.employee_code}
                          </td>
                          <td className="py-2.5 px-4 font-bold text-[#0F172A]">
                            {item.employee_name}
                          </td>
                          <td className="py-2.5 px-4">{item.category}</td>
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            {formatDisplayDate(item.od_date)}
                          </td>
                          <td className="py-2.5 px-4">{item.reason}</td>
                          <td className="py-2.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setStagedItems((prev) =>
                                  prev.filter(
                                    (s) =>
                                      !(
                                        s.employee_code === item.employee_code &&
                                        s.od_date === item.od_date
                                      )
                                  )
                                )
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-bold text-red-700 hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Remove
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={isBusy}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-[15px] font-semibold shadow-sm transition-colors disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
                <span>Submit OD Request to SO</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Stage 2 (SO) / Stage 3 (MHO) Pending Approval Queue */}
      {(roleStage === 'SO' || roleStage === 'MHO') && (
        <div className="bg-white rounded-xl border border-blue-200 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-blue-200 bg-[#EFF6FF]/70 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-[#0F172A] flex items-center gap-2">
                <Briefcase className="h-5 w-5 text-[#1D4ED8]" />
                {roleStage === 'SO'
                  ? 'Pending OD Requests from Division SIs'
                  : 'Pending OD Requests Accepted by SO'}
              </h3>
              <p className="text-sm font-medium text-slate-700 mt-0.5">
                {roleStage === 'SO'
                  ? 'Accept to forward OD requests to MHO for final approval.'
                  : 'Approve OD to mark these workers as Present (On Duty) without Absent/LOP.'}
              </p>
            </div>

            <button
              type="button"
              disabled={isBusy || pendingActionRequests.length === 0}
              onClick={() => void handleAcceptAllPending()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold shadow-xs transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>
                {roleStage === 'SO'
                  ? `Accept All & Send to MHO (${pendingActionRequests.length})`
                  : `Approve All OD (${pendingActionRequests.length})`}
              </span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#DBEAFE]/70 text-[#0F172A] text-[13px] uppercase tracking-wide border-b border-blue-200">
                  <th className="py-3.5 px-4 font-bold">Emp Id</th>
                  <th className="py-3.5 px-4 font-bold">Division</th>
                  <th className="py-3.5 px-4 font-bold">EMP Name</th>
                  <th className="py-3.5 px-4 font-bold">EMP Category</th>
                  <th className="py-3.5 px-4 font-bold">OD Date</th>
                  <th className="py-3.5 px-4 font-bold">Reason</th>
                  <th className="py-3.5 px-4 font-bold">Applied By (SI)</th>
                  <th className="py-3.5 px-4 font-bold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-100 text-[15px] font-medium text-[#0F172A]">
                {pendingActionRequests.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="py-10 text-center text-[15px] font-medium text-slate-700"
                    >
                      {roleStage === 'SO'
                        ? 'No pending OD requests from Division SIs.'
                        : 'No OD requests pending MHO approval.'}
                    </td>
                  </tr>
                ) : (
                  pendingActionRequests.map((od) => (
                    <tr key={od.od_id} className="hover:bg-[#EFF6FF]/70">
                      <td className="py-3.5 px-4 font-mono font-bold text-[#1D4ED8]">
                        {od.employee_code}
                      </td>
                      <td className="py-3.5 px-4 font-semibold whitespace-nowrap">
                        Division {od.division}
                      </td>
                      <td className="py-3.5 px-4 font-bold whitespace-nowrap">
                        {od.employee_name}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {od.category}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {formatDisplayDate(od.od_date)}
                      </td>
                      <td className="py-3.5 px-4">{od.reason}</td>
                      <td className="py-3.5 px-4 text-sm text-slate-700 whitespace-nowrap">
                        {od.applied_by}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              void handleSingleAction(
                                od,
                                roleStage === 'SO' ? 'Pending MHO' : 'Approved'
                              )
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>
                              {roleStage === 'SO'
                                ? 'Accept & Send to MHO'
                                : 'Approve OD'}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              void handleSingleAction(od, 'Rejected')
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition-colors disabled:opacity-50"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            <span>Reject</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* All OD Requests Tracker / History */}
      <div className="bg-white rounded-xl border border-blue-200 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-blue-200 bg-[#EFF6FF]/70 flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-[#0F172A]">
              On Duty (OD) Requests Register
            </h3>
            <p className="text-sm font-medium text-slate-700 mt-0.5">
              Track SI submissions, SO forwarding, and MHO approvals (Present - On Duty).
            </p>
          </div>
          <span className="text-sm font-bold text-[#1D4ED8] bg-[#DBEAFE] px-3 py-1 rounded-full">
            {visibleRequests.length} Requests
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#DBEAFE]/70 text-[#0F172A] text-[13px] uppercase tracking-wide border-b border-blue-200">
                <th className="py-3.5 px-4 font-bold">Emp Id</th>
                <th className="py-3.5 px-4 font-bold">Division</th>
                <th className="py-3.5 px-4 font-bold">EMP Name</th>
                <th className="py-3.5 px-4 font-bold">EMP Category</th>
                <th className="py-3.5 px-4 font-bold">OD Date</th>
                <th className="py-3.5 px-4 font-bold">Reason</th>
                <th className="py-3.5 px-4 font-bold">Applied By</th>
                <th className="py-3.5 px-4 font-bold">Approval Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-blue-100 text-[15px] font-medium text-[#0F172A]">
              {visibleRequests.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="py-10 text-center text-[15px] font-medium text-slate-700"
                  >
                    No On Duty (OD) requests submitted yet.
                  </td>
                </tr>
              ) : (
                visibleRequests.map((od) => (
                  <tr key={od.od_id} className="hover:bg-[#EFF6FF]/70">
                    <td className="py-3.5 px-4 font-mono font-bold text-[#1D4ED8]">
                      {od.employee_code}
                    </td>
                    <td className="py-3.5 px-4 font-semibold whitespace-nowrap">
                      Division {od.division}
                    </td>
                    <td className="py-3.5 px-4 font-bold whitespace-nowrap">
                      {od.employee_name}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {od.category}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {formatDisplayDate(od.od_date)}
                    </td>
                    <td className="py-3.5 px-4">{od.reason}</td>
                    <td className="py-3.5 px-4 text-sm text-slate-700 whitespace-nowrap">
                      {od.applied_by}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-bold border ${STATUS_BADGE[od.status]}`}
                      >
                        {od.status === 'Approved'
                          ? 'Approved • Present (On Duty)'
                          : od.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
