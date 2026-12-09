import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { PageShell, sectionCard } from "@/components/PageShell";
import { Button } from "@/components/Button";
import { useAnnounce } from "@/core/a11y/AriaLive";
import {
  formatFilenameForSpeech,
  normalizeForSpeech,
} from "@/core/a11y/speechTextNormalizer";
import { getNextRovingIndex } from "@/core/a11y/rovingFocus";
import { speechEngine } from "@/core/audio/SpeechEngine";
import { useSettingsStore } from "@/core/store/settingsStore";
import { KIOSK_WIPE_EVENT } from "@/core/privacy/kioskSession";
import {
  clearAllVaultData,
  createEmptyVaultSnapshot,
  deleteDailyRoutine,
  deleteKnownItem,
  deleteReconnectContact,
  loadVaultSnapshot,
  markContactReconnected,
  replaceVaultSnapshot,
  saveDailyRoutine,
  saveKnownItem,
  saveReconnectContact,
  toggleRoutineCompletedToday,
  VAULT_UPDATED_EVENT,
  type PersonalVaultSnapshot,
} from "@/core/vault/personalVaultStore";
import type { VaultItemCategory } from "@/core/vault/itemMatcher";
import {
  buildContactHandoffHref,
  buildReconnectDraft,
  computeRoutineStreak,
  getDueReconnects,
  getLocalDateKey,
  type ReconnectContact,
  type ReconnectContactMethod,
} from "@/core/vault/reconnectLogic";

type VaultTab = "items" | "contacts" | "routines";

const TABS: Array<{ id: VaultTab; label: string; testId: string }> = [
  { id: "items", label: "Known Items", testId: "vault-tab-items" },
  { id: "contacts", label: "Reconnect Contacts", testId: "vault-tab-contacts" },
  { id: "routines", label: "Daily Routines", testId: "vault-tab-routines" },
];

const CATEGORY_LABELS: Record<VaultItemCategory, string> = {
  medication: "Medication",
  document: "Document",
  household: "Household",
  personal: "Personal",
};

