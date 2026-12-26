const defaultCategories = [
  { name: "Musica", color: "#a69bce", icon: "music" },
  { name: "Fitness", color: "#87bd9b", icon: "activity" },
  { name: "Formazione", color: "#82aede", icon: "book" },
  { name: "Lavoro e Business", color: "#d7ad72", icon: "briefcase" },
  { name: "Benessere", color: "#db8e91", icon: "heart" },
  { name: "Socialità e Relazioni", color: "#d795bd", icon: "users" },
] as const;

function error(message: string, status = 400): Response {
  return Response.json({ error: message }, { status });
}

async function bodyOf(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const value: unknown = await request.json();
    return value !== null && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function localDateKey(date: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

function zonedMidnight(dateKey: string, timezone: string): Date {
  const [year, month, day] = dateKey.split("-").map(Number);
  const target = Date.UTC(year, month - 1, day);
  let guess = target;
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  });
  for (let i = 0; i < 3; i += 1) {
    const parts = formatter.formatToParts(new Date(guess));
    const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
    const localAsUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
    guess = target - (localAsUtc - guess);
  }
  return new Date(guess);
}

function validDateKey(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

function shiftDateKey(dateKey: string, days: number): string {
  const date = new Date(`${dateKey}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function timerSeconds(session: {
  status: string;
  accumulated_seconds: number;
  current_started_at: string | null;
}): number {
  return session.accumulated_seconds + (session.status === "running" && session.current_started_at
    ? Math.max(0, Math.floor((Date.now() - Date.parse(session.current_started_at)) / 1000))
    : 0);
}

type GoalRow = {
  id: string;
  title: string;
  metric: "duration_seconds" | "frequency" | "quantity";
  targetValue: number;
  period: "daily" | "weekly" | "monthly" | "custom";
  activityId: string | null;
  categoryId: string | null;
  startsOn: string;
  endsOn: string | null;
  isActive: number;
};

async function goalsWithProgress(env: Env, userId: string, date: string, timezone: string): Promise<Array<GoalRow & { currentValue: number | null; progressPercent: number | null }>> {
  const { results } = await env.DB.prepare(
    "SELECT id, title, metric, target_value AS targetValue, period, activity_id AS activityId, category_id AS categoryId, starts_on AS startsOn, ends_on AS endsOn, is_active AS isActive FROM goals WHERE user_id = ? AND is_active = 1 AND starts_on <= ? AND (ends_on IS NULL OR ends_on >= ?) ORDER BY created_at DESC",
  ).bind(userId, date, date).all<GoalRow>();
  return Promise.all(results.map(async (goal) => {
    let periodStart = date;
    let periodEnd = shiftDateKey(date, 1);
    if (goal.period === "weekly") {
      const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
      periodStart = shiftDateKey(date, -(weekday + 6) % 7);
      periodEnd = shiftDateKey(periodStart, 7);
    } else if (goal.period === "monthly") {
      periodStart = `${date.slice(0, 7)}-01`;
      const firstNextMonth = new Date(`${periodStart}T00:00:00Z`);
      firstNextMonth.setUTCMonth(firstNextMonth.getUTCMonth() + 1);
      periodEnd = firstNextMonth.toISOString().slice(0, 10);
    } else if (goal.period === "custom") {
      periodStart = goal.startsOn;
      periodEnd = shiftDateKey(goal.endsOn ?? date, 1);
    }
    if (goal.startsOn > periodStart) periodStart = goal.startsOn;
    if (goal.endsOn && goal.endsOn < shiftDateKey(periodEnd, -1)) periodEnd = shiftDateKey(goal.endsOn, 1);
    const start = zonedMidnight(periodStart, timezone).toISOString();
    const end = zonedMidnight(periodEnd, timezone).toISOString();
    const expression = goal.metric === "duration_seconds" ? "SUM(e.duration_seconds)"
      : goal.metric === "frequency" ? "COUNT(*)" : "SUM(e.quantity)";
    const quantityFilter = goal.metric === "quantity" ? " AND e.quantity IS NOT NULL" : "";
    const row = await env.DB.prepare(
      `SELECT COUNT(*) AS entryCount, ${expression} AS currentValue
         FROM activity_entries e JOIN activities a ON a.id = e.activity_id AND a.user_id = e.user_id
        WHERE e.user_id = ? AND e.started_at >= ? AND e.started_at < ?
          AND (? IS NULL OR e.activity_id = ?) AND (? IS NULL OR a.category_id = ?)${quantityFilter}`,
    ).bind(userId, start, end, goal.activityId, goal.activityId, goal.categoryId, goal.categoryId)
      .first<{ entryCount: number; currentValue: number | null }>();
    const currentValue = !row?.entryCount || row.currentValue == null ? null : row.currentValue;
    return { ...goal, currentValue, progressPercent: currentValue == null ? null : Math.min(100, Math.round(currentValue / goal.targetValue * 100)) };
  }));
}

export async function handleApi(request: Request, env: Env, userId: string): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  if (path === "/api/bootstrap" && method === "POST") {
    const user = await env.DB.prepare("SELECT name FROM user WHERE id = ?").bind(userId).first<{ name: string }>();
    if (!user) return error("Account non trovato.", 401);
    await env.DB.batch([
      env.DB.prepare("INSERT INTO profiles (user_id, display_name) VALUES (?, ?) ON CONFLICT(user_id) DO NOTHING").bind(userId, user.name),
      ...defaultCategories.map((item) => env.DB.prepare(
        "INSERT OR IGNORE INTO categories (id, user_id, name, color, icon, is_default) VALUES (?, ?, ?, ?, ?, 1)",
      ).bind(crypto.randomUUID(), userId, item.name, item.color, item.icon)),
    ]);
    return Response.json({ ok: true });
  }

  if (path === "/api/me" && method === "GET") {
    const result = await env.DB.prepare(
      "SELECT u.id, u.name, u.email, p.timezone FROM user u LEFT JOIN profiles p ON p.user_id = u.id WHERE u.id = ?",
    ).bind(userId).first();
    return result ? Response.json({ user: result }) : error("Account non trovato.", 404);
  }

  if (path === "/api/me" && method === "PATCH") {
    const body = await bodyOf(request);
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const timezone = typeof body?.timezone === "string" ? body.timezone : "UTC";
    if (name.length < 1 || name.length > 80) return error("Il nome deve contenere da 1 a 80 caratteri.");
    try { new Intl.DateTimeFormat("en", { timeZone: timezone }); } catch { return error("Fuso orario non valido."); }
    await env.DB.batch([
      env.DB.prepare("UPDATE user SET name = ?, updatedAt = ? WHERE id = ?").bind(name, Date.now(), userId),
      env.DB.prepare("INSERT INTO profiles (user_id, display_name, timezone) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET display_name = excluded.display_name, timezone = excluded.timezone, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')").bind(userId, name, timezone),
    ]);
    return Response.json({ ok: true });
  }

  if (path === "/api/categories" && method === "GET") {
    const { results } = await env.DB.prepare(
      "SELECT id, name, color, icon, is_default AS isDefault FROM categories WHERE user_id = ? AND archived_at IS NULL ORDER BY is_default DESC, name COLLATE NOCASE",
    ).bind(userId).all();
    return Response.json({ categories: results });
  }

  if (path === "/api/categories" && method === "POST") {
    const body = await bodyOf(request);
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const color = typeof body?.color === "string" ? body.color : "#87998a";
    const icon = typeof body?.icon === "string" ? body.icon : "circle";
    if (name.length < 1 || name.length > 48 || !/^#[\da-fA-F]{6}$/.test(color) || icon.length > 24) return error("Controlla nome, colore e icona della categoria.");
    const id = crypto.randomUUID();
    try {
      await env.DB.prepare("INSERT INTO categories (id, user_id, name, color, icon) VALUES (?, ?, ?, ?, ?)").bind(id, userId, name, color, icon).run();
    } catch { return error("Esiste già una categoria con questo nome.", 409); }
    return Response.json({ category: { id, name, color, icon, isDefault: 0 } }, { status: 201 });
  }

  const categoryMatch = path.match(/^\/api\/categories\/([\w-]+)$/);
  if (categoryMatch && method === "PATCH") {
    const body = await bodyOf(request);
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const color = typeof body?.color === "string" ? body.color : "#87998a";
    if (name.length < 1 || name.length > 48 || !/^#[\da-fA-F]{6}$/.test(color)) return error("Controlla nome e colore.");
    try {
      const result = await env.DB.prepare("UPDATE categories SET name = ?, color = ? WHERE id = ? AND user_id = ? AND archived_at IS NULL").bind(name, color, categoryMatch[1], userId).run();
      return result.meta.changes ? Response.json({ ok: true }) : error("Categoria non trovata.", 404);
    } catch { return error("Esiste già una categoria con questo nome.", 409); }
  }
  if (categoryMatch && method === "DELETE") {
    const category = await env.DB.prepare("SELECT id FROM categories WHERE id = ? AND user_id = ? AND archived_at IS NULL").bind(categoryMatch[1], userId).first();
    if (!category) return error("Categoria non trovata.", 404);
    await env.DB.batch([
      env.DB.prepare("UPDATE activities SET archived_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE category_id = ? AND user_id = ? AND archived_at IS NULL").bind(categoryMatch[1], userId),
      env.DB.prepare("UPDATE categories SET archived_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND user_id = ? AND archived_at IS NULL").bind(categoryMatch[1], userId),
    ]);
    return new Response(null, { status: 204 });
  }

  if (path === "/api/activities" && method === "GET") {
    const { results } = await env.DB.prepare(
      `SELECT a.id, a.name, a.description, a.category_id AS categoryId,
              c.name AS categoryName, c.color AS categoryColor
         FROM activities a JOIN categories c ON c.id = a.category_id AND c.user_id = a.user_id
        WHERE a.user_id = ? AND a.archived_at IS NULL AND c.archived_at IS NULL
        ORDER BY a.name COLLATE NOCASE`,
    ).bind(userId).all();
    return Response.json({ activities: results });
  }

  if (path === "/api/activities" && method === "POST") {
    const body = await bodyOf(request);
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const categoryId = typeof body?.categoryId === "string" ? body.categoryId : "";
    const description = typeof body?.description === "string" ? body.description.trim() : null;
    if (name.length < 1 || name.length > 80 || !categoryId || (description && description.length > 500)) return error("Controlla nome, categoria e descrizione.");
    const id = crypto.randomUUID();
    try {
      const result = await env.DB.prepare("INSERT INTO activities (id, user_id, category_id, name, description) SELECT ?, ?, id, ?, ? FROM categories WHERE id = ? AND user_id = ? AND archived_at IS NULL").bind(id, userId, name, description, categoryId, userId).run();
      if (!result.meta.changes) return error("Categoria non disponibile per questo account.", 404);
    } catch { return error("Categoria non disponibile per questo account.", 404); }
    return Response.json({ activity: { id, name, categoryId, description } }, { status: 201 });
  }

  const activityMatch = path.match(/^\/api\/activities\/([\w-]+)$/);
  if (activityMatch && method === "PATCH") {
    const body = await bodyOf(request);
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const description = typeof body?.description === "string" ? body.description.trim() : null;
    const categoryId = typeof body?.categoryId === "string" ? body.categoryId : "";
    if (name.length < 1 || name.length > 80 || !categoryId || (description && description.length > 500)) return error("Controlla nome, categoria e descrizione.");
    try {
      const result = await env.DB.prepare("UPDATE activities SET name = ?, description = ?, category_id = ? WHERE id = ? AND user_id = ? AND archived_at IS NULL AND EXISTS (SELECT 1 FROM categories WHERE id = ? AND user_id = ? AND archived_at IS NULL)").bind(name, description, categoryId, activityMatch[1], userId, categoryId, userId).run();
      return result.meta.changes ? Response.json({ ok: true }) : error("Attività o categoria non trovata.", 404);
    } catch { return error("Attività o categoria non disponibile per questo account.", 404); }
  }
  if (activityMatch && method === "DELETE") {
    const result = await env.DB.prepare("UPDATE activities SET archived_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND user_id = ? AND archived_at IS NULL").bind(activityMatch[1], userId).run();
    return result.meta.changes ? new Response(null, { status: 204 }) : error("Attività non trovata.", 404);
  }

  if (path === "/api/timer" && method === "GET") {
    const session = await env.DB.prepare(
      `SELECT t.id, t.activity_id AS activityId, t.status, t.started_at AS startedAt,
              t.current_started_at AS currentStartedAt, t.accumulated_seconds AS accumulatedSeconds,
              a.name AS activityName, c.name AS categoryName, c.color AS categoryColor
         FROM timer_sessions t JOIN activities a ON a.id = t.activity_id AND a.user_id = t.user_id
         JOIN categories c ON c.id = a.category_id AND c.user_id = a.user_id
        WHERE t.user_id = ? AND t.status IN ('running', 'paused') LIMIT 1`,
    ).bind(userId).first<{ id: string; activityId: string; status: string; startedAt: string; currentStartedAt: string | null; accumulatedSeconds: number; activityName: string; categoryName: string; categoryColor: string }>();
    return Response.json({ timer: session ? { ...session, elapsedSeconds: timerSeconds({ status: session.status, accumulated_seconds: session.accumulatedSeconds, current_started_at: session.currentStartedAt }) } : null });
  }

  if (path === "/api/timer/start" && method === "POST") {
    const body = await bodyOf(request);
    const activityId = typeof body?.activityId === "string" ? body.activityId : "";
    if (!activityId) return error("Scegli un'attività.");
    const active = await env.DB.prepare("SELECT id FROM timer_sessions WHERE user_id = ? AND status IN ('running', 'paused')").bind(userId).first();
    if (active) return error("Hai già un timer attivo o in pausa.", 409);
    const activity = await env.DB.prepare("SELECT id FROM activities WHERE id = ? AND user_id = ? AND archived_at IS NULL").bind(activityId, userId).first();
    if (!activity) return error("Attività non trovata.", 404);
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    try {
      await env.DB.prepare("INSERT INTO timer_sessions (id, user_id, activity_id, status, started_at, current_started_at) VALUES (?, ?, ?, 'running', ?, ?)").bind(id, userId, activityId, now, now).run();
    } catch { return error("Hai già un timer attivo o in pausa.", 409); }
    return Response.json({ id, status: "running", startedAt: now, elapsedSeconds: 0 }, { status: 201 });
  }

  const timerMatch = path.match(/^\/api\/timer\/([\w-]+)$/);
  if (timerMatch && method === "POST") {
    const body = await bodyOf(request);
    const action = body?.action;
    const timer = await env.DB.prepare("SELECT * FROM timer_sessions WHERE id = ? AND user_id = ?").bind(timerMatch[1], userId).first<{
      id: string; activity_id: string; status: string; started_at: string; current_started_at: string | null; accumulated_seconds: number;
    }>();
    if (!timer) return error("Timer non trovato.", 404);
    const now = new Date().toISOString();
    if (action === "pause" && timer.status === "running" && timer.current_started_at) {
      const elapsed = timerSeconds(timer);
      await env.DB.prepare("UPDATE timer_sessions SET status = 'paused', current_started_at = NULL, accumulated_seconds = ? WHERE id = ? AND user_id = ? AND status = 'running'").bind(elapsed, timer.id, userId).run();
      return Response.json({ status: "paused", elapsedSeconds: elapsed });
    }
    if (action === "resume" && timer.status === "paused") {
      await env.DB.prepare("UPDATE timer_sessions SET status = 'running', current_started_at = ? WHERE id = ? AND user_id = ? AND status = 'paused'").bind(now, timer.id, userId).run();
      return Response.json({ status: "running", elapsedSeconds: timer.accumulated_seconds });
    }
    if (action === "stop") {
      if (timer.status === "stopped") {
        const existing = await env.DB.prepare("SELECT id, duration_seconds AS durationSeconds FROM activity_entries WHERE timer_session_id = ? AND user_id = ?").bind(timer.id, userId).first();
        return existing ? Response.json({ entry: existing, alreadyStopped: true }) : error("Sessione timer non valida.", 409);
      }
      const seconds = timerSeconds(timer);
      const entryId = crypto.randomUUID();
      try {
        await env.DB.batch([
          env.DB.prepare("UPDATE timer_sessions SET status = 'stopped', current_started_at = NULL, accumulated_seconds = ?, stopped_at = ? WHERE id = ? AND user_id = ? AND status IN ('running', 'paused')").bind(seconds, now, timer.id, userId),
          env.DB.prepare("INSERT INTO activity_entries (id, user_id, activity_id, timer_session_id, started_at, ended_at, duration_seconds, source) VALUES (?, ?, ?, ?, ?, ?, ?, 'timer')").bind(entryId, userId, timer.activity_id, timer.id, timer.started_at, now, seconds),
        ]);
      } catch {
        const existing = await env.DB.prepare("SELECT id, duration_seconds AS durationSeconds FROM activity_entries WHERE timer_session_id = ? AND user_id = ?").bind(timer.id, userId).first();
        if (existing) return Response.json({ entry: existing, alreadyStopped: true });
        return error("Non è stato possibile fermare il timer.", 409);
      }
      return Response.json({ entry: { id: entryId, durationSeconds: seconds } });
    }
    return error("Azione timer non valida per lo stato corrente.", 409);
  }

  if (path === "/api/entries" && method === "GET") {
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") ?? 30) || 30));
    const { results } = await env.DB.prepare(
      `SELECT e.id, e.activity_id AS activityId, e.started_at AS startedAt, e.ended_at AS endedAt,
              e.duration_seconds AS durationSeconds, e.quantity, e.completed, e.note, e.source,
              a.name AS activityName, c.id AS categoryId, c.name AS categoryName, c.color AS categoryColor
         FROM activity_entries e JOIN activities a ON a.id = e.activity_id AND a.user_id = e.user_id
         JOIN categories c ON c.id = a.category_id AND c.user_id = a.user_id
        WHERE e.user_id = ? ORDER BY e.started_at DESC LIMIT ?`,
    ).bind(userId, limit).all();
    return Response.json({ entries: results });
  }

  if (path === "/api/entries" && method === "POST") {
    const body = await bodyOf(request);
    const activityId = typeof body?.activityId === "string" ? body.activityId : "";
    const startedAt = typeof body?.startedAt === "string" ? new Date(body.startedAt) : new Date();
    const durationSeconds = Number(body?.durationSeconds ?? 0);
    const quantity = body?.quantity == null ? null : Number(body.quantity);
    const completed = body?.completed === true;
    const note = typeof body?.note === "string" ? body.note.trim() : null;
    if (!activityId || Number.isNaN(startedAt.getTime()) || !Number.isInteger(durationSeconds) || durationSeconds < 0 || durationSeconds > 86400 || (quantity !== null && (!Number.isFinite(quantity) || quantity < 0)) || (note && note.length > 2000)) return error("Controlla i dati della registrazione.");
    const id = crypto.randomUUID();
    const endedAt = new Date(startedAt.getTime() + durationSeconds * 1000).toISOString();
    try {
      await env.DB.prepare("INSERT INTO activity_entries (id, user_id, activity_id, started_at, ended_at, duration_seconds, quantity, completed, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(id, userId, activityId, startedAt.toISOString(), endedAt, durationSeconds, quantity, completed ? 1 : 0, note).run();
    } catch { return error("Attività non disponibile per questo account.", 404); }
    return Response.json({ id }, { status: 201 });
  }
  const entryMatch = path.match(/^\/api\/entries\/([\w-]+)$/);
  if (entryMatch && method === "PATCH") {
    const body = await bodyOf(request);
    const activityId = typeof body?.activityId === "string" ? body.activityId : "";
    const startedAt = typeof body?.startedAt === "string" ? new Date(body.startedAt) : new Date(Number.NaN);
    const durationSeconds = Number(body?.durationSeconds ?? 0);
    const quantity = body?.quantity == null || body.quantity === "" ? null : Number(body.quantity);
    const completed = body?.completed === true;
    const note = typeof body?.note === "string" ? body.note.trim() : null;
    if (!activityId || Number.isNaN(startedAt.getTime()) || !Number.isInteger(durationSeconds) || durationSeconds < 0 || durationSeconds > 86400 || (quantity !== null && (!Number.isFinite(quantity) || quantity < 0)) || (note && note.length > 2000)) return error("Controlla i dati della registrazione.");
    const endedAt = new Date(startedAt.getTime() + durationSeconds * 1000).toISOString();
    try {
      const result = await env.DB.prepare("UPDATE activity_entries SET activity_id = ?, started_at = ?, ended_at = ?, duration_seconds = ?, quantity = ?, completed = ?, note = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND user_id = ? AND EXISTS (SELECT 1 FROM activities WHERE id = ? AND user_id = ? AND archived_at IS NULL)").bind(activityId, startedAt.toISOString(), endedAt, durationSeconds, quantity, completed ? 1 : 0, note, entryMatch[1], userId, activityId, userId).run();
      return result.meta.changes ? Response.json({ ok: true }) : error("Registrazione o attività non trovata.", 404);
    } catch { return error("Attività non disponibile per questo account.", 404); }
  }
  if (entryMatch && method === "DELETE") {
    const result = await env.DB.prepare("DELETE FROM activity_entries WHERE id = ? AND user_id = ?").bind(entryMatch[1], userId).run();
    return result.meta.changes ? new Response(null, { status: 204 }) : error("Registrazione non trovata.", 404);
  }

  if (path === "/api/goals" && method === "GET") {
    const profile = await env.DB.prepare("SELECT timezone FROM profiles WHERE user_id = ?").bind(userId).first<{ timezone: string }>();
    let timezone = profile?.timezone ?? "UTC";
    try { new Intl.DateTimeFormat("en", { timeZone: timezone }); } catch { timezone = "UTC"; }
    return Response.json({ goals: await goalsWithProgress(env, userId, localDateKey(new Date(), timezone), timezone) });
  }
  if (path === "/api/goals" && method === "POST") {
    const body = await bodyOf(request);
    const title = typeof body?.title === "string" ? body.title.trim() : "";
    const metric = body?.metric;
    const period = body?.period;
    const targetValue = Number(body?.targetValue);
    const activityId = typeof body?.activityId === "string" && body.activityId ? body.activityId : null;
    const categoryId = typeof body?.categoryId === "string" && body.categoryId ? body.categoryId : null;
    const startsOn = validDateKey(body?.startsOn) ? body.startsOn : null;
    const endsOn = body?.endsOn == null || body.endsOn === "" ? null : validDateKey(body.endsOn) ? body.endsOn : "invalid";
    if (title.length < 1 || title.length > 120 || !["duration_seconds", "frequency", "quantity"].includes(String(metric)) || !["daily", "weekly", "monthly", "custom"].includes(String(period)) || !Number.isFinite(targetValue) || targetValue <= 0 || (!activityId && !categoryId) || !startsOn || endsOn === "invalid" || (typeof endsOn === "string" && endsOn < startsOn) || (period === "custom" && !endsOn)) return error("Controlla i campi dell'obiettivo.");
    const id = crypto.randomUUID();
    try {
      await env.DB.prepare("INSERT INTO goals (id, user_id, title, metric, target_value, period, activity_id, category_id, starts_on, ends_on) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(id, userId, title, metric, targetValue, period, activityId, categoryId, startsOn, endsOn).run();
    } catch { return error("Attività o categoria non disponibile per questo account.", 404); }
    return Response.json({ id }, { status: 201 });
  }
  const goalMatch = path.match(/^\/api\/goals\/([\w-]+)$/);
  if (goalMatch && method === "DELETE") {
    const result = await env.DB.prepare("UPDATE goals SET is_active = 0 WHERE id = ? AND user_id = ? AND is_active = 1").bind(goalMatch[1], userId).run();
    return result.meta.changes ? new Response(null, { status: 204 }) : error("Obiettivo non trovato.", 404);
  }

  if (path === "/api/checkins" && method === "GET") {
    const date = url.searchParams.get("date");
    if (!date || !validDateKey(date)) return error("Data non valida.");
    const checkin = await env.DB.prepare("SELECT id, checkin_date AS date, energy, mood, focus, sleep_hours AS sleepHours, sleep_quality AS sleepQuality, stress, social_connection AS socialConnection, satisfaction, positive_note AS positiveNote, improvement_note AS improvementNote FROM daily_checkins WHERE user_id = ? AND checkin_date = ?").bind(userId, date).first();
    return Response.json({ checkin: checkin ?? null });
  }
  if (path === "/api/checkins" && method === "PUT") {
    const body = await bodyOf(request);
    if (!validDateKey(body?.date)) return error("Data non valida.");
    const fields = ["energy", "mood", "focus", "sleepQuality", "stress", "socialConnection", "satisfaction"] as const;
    const ratings = fields.map((field) => body[field] == null || body[field] === "" ? null : Number(body[field]));
    if (ratings.some((value) => value !== null && (!Number.isInteger(value) || value < 1 || value > 10))) return error("I valori del check-in devono essere da 1 a 10.");
    const sleepHours = body.sleepHours == null || body.sleepHours === "" ? null : Number(body.sleepHours);
    if (sleepHours !== null && (!Number.isFinite(sleepHours) || sleepHours < 0 || sleepHours > 24)) return error("Le ore di sonno devono essere tra 0 e 24.");
    const positiveNote = typeof body.positiveNote === "string" ? body.positiveNote.trim() : null;
    const improvementNote = typeof body.improvementNote === "string" ? body.improvementNote.trim() : null;
    if ((positiveNote?.length ?? 0) > 2000 || (improvementNote?.length ?? 0) > 2000) return error("Le note possono contenere al massimo 2000 caratteri.");
    const id = crypto.randomUUID();
    await env.DB.prepare(
      `INSERT INTO daily_checkins (id, user_id, checkin_date, energy, mood, focus, sleep_hours, sleep_quality, stress, social_connection, satisfaction, positive_note, improvement_note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, checkin_date) DO UPDATE SET energy = excluded.energy, mood = excluded.mood, focus = excluded.focus,
         sleep_hours = excluded.sleep_hours, sleep_quality = excluded.sleep_quality, stress = excluded.stress,
         social_connection = excluded.social_connection, satisfaction = excluded.satisfaction,
         positive_note = excluded.positive_note, improvement_note = excluded.improvement_note,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
    ).bind(id, userId, body.date, ratings[0], ratings[1], ratings[2], sleepHours, ratings[3], ratings[4], ratings[5], ratings[6], positiveNote, improvementNote).run();
    return Response.json({ ok: true });
  }

  if (path === "/api/dashboard" && method === "GET") {
    const profile = await env.DB.prepare("SELECT timezone FROM profiles WHERE user_id = ?").bind(userId).first<{ timezone: string }>();
    let timezone = profile?.timezone ?? "UTC";
    try { new Intl.DateTimeFormat("en", { timeZone: timezone }); } catch { timezone = "UTC"; }
    const date = localDateKey(new Date(), timezone);
    const start = zonedMidnight(date, timezone).toISOString();
    const next = new Date(`${date}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    const end = zonedMidnight(next.toISOString().slice(0, 10), timezone).toISOString();
    const weekStart = zonedMidnight(shiftDateKey(date, -6), timezone).toISOString();
    const summary = await env.DB.prepare(
      "SELECT COUNT(*) AS entryCount, SUM(completed) AS completedCount, SUM(duration_seconds) AS durationSeconds FROM activity_entries WHERE user_id = ? AND started_at >= ? AND started_at < ?",
    ).bind(userId, start, end).first<{ entryCount: number; completedCount: number | null; durationSeconds: number | null }>();
    const { results: categoryTime } = await env.DB.prepare(
      `SELECT c.id, c.name, c.color, SUM(e.duration_seconds) AS seconds
         FROM activity_entries e JOIN activities a ON a.id = e.activity_id AND a.user_id = e.user_id
         JOIN categories c ON c.id = a.category_id AND c.user_id = a.user_id
        WHERE e.user_id = ? AND e.started_at >= ? AND e.started_at < ?
        GROUP BY c.id, c.name, c.color ORDER BY seconds DESC`,
      ).bind(userId, start, end).all();
    const { results: weekEntries } = await env.DB.prepare(
      "SELECT started_at, duration_seconds FROM activity_entries WHERE user_id = ? AND started_at >= ? AND started_at < ? ORDER BY started_at",
    ).bind(userId, weekStart, end).all<{ started_at: string; duration_seconds: number }>();
    const daily = Array.from({ length: 7 }, (_, index) => {
      const day = shiftDateKey(date, index - 6);
      const matches = weekEntries.filter((entry) => localDateKey(new Date(entry.started_at), timezone) === day);
      return { date: day, seconds: matches.length ? matches.reduce((sum, entry) => sum + entry.duration_seconds, 0) : null, entryCount: matches.length };
    });
    const { results: recent } = await env.DB.prepare(
      `SELECT e.id, e.started_at AS startedAt, e.duration_seconds AS durationSeconds, e.completed,
              a.name AS activityName, c.name AS categoryName, c.color AS categoryColor
         FROM activity_entries e JOIN activities a ON a.id = e.activity_id AND a.user_id = e.user_id
         JOIN categories c ON c.id = a.category_id AND c.user_id = a.user_id
        WHERE e.user_id = ? ORDER BY e.started_at DESC LIMIT 5`,
    ).bind(userId).all();
    const checkin = await env.DB.prepare("SELECT id FROM daily_checkins WHERE user_id = ? AND checkin_date = ?").bind(userId, date).first();
    const activeTimer = await env.DB.prepare(
      `SELECT t.id, t.activity_id AS activityId, t.status, t.started_at AS startedAt,
              t.current_started_at AS currentStartedAt, t.accumulated_seconds AS accumulatedSeconds,
              a.name AS activityName, c.name AS categoryName, c.color AS categoryColor
         FROM timer_sessions t JOIN activities a ON a.id = t.activity_id AND a.user_id = t.user_id
         JOIN categories c ON c.id = a.category_id AND c.user_id = a.user_id
        WHERE t.user_id = ? AND t.status IN ('running', 'paused') LIMIT 1`,
    ).bind(userId).first();
    const goals = await goalsWithProgress(env, userId, date, timezone);
    return Response.json({ date, timezone, summary: { entryCount: summary?.entryCount ?? 0, completedCount: summary?.completedCount ?? 0, durationSeconds: summary?.entryCount ? summary.durationSeconds : null }, daily, categoryTime, recent, hasCheckin: Boolean(checkin), activeTimer, goals });
  }

  if (path === "/api/export" && method === "GET") {
    const [profile, categories, activities, entries, timers, goals, checkins] = await Promise.all([
      env.DB.prepare("SELECT display_name AS displayName, timezone FROM profiles WHERE user_id = ?").bind(userId).first(),
      env.DB.prepare("SELECT id, name, color, icon, created_at AS createdAt, archived_at AS archivedAt FROM categories WHERE user_id = ?").bind(userId).all(),
      env.DB.prepare("SELECT id, category_id AS categoryId, name, description, unit, created_at AS createdAt, archived_at AS archivedAt FROM activities WHERE user_id = ?").bind(userId).all(),
      env.DB.prepare("SELECT id, activity_id AS activityId, timer_session_id AS timerSessionId, started_at AS startedAt, ended_at AS endedAt, duration_seconds AS durationSeconds, quantity, completed, note, source FROM activity_entries WHERE user_id = ? ORDER BY started_at").bind(userId).all(),
      env.DB.prepare("SELECT id, activity_id AS activityId, status, started_at AS startedAt, stopped_at AS stoppedAt, accumulated_seconds AS accumulatedSeconds FROM timer_sessions WHERE user_id = ? ORDER BY started_at").bind(userId).all(),
      env.DB.prepare("SELECT id, title, metric, target_value AS targetValue, period, activity_id AS activityId, category_id AS categoryId, starts_on AS startsOn, ends_on AS endsOn, is_active AS isActive FROM goals WHERE user_id = ?").bind(userId).all(),
      env.DB.prepare("SELECT checkin_date AS date, energy, mood, focus, sleep_hours AS sleepHours, sleep_quality AS sleepQuality, stress, social_connection AS socialConnection, satisfaction, positive_note AS positiveNote, improvement_note AS improvementNote FROM daily_checkins WHERE user_id = ? ORDER BY checkin_date").bind(userId).all(),
    ]);
    return Response.json({ exportedAt: new Date().toISOString(), profile, categories: categories.results, activities: activities.results, entries: entries.results, timers: timers.results, goals: goals.results, checkins: checkins.results }, { headers: { "content-disposition": "attachment; filename=life-tracker-export.json" } });
  }

  if (path === "/api/account" && method === "DELETE") {
    await env.DB.prepare("DELETE FROM user WHERE id = ?").bind(userId).run();
    return Response.json({ ok: true });
  }

  return error("Endpoint non trovato.", 404);
}
