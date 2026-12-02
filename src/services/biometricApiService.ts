import type {
  AttendanceDataset,
  AttendanceMethod,
  AttendanceRecord,
  AttendanceStatusCode,
  DivisionNumber,
  OdRequestRecord,
  OdRequestStatus,
  OdWorkerCategory,
  WorkerCategory,
  WorkerGender,
} from '../types/attendance';
import {
  buildApprovalsFromRecords,
  buildDefaultUsers,
  calculateLopDays,
  calculateTotalDuration,
  DEFAULT_CLC_DATE,
  getDailyWageByCategory,
  getStatusLabel,
  normalizeCategory,
  normalizeDivision,
  normalizeEmployeeCode,
  normalizeGender,
  normalizeName,
  sortRecordsByLatestPunchDesc,
  WORK_CATEGORIES,
  WORKER_GENDERS,
} from '../utils/attendanceHelpers';

export const BASE_URL = (
  import.meta.env.VITE_BIOMETRIC_API_URL || 'https://tporjpmdb.ritrjpm.edu.in'
).replace(/\/+$/, '');

export const API_KEY = (import.meta.env.VITE_BIOMETRIC_API_KEY || '').trim();

export const DATABASE_NAME = 'etimetracklite1';
export const EMPLOYEE_MASTER_TABLE = 'CLC_Employee_Master';
export const OD_REQUESTS_TABLE = 'CLC_OD_Requests';

export function getCurrentMonthLogsTable(now = new Date()): string {
  const month = now.getMonth() + 1;
  const year = now.getFullYear();
  return `DeviceLogs_${month}_${year}`;
}

/**
 * Resolves the biometric device logs table name from an optional env override.
 * Falls back to the dynamic monthly table when unset or accidentally set to the DB name.
 */
export function resolveLogsTableName(override?: string): string {
  const trimmed = (override ?? '').trim();
  if (!trimmed || trimmed.toLowerCase() === DATABASE_NAME) {
    return getCurrentMonthLogsTable();
  }
  return trimmed;
}

export const DEVICE_LOGS_TABLE = resolveLogsTableName(
  import.meta.env.VITE_BIOMETRIC_LOGS_TABLE
);

const API_FETCH_BASE = BASE_URL.includes('tporjpmdb.ritrjpm.edu.in')
  ? '/biometric-api'
  : BASE_URL;

const REQUEST_TIMEOUT_MS = 15000;
const DUPLICATE_PUNCH_COOLDOWN_MS = 60_000;
const EMPLOYEE_OVERRIDES_STORAGE_KEY = 'biometric_employee_overrides';
const BLOCKED_EMPLOYEES_STORAGE_KEY = 'biometric_blocked_employees';
const OD_REQUESTS_STORAGE_KEY = 'biometric_od_requests';
const LAST_CACHED_DATASET_KEY = 'biometric_last_cached_dataset';

export interface EmployeeProfileOverride {
  category?: WorkerCategory;
  gender?: WorkerGender;
}

function readBlockedEmployees(): Record<string, boolean> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(BLOCKED_EMPLOYEES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const valid: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'boolean') {
        valid[key] = value;
      }
    }
    return valid;
  } catch {
    return {};
  }
}

function saveBlockedEmployeeOverride(keys: string[], blocked: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    const current = readBlockedEmployees();
    for (const key of keys) {
      current[key] = blocked;
    }
    window.localStorage.setItem(
      BLOCKED_EMPLOYEES_STORAGE_KEY,
      JSON.stringify(current)
    );
  } catch {
    // Ignore storage write failures
  }
}

function clearBlockedEmployeeOverride(keys: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    const current = readBlockedEmployees();
    let changed = false;
    for (const key of keys) {
      if (key in current) {
        delete current[key];
        changed = true;
      }
    }
    if (changed) {
      window.localStorage.setItem(
        BLOCKED_EMPLOYEES_STORAGE_KEY,
        JSON.stringify(current)
      );
    }
  } catch {
    // Ignore storage write failures
  }
}

function resolveEmployeeBlocked(
  lookupKeys: string[],
  dbStatus: unknown,
  blockedOverrides: Record<string, boolean>
): boolean {
  for (const key of lookupKeys) {
    if (key in blockedOverrides) {
      return blockedOverrides[key];
    }
  }
  return String(dbStatus ?? '').trim().toLowerCase() === 'blocked';
}

export function readLocalOdRequests(): OdRequestRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(OD_REQUESTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OdRequestRecord[]) : [];
  } catch {
    return [];
  }
}

function saveLocalOdRequests(items: OdRequestRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(OD_REQUESTS_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage write failures
  }
}

/**
 * Applies MHO-approved OD requests to attendance records so approved workers
 * are never marked Absent (LOP) on their OD date and are shown as Present (On Duty).
 */
export function applyApprovedOdRequests(
  records: AttendanceRecord[],
  odRequests: OdRequestRecord[]
): AttendanceRecord[] {
  const approvedOds = odRequests.filter((od) => od.status === 'Approved');
  if (approvedOds.length === 0) return records;

  const approvedByCodeDate = new Map<string, OdRequestRecord>();
  for (const od of approvedOds) {
    const normCode = normalizeEmployeeCode(od.employee_code, 0);
    approvedByCodeDate.set(`${normCode}__${od.od_date}`, od);
  }

  const seenKeys = new Set<string>();
  const updated = records.map((rec) => {
    const normCode = normalizeEmployeeCode(rec.employee_code, 0);
    const key = `${normCode}__${rec.date}`;
    const od = approvedByCodeDate.get(key);
    if (!od) return rec;

    seenKeys.add(key);
    const hasPunchIn = rec.in_time && rec.in_time !== '--:--';
    const dailyWage = getDailyWageByCategory(rec.category);

    return {
      ...rec,
      status_code: 'P' as AttendanceStatusCode,
      status_label: 'Present (On Duty)' as const,
      is_on_duty: true,
      od_reason: od.reason,
      in_time: hasPunchIn ? rec.in_time : 'On Duty',
      total_duration: hasPunchIn ? rec.total_duration : 'On Duty',
      lop_days: 0,
      daily_lop_deduction_inr: 0,
      daily_wage_inr: dailyWage,
      verified_by: od.mho_action_by
        ? `${od.mho_action_by} (MHO • On Duty)`
        : 'MHO (On Duty)',
      remarks: `On Duty (OD) Approved: ${od.reason}`,
    };
  });

  let nextSerial = updated.length + 1;
  for (const [key, od] of approvedByCodeDate.entries()) {
    if (seenKeys.has(key)) continue;
    const normCode = normalizeEmployeeCode(od.employee_code, nextSerial);
    const dailyWage = getDailyWageByCategory(od.category);
    updated.push({
      s_no: nextSerial,
      employee_code: normCode,
      division: od.division,
      name: od.employee_name,
      category: od.category,
      gender: od.gender,
      date: od.od_date,
      in_time: 'On Duty',
      out_time: '--:--',
      attendance_method: '--',
      total_duration: 'On Duty',
      log_id: `OD-${od.od_id}`,
      shift: 'Shift A',
      raw_designation: od.category,
      status_code: 'P',
      status_label: 'Present (On Duty)',
      is_on_duty: true,
      od_reason: od.reason,
      daily_wage_inr: dailyWage,
      lop_days: 0,
      daily_lop_deduction_inr: 0,
      verified_by: od.mho_action_by
        ? `${od.mho_action_by} (MHO • On Duty)`
        : 'MHO (On Duty)',
      remarks: `On Duty (OD) Approved: ${od.reason}`,
    });
    nextSerial += 1;
  }

  return updated;
}

