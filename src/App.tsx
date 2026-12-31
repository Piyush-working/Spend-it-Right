import { useEffect, useState } from 'react';
import { BarChart3, CheckCircle2, Compass, Database, FileText, Loader2 } from 'lucide-react';
import type { CampaignIntent, CampaignPlan, CopilotTurn, EngineSnapshot } from '../shared/types';
import { DataModelView } from './components/DataModelView';
import {
  ClickRippleLayer,
  OfflineScene,
  OfflineToastBanner,
  OpeningSplash,
  TopProgressBar,
} from './components/MotionPrimitives';
import { PlannerView } from './components/PlannerView';
import { ReportView } from './components/ReportView';
import { applyTheme, getInitialTheme, ThemeSwitcher, type ThemeId } from './components/ThemeSwitcher';
import { ValidationView } from './components/ValidationView';

type ActiveTab = 'planner' | 'validation' | 'data' | 'report';

const STORAGE_KEY = 'spend_it_right_session_v2';

interface StoredSession {
  plan: CampaignPlan | null;
  previousPlan?: CampaignPlan | null;
  isPlanAPinned?: boolean;
  turns: CopilotTurn[];
  approvedAt: string | null;
}

function loadSession(): StoredSession {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { plan: null, previousPlan: null, isPlanAPinned: false, turns: [], approvedAt: null };
    return JSON.parse(raw) as StoredSession;
  } catch {
    return { plan: null, previousPlan: null, isPlanAPinned: false, turns: [], approvedAt: null };
  }
}

function plansDiffer(a: CampaignPlan, b: CampaignPlan): boolean {
  if (a.totals.allocatedInr !== b.totals.allocatedInr) return true;
  if (a.totals.budgetInr !== b.totals.budgetInr) return true;
  if (a.totals.totalPosts !== b.totals.totalPosts) return true;
  if (a.intent.riskTolerance !== b.intent.riskTolerance) return true;
  if (a.intent.disagreementPolicy !== b.intent.disagreementPolicy) return true;
  if (a.selected.length !== b.selected.length) return true;
  const sigA = a.selected.map((s) => `${s.creatorId}:${s.postsBooked}`).sort().join('|');
  const sigB = b.selected.map((s) => `${s.creatorId}:${s.postsBooked}`).sort().join('|');
  return sigA !== sigB;
}

