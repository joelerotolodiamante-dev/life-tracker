import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, BarChart3, BookOpen, CheckSquare2, ChevronRight, Clock3, LayoutDashboard, LogOut, Menu, Settings2, Target, X } from "lucide-react";
import AuthScreen from "./components/AuthScreen";
import { AnalyticsPage, ActivitiesPage, CheckinPage, DashboardPage, GoalsPage, JournalPage, SettingsPage } from "./pages/Pages";
import { api, post, type Activity as ActivityType, type Category, type DashboardData, type Entry, type Goal, type Profile, type Timer } from "./lib/api";
import { authClient } from "./lib/auth-client";
import "./styles.css";

const navigation = [
  { id: "dashboard", label: "Panoramica", icon: LayoutDashboard, group: "IL TUO SPAZIO" },
  { id: "journal", label: "Diario", icon: BookOpen, group: "IL TUO SPAZIO" },
  { id: "activities", label: "Attività e timer", icon: Clock3, group: "IL TUO SPAZIO" },
  { id: "goals", label: "Obiettivi", icon: Target, group: "IL TUO SPAZIO" },
  { id: "analytics", label: "Analytics", icon: BarChart3, group: "IL TUO SPAZIO" },
  { id: "checkin", label: "Daily check-in", icon: CheckSquare2, group: "PERSONALE" },
  { id: "settings", label: "Profilo e impostazioni", icon: Settings2, group: "PERSONALE" },
];