function readEmployeeOverrides(): Record<string, EmployeeProfileOverride> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(EMPLOYEE_OVERRIDES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, Record<string, unknown>>;
    const valid: Record<string, EmployeeProfileOverride> = {};
    for (const [code, entry] of Object.entries(parsed)) {
      if (!entry || typeof entry !== 'object') continue;
      const override: EmployeeProfileOverride = {};
      if (WORK_CATEGORIES.includes(entry.category as WorkerCategory)) {
        override.category = entry.category as WorkerCategory;
      }
      if (WORKER_GENDERS.includes(entry.gender as WorkerGender)) {
        override.gender = entry.gender as WorkerGender;
      }
      if (override.category || override.gender) {
        valid[code] = override;
      }
    }
    return valid;
  } catch {
    return {};
  }
}

function saveEmployeeOverride(
  keys: string[],
  updates: EmployeeProfileOverride
): void {
  if (typeof window === 'undefined') return;
  try {
    const current = readEmployeeOverrides();
    for (const key of keys) {
      current[key] = {
        ...current[key],
        ...(updates.category ? { category: updates.category } : {}),
        ...(updates.gender ? { gender: updates.gender } : {}),
      };
    }
    window.localStorage.setItem(
      EMPLOYEE_OVERRIDES_STORAGE_KEY,
      JSON.stringify(current)
    );
  } catch {
    // Ignore storage write failures in restricted environments
  }
}

function clearEmployeeOverride(keys: string[], updates: EmployeeProfileOverride): void {
  if (typeof window === 'undefined') return;
  try {
    const current = readEmployeeOverrides();
    let changed = false;
    for (const key of keys) {
      const existing = current[key];
      if (!existing) continue;
      if (updates.category) delete existing.category;
      if (updates.gender) delete existing.gender;
      if (!existing.category && !existing.gender) {
        delete current[key];
      }
      changed = true;
    }
    if (changed) {
      window.localStorage.setItem(
        EMPLOYEE_OVERRIDES_STORAGE_KEY,
        JSON.stringify(current)
      );
    }
  } catch {
    // Ignore storage write failures
  }
}

function resolveWorkerProfile(
  lookupKeys: string[],
  dbDesignation: unknown,
  dbGender: unknown,
  overrides: Record<string, EmployeeProfileOverride>
): { rawDesignation: string; category: WorkerCategory; gender: WorkerGender } {
  let override: EmployeeProfileOverride | undefined;
  for (const key of lookupKeys) {
    if (overrides[key]) {
      override = overrides[key];
      break;
    }
  }

  const rawDesignation =
    override?.category ||
    String(dbDesignation ?? '').trim() ||
    'Sanitary Worker';
  const category = override?.category ?? normalizeCategory(rawDesignation);
  const gender = override?.gender ?? normalizeGender(dbGender);

  return { rawDesignation, category, gender };
}

function saveCachedDataset(dataset: AttendanceDataset): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      LAST_CACHED_DATASET_KEY,
      JSON.stringify(dataset)
    );
  } catch {
    // Ignore localStorage quota/restriction errors
  }
}

function loadCachedDataset(): AttendanceDataset | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LAST_CACHED_DATASET_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AttendanceDataset>;
    if (!Array.isArray(parsed.records) || parsed.records.length === 0) {
      return null;
    }
    const overrides = readEmployeeOverrides();
    const records = parsed.records.map((rec) => {
      const override = overrides[rec.employee_code];
      if (!override) return rec;
      const category = override.category ?? rec.category;
      const gender = override.gender ?? rec.gender;
      const dailyWage = getDailyWageByCategory(category);
      return {
        ...rec,
        category,
        gender,
        raw_designation: override.category ?? rec.raw_designation,
        daily_wage_inr: dailyWage,
        daily_lop_deduction_inr: Math.round(rec.lop_days * dailyWage),
      };
    });
    const users =
      Array.isArray(parsed.users) && parsed.users.length > 0
        ? parsed.users
        : buildDefaultUsers();
    const monthlyApprovals = buildApprovalsFromRecords(records);
    const availableDates = Array.isArray(parsed.availableDates)
      ? parsed.availableDates
      : Array.from(new Set(records.map((r) => r.date))).sort((a, b) =>
        b.localeCompare(a)
      );
    const availableDivisions = Array.isArray(parsed.availableDivisions)
      ? parsed.availableDivisions
      : Array.from(new Set(records.map((r) => r.division))).sort(
        (a, b) => a - b
      );
    return {
      users,
      records,
      monthlyApprovals,
      latestDate: parsed.latestDate ?? availableDates[0] ?? DEFAULT_CLC_DATE,
      availableDates:
        availableDates.length > 0 ? availableDates : [DEFAULT_CLC_DATE],
      availableDivisions,
      syncedAt: parsed.syncedAt ?? 'Cached',
      sourceFile: parsed.sourceFile ?? `${BASE_URL}/tables/${DEVICE_LOGS_TABLE}`,
      dataSourceMode: 'excel',
      dataSourceMessage: 'Showing cached/offline data (Live API timed out)',
    };
  } catch {
    return null;
  }
}

function buildOfflineDefaultDataset(statusMessage: string): AttendanceDataset {
  const overrides = readEmployeeOverrides();
  const sampleDate = new Date().toISOString().slice(0, 10) || DEFAULT_CLC_DATE;
  const seedWorkers: {
    code: string;
    division: DivisionNumber;
    name: string;
    category: WorkerCategory;
    gender: 'Male' | 'Female';
    inTime: string;
    outTime: string;
    method: AttendanceMethod;
    status: AttendanceStatusCode;
  }[] = [
      { code: '100101', division: 1, name: 'M. Selvam', category: 'Sanitary Worker', gender: 'Male', inTime: '06:02 AM', outTime: '02:04 PM', method: 'Finger', status: 'P' },
      { code: '100102', division: 1, name: 'P. Lakshmi', category: 'Sanitary Worker', gender: 'Female', inTime: '06:28 AM', outTime: '02:01 PM', method: 'Face', status: 'LATE' },
      { code: '100201', division: 2, name: 'R. Karthik', category: 'Driver', gender: 'Male', inTime: '06:00 AM', outTime: '02:05 PM', method: 'Finger', status: 'P' },
      { code: '100301', division: 3, name: 'K. Mariappan', category: 'Supervisor', gender: 'Male', inTime: '05:58 AM', outTime: '02:10 PM', method: 'Face', status: 'P' },
      { code: '100401', division: 4, name: 'S. Devi', category: 'Sanitary Worker', gender: 'Female', inTime: '--:--', outTime: '--:--', method: '--', status: 'L' },
      { code: '100501', division: 5, name: 'A. Murugan', category: 'Driver', gender: 'Male', inTime: '06:04 AM', outTime: '--:--', method: 'Finger', status: 'P' },
      { code: '100601', division: 6, name: 'V. Meena', category: 'Sanitary Worker', gender: 'Female', inTime: '--:--', outTime: '--:--', method: '--', status: 'LOP' },
      { code: '100701', division: 7, name: 'T. Arumugam', category: 'Sanitary Worker', gender: 'Male', inTime: '06:01 AM', outTime: '02:02 PM', method: 'Face', status: 'P' },
    ];

  const records: AttendanceRecord[] = seedWorkers.map((w, idx) => {
    const category = overrides[w.code]?.category ?? w.category;
    const gender = overrides[w.code]?.gender ?? w.gender;
    const dailyWage = getDailyWageByCategory(category);
    const lopDays = calculateLopDays(w.status);
    return {
      s_no: idx + 1,
      employee_code: w.code,
      division: w.division,
      name: w.name,
      category,
      gender,
      date: sampleDate,
      in_time: w.inTime,
      out_time: w.outTime,
      attendance_method: w.method,
      total_duration: calculateTotalDuration(w.inTime, w.outTime),
      log_id: `OFFLINE-${w.code}`,
      shift: 'Shift A',
      raw_designation: category,
      status_code: w.status,
      status_label: getStatusLabel(w.status),
      daily_wage_inr: dailyWage,
      lop_days: lopDays,
      daily_lop_deduction_inr: Math.round(lopDays * dailyWage),
      verified_by: 'Offline Cache',
      remarks: 'Offline fallback record (live server unreachable)',
    };
  });

  return {
    users: buildDefaultUsers(),
    records,
    monthlyApprovals: buildApprovalsFromRecords(records),
    latestDate: sampleDate,
    availableDates: [sampleDate],
    availableDivisions: [1, 2, 3, 4, 5, 6, 7],
    syncedAt: 'Offline',
    sourceFile: 'Local Cache / Offline Fallback',
    dataSourceMode: 'excel',
    dataSourceMessage: statusMessage,
  };
}