export default function PersonalVaultPage() {
  const announce = useAnnounce();
  const kioskMode = useSettingsStore((s) => s.kioskMode);
  const screenReaderMode = useSettingsStore((s) => s.screenReaderMode);
  const fontSize = useSettingsStore((s) => s.fontSize);

  const [activeTab, setActiveTab] = useState<VaultTab>("items");
  const [snapshot, setSnapshot] = useState<PersonalVaultSnapshot>(() =>
    createEmptyVaultSnapshot()
  );
  const [loading, setLoading] = useState(true);
  const tabRefs = useRef<Record<VaultTab, HTMLButtonElement | null>>({
    items: null,
    contacts: null,
    routines: null,
  });

  // Known Item form state
  const [itemLabel, setItemLabel] = useState("");
  const [itemNote, setItemNote] = useState("");
  const [itemCategory, setItemCategory] = useState<VaultItemCategory>("medication");
  const [itemCodes, setItemCodes] = useState("");
  const [itemKeywords, setItemKeywords] = useState("");
  const [itemError, setItemError] = useState<string | null>(null);

  // Reconnect Contact form state
  const [contactName, setContactName] = useState("");
  const [contactRelation, setContactRelation] = useState("");
  const [contactMethod, setContactMethod] = useState<ReconnectContactMethod>("email");
  const [contactValue, setContactValue] = useState("");
  const [contactCadence, setContactCadence] = useState("14");
  const [contactNotes, setContactNotes] = useState("");
  const [contactError, setContactError] = useState<string | null>(null);
  const [draftEdits, setDraftEdits] = useState<Record<string, string>>({});

  // Daily Routine form state
  const [routineTitle, setRoutineTitle] = useState("");
  const [routineCue, setRoutineCue] = useState("");
  const [routineError, setRoutineError] = useState<string | null>(null);

  // Encrypted Backup / Restore state
  const [exportPassphrase, setExportPassphrase] = useState("");
  const [restorePassphrase, setRestorePassphrase] = useState("");
  const [restoreFileText, setRestoreFileText] = useState("");
  const [restoreFileName, setRestoreFileName] = useState("");
  const [backupActivity, setBackupActivity] = useState<"idle" | "encrypting" | "decrypting">(
    "idle"
  );
  const backupBusy = backupActivity !== "idle";
  const [backupStatus, setBackupStatus] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);

  const refreshVault = useCallback(async () => {
    try {
      const next = await loadVaultSnapshot();
      setSnapshot(next);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshVault();

    function handleVaultEvent() {
      void refreshVault();
    }
    function handleWipeEvent() {
      setSnapshot(createEmptyVaultSnapshot());
      setDraftEdits({});
      setBackupStatus("Clinic Kiosk wipe cleared volatile vault memory.");
      setBackupError(null);
    }

    window.addEventListener(VAULT_UPDATED_EVENT, handleVaultEvent);
    window.addEventListener(KIOSK_WIPE_EVENT, handleWipeEvent);
    return () => {
      window.removeEventListener(VAULT_UPDATED_EVENT, handleVaultEvent);
      window.removeEventListener(KIOSK_WIPE_EVENT, handleWipeEvent);
    };
  }, [refreshVault]);

  const sortedItems = useMemo(
    () => [...snapshot.items].sort((a, b) => b.updatedAt - a.updatedAt),
    [snapshot.items]
  );

  const sortedContacts = useMemo(
    () => [...snapshot.contacts].sort((a, b) => b.updatedAt - a.updatedAt),
    [snapshot.contacts]
  );

  const dueReconnects = useMemo(
    () => getDueReconnects(snapshot.contacts),
    [snapshot.contacts]
  );

  const todayKey = getLocalDateKey();
  const sortedRoutines = useMemo(
    () => [...snapshot.routines].sort((a, b) => a.createdAt - b.createdAt),
    [snapshot.routines]
  );

  function speakIfAllowed(text: string) {
    const clean = normalizeForSpeech(text);
    if (!clean) return;
    announce(clean, "polite");
    if (!screenReaderMode) {
      speechEngine.interrupt(clean);
    }
  }

  function handleTabKeyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    const nextIndex = getNextRovingIndex(e.key, index, TABS.length);
    if (nextIndex === null) return;
    const targetTab = TABS[nextIndex];
    if (!targetTab) return;
    e.preventDefault();
    setActiveTab(targetTab.id);
    tabRefs.current[targetTab.id]?.focus();
  }

  async function handleAddKnownItem(e: React.FormEvent) {
    e.preventDefault();
    setItemError(null);
    if (!itemLabel.trim()) {
      setItemError("Please enter a label for this item.");
      announce("Please enter a label for this item.", "assertive");
      return;
    }
    try {
      const codes = itemCodes
        .split(/[\s,;]+/)
        .map((c) => c.trim())
        .filter(Boolean);
      const keywords = itemKeywords
        .split(/[,\n;]+/)
        .map((k) => k.trim())
        .filter(Boolean);

      const saved = await saveKnownItem({
        label: itemLabel,
        spokenNote: itemNote,
        category: itemCategory,
        codes,
        keywords,
        ocrSampleText: itemKeywords,
      });
      setItemLabel("");
      setItemNote("");
      setItemCodes("");
      setItemKeywords("");
      announce(`Saved ${saved.label} to your personal item vault.`, "polite");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not save item.";
      setItemError(msg);
      announce(msg, "assertive");
    }
  }

  async function handleDeleteKnownItem(id: string, label: string) {
    await deleteKnownItem(id);
    announce(`Removed ${label} from your personal item vault.`, "polite");
  }

  async function handleAddContact(e: React.FormEvent) {
    e.preventDefault();
    setContactError(null);
    if (!contactName.trim()) {
      setContactError("Please enter a contact name.");
      announce("Please enter a contact name.", "assertive");
      return;
    }
    try {
      const days = Number(contactCadence);
      const saved = await saveReconnectContact({
        name: contactName,
        relationshipContext: contactRelation,
        contactMethod,
        contactValue,
        lastContactedAt: null,
        reconnectEveryDays: Number.isFinite(days) && days >= 1 ? days : 14,
        personalNotes: contactNotes,
      });
      setContactName("");
      setContactRelation("");
      setContactValue("");
      setContactNotes("");
      announce(`Added ${saved.name} to Reconnect Contacts.`, "polite");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not save contact.";
      setContactError(msg);
      announce(msg, "assertive");
    }
  }

  async function handleMarkReconnected(contact: ReconnectContact) {
    await markContactReconnected(contact.id);
    announce(`Marked ${contact.name} as reconnected today.`, "polite");
  }

  async function handleCopyDraft(contact: ReconnectContact) {
    const draft = draftEdits[contact.id] ?? buildReconnectDraft(contact);
    try {
      await navigator.clipboard.writeText(draft);
      announce(`Copied check-in message draft for ${contact.name}.`, "polite");
    } catch {
      announce("Clipboard copy unavailable. You can copy from the draft text box.", "polite");
    }
  }

  async function handleAddRoutine(e: React.FormEvent) {
    e.preventDefault();
    setRoutineError(null);
    if (!routineTitle.trim()) {
      setRoutineError("Please enter a routine title.");
      announce("Please enter a routine title.", "assertive");
      return;
    }
    try {
      const saved = await saveDailyRoutine({
        title: routineTitle,
        cue: routineCue,
      });
      setRoutineTitle("");
      setRoutineCue("");
      announce(`Added daily routine: ${saved.title}.`, "polite");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not save routine.";
      setRoutineError(msg);
      announce(msg, "assertive");
    }
  }

  async function handleToggleRoutine(id: string, title: string) {
    const updated = await toggleRoutineCompletedToday(id, todayKey);
    if (updated) {
      const done = updated.completedDates.includes(todayKey);
      announce(
        done
          ? `Checked in for ${title} today.`
          : `Unchecked ${title} for today.`,
        "polite"
      );
    }
  }

  async function handleExportBackup() {
    setBackupError(null);
    setBackupStatus(null);
    setBackupActivity("encrypting");
    try {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const { encryptVaultBackup, VAULT_BACKUP_FILE_EXTENSION } = await import(
        "@/core/vault/vaultCrypto"
      );
      const current = await loadVaultSnapshot();
      const envelope = await encryptVaultBackup(current, exportPassphrase);
      const jsonText = JSON.stringify(envelope, null, 2);

      const blob = new Blob([jsonText], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `isvision-vault-${todayKey}${VAULT_BACKUP_FILE_EXTENSION}`;
      a.click();
      URL.revokeObjectURL(url);

      const msg = `Exported encrypted vault backup (${current.items.length} items, ${current.contacts.length} contacts, ${current.routines.length} routines).`;
      setBackupStatus(msg);
      announce(msg, "polite");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Encrypted export failed.";
      setBackupError(msg);
      announce(msg, "assertive");
    } finally {
      setBackupActivity("idle");
    }
  }

  async function handleRestoreFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    setBackupError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    setRestoreFileName(file.name);
    const text = await file.text();
    setRestoreFileText(text);
    announce(
      `Loaded backup file ${formatFilenameForSpeech(file.name)}. Enter passphrase to restore.`,
      "polite"
    );
  }

  async function handleRestoreBackup() {
    setBackupError(null);
    setBackupStatus(null);
    if (!restoreFileText.trim()) {
      const msg = "Select an encrypted .isv-vault.json backup file first.";
      setBackupError(msg);
      announce(msg, "assertive");
      return;
    }

    setBackupActivity("decrypting");
    try {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const { decryptVaultBackup } = await import("@/core/vault/vaultCrypto");
      const restoredSnapshot = await decryptVaultBackup(
        restoreFileText,
        restorePassphrase
      );
      await replaceVaultSnapshot(restoredSnapshot);
      setRestorePassphrase("");

      const msg = `Restored encrypted backup (${restoredSnapshot.items.length} items, ${restoredSnapshot.contacts.length} contacts, ${restoredSnapshot.routines.length} routines).`;
      setBackupStatus(msg);
      announce(msg, "polite");
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Could not restore encrypted backup. Existing vault data was left unchanged.";
      setBackupError(msg);
      announce(msg, "assertive");
    } finally {
      setBackupActivity("idle");
    }
  }

  return (
    <PageShell
      title="Personal Vault"
      accent="amber"
      headerRight={
        <span aria-hidden="true" className="text-xs font-mono text-stone-300">
          {snapshot.items.length} items · {snapshot.contacts.length} contacts
        </span>
      }
    >
      <div className="max-w-3xl mx-auto w-full px-4 sm:px-6 py-5 space-y-6">
        {/* Strict Honesty & On-Device Notice */}
        <section
          aria-label="Personal Vault privacy notice"
          className="rounded-xl border border-surface-border bg-surface-1 p-4 text-sm text-stone-300 leading-relaxed"
        >
          <p className="font-semibold text-stone-100">
            100% On-Device Personal Notes, Reconnect Reminders &amp; Daily Check-ins
          </p>
          <p className="text-xs text-stone-300 mt-1">
            All tags, barcodes/Rx keywords, contacts, and routines here are strictly user-authored notes stored locally in IndexedDB on this device. isVision never uses biometric face recognition, cloud profiling, or automated medical diagnosis.
          </p>
        </section>

        {kioskMode && (
          <div
            data-testid="vault-kiosk-notice"
            role="region"
            aria-label="Clinic Kiosk Mode notice"
            className="rounded-xl border border-amber-500/40 bg-amber-950/35 p-4 text-sm text-amber-100"
          >
            <p className="font-semibold text-amber-50">
              Clinic Kiosk Mode Active — Zero-Persistence Vault
            </p>
            <p className="text-xs text-amber-200 mt-1 leading-relaxed">
              Persistent IndexedDB writes are disabled. Items or contacts added in this session live strictly in volatile memory and are wiped immediately on{" "}
              <kbd className="px-1.5 py-0.5 rounded bg-surface-3 border border-surface-border font-mono text-stone-100">
                Alt+Shift+W
              </kbd>
              .
            </p>
          </div>
        )}

        {/* Accessible 3-Tab Hub */}
        <div>
          <div
            role="tablist"
            aria-label="Personal Vault sections"
            className="flex flex-wrap gap-2"
          >
            {TABS.map((tab, idx) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabRefs.current[tab.id] = el;
                  }}
                  id={`tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`tabpanel-${tab.id}`}
                  tabIndex={selected ? 0 : -1}
                  data-testid={tab.testId}
                  onClick={() => {
                    setActiveTab(tab.id);
                    announce(`${tab.label} tab selected.`, "polite");
                  }}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                  className={`min-h-touch px-4 py-2 rounded-xl text-sm font-medium border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0 ${
                    selected
                      ? "bg-surface-3 border-amber-400/60 text-amber-200 font-semibold"
                      : "bg-surface-2 border-surface-border text-stone-200 hover:bg-surface-3"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Tab Panel 1: Known Items (Lookup-First) */}
          {activeTab === "items" && (
            <div
              id="tabpanel-items"
              role="tabpanel"
              aria-labelledby="tab-items"
              className="mt-4 space-y-4"
            >
              <section className={sectionCard} aria-labelledby="saved-items-heading">
                <h2 id="saved-items-heading" className="text-base font-semibold text-stone-100 mb-3">
                  Saved Known Items ({sortedItems.length})
                </h2>
                {loading ? (
                  <p className="text-sm text-stone-300">Loading saved items...</p>
                ) : sortedItems.length === 0 ? (
                  <p className="text-sm text-stone-300">
                    No known items saved yet. Add a medication bottle, ID card keyword, or household item below, or save directly from AI Vision OCR results.
                  </p>
                ) : (
                  <ul className="space-y-3" data-testid="vault-items-list">
                    {sortedItems.map((item) => (
                      <li
                        key={item.id}
                        className="rounded-xl bg-surface-2/80 border border-surface-border p-3.5 space-y-2"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div style={{ fontSize: `${fontSize}px` }} className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[1em] font-semibold text-stone-50">
                                {item.label}
                              </span>
                              <span className="text-xs px-2 py-0.5 rounded-full bg-surface-3 border border-surface-border text-stone-200">
                                {CATEGORY_LABELS[item.category]}
                              </span>
                            </div>
                            {item.spokenNote && (
                              <p className="text-[0.95em] text-stone-200 mt-1 leading-relaxed">
                                {item.spokenNote}
                              </p>
                            )}
                          </div>
                          <div className="flex gap-2 shrink-0">
                            <Button
                              type="button"
                              variant="secondary"
                              onClick={() =>
                                speakIfAllowed(
                                  `${item.label}. ${item.spokenNote || CATEGORY_LABELS[item.category]}`
                                )
                              }
                              className="text-xs"
                            >
                              Read Aloud
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              onClick={() => void handleDeleteKnownItem(item.id, item.label)}
                              aria-label={`Delete ${item.label}`}
                              className="text-xs text-rose-200 hover:text-rose-100"
                            >
                              Delete
                            </Button>
                          </div>
                        </div>
                        {(item.codes.length > 0 || item.keywords.length > 0) && (
                          <p aria-hidden="true" className="text-xs text-stone-300 font-mono">
                            {item.codes.length > 0 && `Codes: ${item.codes.join(", ")}`}
                            {item.codes.length > 0 && item.keywords.length > 0 && " · "}
                            {item.keywords.length > 0 &&
                              `Keywords: ${item.keywords.join(", ")}`}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className={sectionCard} aria-labelledby="add-item-heading">
                <h2 id="add-item-heading" className="text-base font-semibold text-stone-100 mb-3">
                  Add Known Item Tag
                </h2>
                <form onSubmit={handleAddKnownItem} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="vault-item-label"
                        className="block text-xs font-medium text-stone-200 mb-1"
                      >
                        Item Label *
                      </label>
                      <input
                        id="vault-item-label"
                        type="text"
                        value={itemLabel}
                        onChange={(e) => setItemLabel(e.target.value)}
                        placeholder="e.g. Blood Pressure Tablet"
                        data-testid="vault-item-label-input"
                        className="w-full min-h-touch rounded-lg bg-surface-2 border border-surface-border px-3 py-2 text-sm text-stone-100 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-primary-400"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="vault-item-category"
                        className="block text-xs font-medium text-stone-200 mb-1"
                      >
                        Category
                      </label>
                      <select
                        id="vault-item-category"
                        value={itemCategory}
                        onChange={(e) => setItemCategory(e.target.value as VaultItemCategory)}
                        data-testid="vault-item-category-select"
                        className="w-full min-h-touch rounded-lg bg-surface-2 border border-surface-border px-3 py-2 text-sm text-stone-100 focus:outline-none focus:ring-2 focus:ring-primary-400"
                      >
                        <option value="medication">Medication</option>
                        <option value="document">Document</option>
                        <option value="household">Household</option>
                        <option value="personal">Personal</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="vault-item-note"
                      className="block text-xs font-medium text-stone-200 mb-1"
                    >
                      Spoken Personal Note (announced when matched in AI Vision)
                    </label>
                    <input
                      id="vault-item-note"
                      type="text"
                      value={itemNote}
                      onChange={(e) => setItemNote(e.target.value)}
                      placeholder="e.g. Take 1 tablet after dinner with water"
                      data-testid="vault-item-note-input"
                      className="w-full min-h-touch rounded-lg bg-surface-2 border border-surface-border px-3 py-2 text-sm text-stone-100 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-primary-400"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="vault-item-codes"
                        className="block text-xs font-medium text-stone-200 mb-1"
                      >
                        Rx / Barcode / Serial Numbers (optional, comma-separated)
                      </label>
                      <input
                        id="vault-item-codes"
                        type="text"
                        value={itemCodes}
                        onChange={(e) => setItemCodes(e.target.value)}
                        placeholder="e.g. RX482910, 036000291452"
                        data-testid="vault-item-codes-input"
                        className="w-full min-h-touch rounded-lg bg-surface-2 border border-surface-border px-3 py-2 text-sm text-stone-100 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-primary-400"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="vault-item-keywords"
                        className="block text-xs font-medium text-stone-200 mb-1"
                      >
                        OCR Keywords / Bottle Text (optional)
                      </label>
                      <input
                        id="vault-item-keywords"
                        type="text"
                        value={itemKeywords}
                        onChange={(e) => setItemKeywords(e.target.value)}
                        placeholder="e.g. Lisinopril 10mg, Evening Blue Cap"
                        data-testid="vault-item-keywords-input"
                        className="w-full min-h-touch rounded-lg bg-surface-2 border border-surface-border px-3 py-2 text-sm text-stone-100 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-primary-400"
                      />
                    </div>
                  </div>

                  {itemError && (
                    <p role="alert" className="text-xs text-rose-300">
                      {itemError}
                    </p>
                  )}

                  <button
                    type="submit"
                    data-testid="vault-save-item-btn"
                    className="min-h-touch px-4 py-2 rounded-xl text-sm font-semibold bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0 transition-colors"
                  >
                    Save Known Item
                  </button>
                </form>
              </section>
            </div>
          )}

          {/* Tab Panel 2: Reconnect Contacts (Lookup-First) */}
          {activeTab === "contacts" && (
            <div
              id="tabpanel-contacts"
              role="tabpanel"
              aria-labelledby="tab-contacts"
              className="mt-4 space-y-4"
            >
              {dueReconnects.length > 0 && (
                <section
                  aria-labelledby="due-reconnects-heading"
                  data-testid="vault-due-reconnects"
                  className="rounded-2xl border border-amber-500/40 bg-amber-950/25 p-4 space-y-2.5"
                >
                  <h2
                    id="due-reconnects-heading"
                    className="text-sm font-semibold uppercase tracking-[0.16em] text-amber-200"
                  >
                    Gentle Reconnect Nudges ({dueReconnects.length})
                  </h2>
                  <ul className="space-y-2">
                    {dueReconnects.map((entry) => (
                      <li
                        key={entry.contact.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-2/80 border border-surface-border px-3 py-2 text-sm"
                      >
                        <div style={{ fontSize: `${fontSize}px` }}>
                          <span className="text-[1em] font-semibold text-stone-100">
                            {entry.contact.name}
                          </span>
                          <span className="text-xs text-amber-200 ml-2">
                            {entry.status === "never"
                              ? "Ready for first check-in"
                              : entry.status === "due_today"
                                ? "Due today"
                                : `${entry.daysOverdue} day${entry.daysOverdue === 1 ? "" : "s"} past ${entry.contact.reconnectEveryDays}d cadence`}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleMarkReconnected(entry.contact)}
                          className="min-h-touch px-3 py-1.5 rounded-lg text-xs font-semibold bg-surface-3 hover:bg-surface-4 border border-amber-400/50 text-amber-200"
                        >
                          Mark Reconnected Today
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <section className={sectionCard} aria-labelledby="saved-contacts-heading">
                <h2 id="saved-contacts-heading" className="text-base font-semibold text-stone-100 mb-3">
                  Saved Contacts ({sortedContacts.length})
                </h2>
                {sortedContacts.length === 0 ? (
                  <p className="text-sm text-stone-300">
                    No contacts added yet. Add someone below for a gentle reminder to stay in touch.
                  </p>
                ) : (
                  <ul className="space-y-3" data-testid="vault-contacts-list">
                    {sortedContacts.map((contact) => {
                      const href = buildContactHandoffHref(contact);
                      const draft = draftEdits[contact.id] ?? buildReconnectDraft(contact);
                      return (
                        <li
                          key={contact.id}
                          className="rounded-xl bg-surface-2/80 border border-surface-border p-3.5 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div style={{ fontSize: `${fontSize}px` }} className="min-w-0 flex-1">
                              <p className="text-[1em] font-semibold text-stone-100">
                                {contact.name}
                                {contact.relationshipContext && (
                                  <span className="font-normal text-xs text-stone-300 ml-2">
                                    {contact.relationshipContext}
                                  </span>
                                )}
                              </p>
                              <p className="text-xs text-stone-300 mt-0.5">
                                Cadence: every {contact.reconnectEveryDays} days ·{" "}
                                {contact.lastContactedAt
                                  ? `Last contacted: ${getLocalDateKey(contact.lastContactedAt)}`
                                  : "No check-in logged yet"}
                              </p>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => void handleMarkReconnected(contact)}
                                data-testid={`mark-reconnected-${contact.id}`}
                                className="min-h-touch px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-800 hover:bg-emerald-700 border border-emerald-400 text-white"
                              >
                                Mark Reconnected Today
                              </button>
                              <Button
                                type="button"
                                variant="ghost"
                                onClick={() => {
                                  void deleteReconnectContact(contact.id).then(() => {
                                    announce(`Removed ${contact.name} from contacts.`, "polite");
                                  });
                                }}
                                aria-label={`Delete contact ${contact.name}`}
                                className="text-xs text-rose-200 hover:text-rose-100"
                              >
                                Delete
                              </Button>
                            </div>
                          </div>

                          <div>
                            <label
                              htmlFor={`draft-${contact.id}`}
                              className="block text-xs text-stone-300 mb-1"
                            >
                              Editable Check-in Draft
                            </label>
                            <textarea
                              id={`draft-${contact.id}`}
                              rows={2}
                              value={draft}
                              style={{ fontSize: `${fontSize}px` }}
                              onChange={(e) =>
                                setDraftEdits((prev) => ({
                                  ...prev,
                                  [contact.id]: e.target.value,
                                }))
                              }
                              className="w-full rounded-lg bg-surface-1 border border-surface-border px-3 py-2 text-stone-100 leading-relaxed focus:outline-none focus:ring-2 focus:ring-primary-400"
                            />
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              type="button"
                              variant="secondary"
                              onClick={() => void handleCopyDraft(contact)}
                              className="text-xs"
                            >
                              Copy Draft
                            </Button>
                            {href && (
                              <a
                                href={href}
                                className="min-h-touch inline-flex items-center px-3 py-1.5 rounded-lg text-xs font-medium bg-surface-3 hover:bg-surface-2 border border-surface-border text-stone-100 underline"
                              >
                                {contact.contactMethod === "email"
                                  ? "Open Email Draft"
                                  : "Call Phone Number"}
                              </a>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              <section className={sectionCard} aria-labelledby="add-contact-heading">
                <h2 id="add-contact-heading" className="text-base font-semibold text-stone-100 mb-3">
                  Add Reconnect Contact
                </h2>
                <form onSubmit={handleAddContact} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="vault-contact-name"
                        className="block text-xs font-medium text-stone-200 mb-1"
                      >
                        Name *
                      </label>
                      <input
                        id="vault-contact-name"
                        type="text"
                        value={contactName}
                        onChange={(e) => setContactName(e.target.value)}
                        placeholder="e.g. Aunt Maya"
                        data-testid="vault-contact-name-input"
                        className="w-full min-h-touch rounded-lg bg-surface-2 border border-surface-border px-3 py-2 text-sm text-stone-100 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-primary-400"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="vault-contact-relation"
                        className="block text-xs font-medium text-stone-200 mb-1"
                      >
                        Relationship / Context
                      </label>
                      <input
                        id="vault-contact-relation"
                        type="text"
                        value={contactRelation}
                        onChange={(e) => setContactRelation(e.target.value)}
                        placeholder="e.g. Family · Weekend tea buddy"
                        data-testid="vault-contact-relation-input"
                        className="w-full min-h-touch rounded-lg bg-surface-2 border border-surface-border px-3 py-2 text-sm text-stone-100 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-primary-400"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label
                        htmlFor="vault-contact-method"
                        className="block text-xs font-medium text-stone-200 mb-1"
                      >
                        Contact Method
                      </label>
                      <select
                        id="vault-contact-method"
                        value={contactMethod}
                        onChange={(e) =>
                          setContactMethod(e.target.value as ReconnectContactMethod)
                        }
                        data-testid="vault-contact-method-select"
                        className="w-full min-h-touch rounded-lg bg-surface-2 border border-surface-border px-3 py-2 text-sm text-stone-100 focus:outline-none focus:ring-2 focus:ring-primary-400"
                      >
                        <option value="email">Email (mailto:)</option>
                        <option value="phone">Phone (tel:)</option>
                        <option value="note">Note / Copy Draft only</option>
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="vault-contact-value"
                        className="block text-xs font-medium text-stone-200 mb-1"
                      >
                        Email or Phone (optional)
                      </label>
                      <input
                        id="vault-contact-value"
                        type="text"
                        value={contactValue}
                        onChange={(e) => setContactValue(e.target.value)}
                        placeholder="maya@example.com or +1-555-0100"
                        data-testid="vault-contact-value-input"
                        className="w-full min-h-touch rounded-lg bg-surface-2 border border-surface-border px-3 py-2 text-sm text-stone-100 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-primary-400"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="vault-contact-cadence"
                        className="block text-xs font-medium text-stone-200 mb-1"
                      >
                        Check-in Every (days)
                      </label>
                      <input
                        id="vault-contact-cadence"
                        type="number"
                        min={1}
                        max={365}
                        value={contactCadence}
                        onChange={(e) => setContactCadence(e.target.value)}
                        data-testid="vault-contact-cadence-input"
                        className="w-full min-h-touch rounded-lg bg-surface-2 border border-surface-border px-3 py-2 text-sm text-stone-100 focus:outline-none focus:ring-2 focus:ring-primary-400"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="vault-contact-notes"
                      className="block text-xs font-medium text-stone-200 mb-1"
                    >
                      Conversation Note (optional)
                    </label>
                    <input
                      id="vault-contact-notes"
                      type="text"
                      value={contactNotes}
                      onChange={(e) => setContactNotes(e.target.value)}
                      placeholder="e.g. Ask how the garden tomatoes turned out"
                      data-testid="vault-contact-notes-input"
                      className="w-full min-h-touch rounded-lg bg-surface-2 border border-surface-border px-3 py-2 text-sm text-stone-100 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-primary-400"
                    />
                  </div>

                  {contactError && (
                    <p role="alert" className="text-xs text-rose-300">
                      {contactError}
                    </p>
                  )}

                  <button
                    type="submit"
                    data-testid="vault-save-contact-btn"
                    className="min-h-touch px-4 py-2 rounded-xl text-sm font-semibold bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0 transition-colors"
                  >
                    Save Reconnect Contact
                  </button>
                </form>
              </section>
            </div>
          )}

          {/* Tab Panel 3: Daily Routines (Lookup-First) */}
          {activeTab === "routines" && (
            <div
              id="tabpanel-routines"
              role="tabpanel"
              aria-labelledby="tab-routines"
              className="mt-4 space-y-4"
            >
              <section className={sectionCard} aria-labelledby="saved-routines-heading">
                <h2 id="saved-routines-heading" className="text-base font-semibold text-stone-100 mb-3">
                  Today&apos;s Check-Ins ({todayKey})
                </h2>
                {sortedRoutines.length === 0 ? (
                  <p className="text-sm text-stone-300">
                    No routines added yet. Create a gentle daily checklist item below — streaks count steady days without penalty or pressure.
                  </p>
                ) : (
                  <ul className="space-y-2.5" data-testid="vault-routines-list">
                    {sortedRoutines.map((routine) => {
                      const doneToday = routine.completedDates.includes(todayKey);
                      const streak = computeRoutineStreak(routine.completedDates, todayKey);
                      return (
                        <li
                          key={routine.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface-2/80 border border-surface-border p-3.5"
                        >
                          <div style={{ fontSize: `${fontSize}px` }} className="min-w-0 flex-1">
                            <p className="text-[1em] font-semibold text-stone-100">
                              {routine.title}
                            </p>
                            <p className="text-xs text-stone-300 mt-0.5">
                              {routine.cue ? `${routine.cue} · ` : ""}
                              Local streak: {streak} day{streak === 1 ? "" : "s"}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              aria-pressed={doneToday}
                              data-testid={`toggle-routine-${routine.id}`}
                              onClick={() => void handleToggleRoutine(routine.id, routine.title)}
                              className={`min-h-touch px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                                doneToday
                                  ? "bg-emerald-800 hover:bg-emerald-700 border-emerald-400 text-white"
                                  : "bg-surface-3 hover:bg-surface-4 border-amber-400/50 text-amber-200"
                              }`}
                            >
                              {doneToday ? "Done Today" : "Check In Today"}
                            </button>
                            <Button
                              type="button"
                              variant="ghost"
                              onClick={() => {
                                void deleteDailyRoutine(routine.id).then(() => {
                                  announce(`Removed routine ${routine.title}.`, "polite");
                                });
                              }}
                              aria-label={`Delete routine ${routine.title}`}
                              className="text-xs text-rose-200 hover:text-rose-100"
                            >
                              Delete
                            </Button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              <section className={sectionCard} aria-labelledby="add-routine-heading">
                <h2 id="add-routine-heading" className="text-base font-semibold text-stone-100 mb-3">
                  Add Daily Routine Check-In
                </h2>
                <form onSubmit={handleAddRoutine} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="vault-routine-title"
                        className="block text-xs font-medium text-stone-200 mb-1"
                      >
                        Routine Title *
                      </label>
                      <input
                        id="vault-routine-title"
                        type="text"
                        value={routineTitle}
                        onChange={(e) => setRoutineTitle(e.target.value)}
                        placeholder="e.g. Evening Medication Check-In"
                        data-testid="vault-routine-title-input"
                        className="w-full min-h-touch rounded-lg bg-surface-2 border border-surface-border px-3 py-2 text-sm text-stone-100 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-primary-400"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="vault-routine-cue"
                        className="block text-xs font-medium text-stone-200 mb-1"
                      >
                        Helpful Cue (optional)
                      </label>
                      <input
                        id="vault-routine-cue"
                        type="text"
                        value={routineCue}
                        onChange={(e) => setRoutineCue(e.target.value)}
                        placeholder="e.g. After dinner glass of water"
                        data-testid="vault-routine-cue-input"
                        className="w-full min-h-touch rounded-lg bg-surface-2 border border-surface-border px-3 py-2 text-sm text-stone-100 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-primary-400"
                      />
                    </div>
                  </div>

                  {routineError && (
                    <p role="alert" className="text-xs text-rose-300">
                      {routineError}
                    </p>
                  )}

                  <button
                    type="submit"
                    data-testid="vault-save-routine-btn"
                    className="min-h-touch px-4 py-2 rounded-xl text-sm font-semibold bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0 transition-colors"
                  >
                    Add Routine
                  </button>
                </form>
              </section>
            </div>
          )}
        </div>

        {/* Encrypted Local Backup & Restore Section */}
        <section
          aria-labelledby="vault-backup-heading"
          data-testid="vault-backup-section"
          className={sectionCard}
        >
          <h2 id="vault-backup-heading" className="text-base font-semibold text-stone-100">
            Encrypted Local Backup &amp; Restore (`.isv-vault.json`)
          </h2>
          <p className="text-xs text-stone-300 mt-1 leading-relaxed">
            Backups are encrypted on your device using Web Crypto PBKDF2-SHA256 (600,000 iterations) + AES-256-GCM. If decryption or schema validation fails, existing vault entries remain untouched.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
            <div className="rounded-xl bg-surface-2/60 border border-surface-border p-4 space-y-3">
              <h3 className="text-sm font-semibold text-stone-100">Export Backup</h3>
              <div>
                <label
                  htmlFor="vault-export-passphrase"
                  className="block text-xs font-medium text-stone-200 mb-1"
                >
                  Backup Passphrase (min 4 characters)
                </label>
                <input
                  id="vault-export-passphrase"
                  type="password"
                  value={exportPassphrase}
                  onChange={(e) => setExportPassphrase(e.target.value)}
                  data-testid="vault-export-passphrase"
                  className="w-full min-h-touch rounded-lg bg-surface-1 border border-surface-border px-3 py-2 text-sm text-stone-100 focus:outline-none focus:ring-2 focus:ring-primary-400"
                />
              </div>
              <button
                type="button"
                disabled={backupBusy}
                onClick={() => void handleExportBackup()}
                data-testid="vault-export-btn"
                className="min-h-touch px-4 py-2 rounded-xl text-sm font-semibold bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-50 text-[var(--accent-primary-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0 transition-colors"
              >
                {backupActivity === "encrypting"
                  ? "Encrypting backup..."
                  : "Export Encrypted Backup (.isv-vault.json)"}
              </button>
            </div>

            <div className="rounded-xl bg-surface-2/60 border border-surface-border p-4 space-y-3">
              <h3 className="text-sm font-semibold text-stone-100">Restore Backup</h3>
              <div>
                <label
                  htmlFor="vault-restore-file"
                  className="block text-xs font-medium text-stone-200 mb-1"
                >
                  Select `.isv-vault.json` File
                </label>
                <input
                  id="vault-restore-file"
                  type="file"
                  accept=".json,.isv-vault.json,application/json"
                  onChange={(e) => void handleRestoreFileSelected(e)}
                  data-testid="vault-restore-file"
                  className="w-full text-xs text-stone-200 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border file:border-surface-border file:bg-surface-3 file:text-stone-100"
                />
                {restoreFileName && (
                  <p className="text-[11px] text-stone-300 mt-1">
                    Loaded: {restoreFileName}
                  </p>
                )}
              </div>
              <div>
                <label
                  htmlFor="vault-restore-passphrase"
                  className="block text-xs font-medium text-stone-200 mb-1"
                >
                  Backup Passphrase
                </label>
                <input
                  id="vault-restore-passphrase"
                  type="password"
                  value={restorePassphrase}
                  onChange={(e) => setRestorePassphrase(e.target.value)}
                  data-testid="vault-restore-passphrase"
                  className="w-full min-h-touch rounded-lg bg-surface-1 border border-surface-border px-3 py-2 text-sm text-stone-100 focus:outline-none focus:ring-2 focus:ring-primary-400"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={backupBusy}
                  onClick={() => void handleRestoreBackup()}
                  data-testid="vault-restore-btn"
                >
                  {backupActivity === "decrypting"
                    ? "Decrypting backup..."
                    : "Restore Encrypted Backup"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={backupBusy}
                  onClick={() => {
                    void clearAllVaultData().then(() => {
                      announce("Cleared all local Personal Vault entries.", "polite");
                    });
                  }}
                  data-testid="vault-clear-all-btn"
                  className="text-rose-200 hover:text-rose-100"
                >
                  Clear All Vault Data
                </Button>
              </div>
            </div>
          </div>

          {backupBusy && (
            <p
              role="status"
              aria-live="polite"
              data-testid="vault-backup-progress"
              className="mt-3 text-xs text-amber-200 px-3 py-2 rounded-lg bg-surface-2 border border-amber-400/40"
            >
              {backupActivity === "encrypting"
                ? "Encrypting backup..."
                : "Decrypting backup..."}
            </p>
          )}

          {backupStatus && (
            <p
              role="status"
              aria-live="off"
              data-testid="vault-backup-status"
              className="mt-3 text-xs text-emerald-300 px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-400/25"
            >
              {backupStatus}
            </p>
          )}

          {backupError && (
            <p
              role="alert"
              data-testid="vault-backup-error"
              className="mt-3 text-xs text-rose-200 px-3 py-2 rounded-lg bg-rose-950/40 border border-rose-400/40"
            >
              {backupError}
            </p>
          )}
        </section>
      </div>
    </PageShell>
  );
}
