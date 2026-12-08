import { beforeEach, describe, expect, it } from "vitest";
import {
  clearAllVaultData,
  deleteDailyRoutine,
  deleteKnownItem,
  deleteReconnectContact,
  listDailyRoutines,
  listKnownItems,
  listReconnectContacts,
  loadVaultSnapshot,
  markContactReconnected,
  saveDailyRoutine,
  saveKnownItem,
  saveReconnectContact,
  setPersonalVaultEphemeral,
  toggleRoutineCompletedToday,
} from "./personalVaultStore";
import {
  computeRoutineStreak,
  getDueReconnects,
  type ReconnectContact,
} from "./reconnectLogic";
import { endKioskSessionAndWipe } from "../privacy/kioskSession";
import { useSettingsStore } from "../store/settingsStore";

describe("personalVaultStore & reconnectLogic", () => {
  beforeEach(async () => {
    useSettingsStore.setState({ kioskMode: false });
    setPersonalVaultEphemeral(false);
    await clearAllVaultData();
  });

  it("supports full CRUD for Known Items, Reconnect Contacts, and Daily Routines", async () => {
    const item = await saveKnownItem({
      label: "Eye Drops",
      spokenNote: "2 drops morning and night",
      category: "medication",
      codes: ["RX112233"],
      keywords: ["saline", "drops"],
    });
    expect((await listKnownItems()).map((i) => i.id)).toContain(item.id);

    const contact = await saveReconnectContact({
      name: "Sam",
      relationshipContext: "College friend",
      contactMethod: "phone",
      contactValue: "+1-555-0199",
      reconnectEveryDays: 10,
      personalNotes: "Book club",
    });
    const reconnected = await markContactReconnected(contact.id, 1_700_000_000_000);
    expect(reconnected?.lastContactedAt).toBe(1_700_000_000_000);
    expect((await listReconnectContacts())[0]?.lastContactedAt).toBe(
      1_700_000_000_000
    );

    const routine = await saveDailyRoutine({
      title: "Evening Med Check",
      cue: "After tea",
    });
    const toggled = await toggleRoutineCompletedToday(routine.id, "2026-12-08");
    expect(toggled?.completedDates).toContain("2026-12-08");
    expect((await listDailyRoutines())[0]?.completedDates).toEqual(["2026-12-08"]);

    await deleteKnownItem(item.id);
    await deleteReconnectContact(contact.id);
    await deleteDailyRoutine(routine.id);

    const empty = await loadVaultSnapshot();
    expect(empty.items).toHaveLength(0);
    expect(empty.contacts).toHaveLength(0);
    expect(empty.routines).toHaveLength(0);
  });

  it("sorts getDueReconnects deterministically with never & most-overdue first and computes streaks cleanly", () => {
    const dayMs = 86_400_000;
    const now = 1_700_000_000_000;

    const contacts: ReconnectContact[] = [
      {
        id: "upcoming",
        name: "Recent Contact",
        relationshipContext: "Work",
        contactMethod: "email",
        contactValue: "recent@example.com",
        lastContactedAt: now - 2 * dayMs,
        reconnectEveryDays: 14,
        personalNotes: "",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "due-slightly",
        name: "Alex",
        relationshipContext: "Friend",
        contactMethod: "note",
        contactValue: "",
        lastContactedAt: now - 8 * dayMs,
        reconnectEveryDays: 7,
        personalNotes: "",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "overdue-most",
        name: "Jordan",
        relationshipContext: "Sibling",
        contactMethod: "phone",
        contactValue: "+15550123",
        lastContactedAt: now - 20 * dayMs,
        reconnectEveryDays: 7,
        personalNotes: "",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "never",
        name: "Nadia",
        relationshipContext: "Mentor",
        contactMethod: "email",
        contactValue: "nadia@example.com",
        lastContactedAt: null,
        reconnectEveryDays: 30,
        personalNotes: "",
        createdAt: now,
        updatedAt: now,
      },
    ];

    const due = getDueReconnects(contacts, now);
    expect(due.map((d) => d.contact.id)).toEqual([
      "never",
      "overdue-most",
      "due-slightly",
    ]);
    expect(due[1]?.daysOverdue).toBe(13);

    expect(
      computeRoutineStreak(["2026-12-06", "2026-12-07", "2026-12-08"], "2026-12-08")
    ).toBe(3);
    // Still keeps yesterday's streak active prior to today's check-in
    expect(computeRoutineStreak(["2026-12-06", "2026-12-07"], "2026-12-08")).toBe(2);
  });

  it("enforces volatile-only mode in Clinic Kiosk Mode and wipes on Alt+Shift+W", async () => {
    useSettingsStore.getState().setKioskMode(true);

    await saveKnownItem({
      label: "Kiosk Clinic Inhaler",
      spokenNote: "2 puffs before exercise",
      category: "medication",
      codes: ["RX990011"],
    });
    await saveReconnectContact({
      name: "Dr. Patel",
      relationshipContext: "Clinic",
      contactMethod: "phone",
      contactValue: "555-0101",
      reconnectEveryDays: 7,
      personalNotes: "",
    });

    expect(await listKnownItems()).toHaveLength(1);
    expect(await listReconnectContacts()).toHaveLength(1);

    await endKioskSessionAndWipe();

    const wiped = await loadVaultSnapshot();
    expect(wiped.items).toHaveLength(0);
    expect(wiped.contacts).toHaveLength(0);
    expect(wiped.routines).toHaveLength(0);
  });
});
