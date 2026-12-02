import React, { useState } from 'react';
import {
  BarChart3,
  Bell,
  Calendar,
  Fingerprint,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  X,
} from 'lucide-react';
import type { UserRoleRecord } from '../types/attendance';
import { formatDisplayDate } from '../services/excelAttendanceService';

export interface SidebarNavItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  badge?: string | number;
}

interface AppShellProps {
  pageTitle: string;
  user: UserRoleRecord;
  profileSubtitle: string;
  navItems: SidebarNavItem[];
  activeNavId: string;
  onSelectNav: (id: string) => void;
  searchValue: string;
  onSearchChange: (val: string) => void;
  searchPlaceholder?: string;
  dateLabel: string;
  sourceFile?: string;
  syncedAt?: string;
  dataSourceMode?: 'api' | 'excel' | 'error';
  dataSourceMessage?: string;
  notificationCount?: number;
  headerActions?: React.ReactNode;
  showVisualization?: boolean;
  onToggleVisualization?: () => void;
  onSignOut: () => void;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  pageTitle,
  user,
  profileSubtitle,
  navItems,
  activeNavId,
  onSelectNav,
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Search by Emp Id or name...',
  dateLabel,
  dataSourceMode,
  dataSourceMessage,
  notificationCount = 0,
  headerActions,
  showVisualization = false,
  onToggleVisualization,
  onSignOut,
  children,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const formattedDate =
    dateLabel === 'All Dates' ? 'All Dates' : formatDisplayDate(dateLabel);