export default function App() {
  const { data: session, isPending, refetch } = authClient.useSession();
  const [screen, setScreen] = useState("dashboard");
  const [mobileNav, setMobileNav] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [activities, setActivities] = useState<ActivityType[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [timer, setTimer] = useState<Timer | null>(null);
  const [toast, setToast] = useState("");
  const [loading, setLoading] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [me, categoryData, activityData, entryData, goalData, dashboardData, timerData] = await Promise.all([
        api<{ user: Profile }>("/api/me"),
        api<{ categories: Category[] }>("/api/categories"),
        api<{ activities: ActivityType[] }>("/api/activities"),
        api<{ entries: Entry[] }>("/api/entries?limit=100"),
        api<{ goals: Goal[] }>("/api/goals"),
        api<DashboardData>("/api/dashboard"),
        api<{ timer: Timer | null }>("/api/timer"),
      ]);
      setProfile(me.user); setCategories(categoryData.categories); setActivities(activityData.activities); setEntries(entryData.entries); setGoals(goalData.goals); setDashboard(dashboardData); setTimer(timerData.timer);
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Non è stato possibile aggiornare i dati.");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => {
    if (!session?.user) return;
    let mounted = true;
    void (async () => {
      try { await post("/api/bootstrap", {}); } catch { /* the following data load reports any real failure */ }
      if (mounted) await loadData();
    })();
    return () => { mounted = false; };
  }, [session?.user.id, loadData]);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(""), 5000);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  const displayName = profile?.name ?? session?.user?.name ?? "Il tuo spazio";
  const dateText = useMemo(() => new Intl.DateTimeFormat("it-IT", { weekday: "short", day: "numeric", month: "short" }).format(new Date()), []);

  async function startTimer(activityId: string) {
    try {
      await post("/api/timer/start", { activityId });
      await loadData();
      setScreen("activities");
      setToast("Timer avviato. Il tempo è già in registrazione.");
    } catch (error) { setToast(error instanceof Error ? error.message : "Non è stato possibile avviare il timer."); }
  }
  async function timerAction(action: "pause" | "resume" | "stop") {
    if (!timer) return;
    try {
      await post(`/api/timer/${timer.id}`, { action });
      if (action === "stop") setToast("Sessione salvata nel diario.");
      await loadData();
    } catch (error) { setToast(error instanceof Error ? error.message : "Non è stato possibile aggiornare il timer."); }
  }
  async function signOut() { await authClient.signOut(); setScreen("dashboard"); }
  function navigate(id: string) { setScreen(id); setMobileNav(false); }

  if (isPending) return <div className="app-loading"><span className="loading-mark"><Activity size={20} /></span><span>Prepariamo il tuo spazio…</span></div>;
  if (!session?.user) return <AuthScreen onAuthenticated={() => { void refetch(); }} />;

  const page = (() => {
    switch (screen) {
      case "journal": return <JournalPage activities={activities} entries={entries} onChange={() => { void loadData(); }} />;
      case "activities": return <ActivitiesPage categories={categories} activities={activities} timer={timer} onChange={() => { void loadData(); }} onStartTimer={startTimer} onTimerAction={timerAction} />;
      case "goals": return <GoalsPage goals={goals.filter((goal) => Boolean(goal.isActive))} activities={activities} categories={categories} onChange={() => { void loadData(); }} />;
      case "analytics": return <AnalyticsPage entries={entries} />;
      case "checkin": return <CheckinPage onSaved={() => { void loadData(); }} />;
      case "settings": return <SettingsPage profile={profile} onSaved={() => { void loadData(); }} onSignOut={() => { void signOut(); }} />;
      default: return <DashboardPage data={dashboard} activities={activities} onNavigate={navigate} onStartTimer={startTimer} />;
    }
  })();

  return <main className="app-shell">
    {mobileNav && <button className="mobile-scrim" aria-label="Chiudi navigazione" onClick={() => setMobileNav(false)} />}
    <aside className={`sidebar ${mobileNav ? "sidebar-open" : ""}`}>
      <a className="brand" href="#home" onClick={(event) => { event.preventDefault(); navigate("dashboard"); }}><span className="brand-symbol"><Activity size={18} strokeWidth={2.2} /></span><span className="brand-type">LIFE<span>TRACKER</span></span></a>
      <div className="sidebar-divider" />
      {(["IL TUO SPAZIO", "PERSONALE"] as const).map((group) => <div className="nav-group" key={group}><span className="nav-caption">{group}</span>{navigation.filter((item) => item.group === group).map(({ id, label, icon: Icon }) => <button key={id} className={`nav-link ${screen === id ? "selected" : ""}`} onClick={() => navigate(id)}><Icon size={17} strokeWidth={screen === id ? 2 : 1.7} /><span>{label}</span>{id === "checkin" && dashboard?.hasCheckin && <span className="nav-check"><CheckSquare2 size={13} /></span>}</button>)}</div>)}
      <div className="sidebar-bottom"><button className="profile-menu" onClick={() => navigate("settings")}><span className="profile-avatar">{displayName.slice(0, 1).toUpperCase()}</span><span className="profile-copy"><strong>{displayName}</strong><small>{profile?.email ?? "Spazio personale"}</small></span><ChevronRight size={15} /></button><button className="sidebar-logout" onClick={() => { void signOut(); }}><LogOut size={14} /> Esci</button></div>
    </aside>
    <section className="workspace">
      <header className="topbar"><button className="icon-button mobile-menu" onClick={() => setMobileNav(true)} aria-label="Apri navigazione"><Menu size={19} /></button><div className="top-context"><span>IL TUO SPAZIO</span><ChevronRight size={13} /><strong>{navigation.find((item) => item.id === screen)?.label ?? "Panoramica"}</strong></div><div className="topbar-right"><span className="top-date">{dateText}</span><span className="top-divider" /><span className="top-avatar">{displayName.slice(0, 1).toUpperCase()}</span></div></header>
      <div className="page-wrap">{loading && !dashboard && <div className="page-loading">Caricamento…</div>}{page}</div>
      {timer && <button className="timer-dock" onClick={() => navigate("activities")}><span className="pulse-dot" /><span className="dock-copy"><strong>{timer.activityName}</strong><small>{timer.status === "running" ? "Timer attivo" : "In pausa"}</small></span><span className="dock-time">{new Date(Date.now() - timer.elapsedSeconds * 1000).toISOString().slice(11, 19)}</span><ChevronRight size={15} /></button>}
    </section>
    {toast && <div className="toast" role="status"><span>{toast}</span><button className="icon-button" onClick={() => setToast("")} aria-label="Chiudi avviso"><X size={15} /></button></div>}
  </main>;
}
