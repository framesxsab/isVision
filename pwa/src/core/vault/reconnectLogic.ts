/**
 * Deterministic Reconnect Contacts & Daily Routine Helpers (100% offline).
 *
 * Frames everything strictly as user-owned local notes and gentle reminders —
 * zero cloud telemetry and zero guilt-tripping.
 */

export type ReconnectContactMethod = "email" | "phone" | "note";

export interface ReconnectContact {
  id: string;
  name: string;
  relationshipContext: string;
  contactMethod: ReconnectContactMethod;
  contactValue: string;
  lastContactedAt: number | null;
  reconnectEveryDays: number;
  personalNotes: string;
  createdAt: number;
  updatedAt: number;
}

export interface DueReconnectItem {
  contact: ReconnectContact;
  daysSinceLastContact: number | null;
  daysOverdue: number;
  status: "never" | "overdue" | "due_today";
}

export interface DailyRoutine {
  id: string;
  title: string;
  cue: string;
  completedDates: string[];
  createdAt: number;
  updatedAt: number;
}

const MS_PER_DAY = 86_400_000;

export function getLocalDateKey(now: Date | number = new Date()): string {
  const d = typeof now === "number" ? new Date(now) : now;
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function evaluateReconnectSchedule(
  contacts: ReconnectContact[],
  now: number = Date.now()
): Array<{
  contact: ReconnectContact;
  daysSinceLastContact: number | null;
  daysOverdue: number;
  status: "never" | "overdue" | "due_today" | "upcoming";
}> {
  return contacts.map((contact) => {
    const cadence = Math.max(1, Math.round(contact.reconnectEveryDays || 7));
    if (contact.lastContactedAt === null || !Number.isFinite(contact.lastContactedAt)) {
      return {
        contact,
        daysSinceLastContact: null,
        daysOverdue: cadence,
        status: "never" as const,
      };
    }

    const elapsedDays = Math.max(0, Math.floor((now - contact.lastContactedAt) / MS_PER_DAY));
    const daysOverdue = elapsedDays - cadence;

    if (daysOverdue > 0) {
      return {
        contact,
        daysSinceLastContact: elapsedDays,
        daysOverdue,
        status: "overdue" as const,
      };
    }

    if (daysOverdue === 0) {
      return {
        contact,
        daysSinceLastContact: elapsedDays,
        daysOverdue: 0,
        status: "due_today" as const,
      };
    }

    return {
      contact,
      daysSinceLastContact: elapsedDays,
      daysOverdue,
      status: "upcoming" as const,
    };
  });
}

export function getDueReconnects(
  contacts: ReconnectContact[],
  now: number = Date.now()
): DueReconnectItem[] {
  return evaluateReconnectSchedule(contacts, now)
    .filter(
      (entry): entry is DueReconnectItem =>
        entry.status === "never" ||
        entry.status === "overdue" ||
        entry.status === "due_today"
    )
    .sort((a, b) => {
      if (a.status === "never" && b.status !== "never") return -1;
      if (b.status === "never" && a.status !== "never") return 1;
      if (b.daysOverdue !== a.daysOverdue) return b.daysOverdue - a.daysOverdue;
      return a.contact.name.localeCompare(b.contact.name);
    });
}

export function buildReconnectDraft(contact: ReconnectContact): string {
  const firstName = contact.name.trim() || "friend";
  const contextClause = contact.personalNotes.trim()
    ? ` (${contact.personalNotes.trim()})`
    : "";
  return `Hi ${firstName}, thinking of you${contextClause} and wanted to check in and say hello when you have a free moment.`;
}

export function buildContactHandoffHref(contact: ReconnectContact): string | null {
  const value = contact.contactValue.trim();
  if (!value) return null;

  if (contact.contactMethod === "email") {
    const body = encodeURIComponent(buildReconnectDraft(contact));
    const subject = encodeURIComponent(`Checking in — ${contact.name.trim()}`);
    return `mailto:${encodeURIComponent(value)}?subject=${subject}&body=${body}`;
  }

  if (contact.contactMethod === "phone") {
    const cleanPhone = value.replace(/[^+\d*#]/g, "");
    return cleanPhone ? `tel:${cleanPhone}` : null;
  }

  return null;
}

function previousDateKey(dateKey: string): string {
  const parts = dateKey.split("-").map(Number);
  const y = parts[0] ?? 1970;
  const m = parts[1] ?? 1;
  const d = parts[2] ?? 1;
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() - 1);
  return getLocalDateKey(dt);
}

export function computeRoutineStreak(
  completedDates: string[],
  todayKey: string = getLocalDateKey()
): number {
  if (!Array.isArray(completedDates) || completedDates.length === 0) return 0;
  const set = new Set(completedDates);

  // If not yet checked in today, count active streak ending yesterday without penalty
  let cursor = set.has(todayKey) ? todayKey : previousDateKey(todayKey);
  let streak = 0;
  while (set.has(cursor)) {
    streak += 1;
    cursor = previousDateKey(cursor);
  }
  return streak;
}
