import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ShieldBan,
  ShieldCheck,
  UserCheck,
  UserX,
} from 'lucide-react';
import type { AttendanceRecord } from '../types/attendance';

interface EmployeeBlockPanelProps {
  records: AttendanceRecord[];
  scopedDivision: number | 'All';
  onToggleEmployeeBlock: (
    employeeCode: string,
    blocked: boolean
  ) => Promise<{ persistedToDb: boolean; errorMessage?: string }>;
}

function normalizeEmpLookup(raw: string): string {
  const digits = raw.replace(/\D/g, '').replace(/^0+/, '');
  return digits || raw.trim().toLowerCase();
}

export const EmployeeBlockPanel: React.FC<EmployeeBlockPanelProps> = ({
  records,
  scopedDivision,
  onToggleEmployeeBlock,
}) => {
  const [empIdInput, setEmpIdInput] = useState('');
  const [isUpdating, setIsUpdating] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const uniqueEmployees = useMemo(() => {
    const byCode = new Map<string, AttendanceRecord>();
    for (const rec of records) {
      if (scopedDivision !== 'All' && rec.division !== scopedDivision) {
        continue;
      }
      const existing = byCode.get(rec.employee_code);
      if (!existing || (rec.is_blocked && !existing.is_blocked)) {
        byCode.set(rec.employee_code, rec);
      }
    }
    return Array.from(byCode.values()).sort((a, b) =>
      a.employee_code.localeCompare(b.employee_code)
    );
  }, [records, scopedDivision]);

  const matchedEmployee = useMemo(() => {
    const trimmed = empIdInput.trim();
    if (!trimmed) return null;
    const normalizedInput = normalizeEmpLookup(trimmed);
    return (
      uniqueEmployees.find(
        (emp) =>
          emp.employee_code.toLowerCase() === trimmed.toLowerCase() ||
          normalizeEmpLookup(emp.employee_code) === normalizedInput
      ) ?? null
    );
  }, [empIdInput, uniqueEmployees]);

  const blockedEmployees = useMemo(
    () => uniqueEmployees.filter((emp) => Boolean(emp.is_blocked)),
    [uniqueEmployees]
  );

  const isMatchedBlocked = Boolean(matchedEmployee?.is_blocked);

  const handleAction = async (targetCode: string, nextBlocked: boolean) => {
    setFeedback(null);
    setIsUpdating(true);
    try {
      const target = uniqueEmployees.find(
        (emp) => emp.employee_code === targetCode
      );
      const result = await onToggleEmployeeBlock(targetCode, nextBlocked);
      const label = target
        ? `${target.name} (${target.employee_code})`
        : targetCode;
      setFeedback({
        type: 'success',
        message: nextBlocked
          ? `${label} has been blocked${
              result.persistedToDb
                ? ' in the database.'
                : ' (saved locally; database sync unavailable).'
            }`
          : `${label} has been unblocked and re-enabled${
              result.persistedToDb
                ? ' in the database.'
                : ' (saved locally; database sync unavailable).'
            }`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Unable to update employee block status.',
      });
    } finally {
      setIsUpdating(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Main Block / Unblock Control Card */}
      <div className="bg-white rounded-xl border border-blue-200 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-blue-200 bg-[#EFF6FF]/70 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[#0F172A] flex items-center gap-2">
              <ShieldBan className="h-5 w-5 text-[#1D4ED8]" />
              Block / Unblock Employee
            </h3>
            <p className="text-sm font-medium text-slate-700 mt-0.5">
              Enter an employee&apos;s Emp Id to block or unblock their access.
              {scopedDivision !== 'All'
                ? ` Scoped to Division ${scopedDivision}.`
                : ' Covering all divisions (1 to 7).'}
            </p>
          </div>
          <span className="text-sm font-bold px-3 py-1 rounded-full bg-red-50 text-red-700 border border-red-200">
            {blockedEmployees.length} Blocked
          </span>
        </div>

        <div className="p-5 space-y-5">
          {feedback && (
            <div
              className={`rounded-xl px-4 py-3 border text-sm font-semibold flex items-center gap-2.5 ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                  : 'bg-red-50 border-red-300 text-red-900'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0" />
              ) : (
                <AlertCircle className="h-5 w-5 text-red-700 shrink-0" />
              )}
              <span>{feedback.message}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="block-emp-id-input"
                className="block text-sm font-bold text-[#0F172A] mb-1.5"
              >
                Emp Id
              </label>
              <input
                id="block-emp-id-input"
                type="text"
                value={empIdInput}
                onChange={(e) => {
                  setEmpIdInput(e.target.value);
                  setFeedback(null);
                }}
                placeholder="Enter Emp Id (e.g. 000051 or 51)"
                className="w-full px-3.5 py-2.5 rounded-lg border border-blue-300 bg-white font-mono text-[15px] font-medium text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              />
            </div>

            <div>
              <label
                htmlFor="block-emp-select"
                className="block text-sm font-bold text-[#0F172A] mb-1.5"
              >
                Or Select Employee
              </label>
              <select
                id="block-emp-select"
                value={matchedEmployee?.employee_code ?? ''}
                onChange={(e) => {
                  setEmpIdInput(e.target.value);
                  setFeedback(null);
                }}
                className="w-full px-3.5 py-2.5 rounded-lg border border-blue-300 bg-white text-[15px] font-medium text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              >
                <option value="">-- Choose Employee by Emp Id --</option>
                {uniqueEmployees.map((emp) => (
                  <option key={emp.employee_code} value={emp.employee_code}>
                    {emp.employee_code} — {emp.name} (Division {emp.division}
                    {emp.is_blocked ? ' • Blocked' : ''})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {empIdInput.trim() && !matchedEmployee && (
            <div className="p-4 rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-sm font-semibold flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>
                No employee found with Emp Id &ldquo;{empIdInput.trim()}&rdquo;
                {scopedDivision !== 'All'
                  ? ` in Division ${scopedDivision}`
                  : ''}
                .
              </span>
            </div>
          )}

          {matchedEmployee && (
            <div className="p-4 rounded-xl border border-blue-200 bg-[#EFF6FF]/60 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-bold text-[#1D4ED8] text-base">
                    {matchedEmployee.employee_code}
                  </span>
                  <span className="font-bold text-[#0F172A] text-base">
                    {matchedEmployee.name}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                      isMatchedBlocked
                        ? 'bg-red-50 text-red-700 border-red-300'
                        : 'bg-emerald-50 text-emerald-700 border-emerald-300'
                    }`}
                  >
                    {isMatchedBlocked ? (
                      <>
                        <UserX className="h-3.5 w-3.5" />
                        Blocked
                      </>
                    ) : (
                      <>
                        <UserCheck className="h-3.5 w-3.5" />
                        Active
                      </>
                    )}
                  </span>
                </div>
                <p className="text-sm font-medium text-slate-700">
                  Division {matchedEmployee.division} • {matchedEmployee.category}{' '}
                  • {matchedEmployee.gender}
                </p>
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={isUpdating || isMatchedBlocked}
                  onClick={() =>
                    void handleAction(matchedEmployee.employee_code, true)
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-bold shadow-xs transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <ShieldBan className="h-4 w-4" />
                  <span>Block</span>
                </button>

                <button
                  type="button"
                  disabled={isUpdating || !isMatchedBlocked}
                  onClick={() =>
                    void handleAction(matchedEmployee.employee_code, false)
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold shadow-xs transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>Unblock</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Currently Blocked Employees List */}
      <div className="bg-white rounded-xl border border-blue-200 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-blue-200 bg-[#EFF6FF]/70 flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-[#0F172A]">
              Blocked Employees List
            </h3>
            <p className="text-sm font-medium text-slate-700 mt-0.5">
              Click Unblock to re-enable any blocked employee.
            </p>
          </div>
          <span className="text-sm font-bold text-[#1D4ED8] bg-[#DBEAFE] px-3 py-1 rounded-full">
            {blockedEmployees.length} Total
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#DBEAFE]/70 text-[#0F172A] text-[13px] uppercase tracking-wide border-b border-blue-200">
                <th className="py-3.5 px-4 font-bold">S. No.</th>
                <th className="py-3.5 px-4 font-bold">Emp Id</th>
                <th className="py-3.5 px-4 font-bold">Division</th>
                <th className="py-3.5 px-4 font-bold">EMP Name</th>
                <th className="py-3.5 px-4 font-bold">EMP Category</th>
                <th className="py-3.5 px-4 font-bold">Gender</th>
                <th className="py-3.5 px-4 font-bold">Status</th>
                <th className="py-3.5 px-4 font-bold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-blue-100 text-[15px] font-medium text-[#0F172A]">
              {blockedEmployees.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="py-10 text-center text-[15px] font-medium text-slate-700"
                  >
                    No blocked employees found.
                  </td>
                </tr>
              ) : (
                blockedEmployees.map((emp, idx) => (
                  <tr
                    key={emp.employee_code}
                    className="hover:bg-[#EFF6FF]/70 transition-colors"
                  >
                    <td className="py-3.5 px-4 font-semibold">{idx + 1}</td>
                    <td className="py-3.5 px-4 font-mono font-bold text-[#1D4ED8]">
                      {emp.employee_code}
                    </td>
                    <td className="py-3.5 px-4 font-semibold whitespace-nowrap">
                      Division {emp.division}
                    </td>
                    <td className="py-3.5 px-4 font-bold whitespace-nowrap">
                      {emp.name}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {emp.category}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {emp.gender}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-red-50 text-red-700 border border-red-200">
                        <UserX className="h-3.5 w-3.5" />
                        Blocked
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        disabled={isUpdating}
                        onClick={() => void handleAction(emp.employee_code, false)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors disabled:opacity-50"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        <span>Unblock</span>
                      </button>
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
