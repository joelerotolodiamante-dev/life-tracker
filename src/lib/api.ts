export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    ...init,
    credentials: "same-origin",
    headers: {
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...init.headers,
    },
  });
  if (response.status === 204) return undefined as T;
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = data && typeof data === "object" && "error" in data && typeof data.error === "string"
      ? data.error
      : "Richiesta non riuscita. Riprova.";
    throw new ApiError(message, response.status);
  }
  return data as T;
}

export const post = <T>(path: string, body: unknown) =>
  api<T>(path, { method: "POST", body: JSON.stringify(body) });
export const put = <T>(path: string, body: unknown) =>
  api<T>(path, { method: "PUT", body: JSON.stringify(body) });
export const patch = <T>(path: string, body: unknown) =>
  api<T>(path, { method: "PATCH", body: JSON.stringify(body) });
export const del = (path: string) => api<void>(path, { method: "DELETE" });

export type Category = { id: string; name: string; color: string; icon: string; isDefault: number };
export type Activity = { id: string; name: string; description: string | null; categoryId: string; categoryName: string; categoryColor: string };
export type Entry = { id: string; activityId: string; startedAt: string; endedAt: string | null; durationSeconds: number; quantity: number | null; completed: number; note: string | null; source: string; activityName: string; categoryId: string; categoryName: string; categoryColor: string };
export type Timer = { id: string; activityId: string; status: "running" | "paused"; startedAt: string; currentStartedAt: string | null; accumulatedSeconds: number; elapsedSeconds: number; activityName: string; categoryName: string; categoryColor: string };
export type Goal = { id: string; title: string; metric: "duration_seconds" | "frequency" | "quantity"; targetValue: number; period: "daily" | "weekly" | "monthly" | "custom"; activityId: string | null; categoryId: string | null; startsOn: string; endsOn: string | null; isActive?: number; currentValue?: number | null; progressPercent?: number | null };
export type Checkin = { id?: string; date: string; energy: number | null; mood: number | null; focus: number | null; sleepHours: number | null; sleepQuality: number | null; stress: number | null; socialConnection: number | null; satisfaction: number | null; positiveNote: string | null; improvementNote: string | null };
export type Profile = { id: string; name: string; email: string; timezone: string | null };
export type DashboardData = {
  date: string;
  timezone: string;
  summary: { entryCount: number; completedCount: number; durationSeconds: number | null };
  daily: Array<{ date: string; seconds: number | null; entryCount: number }>;
  categoryTime: Array<{ id: string; name: string; color: string; seconds: number }>;
  recent: Entry[];
  hasCheckin: boolean;
  activeTimer: Timer | null;
  goals: Goal[];
};