interface EttlEmployeeRow {
  EmployeeId: number;
  EmployeeName?: string | null;
  EmployeeCode?: string | null;
  EmployeeCodeInDevice?: string | null;
  Gender?: string | null;
  DepartmentId?: number | null;
  Designation?: string | null;
  Division?: string | number | null;
  ContactNo?: string | null;
  Status?: string | null;
}

interface ClcEmployeeMasterRow {
  EmpId: string;
  EmpIdNumeric: number;
  SNo?: number | null;
  EmployeeName?: string | null;
  FatherOrHusbandName?: string | null;
  Gender?: string | null;
  Designation?: string | null;
  RawDesignation?: string | null;
  Phone?: string | null;
}

interface EttlDeviceRow {
  DeviceId: number;
  DeviceFName?: string | null;
  DeviceSName?: string | null;
  SerialNumber?: string | null;
  DeviceLocation?: string | null;
}

interface EttlDepartmentRow {
  DepartmentId: number;
  DepartmentFName?: string | null;
  DepartmentSName?: string | null;
}

interface EttlDeviceLogRow {
  DeviceLogId: number;
  DeviceId: number;
  UserId?: string | number | null;
  LogDate: string;
  C1?: string | null;
  C5?: string | number | null;
}

function isConfiguredApiKey(key: string): boolean {
  return Boolean(key && key !== 'your_api_key_here');
}