  const userInitials = user.full_name
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const renderSidebarContent = (isMobileDrawer: boolean) => {
    const isCollapsed = !isMobileDrawer && sidebarCollapsed;

    return (
      <>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div
            className={`border-b border-white/10 flex items-center ${
              isCollapsed
                ? 'px-3 py-4 flex-col gap-3'
                : 'px-5 py-5 justify-between gap-3'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-10 w-10 rounded-lg bg-[#2563EB] flex items-center justify-center shadow-sm shrink-0">
                <Fingerprint className="h-5 w-5 text-white" />
              </div>
              {!isCollapsed && (
                <div className="min-w-0">
                  <h1 className="text-base font-bold tracking-tight text-white leading-tight truncate">
                    Biometric Attendance
                  </h1>
                </div>
              )}
            </div>

            {isMobileDrawer ? (
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg text-blue-100 hover:bg-white/10 hover:text-white transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            ) : (
              <button
                type="button"
                aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                onClick={() => setSidebarCollapsed((prev) => !prev)}
                className="p-1.5 rounded-lg text-blue-100 hover:bg-white/10 hover:text-white transition-colors shrink-0"
              >
                {isCollapsed ? (
                  <PanelLeftOpen className="h-5 w-5" />
                ) : (
                  <PanelLeftClose className="h-5 w-5" />
                )}
              </button>
            )}
          </div>

          <nav className={isCollapsed ? 'p-2.5 space-y-1.5' : 'p-3.5 space-y-1.5'}>
            {navItems.map((item) => {
              const isActive = item.id === activeNavId;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={isCollapsed ? item.label : undefined}
                  onClick={() => {
                    onSelectNav(item.id);
                    if (isMobileDrawer) {
                      setMobileMenuOpen(false);
                    }
                  }}
                  className={`relative w-full flex items-center ${
                    isCollapsed ? 'justify-center px-2 py-3' : 'justify-between px-3.5 py-3'
                  } rounded-lg text-[15px] font-medium transition-colors ${
                    isActive
                      ? 'bg-[#1D4ED8] text-white shadow-sm font-semibold'
                      : 'text-blue-100 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5 text-left">
                    {item.icon}
                    {!isCollapsed && <span>{item.label}</span>}
                  </span>
                  {!isCollapsed && item.badge !== undefined && (
                    <span
                      className={`px-2.5 py-0.5 text-xs rounded-full font-bold shrink-0 ${
                        isActive
                          ? 'bg-white/20 text-white'
                          : 'bg-blue-900/90 text-blue-100'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                  {isCollapsed && item.badge !== undefined && (
                    <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-sky-400" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Visualization Toggle inside Sidebar */}
          {onToggleVisualization && (
            <div
              className={
                isCollapsed
                  ? 'px-2.5 pt-2 pb-3 border-t border-white/10'
                  : 'px-3.5 pt-3 pb-3 border-t border-white/10'
              }
            >
              {!isCollapsed && (
                <p className="px-2 pb-2 text-[11px] font-bold uppercase tracking-wider text-blue-200/80">
                  Visualization
                </p>
              )}
              <button
                type="button"
                role="switch"
                aria-checked={showVisualization}
                title={
                  showVisualization
                    ? 'Hide Charts Visualization'
                    : 'Show Charts Visualization'
                }
                onClick={() => {
                  onToggleVisualization();
                  if (isMobileDrawer) {
                    setMobileMenuOpen(false);
                  }
                }}
                className={`w-full flex items-center ${
                  isCollapsed
                    ? 'justify-center px-2 py-3'
                    : 'justify-between px-3.5 py-2.5'
                } rounded-lg text-sm font-medium transition-colors ${
                  showVisualization
                    ? 'bg-[#1E3A5F] text-white border border-blue-400/40'
                    : 'text-blue-100 hover:bg-white/10 hover:text-white border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <BarChart3 className="h-4 w-4 shrink-0" />
                  {!isCollapsed && <span>Charts View</span>}
                </span>
                {!isCollapsed && (
                  <span
                    className={`inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                      showVisualization ? 'bg-[#2563EB]' : 'bg-slate-600'
                    }`}
                  >
                    <span
                      className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${
                        showVisualization ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </span>
                )}
              </button>
            </div>
          )}
        </div>

        {/* Bottom User Profile */}
        <div
          className={`border-t border-white/10 bg-[#0B1B34] ${
            isCollapsed ? 'p-3 flex flex-col items-center gap-3' : 'p-4'
          }`}
        >
          <div className={`flex items-start gap-3 ${isCollapsed ? 'justify-center' : ''}`}>
            <div
              title={isCollapsed ? `${user.full_name} (${profileSubtitle})` : undefined}
              className="h-10 w-10 rounded-full bg-[#1D4ED8] flex items-center justify-center text-sm font-bold text-white shrink-0"
            >
              {userInitials}
            </div>
            {!isCollapsed && (
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-white truncate">
                  {user.full_name}
                </p>
                <p className="text-xs text-blue-100/90 leading-snug mt-0.5">
                  {profileSubtitle}
                </p>
              </div>
            )}
          </div>
          <button
            type="button"
            title={isCollapsed ? 'Sign Out' : undefined}
            onClick={() => {
              if (isMobileDrawer) {
                setMobileMenuOpen(false);
              }
              onSignOut();
            }}
            className={`flex items-center justify-center gap-2 rounded-lg text-[15px] font-medium bg-white/10 hover:bg-white/20 text-white transition-colors ${
              isCollapsed ? 'w-10 h-10 p-0' : 'mt-3.5 w-full px-3.5 py-2.5'
            }`}
          >
            <LogOut className="h-4 w-4" />
            {!isCollapsed && <span>Sign Out</span>}
          </button>
        </div>
      </>
    );
  };

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden flex bg-[#EFF6FF] text-[#0F172A]">
      {/* Desktop Collapsible Left Sidebar */}
      <aside
        className={`hidden lg:flex h-screen sticky top-0 shrink-0 bg-[#0F2342] text-white flex-col justify-between border-r border-[#1E3A5F] transition-all duration-200 ${
          sidebarCollapsed ? 'w-20' : 'w-72'
        }`}
      >
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile Slide-Out Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] h-full bg-[#0F2342] text-white flex flex-col justify-between border-r border-[#1E3A5F] shadow-2xl">
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 lg:h-screen lg:overflow-y-auto flex flex-col">
        {/* Top Bar */}
        <header className="bg-white border-b border-blue-200 px-4 py-3 sm:px-6 sm:py-4 flex flex-wrap items-center justify-between gap-3 sm:gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0 flex-1 sm:flex-initial">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-blue-200 bg-[#EFF6FF] text-[#1D4ED8] hover:bg-[#DBEAFE] transition-colors shrink-0"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h2 className="text-lg sm:text-2xl font-bold text-[#0F172A] tracking-tight truncate">
              {pageTitle}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 w-full lg:w-auto">
            {/* Search Input */}
            <div className="relative flex-1 sm:flex-initial min-w-[200px]">
              <Search className="h-4 w-4 text-slate-600 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchValue}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder={searchPlaceholder}
                className="pl-10 pr-4 py-2 w-full sm:w-64 md:w-72 rounded-lg border border-blue-300 bg-[#EFF6FF]/70 text-[15px] font-medium text-[#0F172A] placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-[#2563EB] focus:bg-white"
              />
            </div>

            {headerActions}

            {/* Notification Bell */}
            <button
              type="button"
              title="Pending Alerts"
              className="relative p-2.5 rounded-lg border border-blue-200 bg-white hover:bg-[#EFF6FF] text-[#0F172A] transition-colors shrink-0"
            >
              <Bell className="h-5 w-5" />
              {notificationCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 h-5 min-w-5 px-1 rounded-full bg-red-600 text-white text-xs font-bold flex items-center justify-center">
                  {notificationCount}
                </span>
              )}
            </button>

            {/* Date Badge */}
            <div className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-[#DBEAFE] text-[#0F172A] text-sm font-bold border border-blue-300 shrink-0">
              <Calendar className="h-4 w-4 text-[#1D4ED8]" />
              <span>{formattedDate}</span>
            </div>
          </div>
        </header>

        <main className="flex-1 p-3.5 sm:p-6 space-y-4 sm:space-y-6">
          {dataSourceMessage && (
            <div
              className={`rounded-xl px-3.5 py-2.5 sm:px-4 sm:py-3 border text-xs sm:text-sm font-semibold flex items-start sm:items-center gap-2.5 break-all sm:break-normal ${
                dataSourceMode === 'api'
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                  : dataSourceMode === 'excel'
                  ? 'bg-white border-blue-200 text-[#0F172A]'
                  : 'bg-red-50 border-red-300 text-red-900'
              }`}
            >
              <span
                className={`h-2.5 w-2.5 rounded-full shrink-0 mt-1 sm:mt-0 ${
                  dataSourceMode === 'api'
                    ? 'bg-emerald-600'
                    : dataSourceMode === 'excel'
                    ? 'bg-[#2563EB]'
                    : 'bg-red-600'
                }`}
              />
              <span className="min-w-0">{dataSourceMessage}</span>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
};