async function parseJsonSafe(res: Response, fallbackMsg: string) {
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return await res.json();
  }
  const text = (await res.text()).trim();
  if (!res.ok) {
    throw new Error(
      text && text.length < 180 ? `${fallbackMsg} (HTTP ${res.status}: ${text})` : `${fallbackMsg} (HTTP ${res.status})`
    );
  }
  throw new Error(fallbackMsg);
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('planner');
  const [snapshot, setSnapshot] = useState<EngineSnapshot | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [showSplash, setShowSplash] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const [isOnline, setIsOnline] = useState<boolean>(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [justReconnected, setJustReconnected] = useState(false);
  const [themeId, setThemeId] = useState<ThemeId>(() => getInitialTheme());

  const initial = loadSession();
  const [plan, setPlan] = useState<CampaignPlan | null>(initial.plan);
  const [previousPlan, setPreviousPlan] = useState<CampaignPlan | null>(initial.previousPlan ?? null);
  const [isPlanAPinned, setIsPlanAPinned] = useState<boolean>(Boolean(initial.isPlanAPinned));
  const [turns, setTurns] = useState<CopilotTurn[]>(initial.turns);
  const [approvedAt, setApprovedAt] = useState<string | null>(initial.approvedAt);
  const [aiWarning, setAiWarning] = useState<string | undefined>(undefined);

  const [isCreating, setIsCreating] = useState(false);
  const [isReplying, setIsReplying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadSnapshot = () => {
    setBootError(null);
    fetch('/api/snapshot')
      .then(async (res) => {
        const data = await parseJsonSafe(res, 'Could not load model snapshot.');
        if (!res.ok) throw new Error(data.error || 'Could not load model snapshot.');
        return data as EngineSnapshot;
      })
      .then((data) => setSnapshot(data))
      .catch((err) => setBootError(err instanceof Error ? err.message : 'Unable to reach server.'));
  };

  useEffect(() => {
    try {
      const payload: StoredSession = { plan, previousPlan, isPlanAPinned, turns, approvedAt };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [plan, previousPlan, isPlanAPinned, turns, approvedAt]);

  useEffect(() => {
    loadSnapshot();
  }, []);

  useEffect(() => {
    applyTheme(themeId);
  }, [themeId]);

  useEffect(() => {
    let reconnectTimer: number | undefined;
    const handleOnline = () => {
      setIsOnline(true);
      setJustReconnected(true);
      reconnectTimer = window.setTimeout(() => setJustReconnected(false), 3200);
      if (!snapshot) loadSnapshot();
    };
    const handleOffline = () => {
      setIsOnline(false);
      setJustReconnected(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
    };
  }, [snapshot]);

  const handleCreatePlan = async (goal: string) => {
    setIsCreating(true);
    setErrorMsg(null);
    setAiWarning(undefined);
    const startTs = Date.now();
    try {
      const res = await fetch('/api/plan/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal }),
      });
      const data = await parseJsonSafe(res, 'Could not create plan.');
      if (!res.ok) throw new Error(data.error || 'Could not create plan.');
      const elapsed = Date.now() - startTs;
      const prefersReduced =
        typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!prefersReduced && elapsed < 750) {
        await new Promise((r) => setTimeout(r, 750 - elapsed));
      }
      const nextPlan = data.plan as CampaignPlan;
      setPreviousPlan(null);
      setIsPlanAPinned(false);
      setPlan(nextPlan);
      setApprovedAt(null);
      if (data.aiWarning) setAiWarning(data.aiWarning);

      const introText =
        data.rationale ||
        `Built a ${nextPlan.intent.riskTolerance} plan allocating ₹${nextPlan.totals.allocatedInr.toLocaleString('en-IN')} across ${nextPlan.totals.creatorCount} creators (${nextPlan.totals.totalPosts} posts), with an 80% views range of ${Math.round(nextPlan.totals.viewsLow / 1000)}K–${Math.round(nextPlan.totals.viewsHigh / 1000)}K.`;

      setTurns([
        {
          id: `t-${Date.now()}-m`,
          role: 'manager',
          text: goal,
          timestamp: new Date().toISOString(),
        },
        {
          id: `t-${Date.now()}-c`,
          role: 'copilot',
          text: introText,
          timestamp: new Date().toISOString(),
        },
      ]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create campaign plan.');
    } finally {
      setIsCreating(false);
    }
  };

  const handleReplanDirect = async (patch: Partial<CampaignIntent>, noteText?: string) => {
    if (!plan) return;
    setErrorMsg(null);
    const nextIntent: CampaignIntent = { ...plan.intent, ...patch };
    const comparisonBase = isPlanAPinned && previousPlan ? previousPlan : plan;
    try {
      const res = await fetch('/api/plan/replan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ intent: nextIntent, previousPlan: comparisonBase }),
      });
      const data = await parseJsonSafe(res, 'Replan failed.');
      if (!res.ok) throw new Error(data.error || 'Replan failed.');
      const nextPlan = data.plan as CampaignPlan;
      if (!isPlanAPinned && plansDiffer(plan, nextPlan)) {
        setPreviousPlan(plan);
      }
      setPlan(nextPlan);
      setApprovedAt(null);
      if (noteText) {
        setTurns((prev) => [
          ...prev,
          {
            id: `t-${Date.now()}-d`,
            role: 'copilot',
            text: noteText,
            timestamp: new Date().toISOString(),
            changes: nextPlan.diffFromPrevious,
          },
        ]);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update plan.');
    }
  };

  const handleFollowup = async (message: string) => {
    if (!plan) return;
    setIsReplying(true);
    setErrorMsg(null);
    setTurns((prev) => [
      ...prev,
      {
        id: `t-${Date.now()}-u`,
        role: 'manager',
        text: message,
        timestamp: new Date().toISOString(),
      },
    ]);
    try {
      const res = await fetch('/api/plan/followup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, currentPlan: plan }),
      });
      const data = await parseJsonSafe(res, 'Could not process follow-up question.');
      if (!res.ok) throw new Error(data.error || 'Could not process follow-up question.');
      if (data.replanned) {
        const nextPlan = data.plan as CampaignPlan;
        if (plansDiffer(plan, nextPlan)) {
          setPreviousPlan(plan);
        }
        setPlan(nextPlan);
        setApprovedAt(null);
      }
      setTurns((prev) => [
        ...prev,
        {
          id: `t-${Date.now()}-a`,
          role: 'copilot',
          text: data.replyText,
          timestamp: new Date().toISOString(),
          changes: data.changes,
          referencedCreatorIds: data.referencedCreatorIds,
        },
      ]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Follow-up request failed.');
    } finally {
      setIsReplying(false);
    }
  };

  const handleSnapshotUpdated = async (nextSnap: EngineSnapshot) => {
    setSnapshot(nextSnap);
    if (plan) {
      try {
        const res = await fetch('/api/plan/replan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ intent: plan.intent, previousPlan: plan }),
        });
        const data = await res.json();
        if (res.ok && data.plan) {
          if (plansDiffer(plan, data.plan as CampaignPlan)) {
            setPreviousPlan(plan);
          }
          setPlan(data.plan as CampaignPlan);
          setApprovedAt(null);
        }
      } catch {
        // Keep active plan until next manual change
      }
    }
  };

  const handleApprovePlan = () => {
    if (!plan) return;
    setApprovedAt(new Date().toISOString());
    setTurns((prev) => [
      ...prev,
      {
        id: `t-${Date.now()}-ok`,
        role: 'copilot',
        text: `Plan approved and saved locally (${plan.planId}). Allocated ₹${plan.totals.allocatedInr.toLocaleString('en-IN')} across ${plan.totals.creatorCount} creators. You can export the CSV or download the standalone 5-page PDF report anytime.`,
        timestamp: new Date().toISOString(),
      },
    ]);
  };

  const handlePinPlanA = () => {
    if (!plan) return;
    setPreviousPlan(plan);
    setIsPlanAPinned(true);
  };

  const handleUnpinPlanA = () => {
    setIsPlanAPinned(false);
  };

  const handleRevertPlan = () => {
    if (!previousPlan) return;
    const restored = previousPlan;
    setPreviousPlan(plan);
    setPlan(restored);
    setIsPlanAPinned(false);
    setApprovedAt(null);
  };

  const handleResetBrief = () => {
    setPlan(null);
    setPreviousPlan(null);
    setIsPlanAPinned(false);
    setTurns([]);
    setApprovedAt(null);
    setErrorMsg(null);
    setAiWarning(undefined);
    setActiveTab('planner');
  };

  const navItems: Array<{ id: ActiveTab; label: string; mobileLabel: string; icon: typeof Compass }> = [
    { id: 'planner', label: 'Planner', mobileLabel: 'Planner', icon: Compass },
    { id: 'validation', label: 'Validation', mobileLabel: 'Checks', icon: BarChart3 },
    { id: 'data', label: 'Data & Model', mobileLabel: 'Data', icon: Database },
    { id: 'report', label: 'Report', mobileLabel: 'Report', icon: FileText },
  ];

  const isBusy = !snapshot && !bootError ? true : isCreating || isReplying;

  return (
    <div className="min-h-screen bg-[#F7F8F6] text-[#111827] flex flex-col">
      {showSplash && (
        <OpeningSplash
          ready={Boolean(snapshot)}
          offline={!isOnline || Boolean(bootError)}
          onComplete={() => setShowSplash(false)}
        />
      )}
      <ClickRippleLayer />
      <TopProgressBar active={isBusy} />
      <OfflineToastBanner isOffline={!isOnline} justReconnected={justReconnected} />

      <header className="no-print sticky top-0 z-30 border-b border-[#E2E5E0] bg-[#FFFFFF]/95 backdrop-blur-md">
        <div className="mx-auto flex h-[52px] md:h-16 max-w-[1360px] items-center justify-between gap-4 md:gap-8 px-4 sm:px-6">
          <button
            type="button"
            onClick={() => setActiveTab('planner')}
            className="font-display text-[17px] md:text-lg font-semibold tracking-[-0.02em] text-[#111827] whitespace-nowrap shrink-0 min-h-[44px] flex items-center gap-2 transition-opacity hover:opacity-80"
          >
            <span
              className="flex h-6 w-6 items-center justify-center rounded-md shadow-sm"
              style={{ backgroundImage: 'linear-gradient(135deg, var(--theme-accent), var(--theme-metal))' }}
              aria-hidden="true"
            >
              <svg viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none">
                <path d="M4 13L8.2 9L11.2 11.8L16 6.5" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                <circle cx="16" cy="6.5" r="1.6" fill="var(--theme-accent-bright)" />
              </svg>
            </span>
            Spend It Right
          </button>

          <nav className="hidden md:flex items-center gap-7" aria-label="Primary navigation">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`relative py-2 text-sm font-medium transition-all duration-200 whitespace-nowrap shrink-0 active:scale-[0.97] ${
                    active ? 'text-[#111827]' : 'text-[#6B7280] hover:text-[#111827]'
                  }`}
                >
                  {item.label}
                  <span
                    className={`absolute right-0 bottom-0 left-0 h-[2px] rounded-full bg-[#0F5132] origin-center transition-all duration-250 ease-out ${
                      active ? 'scale-x-100 opacity-100' : 'scale-x-0 opacity-0'
                    }`}
                  />
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <ThemeSwitcher theme={themeId} onChange={setThemeId} />
            {plan && activeTab === 'planner' ? (
              <button
                type="button"
                onClick={handleApprovePlan}
                className="btn-tactile inline-flex min-h-[38px] md:min-h-[36px] items-center gap-1.5 rounded-lg bg-[#0F5132] px-3.5 md:px-4 py-2 text-xs font-medium text-white hover:bg-[#0B3D26] whitespace-nowrap shrink-0"
              >
                <CheckCircle2 className="h-3.5 w-3.5 md:hidden" />
                {approvedAt ? 'Approved' : 'Approve Plan'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab('planner')}
                className="btn-tactile inline-flex min-h-[38px] md:min-h-[36px] items-center rounded-lg bg-[#0F5132] px-3.5 md:px-4 py-2 text-xs font-medium text-white hover:bg-[#0B3D26] whitespace-nowrap shrink-0"
              >
                Open Planner
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 pb-[76px] md:pb-0">
        {bootError || (!snapshot && !isOnline) ? (
          <OfflineScene
            isOffline={!isOnline}
            title={!isOnline ? 'Our models just lost Wi-Fi' : 'Could not reach prediction engine'}
            message={
              !isOnline
                ? 'Even three trained ML agents can’t argue over a budget without internet. Your saved plan is tucked safely right here.'
                : bootError || 'The backend server did not respond in time.'
            }
            onRetry={loadSnapshot}
          />
        ) : !snapshot ? (
          <div className="mx-auto max-w-[1160px] px-4 sm:px-6 py-14 space-y-6 animate-rise">
            <div className="flex items-center justify-center gap-2.5 text-sm text-[#4B5563]">
              <Loader2 className="h-4 w-4 animate-spin text-[#0F5132]" />
              <span>Convincing three algorithms to agree on one budget before lunch…</span>
            </div>
            <div className="grid gap-5 lg:grid-cols-12">
              <div className="lg:col-span-7 space-y-4">
                <div className="skeleton-shimmer h-10 w-3/4 rounded-xl bg-[#E8EBE6]" />
                <div className="skeleton-shimmer h-5 w-1/2 rounded-lg bg-[#ECEFED]" />
                <div className="skeleton-shimmer h-40 w-full rounded-2xl bg-[#E8EBE6]" />
              </div>
              <div className="lg:col-span-5">
                <div className="skeleton-shimmer h-64 w-full rounded-2xl bg-[#E8EBE6]" />
              </div>
            </div>
          </div>
        ) : activeTab === 'planner' ? (
          <div key="planner" className="animate-rise">
            <PlannerView
              snapshot={snapshot}
              plan={plan}
              previousPlan={previousPlan}
              isPlanAPinned={isPlanAPinned}
              turns={turns}
              aiWarning={aiWarning}
              approvedAt={approvedAt}
              isCreating={isCreating}
              isReplying={isReplying}
              errorMsg={errorMsg}
              onCreatePlan={handleCreatePlan}
              onReplanDirect={handleReplanDirect}
              onFollowup={handleFollowup}
              onPinPlanA={handlePinPlanA}
              onUnpinPlanA={handleUnpinPlanA}
              onRevertPlan={handleRevertPlan}
              onApprovePlan={handleApprovePlan}
              onResetBrief={handleResetBrief}
              onOpenReport={() => setActiveTab('report')}
              onOpenValidation={() => setActiveTab('validation')}
            />
          </div>
        ) : activeTab === 'validation' ? (
          <div key="validation" className="animate-rise">
            <ValidationView snapshot={snapshot} onSnapshotUpdated={handleSnapshotUpdated} />
          </div>
        ) : activeTab === 'data' ? (
          <div key="data" className="animate-rise">
            <DataModelView snapshot={snapshot} onSnapshotUpdated={handleSnapshotUpdated} />
          </div>
        ) : (
          <div key="report" className="animate-rise">
            <ReportView snapshot={snapshot} plan={plan} />
          </div>
        )}
      </main>

      <footer className="no-print hidden md:block border-t border-[#E2E5E0] bg-white">
        <div className="mx-auto flex max-w-[1360px] flex-col gap-2 px-6 py-4 text-xs text-[#6B7280] sm:flex-row sm:items-center sm:justify-between">
          <span>Spend It Right · Creator identities anonymized (Creator 01–{String(snapshot?.creatorCount || 24).padStart(2, '0')}) · Simulated INR rate cards labeled</span>
          <span>Audit flags highlight signals to verify, never accusations</span>
        </div>
      </footer>

      <nav
        aria-label="Mobile navigation"
        className="no-print md:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-[#E2E5E0] bg-white/95 backdrop-blur-md pb-safe"
      >
        <div className="grid grid-cols-4 h-[60px] items-center">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className={`relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 transition-all active:scale-95 ${
                  active ? 'text-[#0F5132]' : 'text-[#6B7280]'
                }`}
              >
                <span
                  className={`absolute top-0 h-[2.5px] w-8 rounded-full bg-[#0F5132] transition-all duration-200 ${
                    active ? 'scale-x-100 opacity-100' : 'scale-x-0 opacity-0'
                  }`}
                />
                <Icon className={`h-5 w-5 ${active ? 'stroke-[2.25]' : 'stroke-[1.75]'}`} />
                <span className="text-[10.5px] font-medium leading-none whitespace-nowrap">{item.mobileLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