function parseIsoWallClock(isoDateTime: string): {
  date: string;
  time12: string;
  minutesOfDay: number;
  secondsOfDay: number;
  timestampMs: number;
} {
  const raw = String(isoDateTime ?? '');
  const match = raw.match(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/
  );
  if (!match) {
    const parsedFallback = Date.parse(raw);
    return {
      date: DEFAULT_CLC_DATE,
      time12: '--:--',
      minutesOfDay: 0,
      secondsOfDay: 0,
      timestampMs: Number.isNaN(parsedFallback) ? 0 : parsedFallback,
    };
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = `${match[1]}-${match[2]}-${match[3]}`;
  const h24 = Number(match[4]);
  const mins = Number(match[5]);
  const secs = match[6] ? Number(match[6]) : 0;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const time12 = `${String(h12).padStart(2, '0')}:${String(mins).padStart(
    2,
    '0'
  )} ${period}`;
  const parsedMs = Date.parse(raw);
  const timestampMs = Number.isNaN(parsedMs)
    ? Date.UTC(year, month - 1, day, h24, mins, secs)
    : parsedMs;

  return {
    date,
    time12,
    minutesOfDay: h24 * 60 + mins,
    secondsOfDay: h24 * 3600 + mins * 60 + secs,
    timestampMs,
  };
}

/**
 * Resolves a worker's daily biometric punches using First-In / Last-Out logic:
 * - First punch of the day (earliest timestamp) -> Punch In
 * - Last punch of the day (latest timestamp) -> Punch Out (when > 60s after First In)
 */
function resolveFirstInLastOut(dayPunches: EttlDeviceLogRow[]): {
  firstPunch: EttlDeviceLogRow;
  lastPunch: EttlDeviceLogRow;
  inTime: string;
  outTime: string;
  hasSeparateOut: boolean;
  totalPunches: number;
} {
  const sorted = [...dayPunches].sort((a, b) => {
    const diff =
      parseIsoWallClock(a.LogDate).timestampMs -
      parseIsoWallClock(b.LogDate).timestampMs;
    return diff !== 0 ? diff : a.DeviceLogId - b.DeviceLogId;
  });

  const firstPunch = sorted[0];
  const firstWall = parseIsoWallClock(firstPunch.LogDate);
  const latestPunch = sorted[sorted.length - 1];
  const latestWall = parseIsoWallClock(latestPunch.LogDate);

  const hasSeparateOut =
    sorted.length > 1 &&
    latestWall.timestampMs - firstWall.timestampMs > DUPLICATE_PUNCH_COOLDOWN_MS;

  return {
    firstPunch,
    lastPunch: hasSeparateOut ? latestPunch : firstPunch,
    inTime: firstWall.time12,
    outTime: hasSeparateOut ? latestWall.time12 : '--:--',
    hasSeparateOut,
    totalPunches: sorted.length,
  };
}

function mapVerifyCodeToMethod(c5: unknown): AttendanceMethod {
  const code = Number(String(c5 ?? '').trim());
  if (code >= 15 && code <= 20) {
    return 'Face';
  }
  return 'Finger';
}

function getEmployeeLookupKeys(raw: unknown): string[] {
  if (raw === null || raw === undefined) return [];
  const trimmed = String(raw).trim();
  if (!trimmed) return [];
  const keys = new Set<string>([trimmed]);
  const stripped = trimmed.replace(/^0+/, '');
  const canonical = stripped || '0';
  keys.add(canonical);
  if (/^\d+$/.test(canonical)) {
    keys.add(canonical.padStart(6, '0'));
  }
  return Array.from(keys);
}

function findEmployeeByCode<T>(
  byCode: Map<string, T>,
  rawCode: unknown
): T | undefined {
  for (const key of getEmployeeLookupKeys(rawCode)) {
    const found = byCode.get(key);
    if (found) return found;
  }
  return undefined;
}

function resolveEmployeeDisplayName(
  dbName: unknown,
  masterName: unknown,
  fallbackLabel: string
): string {
  const cleanDb = normalizeName(dbName);
  const cleanMaster = normalizeName(masterName);
  const isPlaceholder =
    !cleanDb || /^\d+$/.test(cleanDb) || /^test employee/i.test(cleanDb);
  if (!isPlaceholder) {
    return cleanDb;
  }
  return cleanMaster || cleanDb || fallbackLabel;
}

const DEVICE_ID_TO_DIVISION: Record<number, DivisionNumber> = {
  20: 1,
  24: 2,
  22: 3,
  23: 4,
  26: 5,
  25: 6,
  21: 7,
};

const DEVICE_SERIAL_TO_DIVISION: Record<string, DivisionNumber> = {
  RAG8263801467: 1,
  RAG8263801722: 2,
  RAG8263801713: 3,
  RAG8263801736: 4,
  RAG8263200131: 5,
  RAG8263801724: 6,
  RAG8263801720: 7,
};

const DEVICE_NAME_RULES: { pattern: RegExp; division: DivisionNumber }[] = [
  { pattern: /municipality/i, division: 7 },
  { pattern: /division\s*1\b/i, division: 1 },
  { pattern: /division\s*2\b/i, division: 2 },
  { pattern: /division\s*3\b/i, division: 3 },
  { pattern: /division\s*4\b/i, division: 4 },
  { pattern: /division\s*5\b/i, division: 5 },
  { pattern: /division\s*6\b/i, division: 6 },
];

function resolveDivision(
  emp: EttlEmployeeRow | undefined,
  device: EttlDeviceRow | undefined,
  dept: EttlDepartmentRow | undefined
): DivisionNumber {
  const deviceText = `${device?.DeviceFName ?? ''} ${device?.DeviceSName ?? ''} ${device?.DeviceLocation ?? ''
    }`;
  const matchedRule = DEVICE_NAME_RULES.find((rule) =>
    rule.pattern.test(deviceText)
  );
  if (matchedRule) {
    return matchedRule.division;
  }

  const serial = String(device?.SerialNumber ?? '')
    .trim()
    .toUpperCase();
  if (serial && DEVICE_SERIAL_TO_DIVISION[serial]) {
    return DEVICE_SERIAL_TO_DIVISION[serial];
  }

  if (device && DEVICE_ID_TO_DIVISION[device.DeviceId]) {
    return DEVICE_ID_TO_DIVISION[device.DeviceId];
  }
  if (/[1-7]/.test(deviceText)) {
    return normalizeDivision(deviceText, 1);
  }
  if (
    emp?.Division !== null &&
    emp?.Division !== undefined &&
    String(emp.Division).trim() !== ''
  ) {
    return normalizeDivision(emp.Division, 1);
  }
  const deptText = `${dept?.DepartmentFName ?? ''} ${dept?.DepartmentSName ?? ''}`;
  if (/[1-7]/.test(deptText)) {
    return normalizeDivision(deptText, 1);
  }
  return 1;
}

export interface TableQueryParams {
  limit?: number;
  offset?: number;
  [key: string]: string | number | boolean | undefined;
}

export interface TableListResponse {
  tables: string[];
}

export interface TableRowsResponse<T = Record<string, unknown>> {
  table: string;
  count: number;
  limit: number;
  offset: number;
  rows: T[];
}

function buildEmployeeSqlTargets(employeeCode: string): {
  allKeys: string[];
  strippedCode: string;
  paddedCode: string;
  whereConditions: string[];
} {
  const esc = (val: string) => val.replace(/'/g, "''");
  const lookupKeys = getEmployeeLookupKeys(employeeCode);
  const paddedCode = normalizeEmployeeCode(employeeCode, 0);
  const strippedCode = String(employeeCode ?? '')
    .trim()
    .replace(/^0+/, '');
  const allKeys = Array.from(
    new Set([
      ...lookupKeys,
      paddedCode,
      ...(strippedCode ? [strippedCode] : []),
    ])
  );

  const whereConditions: string[] = [];
  for (const key of allKeys) {
    const safeKey = esc(key);
    whereConditions.push(`EmployeeCode = '${safeKey}'`);
    whereConditions.push(`EmployeeCodeInDevice = '${safeKey}'`);
  }
  if (/^\d+$/.test(strippedCode || paddedCode)) {
    const numericId = Number(strippedCode || paddedCode);
    if (Number.isSafeInteger(numericId)) {
      whereConditions.push(`EmployeeId = ${numericId}`);
    }
  }

  return { allKeys, strippedCode, paddedCode, whereConditions };
}

class BiometricApiService {
  private getHeaders(): HeadersInit {
    return {
      'x-api-key': API_KEY,
      Authorization: `Bearer ${API_KEY}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
  }

  /** Builds the relative API path for a biometric database table with optional query filters. */
  buildTableEndpointPath(tableName: string, query?: TableQueryParams): string {
    const cleanTable = tableName.trim();
    if (!cleanTable) {
      throw new Error('Table name is required');
    }
    const params = new URLSearchParams();
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined && value !== null && String(value) !== '') {
          params.set(key, String(value));
        }
      }
    }
    const qs = params.toString();
    return `/tables/${encodeURIComponent(cleanTable)}${qs ? `?${qs}` : ''}`;
  }

  /** Returns the full direct endpoint URL for a table on the configured API host. */
  getTableEndpointUrl(tableName: string, query?: TableQueryParams): string {
    return `${BASE_URL}${this.buildTableEndpointPath(tableName, query)}`;
  }

  private async requestJson<T>(path: string, init?: RequestInit): Promise<T> {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(
      () => controller.abort(),
      REQUEST_TIMEOUT_MS
    );

    try {
      const response = await fetch(`${API_FETCH_BASE}${path}`, {
        ...init,
        cache: 'no-store',
        headers: {
          ...this.getHeaders(),
          ...(init?.headers ?? {}),
        },
        signal: controller.signal,
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        throw new Error(
          `Database API ${path} returned HTTP ${response.status}${errBody ? `: ${errBody}` : ''
          }`
        );
      }

      return (await response.json()) as T;
    } finally {
      window.clearTimeout(timeoutId);
    }
  }

  async listTables(): Promise<string[]> {
    const data = await this.requestJson<TableListResponse>('/tables');
    return Array.isArray(data.tables) ? data.tables : [];
  }

  async fetchTable<T = Record<string, unknown>>(
    tableName: string,
    query?: TableQueryParams
  ): Promise<TableRowsResponse<T>> {
    return this.requestJson<TableRowsResponse<T>>(
      this.buildTableEndpointPath(tableName, query)
    );
  }

  async patchTable(
    tableName: string,
    set: Record<string, unknown>,
    where: Record<string, unknown>
  ): Promise<unknown> {
    return this.requestJson(this.buildTableEndpointPath(tableName), {
      method: 'PATCH',
      body: JSON.stringify({ set, where }),
    });
  }

  async runQuery<T = Record<string, unknown>>(sql: string): Promise<T[]> {
    const data = await this.requestJson<{ rows?: T[] }>('/query', {
      method: 'POST',
      body: JSON.stringify({ sql }),
    });
    return Array.isArray(data.rows) ? data.rows : [];
  }

  async updateEmployeeProfile(
    employeeCode: string,
    updates: {
      name?: string;
      category?: WorkerCategory;
      gender?: WorkerGender;
    }
  ): Promise<{ persistedToDb: boolean; errorMessage?: string }> {
    const setParts: string[] = [];
    const esc = (val: string) => val.replace(/'/g, "''");

    if (updates.name !== undefined && updates.name.trim()) {
      setParts.push(`EmployeeName = '${esc(updates.name.trim())}'`);
    }

    if (updates.category !== undefined) {
      if (!WORK_CATEGORIES.includes(updates.category)) {
        throw new Error(`Unsupported EMP Category: ${updates.category}`);
      }
      setParts.push(`Designation = '${esc(updates.category)}'`);
    }

    if (updates.gender !== undefined) {
      if (!WORKER_GENDERS.includes(updates.gender)) {
        throw new Error(`Unsupported gender: ${updates.gender}`);
      }
      setParts.push(`Gender = '${esc(updates.gender)}'`);
    }

    if (setParts.length === 0) {
      return { persistedToDb: true };
    }

    const { allKeys, strippedCode, paddedCode, whereConditions } =
      buildEmployeeSqlTargets(employeeCode);

    if (!isConfiguredApiKey(API_KEY)) {
      saveEmployeeOverride(allKeys, updates);
      return {
        persistedToDb: false,
        errorMessage: 'API key missing; saved to local browser storage.',
      };
    }

    const sql = `UPDATE Employees SET ${setParts.join(
      ', '
    )} WHERE ${whereConditions.join(' OR ')}`;

    try {
      await this.runQuery(sql);

      // Keep CLC_Employee_Master in sync when present
      const masterSetParts: string[] = [];
      if (updates.name !== undefined && updates.name.trim()) {
        masterSetParts.push(`EmployeeName = N'${esc(updates.name.trim())}'`);
      }
      if (updates.category !== undefined) {
        masterSetParts.push(`Designation = N'${esc(updates.category)}'`);
      }
      if (updates.gender !== undefined) {
        masterSetParts.push(`Gender = N'${esc(updates.gender)}'`);
      }
      if (masterSetParts.length > 0) {
        const masterWhere: string[] = allKeys.map(
          (key) => `EmpId = N'${esc(key)}'`
        );
        if (/^\d+$/.test(strippedCode || paddedCode)) {
          const numericId = Number(strippedCode || paddedCode);
          if (Number.isSafeInteger(numericId)) {
            masterWhere.push(`EmpIdNumeric = ${numericId}`);
          }
        }
        await this.runQuery(
          `IF OBJECT_ID(N'dbo.${EMPLOYEE_MASTER_TABLE}', N'U') IS NOT NULL UPDATE dbo.${EMPLOYEE_MASTER_TABLE} SET ${masterSetParts.join(
            ', '
          )} WHERE ${masterWhere.join(' OR ')}`
        ).catch(() => undefined);
      }

      clearEmployeeOverride(allKeys, updates);
      return { persistedToDb: true };
    } catch (err) {
      saveEmployeeOverride(allKeys, updates);
      return {
        persistedToDb: false,
        errorMessage:
          err instanceof Error ? err.message : 'Database update failed',
      };
    }
  }

  async updateWorkerCategory(
    employeeCode: string,
    newCategory: WorkerCategory
  ): Promise<{ persistedToDb: boolean; errorMessage?: string }> {
    return this.updateEmployeeProfile(employeeCode, { category: newCategory });
  }

  async setEmployeeBlockedStatus(
    employeeCode: string,
    blocked: boolean
  ): Promise<{ persistedToDb: boolean; errorMessage?: string }> {
    const { allKeys, whereConditions } = buildEmployeeSqlTargets(employeeCode);
    const nextStatus = blocked ? 'Blocked' : 'Working';

    if (!isConfiguredApiKey(API_KEY)) {
      saveBlockedEmployeeOverride(allKeys, blocked);
      return {
        persistedToDb: false,
        errorMessage: 'API key missing; saved to local browser storage.',
      };
    }

    const sql = `UPDATE Employees SET Status = '${nextStatus}' WHERE ${whereConditions.join(
      ' OR '
    )}`;

    try {
      await this.runQuery(sql);
      clearBlockedEmployeeOverride(allKeys);
      return { persistedToDb: true };
    } catch (err) {
      saveBlockedEmployeeOverride(allKeys, blocked);
      return {
        persistedToDb: false,
        errorMessage:
          err instanceof Error ? err.message : 'Database update failed',
      };
    }
  }

  private async ensureOdRequestsTable(): Promise<void> {
    await this.runQuery(`
IF OBJECT_ID(N'dbo.${OD_REQUESTS_TABLE}', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.${OD_REQUESTS_TABLE} (
    OdId NVARCHAR(64) NOT NULL PRIMARY KEY,
    EmployeeCode NVARCHAR(20) NOT NULL,
    EmployeeName NVARCHAR(200) NOT NULL,
    Division INT NOT NULL,
    Category NVARCHAR(50) NOT NULL,
    Gender NVARCHAR(20) NOT NULL,
    OdDate NVARCHAR(20) NOT NULL,
    Reason NVARCHAR(500) NOT NULL,
    Status NVARCHAR(30) NOT NULL,
    AppliedBy NVARCHAR(200) NOT NULL,
    AppliedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    SoActionBy NVARCHAR(200) NULL,
    SoActionAt DATETIME2 NULL,
    MhoActionBy NVARCHAR(200) NULL,
    MhoActionAt DATETIME2 NULL,
    RejectionReason NVARCHAR(500) NULL
  );
END;
`);
  }

  async fetchOdRequests(): Promise<OdRequestRecord[]> {
    const localRows = readLocalOdRequests();
    if (!isConfiguredApiKey(API_KEY)) {
      return localRows;
    }
    try {
      const res = await this.fetchTable<Record<string, unknown>>(
        OD_REQUESTS_TABLE,
        { limit: 1000 }
      );
      const dbRows: OdRequestRecord[] = (res.rows ?? []).map((r) => ({
        od_id: String(r.OdId ?? ''),
        employee_code: normalizeEmployeeCode(r.EmployeeCode, 0),
        employee_name: normalizeName(r.EmployeeName),
        division: normalizeDivision(r.Division, 1),
        category:
          String(r.Category ?? '').trim() === 'Driver'
            ? 'Driver'
            : 'Sanitary Worker',
        gender: normalizeGender(r.Gender),
        od_date: String(r.OdDate ?? '').slice(0, 10),
        reason: String(r.Reason ?? '').trim(),
        status: (String(r.Status ?? 'Pending SO') as OdRequestStatus),
        applied_by: String(r.AppliedBy ?? '').trim(),
        applied_at: String(r.AppliedAt ?? ''),
        so_action_by: r.SoActionBy ? String(r.SoActionBy) : undefined,
        so_action_at: r.SoActionAt ? String(r.SoActionAt) : undefined,
        mho_action_by: r.MhoActionBy ? String(r.MhoActionBy) : undefined,
        mho_action_at: r.MhoActionAt ? String(r.MhoActionAt) : undefined,
        rejection_reason: r.RejectionReason
          ? String(r.RejectionReason)
          : undefined,
      }));
      dbRows.sort((a, b) => b.applied_at.localeCompare(a.applied_at));
      saveLocalOdRequests(dbRows);
      return dbRows;
    } catch {
      return localRows;
    }
  }

  async submitOdRequests(
    items: {
      employee_code: string;
      employee_name: string;
      division: DivisionNumber;
      category: OdWorkerCategory;
      gender: WorkerGender;
      od_date: string;
      reason: string;
      applied_by: string;
    }[]
  ): Promise<{ records: OdRequestRecord[]; persistedToDb: boolean }> {
    const nowIso = new Date().toISOString();
    const created: OdRequestRecord[] = items.map((item, idx) => ({
      od_id: `OD-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      employee_code: normalizeEmployeeCode(item.employee_code, 0),
      employee_name: item.employee_name,
      division: item.division,
      category: item.category,
      gender: item.gender,
      od_date: item.od_date,
      reason: item.reason.trim(),
      status: 'Pending SO',
      applied_by: item.applied_by,
      applied_at: nowIso,
    }));

    const merged = [...created, ...readLocalOdRequests()];
    saveLocalOdRequests(merged);

    if (!isConfiguredApiKey(API_KEY) || created.length === 0) {
      return { records: created, persistedToDb: false };
    }

    const esc = (v: string) => v.replace(/'/g, "''");
    try {
      await this.ensureOdRequestsTable();
      const valuesSql = created
        .map(
          (r) =>
            `(N'${esc(r.od_id)}', N'${esc(r.employee_code)}', N'${esc(
              r.employee_name
            )}', ${r.division}, N'${esc(r.category)}', N'${esc(
              r.gender
            )}', N'${esc(r.od_date)}', N'${esc(r.reason)}', N'${esc(
              r.status
            )}', N'${esc(r.applied_by)}')`
        )
        .join(',\n');
      await this.runQuery(`
INSERT INTO dbo.${OD_REQUESTS_TABLE} (
  OdId, EmployeeCode, EmployeeName, Division, Category,
  Gender, OdDate, Reason, Status, AppliedBy
)
VALUES
${valuesSql};
`);
      return { records: created, persistedToDb: true };
    } catch {
      return { records: created, persistedToDb: false };
    }
  }

  async updateOdRequestStatus(
    odId: string,
    nextStatus: OdRequestStatus,
    actorName: string,
    stage: 'SO' | 'MHO',
    rejectionReason?: string
  ): Promise<{ persistedToDb: boolean }> {
    const nowIso = new Date().toISOString();
    const updatedLocal = readLocalOdRequests().map((row) => {
      if (row.od_id !== odId) return row;
      return {
        ...row,
        status: nextStatus,
        ...(stage === 'SO'
          ? { so_action_by: actorName, so_action_at: nowIso }
          : { mho_action_by: actorName, mho_action_at: nowIso }),
        ...(rejectionReason ? { rejection_reason: rejectionReason } : {}),
      };
    });
    saveLocalOdRequests(updatedLocal);

    if (!isConfiguredApiKey(API_KEY)) {
      return { persistedToDb: false };
    }

    const esc = (v: string) => v.replace(/'/g, "''");
    const stageCols =
      stage === 'SO'
        ? `SoActionBy = N'${esc(actorName)}', SoActionAt = SYSUTCDATETIME()`
        : `MhoActionBy = N'${esc(actorName)}', MhoActionAt = SYSUTCDATETIME()`;
    const rejCol = rejectionReason
      ? `, RejectionReason = N'${esc(rejectionReason)}'`
      : '';

    try {
      await this.runQuery(
        `UPDATE dbo.${OD_REQUESTS_TABLE} SET Status = N'${esc(
          nextStatus
        )}', ${stageCols}${rejCol} WHERE OdId = N'${esc(odId)}'`
      );
      return { persistedToDb: true };
    } catch {
      return { persistedToDb: false };
    }
  }

  private async fetchDeviceLogRows(
    activeLogTable: string
  ): Promise<EttlDeviceLogRow[]> {
    const safeTable = /^[A-Za-z0-9_]+$/.test(activeLogTable)
      ? activeLogTable
      : getCurrentMonthLogsTable();

    try {
      return await this.runQuery<EttlDeviceLogRow>(
        `SELECT DeviceLogId, DeviceId, UserId, LogDate, C1, C5 FROM ${safeTable} ORDER BY LogDate ASC, DeviceLogId ASC`
      );
    } catch {
      const allRows: EttlDeviceLogRow[] = [];
      const pageSize = 2500;
      for (let offset = 0; offset < 25000; offset += pageSize) {
        const res = await this.fetchTable<EttlDeviceLogRow>(safeTable, {
          limit: pageSize,
          offset,
        });
        const pageRows = res.rows ?? [];
        allRows.push(...pageRows);
        if (pageRows.length < pageSize) {
          break;
        }
      }
      return allRows;
    }
  }

  private async fetchEmployeeRows(): Promise<EttlEmployeeRow[]> {
    // Select lightweight columns via /query first to avoid downloading multi-MB binary photo blobs
    const sql =
      'SELECT TOP 2000 EmployeeId, EmployeeName, EmployeeCode, EmployeeCodeInDevice, Gender, DepartmentId, Designation, Division, ContactNo, Status FROM Employees';
    try {
      return await this.runQuery<EttlEmployeeRow>(sql);
    } catch {
      const fallbackRes = await this.fetchTable<EttlEmployeeRow>('Employees', {
        limit: 2000,
      });
      return fallbackRes.rows ?? [];
    }
  }

  private async fetchMasterEmployeeRows(): Promise<ClcEmployeeMasterRow[]> {
    try {
      const res = await this.fetchTable<ClcEmployeeMasterRow>(
        EMPLOYEE_MASTER_TABLE,
        { limit: 1000 }
      );
      return res.rows ?? [];
    } catch {
      return [];
    }
  }

  getInitialDataset(): AttendanceDataset {
    const cached = loadCachedDataset();
    if (cached) {
      return {
        ...cached,
        dataSourceMessage: 'Showing cached data while syncing live database...',
      };
    }
    return buildOfflineDefaultDataset(
      'Showing offline default data while syncing live database...'
    );
  }

  async fetchLiveAttendance(): Promise<AttendanceDataset> {
    if (!isConfiguredApiKey(API_KEY)) {
      throw new Error(
        'VITE_BIOMETRIC_API_KEY is missing or set to a placeholder (.env.local locally or Vercel Environment Variables in production)'
      );
    }

    const activeLogTable = resolveLogsTableName(
      import.meta.env.VITE_BIOMETRIC_LOGS_TABLE
    );

    // Fetch latest punch logs (?limit=2500 -> ?limit=1000 fallback) + master tables
    const [rawDeviceLogs, employees, masterEmployees, devicesRes, departmentsRes] =
      await Promise.all([
        this.fetchDeviceLogRows(activeLogTable),
        this.fetchEmployeeRows(),
        this.fetchMasterEmployeeRows(),
        this.fetchTable<EttlDeviceRow>('Devices', { limit: 200 }),
        this.fetchTable<EttlDepartmentRow>('Departments', { limit: 100 }),
      ]);

    const devices = devicesRes.rows ?? [];
    const departments = departmentsRes.rows ?? [];
    const employeeOverrides = readEmployeeOverrides();
    const blockedOverrides = readBlockedEmployees();

    const deviceMap = new Map<number, EttlDeviceRow>();
    for (const d of devices) {
      deviceMap.set(d.DeviceId, d);
    }

    const deptMap = new Map<number, EttlDepartmentRow>();
    for (const dept of departments) {
      deptMap.set(dept.DepartmentId, dept);
    }

    const empByCode = new Map<string, EttlEmployeeRow>();
    for (const emp of employees) {
      for (const candidate of [
        emp.EmployeeCodeInDevice,
        emp.EmployeeCode,
        emp.EmployeeId,
      ]) {
        for (const key of getEmployeeLookupKeys(candidate)) {
          if (!empByCode.has(key)) {
            empByCode.set(key, emp);
          }
        }
      }
    }

    const masterByCode = new Map<string, ClcEmployeeMasterRow>();
    for (const master of masterEmployees) {
      for (const candidate of [master.EmpId, master.EmpIdNumeric]) {
        for (const key of getEmployeeLookupKeys(candidate)) {
          if (!masterByCode.has(key)) {
            masterByCode.set(key, master);
          }
        }
      }
    }

    // Group device punches by (UserId, Date)
    const punchesByUserDate = new Map<string, EttlDeviceLogRow[]>();
    const allDatesSet = new Set<string>();

    for (const log of rawDeviceLogs) {
      const userId = String(log.UserId ?? '').trim();
      if (!userId) continue;
      const { date } = parseIsoWallClock(log.LogDate);
      allDatesSet.add(date);
      const key = `${userId}__${date}`;
      const bucket = punchesByUserDate.get(key) ?? [];
      bucket.push(log);
      punchesByUserDate.set(key, bucket);
    }

    const sortedDates = Array.from(allDatesSet).sort((a, b) =>
      b.localeCompare(a)
    );
    const latestDate = sortedDates[0] ?? DEFAULT_CLC_DATE;

    const records: AttendanceRecord[] = [];
    let serial = 1;
    const matchedCodesOnLatestDate = new Set<string>();

    // 1. Live punch records from configured logs table using First-In / Last-Out logic
    for (const [key, dayPunches] of punchesByUserDate.entries()) {
      const [userId, date] = key.split('__');

      const {
        firstPunch,
        lastPunch,
        inTime,
        outTime,
        hasSeparateOut,
        totalPunches,
      } = resolveFirstInLastOut(dayPunches);

      const emp = findEmployeeByCode(empByCode, userId);
      const master =
        findEmployeeByCode(masterByCode, userId) ??
        findEmployeeByCode(masterByCode, emp?.EmployeeCodeInDevice) ??
        findEmployeeByCode(masterByCode, emp?.EmployeeCode);
      const device = deviceMap.get(firstPunch.DeviceId);
      const dept = emp?.DepartmentId ? deptMap.get(emp.DepartmentId) : undefined;

      const paddedCode = normalizeEmployeeCode(
        master?.EmpId ?? emp?.EmployeeCode ?? emp?.EmployeeCodeInDevice ?? userId,
        100000 + serial
      );

      if (date === latestDate) {
        for (const matchedKey of [
          ...getEmployeeLookupKeys(userId),
          ...getEmployeeLookupKeys(paddedCode),
          ...getEmployeeLookupKeys(emp?.EmployeeCode),
          ...getEmployeeLookupKeys(emp?.EmployeeCodeInDevice),
          ...getEmployeeLookupKeys(emp?.EmployeeId),
          ...getEmployeeLookupKeys(master?.EmpId),
          ...getEmployeeLookupKeys(master?.EmpIdNumeric),
        ]) {
          matchedCodesOnLatestDate.add(matchedKey);
        }
      }

      const division = resolveDivision(emp, device, dept);
      const name = resolveEmployeeDisplayName(
        emp?.EmployeeName,
        master?.EmployeeName,
        `Employee #${userId}`
      );
      const dbDesignation =
        String(emp?.Designation ?? '').trim() || master?.Designation || master?.RawDesignation;
      const dbGender = master?.Gender || emp?.Gender;
      const profileKeys = [
        ...getEmployeeLookupKeys(paddedCode),
        ...getEmployeeLookupKeys(userId),
        ...getEmployeeLookupKeys(emp?.EmployeeCode),
        ...getEmployeeLookupKeys(emp?.EmployeeCodeInDevice),
        ...getEmployeeLookupKeys(master?.EmpId),
      ];
      const { rawDesignation, category, gender } = resolveWorkerProfile(
        profileKeys,
        dbDesignation,
        dbGender,
        employeeOverrides
      );
      const isBlocked = resolveEmployeeBlocked(
        profileKeys,
        emp?.Status,
        blockedOverrides
      );
      const method = mapVerifyCodeToMethod(lastPunch.C5 ?? firstPunch.C5);
      const totalDuration = calculateTotalDuration(inTime, outTime);
      const statusCode: AttendanceStatusCode = 'P';
      const dailyWage = getDailyWageByCategory(category);
      const lopDays = calculateLopDays(statusCode);
      const contactNo =
        (emp?.ContactNo ? String(emp.ContactNo).trim() : '') ||
        (master?.Phone ? String(master.Phone).trim() : '');

      records.push({
        s_no: serial,
        employee_code: paddedCode,
        division,
        name,
        category,
        gender,
        date,
        in_time: inTime,
        out_time: outTime,
        attendance_method: method,
        total_duration: totalDuration,
        log_id: `DB-${firstPunch.DeviceLogId}-${userId}`,
        lastPunchTimestamp: lastPunch.LogDate,
        shift: 'Shift A',
        raw_designation: rawDesignation,
        father_or_husband_name: master?.FatherOrHusbandName
          ? normalizeName(master.FatherOrHusbandName)
          : undefined,
        cell_number: contactNo || undefined,
        status_code: statusCode,
        status_label: getStatusLabel(statusCode),
        daily_wage_inr: dailyWage,
        lop_days: lopDays,
        daily_lop_deduction_inr: Math.round(lopDays * dailyWage),
        verified_by: device?.DeviceFName?.trim() || 'Biometric Device',
        remarks: hasSeparateOut
          ? `First In ${inTime} • Last Out ${outTime} (${totalPunches} total punch(es)) via ${
              device?.DeviceFName?.trim() || `Device #${firstPunch.DeviceId}`
            }`
          : totalPunches > 1
            ? `First In ${inTime} (${totalPunches} scan(s) within 60s; awaiting Out punch) via ${
                device?.DeviceFName?.trim() || `Device #${firstPunch.DeviceId}`
              }`
            : `First In ${inTime} (1 punch; awaiting Out punch) via ${
                device?.DeviceFName?.trim() || `Device #${firstPunch.DeviceId}`
              }`,
        is_blocked: isBlocked,
      });

      serial++;
    }

    // 2. Include Employees from API without punches on latestDate as Absent (Loss of Pay)
    for (const emp of employees) {
      const rawUserCode = String(
        emp.EmployeeCodeInDevice ?? emp.EmployeeCode ?? emp.EmployeeId
      ).trim();
      const master =
        findEmployeeByCode(masterByCode, emp.EmployeeCodeInDevice) ??
        findEmployeeByCode(masterByCode, emp.EmployeeCode) ??
        findEmployeeByCode(masterByCode, rawUserCode);
      const paddedCode = normalizeEmployeeCode(
        master?.EmpId ?? emp.EmployeeCode ?? emp.EmployeeCodeInDevice ?? rawUserCode,
        100000 + serial
      );
      const lookupKeys = [
        ...getEmployeeLookupKeys(rawUserCode),
        ...getEmployeeLookupKeys(paddedCode),
        ...getEmployeeLookupKeys(emp.EmployeeCode),
        ...getEmployeeLookupKeys(emp.EmployeeCodeInDevice),
        ...getEmployeeLookupKeys(emp.EmployeeId),
        ...getEmployeeLookupKeys(master?.EmpId),
        ...getEmployeeLookupKeys(master?.EmpIdNumeric),
      ];
      if (lookupKeys.some((key) => matchedCodesOnLatestDate.has(key))) {
        continue;
      }
      for (const k of lookupKeys) {
        matchedCodesOnLatestDate.add(k);
      }

      const dept = emp.DepartmentId ? deptMap.get(emp.DepartmentId) : undefined;
      const division = resolveDivision(emp, undefined, dept);
      const dbDesignation =
        String(emp.Designation ?? '').trim() || master?.Designation || master?.RawDesignation;
      const dbGender = master?.Gender || emp.Gender;
      const profileKeys = [
        ...getEmployeeLookupKeys(paddedCode),
        ...getEmployeeLookupKeys(rawUserCode),
        ...getEmployeeLookupKeys(emp.EmployeeCode),
        ...getEmployeeLookupKeys(emp.EmployeeCodeInDevice),
        ...getEmployeeLookupKeys(master?.EmpId),
      ];
      const { rawDesignation, category, gender } = resolveWorkerProfile(
        profileKeys,
        dbDesignation,
        dbGender,
        employeeOverrides
      );
      const isBlocked = resolveEmployeeBlocked(
        profileKeys,
        emp.Status,
        blockedOverrides
      );
      const dailyWage = getDailyWageByCategory(category);
      const contactNo =
        (emp.ContactNo ? String(emp.ContactNo).trim() : '') ||
        (master?.Phone ? String(master.Phone).trim() : '');

      records.push({
        s_no: serial,
        employee_code: paddedCode,
        division,
        name: resolveEmployeeDisplayName(
          emp.EmployeeName,
          master?.EmployeeName,
          `Employee #${rawUserCode}`
        ),
        category,
        gender,
        date: latestDate,
        in_time: '--:--',
        out_time: '--:--',
        attendance_method: '--',
        total_duration: '--',
        log_id: `DB-ABS-${emp.EmployeeId}`,
        shift: 'Shift A',
        raw_designation: rawDesignation,
        father_or_husband_name: master?.FatherOrHusbandName
          ? normalizeName(master.FatherOrHusbandName)
          : undefined,
        cell_number: contactNo || undefined,
        status_code: 'LOP',
        status_label: getStatusLabel('LOP'),
        daily_wage_inr: dailyWage,
        lop_days: 1.0,
        daily_lop_deduction_inr: dailyWage,
        verified_by: 'Pending',
        remarks: `No punch found in ${activeLogTable} on ${latestDate}`,
        is_blocked: isBlocked,
      });

      serial++;
    }

    // 3. Include any CLC_Employee_Master rows not present in Employees or latestDate punches
    for (const master of masterEmployees) {
      const paddedCode = normalizeEmployeeCode(master.EmpId, 100000 + serial);
      const lookupKeys = [
        ...getEmployeeLookupKeys(master.EmpId),
        ...getEmployeeLookupKeys(master.EmpIdNumeric),
        ...getEmployeeLookupKeys(paddedCode),
      ];
      if (lookupKeys.some((key) => matchedCodesOnLatestDate.has(key))) {
        continue;
      }

      const { rawDesignation, category, gender } = resolveWorkerProfile(
        lookupKeys,
        master.Designation ?? master.RawDesignation,
        master.Gender,
        employeeOverrides
      );
      const isBlocked = resolveEmployeeBlocked(
        lookupKeys,
        undefined,
        blockedOverrides
      );
      const dailyWage = getDailyWageByCategory(category);

      records.push({
        s_no: serial,
        employee_code: paddedCode,
        division: 1,
        name: normalizeName(master.EmployeeName) || `Employee #${master.EmpId}`,
        category,
        gender,
        date: latestDate,
        in_time: '--:--',
        out_time: '--:--',
        attendance_method: '--',
        total_duration: '--',
        log_id: `DB-MST-${master.EmpIdNumeric}`,
        shift: 'Shift A',
        raw_designation: rawDesignation,
        father_or_husband_name: master.FatherOrHusbandName
          ? normalizeName(master.FatherOrHusbandName)
          : undefined,
        cell_number: master.Phone ? String(master.Phone).trim() : undefined,
        status_code: 'LOP',
        status_label: getStatusLabel('LOP'),
        daily_wage_inr: dailyWage,
        lop_days: 1.0,
        daily_lop_deduction_inr: dailyWage,
        verified_by: 'Pending',
        remarks: `No punch found in ${activeLogTable} on ${latestDate} (from ${EMPLOYEE_MASTER_TABLE})`,
        is_blocked: isBlocked,
      });

      serial++;
    }

    const approvedOdRequests = await this.fetchOdRequests().catch(() =>
      readLocalOdRequests()
    );
    const recordsWithOd = applyApprovedOdRequests(records, approvedOdRequests);

    const sortedRecords = sortRecordsByLatestPunchDesc(recordsWithOd).map(
      (rec, idx) => ({
        ...rec,
        s_no: idx + 1,
      })
    );

    const users = buildDefaultUsers();
    const monthlyApprovals = buildApprovalsFromRecords(sortedRecords);
    const availableDates = Array.from(
      new Set(sortedRecords.map((r) => r.date))
    ).sort((a, b) => b.localeCompare(a));
    const availableDivisions = Array.from(
      new Set(sortedRecords.map((r) => r.division))
    ).sort((a, b) => a - b);

    const dataset: AttendanceDataset = {
      users,
      records: sortedRecords,
      monthlyApprovals,
      latestDate: availableDates[0] ?? DEFAULT_CLC_DATE,
      availableDates:
        availableDates.length > 0 ? availableDates : [DEFAULT_CLC_DATE],
      availableDivisions,
      syncedAt: new Date().toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
      sourceFile: `${BASE_URL}/tables/${activeLogTable}`,
      dataSourceMode: 'api',
      dataSourceMessage: `Connected to Database (${BASE_URL} • ${activeLogTable}) — ${sortedRecords.length} attendance rows loaded from ${rawDeviceLogs.length} device punches`,
    };

    saveCachedDataset(dataset);
    return dataset;
  }

  async fetchAttendanceWithFallback(): Promise<AttendanceDataset> {
    try {
      return await this.fetchLiveAttendance();
    } catch {
      const cached = loadCachedDataset();
      if (cached) {
        return {
          ...cached,
          dataSourceMode: 'excel',
          dataSourceMessage: 'Showing cached/offline data (Live API timed out)',
        };
      }

      return buildOfflineDefaultDataset(
        'Showing cached/offline data (Live API timed out)'
      );
    }
  }

  createEmptyErrorDataset(errorMessage: string): AttendanceDataset {
    return {
      users: buildDefaultUsers(),
      records: [],
      monthlyApprovals: [],
      latestDate: DEFAULT_CLC_DATE,
      availableDates: [DEFAULT_CLC_DATE],
      availableDivisions: [],
      syncedAt: new Date().toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
      sourceFile: BASE_URL,
      dataSourceMode: 'error',
      dataSourceMessage: errorMessage,
    };
  }
}

export const biometricApiService = new BiometricApiService();
