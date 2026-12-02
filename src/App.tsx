import React, { useCallback, useEffect, useState } from 'react';
import type {
  AttendanceDataset,
  AttendanceRecord,
  OdRequestRecord,
  OdRequestStatus,
  RegistrationPayload,
  UserRoleRecord,
  WorkerEnrollmentPayload,
  WorkerUpdatePayload,
} from './types/attendance';
import {
  buildApprovalsFromRecords,
  excelAttendanceService,
} from './services/excelAttendanceService';
import {
  isMhoOrSeniorOfficerRole,
  sortRecordsByLatestPunchDesc,
} from './utils/attendanceHelpers';
import {
  applyApprovedOdRequests,
  biometricApiService,
  readLocalOdRequests,
} from './services/biometricApiService';
import {
  clearPersistedSession,
  clearPersistedTabs,
  readPersistedUser,
  savePersistedUser,
} from './utils/sessionPersistence';
import type { OdSubmitItem } from './components/OdManagementPanel';
import { AuthScreen } from './components/AuthScreen';
import { AttendanceReportsPage } from './components/AttendanceReportsPage';
import { Level1SupervisorView } from './components/Level1SupervisorView';
import { Level2TimekeeperView } from './components/Level2TimekeeperView';
import { Level3GmView } from './components/Level3GmView';

