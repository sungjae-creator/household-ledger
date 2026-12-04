'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import {
  Wallet,
  LogOut,
  BarChart3,
  Receipt,
  FileSpreadsheet,
  User,
  Landmark,
  Calculator,
  Sparkles,
  Moon,
  Sun,
} from 'lucide-react';

interface HeaderProps {
  userEmail?: string | null;
  activeTab: 'transactions' | 'dashboard' | 'accounts' | 'budget' | 'import' | 'ai-report';
  setActiveTab: (tab: 'transactions' | 'dashboard' | 'accounts' | 'budget' | 'import' | 'ai-report') => void;
}

/**
 * 전역 네비게이션 헤더 및 모바일 하단 탭 바 컴포넌트
 * - PC 화면 상단 우측에 라이트/다크 모드 전환 버튼 제공 (hidden md:flex)
 * - 모바일 화면에서는 다크 모드 버튼을 숨기고 항상 라이트 모드 유지
 */
export default function Header({ userEmail, activeTab, setActiveTab }: HeaderProps) {
  const router = useRouter();
  const supabase = createClient();

  // 다크 모드 상태 (기본값: false = 라이트 모드)
  const [isDarkMode, setIsDarkMode] = useState<boolean>(false);

  // 초기 마운트 시 저장된 테마 상태 동기화
  useEffect(() => {
    try {
      const savedTheme = localStorage.getItem('ledger_theme');
      const isDark = savedTheme === 'dark';
      setIsDarkMode(isDark);
      document.documentElement.classList.toggle('dark', isDark);
      if (isDark) {
        document.documentElement.setAttribute('data-theme', 'dark');
      } else {
        document.documentElement.removeAttribute('data-theme');
      }
    } catch {
      setIsDarkMode(false);
    }
  }, []);

  /**
   * 다크 모드 / 라이트 모드 전환 핸들러 (PC 전용)
   */
  const handleToggleTheme = () => {
    const nextIsDark = !isDarkMode;
    setIsDarkMode(nextIsDark);
    try {
      localStorage.setItem('ledger_theme', nextIsDark ? 'dark' : 'light');
      document.documentElement.classList.toggle('dark', nextIsDark);
      if (nextIsDark) {
        document.documentElement.setAttribute('data-theme', 'dark');
      } else {
        document.documentElement.removeAttribute('data-theme');
      }
    } catch {
      // 로컬 스토리지 접근 불가 환경 무시
    }
  };

  const handleLogout = async () => {
    if (confirm('로그아웃 하시겠습니까?')) {
      await supabase.auth.signOut();
      router.push('/login');
      router.refresh();
    }
  };

  const navItems = [
    { id: 'transactions' as const, label: '가계부 내역', icon: Receipt },
    { id: 'accounts' as const, label: '자산·계좌', icon: Landmark },
    { id: 'dashboard' as const, label: '통계 분석', icon: BarChart3 },
    { id: 'ai-report' as const, label: 'AI 리포트', icon: Sparkles },
    { id: 'budget' as const, label: '예산 관리', icon: Calculator },
    { id: 'import' as const, label: '엑셀', icon: FileSpreadsheet },
  ];

  return (
    <>
      {/* 1. 상단 고정 헤더 */}
      <header className="sticky top-0 z-40 bg-white border-b border-slate-200 shadow-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-14 sm:h-16">
            {/* 로고 영역 */}
            <div className="flex items-center gap-2 sm:gap-3">
              <div className="w-8 h-8 sm:w-10 sm:h-10 bg-blue-600 rounded-xl flex items-center justify-center text-white shadow-md shadow-blue-200 shrink-0">
                <Wallet className="w-4 h-4 sm:w-6 sm:h-6" />
              </div>
              <div>
                <span className="font-bold text-base sm:text-lg text-slate-800 tracking-tight block">
                  스마트 가계부
                </span>
                <span className="text-[11px] text-slate-500 hidden sm:block">
                  입력과 분석을 한 번에
                </span>
              </div>
            </div>

            {/* PC 전용 중앙 탭 네비게이션 */}
            <nav className="hidden md:flex items-center gap-1 sm:gap-1.5">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                const isAI = item.id === 'ai-report';
                return (
                  <button
                    key={item.id}
                    onClick={() => setActiveTab(item.id)}
                    className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-medium transition cursor-pointer ${
                      isActive
                        ? isAI
                          ? 'bg-indigo-50 text-indigo-700 font-bold border border-indigo-200'
                          : 'bg-blue-50 text-blue-600 font-bold'
                        : isAI
                        ? 'text-indigo-600 hover:bg-indigo-50/50'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className={`w-4 h-4 ${isAI ? 'text-indigo-600' : ''}`} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* 우측 프로필, 다크모드 전환 버튼(PC 전용) & 로그아웃 */}
            <div className="flex items-center gap-2 sm:gap-2.5">
              {userEmail && (
                <div className="hidden lg:flex items-center gap-2 text-xs text-slate-600 bg-slate-100 px-3 py-1.5 rounded-lg border border-slate-200">
                  <User className="w-3.5 h-3.5 text-slate-400" />
                  <span className="font-medium truncate max-w-[130px]">{userEmail}</span>
                </div>
              )}

              {/* PC 전용 다크 모드 / 라이트 모드 전환 버튼 (모바일에서는 숨김) */}
              <button
                onClick={handleToggleTheme}
                title={isDarkMode ? '라이트 모드로 전환' : '다크 모드로 전환'}
                className="hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 transition cursor-pointer text-xs font-semibold"
              >
                {isDarkMode ? (
                  <>
                    <Sun className="w-4 h-4 text-amber-400" />
                    <span>라이트</span>
                  </>
                ) : (
                  <>
                    <Moon className="w-4 h-4 text-indigo-600" />
                    <span>다크</span>
                  </>
                )}
              </button>

              <button
                onClick={handleLogout}
                title="로그아웃"
                className="flex items-center gap-1 p-2 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-xl transition cursor-pointer text-xs font-semibold"
              >
                <LogOut className="w-4 h-4 sm:w-5 sm:h-5" />
                <span className="hidden sm:inline">로그아웃</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* 2. 모바일 전용 하단 탭 바 */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-white/95 backdrop-blur-md border-t border-slate-200 shadow-lg px-1 py-1 flex items-center justify-around safe-area-bottom">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          const isAI = item.id === 'ai-report';
          return (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center justify-center py-1 px-1 rounded-xl transition cursor-pointer min-w-[48px] ${
                isActive
                  ? isAI
                    ? 'text-indigo-600 font-bold'
                    : 'text-blue-600 font-bold'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <div
                className={`p-1 rounded-lg transition ${
                  isActive
                    ? isAI
                      ? 'bg-indigo-50 text-indigo-600'
                      : 'bg-blue-50 text-blue-600'
                    : 'bg-transparent'
                }`}
              >
                <Icon className={`w-4 h-4 ${isActive ? 'stroke-[2.5]' : 'stroke-[1.8]'}`} />
              </div>
              <span className="text-[10px] mt-0.5 whitespace-nowrap tracking-tight">
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