export const App: React.FC = () => {
  const [dataset, setDataset] = useState<AttendanceDataset>(() =>
    biometricApiService.getInitialDataset()
  );
  const [odRequests, setOdRequests] = useState<OdRequestRecord[]>(() =>
    readLocalOdRequests()
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<UserRoleRecord | null>(() =>
    readPersistedUser()
  );
  const [activePage, setActivePage] = useState<'dashboard' | 'reports'>(() =>
    typeof window !== 'undefined' && window.location.pathname === '/reports'
      ? 'reports'
      : 'dashboard'
  );

  const navigateToPage = useCallback((page: 'dashboard' | 'reports') => {
    setActivePage(page);
    if (typeof window !== 'undefined') {
      const targetPath = page === 'reports' ? '/reports' : '/';
      if (window.location.pathname !== targetPath) {
        window.history.pushState({}, '', targetPath);
      }
    }
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      setActivePage(
        window.location.pathname === '/reports' ? 'reports' : 'dashboard'
      );
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const loadFromDatabaseApi = useCallback(async () => {
    try {
      setLoadError(null);
      const [loaded, loadedOds] = await Promise.all([
        biometricApiService.fetchAttendanceWithFallback(),
        biometricApiService.fetchOdRequests(),
      ]);
      if (loaded.dataSourceMode !== 'api' && loaded.dataSourceMessage) {
        setLoadError(loaded.dataSourceMessage);
      }
      setOdRequests(loadedOds);
      setDataset((prev) => {
        const mergedRecords = sortRecordsByLatestPunchDesc(
          applyApprovedOdRequests(loaded.records, loadedOds)
        ).map((rec, idx) => ({ ...rec, s_no: idx + 1 }));
        const availableDates = Array.from(
          new Set(mergedRecords.map((r) => r.date))
        ).sort((a, b) => b.localeCompare(a));
        return {
          ...loaded,
          records: mergedRecords,
          monthlyApprovals: buildApprovalsFromRecords(mergedRecords),
          availableDates:
            availableDates.length > 0 ? availableDates : loaded.availableDates,
          users: prev.users.length > 0 ? prev.users : loaded.users,
        };
      });
    } catch {
      const offlineMsg = 'Showing cached/offline data (Live API timed out)';
      setLoadError(offlineMsg);
      setDataset((prev) => ({
        ...prev,
        dataSourceMode: 'excel',
        dataSourceMessage: offlineMsg,
      }));
    }
  }, []);

  useEffect(() => {
    void loadFromDatabaseApi();
  }, [loadFromDatabaseApi]);

  const handleRegister = (payload: RegistrationPayload): UserRoleRecord => {
    const existing = dataset?.users ?? [];
    const created = excelAttendanceService.createRegisteredUser(existing, payload);
    setDataset((prev) =>
      prev
        ? {
            ...prev,
            users: [...prev.users, created],
          }
        : prev
    );
    return created;
  };

  const handleEnrollWorker = (
    payload: WorkerEnrollmentPayload
  ): AttendanceRecord => {
    const existing = dataset?.records ?? [];
    const created = excelAttendanceService.createAttendanceRecord(
      existing,
      payload,
      currentUser?.full_name ?? 'K. Meenakshi'
    );
    setDataset((prev) => {
      if (!prev) return prev;
      const updatedRecords = [...prev.records, created];
      const approvalStatusMap = new Map(
        prev.monthlyApprovals.map((a) => [
          a.employee_code,
          {
            gm_approval_status: a.gm_approval_status,
            approved_by: a.approved_by,
          },
        ])
      );
      const updatedApprovals = buildApprovalsFromRecords(
        updatedRecords,
        approvalStatusMap
      );
      const availableDates = Array.from(
        new Set(updatedRecords.map((r) => r.date))
      ).sort((a, b) => b.localeCompare(a));

      return {
        ...prev,
        records: updatedRecords,
        monthlyApprovals: updatedApprovals,
        availableDates,
      };
    });
    return created;
  };

  const handleUpdateEmployee = async (
    payload: WorkerUpdatePayload
  ): Promise<{ persistedToDb: boolean; errorMessage?: string }> => {
    setDataset((prev) => {
      if (!prev) return prev;
      const updatedRecords = excelAttendanceService.updateEmployeeProfile(
        prev.records,
        payload,
        currentUser?.full_name ?? 'K. Meenakshi'
      );
      const approvalStatusMap = new Map(
        prev.monthlyApprovals.map((a) => [
          a.employee_code,
          {
            gm_approval_status: a.gm_approval_status,
            approved_by: a.approved_by,
          },
        ])
      );
      const updatedApprovals = buildApprovalsFromRecords(
        updatedRecords,
        approvalStatusMap
      );
      return {
        ...prev,
        records: updatedRecords,
        monthlyApprovals: updatedApprovals,
        syncedAt: new Date().toLocaleTimeString('en-IN', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
      };
    });

    return await biometricApiService.updateEmployeeProfile(
      payload.employee_code,
      {
        name: payload.name,
        category: payload.category,
        gender: payload.gender,
      }
    );
  };

  const handleToggleEmployeeBlock = async (
    employeeCode: string,
    blocked: boolean
  ): Promise<{ persistedToDb: boolean; errorMessage?: string }> => {
    const normalizeKey = (raw: string) =>
      raw.replace(/\D/g, '').replace(/^0+/, '') || raw.trim().toLowerCase();
    const targetNorm = normalizeKey(employeeCode);

    setDataset((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        records: prev.records.map((rec) =>
          normalizeKey(rec.employee_code) === targetNorm
            ? { ...rec, is_blocked: blocked }
            : rec
        ),
        syncedAt: new Date().toLocaleTimeString('en-IN', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
      };
    });

    return await biometricApiService.setEmployeeBlockedStatus(
      employeeCode,
      blocked
    );
  };

  const handleSubmitOdRequests = async (items: OdSubmitItem[]): Promise<void> => {
    const appliedBy = currentUser
      ? `${currentUser.full_name} (${currentUser.role_title})`
      : 'Div SI';
    const { records: created } = await biometricApiService.submitOdRequests(
      items.map((item) => ({ ...item, applied_by: appliedBy }))
    );
    setOdRequests((prev) => [...created, ...prev]);
  };

  const handleUpdateOdStatus = async (
    odId: string,
    nextStatus: OdRequestStatus,
    stage: 'SO' | 'MHO',
    rejectionReason?: string
  ): Promise<void> => {
    const actorName = currentUser?.full_name ?? stage;
    await biometricApiService.updateOdRequestStatus(
      odId,
      nextStatus,
      actorName,
      stage,
      rejectionReason
    );
    const nowIso = new Date().toISOString();
    const updatedOds = odRequests.map((row) =>
      row.od_id === odId
        ? {
            ...row,
            status: nextStatus,
            ...(stage === 'SO'
              ? { so_action_by: actorName, so_action_at: nowIso }
              : { mho_action_by: actorName, mho_action_at: nowIso }),
            ...(rejectionReason ? { rejection_reason: rejectionReason } : {}),
          }
        : row
    );
    setOdRequests(updatedOds);

    if (nextStatus === 'Approved') {
      setDataset((prev) => {
        if (!prev) return prev;
        const nextRecords = sortRecordsByLatestPunchDesc(
          applyApprovedOdRequests(prev.records, updatedOds)
        ).map((rec, idx) => ({ ...rec, s_no: idx + 1 }));
        const availableDates = Array.from(
          new Set(nextRecords.map((r) => r.date))
        ).sort((a, b) => b.localeCompare(a));
        return {
          ...prev,
          records: nextRecords,
          monthlyApprovals: buildApprovalsFromRecords(nextRecords),
          availableDates:
            availableDates.length > 0 ? availableDates : prev.availableDates,
        };
      });
    }
  };

  const handleApproveMonthlyLop = (approvalIds: string[]) => {
    if (!currentUser) return;
    const idSet = new Set(approvalIds);
    setDataset((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        monthlyApprovals: prev.monthlyApprovals.map((row) =>
          idSet.has(row.approval_id)
            ? {
                ...row,
                gm_approval_status: 'Approved',
                approved_by: `${currentUser.full_name} (Commissioner)`,
              }
            : row
        ),
      };
    });
  };

  if (!currentUser) {
    return (
      <AuthScreen
        users={dataset.users}
        onSignIn={(user) => {
          clearPersistedTabs();
          savePersistedUser(user);
          navigateToPage('dashboard');
          setCurrentUser(user);
        }}
        isLoading={false}
        loadError={loadError}
      />
    );
  }

  const handleSignOut = () => {
    clearPersistedSession();
    navigateToPage('dashboard');
    setCurrentUser(null);
  };

  if (activePage === 'reports') {
    return (
      <AttendanceReportsPage
        user={currentUser}
        dataset={dataset}
        onBackToDashboard={() => navigateToPage('dashboard')}
        onSignOut={handleSignOut}
      />
    );
  }

  if (currentUser.access_level === 1) {
    return (
      <Level1SupervisorView
        user={currentUser}
        dataset={dataset}
        odRequests={odRequests}
        onToggleEmployeeBlock={handleToggleEmployeeBlock}
        onSubmitOdRequests={handleSubmitOdRequests}
        onUpdateOdStatus={handleUpdateOdStatus}
        onOpenReports={() => navigateToPage('reports')}
        onSignOut={handleSignOut}
      />
    );
  }

  if (isMhoOrSeniorOfficerRole(currentUser)) {
    return (
      <Level2TimekeeperView
        user={currentUser}
        dataset={dataset}
        odRequests={odRequests}
        onEnrollWorker={handleEnrollWorker}
        onUpdateEmployee={handleUpdateEmployee}
        onToggleEmployeeBlock={handleToggleEmployeeBlock}
        onSubmitOdRequests={handleSubmitOdRequests}
        onUpdateOdStatus={handleUpdateOdStatus}
        onRegisterUser={handleRegister}
        onOpenReports={() => navigateToPage('reports')}
        onSignOut={handleSignOut}
      />
    );
  }

  return (
    <Level3GmView
      user={currentUser}
      dataset={dataset}
      onApproveMonthlyLop={handleApproveMonthlyLop}
      onOpenReports={() => navigateToPage('reports')}
      onSignOut={handleSignOut}
    />
  );
};

export default App;
