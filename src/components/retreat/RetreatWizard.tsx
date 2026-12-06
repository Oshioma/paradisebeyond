"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  type RetreatDraft,
  resizeItinerary,
  validateForSubmit,
  groupSizeOf,
} from "@/lib/retreat/schema";
import {
  aiDraftRetreat,
  saveRetreatDraft,
  submitRetreat,
  suggestCopy,
  uploadRetreatPhoto,
} from "@/app/(app)/studio/retreats/new/actions";
import { cn } from "@/lib/utils";
import { prepareImageForUpload } from "@/lib/media/clientImage";
import { CoHostManager } from "@/components/retreat/CoHostManager";
import { SortablePhotoGrid } from "@/components/retreat/SortablePhotoGrid";
import { HeroFocalPicker, HERO_RECOMMENDED } from "@/components/retreat/HeroFocalPicker";
import { focalStyle, slotKey } from "@/lib/images";
import { flightsNoteDefault } from "@/components/experience/FlightsNote";
import { OFFGRID_STEPS, OFFGRID_SUBMIT_STEP } from "@/lib/offgrid/schema";
import { OffGridStepContent } from "@/components/offgrid/OffGridSteps";

interface Opt { value: string; label: string }

const STEPS = [
  "7 or 14 days", "The basics", "Location", "Dates", "Accommodation",
  "What's included", "Activities", "Itinerary", "Rooms", "Pricing",
  "Deposit & payment", "Cancellation", "Photos", "Host profile", "Preview", "Submit",
] as const;

export function RetreatWizard({
  initialDraft,
  categories,
  destinations,
  isLiveListing = false,
  liveSlug,
  applicationBrief = "",
  draftId,
  isOwner = false,
}: {
  initialDraft: RetreatDraft;
  categories: Opt[];
  destinations: { slug: string; name: string; country: string }[];
  isLiveListing?: boolean;
  /** Slug of the published listing this draft edits, if any (to show its current photos). */
  liveSlug?: string;
  applicationBrief?: string;
  draftId: string;
  isOwner?: boolean;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState<RetreatDraft>(initialDraft);
  // A Spend Time Off Grid listing uses the same builder with its own steps.
  const offGrid = initialDraft.marketplace === "spendtimeoffgrid";
  const STEP_LABELS: readonly string[] = offGrid ? OFFGRID_STEPS : STEPS;
  const [step, setStep] = useState(0);
  // "Saving…" has to stay on screen for the whole request (a transition's
  // pending flag ends as soon as the synchronous part of an async callback
  // does), and the outcome must be visible on every screen size — on a phone
  // the only feedback is the line under the Save draft button.
  const [saving, setSaving] = useState(false);
  const [saveNote, setSaveNote] = useState<{ ok: boolean; text: string } | null>(null);
  const inFlightRef = useRef(0);
  const storageKey = `pb:retreat:${initialDraft.id}`;
  // The last draft we've persisted to the server, so autosave only fires on real
  // changes and never re-saves the same thing.
  const lastSavedRef = useRef<string>(JSON.stringify(initialDraft));

  // Hydrate from localStorage (resume) once on mount.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) setDraft((d) => ({ ...d, ...JSON.parse(raw) }));
    } catch { /* ignore */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Autosave to localStorage on every change (instant, local).
  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(draft)); } catch { /* ignore */ }
  }, [draft, storageKey]);

  // Autosave to the SERVER, debounced, so work is never lost even if they never
  // press "Save draft", switch device, or hit an error later. Only fires when the
  // draft actually changed since the last successful save.
  useEffect(() => {
    const json = JSON.stringify(draft);
    if (json === lastSavedRef.current) return;
    const t = setTimeout(() => {
      void runSave(async () => {
        try {
          const res = await saveRetreatDraft(draft);
          if (res.ok) {
            lastSavedRef.current = json;
            setSaveNote({ ok: true, text: `Saved ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` });
          }
          // On failure leave lastSavedRef unchanged so the next change retries;
          // the localStorage copy still holds the work in the meantime.
        } catch {
          /* network hiccup — retry on next change */
        }
      });
    }, 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  const set = <K extends keyof RetreatDraft>(key: K, value: RetreatDraft[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  // Show "Saving…" for as long as any save request is in flight.
  async function runSave(fn: () => Promise<void>) {
    inFlightRef.current += 1;
    setSaving(true);
    try {
      await fn();
    } finally {
      inFlightRef.current -= 1;
      if (inFlightRef.current === 0) setSaving(false);
    }
  }

  function saveDraftNow() {
    void runSave(async () => {
      try {
        const res = await saveRetreatDraft(draft);
        if (res.ok) {
          lastSavedRef.current = JSON.stringify(draft);
          setSaveNote({ ok: true, text: `Saved ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} — safe to leave and come back` });
        } else {
          setSaveNote({ ok: false, text: `Couldn't save: ${res.error ?? "try again"}` });
        }
      } catch {
        setSaveNote({ ok: false, text: "Couldn't save — check your connection and try again." });
      }
    });
  }

  const validation = useMemo(() => validateForSubmit(draft), [draft]);

  const go = (i: number) => setStep(Math.max(0, Math.min(STEP_LABELS.length - 1, i)));

  // What (if anything) stops the host advancing from this step with "Continue".
  const advanceBlock = offGrid
    ? step === 0 && draft.categorySlugs.length === 0 ? "Pick at least one kind of place first" : null
    : advanceBlockReason(step, draft);

  // On mobile the step list is tucked into a collapsible "jump to step" menu so
  // it fits — open it, pick any step, it closes. Desktop shows the list inline.
  const [navOpen, setNavOpen] = useState(false);

  return (
    <div className="grid gap-8 lg:grid-cols-[240px_1fr]">
      {/* Stepper */}
      <aside className="lg:sticky lg:top-6 lg:self-start">
        {/* Desktop: full step list, always visible. */}
        <StepList labels={STEP_LABELS} step={step} onGo={go} className="hidden lg:block" />

        {/* Mobile: current step + progress, with a tap-to-open jump menu. */}
        <div className="lg:hidden">
          <button
            type="button"
            onClick={() => setNavOpen((o) => !o)}
            aria-expanded={navOpen}
            className="flex w-full items-center justify-between gap-3 rounded-xl border border-ink/15 bg-sand-50 px-3 py-2.5 text-left"
          >
            <span className="min-w-0">
              <span className="eyebrow block text-ocean-700">Step {step + 1} of {STEP_LABELS.length}</span>
              <span className="mt-0.5 block truncate text-sm font-medium text-ink">{STEP_LABELS[step]}</span>
            </span>
            <svg viewBox="0 0 24 24" className={cn("h-4 w-4 flex-none text-ink-muted transition-transform", navOpen && "rotate-180")} fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink/10">
            <div className="h-full rounded-full bg-clay-500 transition-all" style={{ width: `${((step + 1) / STEP_LABELS.length) * 100}%` }} />
          </div>
          {navOpen && (
            <StepList
              labels={STEP_LABELS}
              step={step}
              onGo={(i) => { go(i); setNavOpen(false); }}
              className="mt-3 max-h-[55vh] overflow-auto rounded-xl border border-ink/10 bg-sand-50 p-2"
            />
          )}
        </div>

        <button onClick={saveDraftNow} disabled={saving} className="mt-4 hidden w-full rounded-full border border-ink/15 px-4 py-2 text-xs uppercase tracking-eyebrow text-ink-soft hover:border-ink/40 disabled:opacity-50 lg:block">
          {saving ? "Saving…" : "Save draft"}
        </button>
        {saveNote && <p className={cn("mt-2 hidden text-center text-xs lg:block", saveNote.ok ? "text-ink-muted" : "text-clay-600")}>{saveNote.text}</p>}
      </aside>

      {/* Step content */}
      <div>
        {isLiveListing && (
          <div className="mb-6 flex items-start gap-3 rounded-xl2 border border-clay-500/40 bg-clay-500/5 p-4">
            <svg viewBox="0 0 24 24" className="mt-0.5 h-5 w-5 flex-none text-clay-600" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <path d="M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <p className="text-sm text-ink-soft">
              <span className="font-medium text-ink">This retreat is already live.</span> Your changes — including new
              photos — <span className="font-medium text-ink">go live as soon as you reach the last step and press “Submit”</span> — no waiting for approval. (Saving a draft alone doesn&apos;t publish them.)
            </p>
          </div>
        )}

        <div className="mb-6">
          <p className="eyebrow text-clay-600">Step {step + 1}</p>
          <h2 className="mt-1 font-display text-3xl font-semibold text-ink">{STEP_LABELS[step]}</h2>
        </div>

        <div className="min-h-[340px]">
          {offGrid ? (
            <OffGridStepContent step={step} draft={draft} set={set} setDraft={setDraft} categories={categories} validation={validation} router={router} go={go} draftId={draftId} isOwner={isOwner} isLiveListing={isLiveListing} />
          ) : (
            <StepContent step={step} draft={draft} set={set} setDraft={setDraft} categories={categories} destinations={destinations} validation={validation} router={router} go={go} applicationBrief={applicationBrief} draftId={draftId} isOwner={isOwner} isLiveListing={isLiveListing} liveSlug={liveSlug} />
          )}
        </div>

        {/* Nav */}
        <div className="mt-10 flex items-center justify-between border-t border-ink/10 pt-6">
          <button type="button" onClick={() => go(step - 1)} disabled={step === 0} className="rounded-full border border-ink/15 px-5 py-2.5 text-xs uppercase tracking-eyebrow text-ink-soft hover:border-ink/40 disabled:opacity-40">
            Back
          </button>
          <div className="flex items-center gap-3">
            <button type="button" onClick={saveDraftNow} disabled={saving} className="whitespace-nowrap rounded-full px-3 py-2.5 text-xs uppercase tracking-eyebrow text-ink-muted hover:text-ink disabled:opacity-50">
              {saving ? "Saving…" : "Save draft"}
            </button>
            {step < STEP_LABELS.length - 1 && (
              <div className="flex flex-col items-end gap-1">
                <button
                  onClick={() => { if (!advanceBlock) go(step + 1); }}
                  disabled={Boolean(advanceBlock)}
                  title={advanceBlock ?? undefined}
                  className="rounded-full bg-ink px-6 py-2.5 text-xs uppercase tracking-eyebrow text-sand-50 hover:bg-ink-soft disabled:opacity-40"
                >
                  Continue
                </button>
                {advanceBlock && <span className="text-[0.66rem] text-clay-600">{advanceBlock}</span>}
              </div>
            )}
          </div>
        </div>
        {/* On phones the step list (and its "Saved" line) is tucked away, so the
            outcome of a save shows here, where the button is. */}
        <p role="status" aria-live="polite" className={cn("mt-3 min-h-[1rem] text-right text-xs lg:hidden", saveNote?.ok === false ? "text-clay-600" : "text-ink-muted")}>
          {saving ? "Saving your draft…" : saveNote?.text ?? ""}
        </p>
      </div>
    </div>
  );
}

// What stops a host clicking "Continue" from a given step. Null = free to go on.
// Keeps the required essentials from being skipped (and silently failing later at
// Submit): the length, and at least one category.
function advanceBlockReason(step: number, d: RetreatDraft): string | null {
  if (step === 0 && !d.durationChosen) return "Choose 7 or 14 days first";
  if (step === 1 && d.categorySlugs.length === 0) return "Pick at least one category (e.g. Wellness) first";
  return null;
}

// The clickable list of steps — shared by the desktop sidebar and the mobile
// "jump to step" menu, so both navigate to any step in one tap.
function StepList({ labels, step, onGo, className }: { labels: readonly string[]; step: number; onGo: (i: number) => void; className?: string }) {
  return (
    <ol className={cn("space-y-1", className)}>
      {labels.map((label, i) => (
        <li key={label}>
          <button
            onClick={() => onGo(i)}
            aria-current={i === step ? "step" : undefined}
            className={cn(
              "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors",
              i === step ? "bg-ink text-sand-50" : "text-ink-muted hover:bg-ink/5",
            )}
          >
            <span className={cn("flex h-5 w-5 flex-none items-center justify-center rounded-full text-[0.62rem]", i === step ? "bg-sand-50 text-ink" : "bg-ink/10 text-ink-muted")}>{i + 1}</span>
            {label}
          </button>
        </li>
      ))}
    </ol>
  );
}

// Add `n` nights to a YYYY-MM-DD date, returning YYYY-MM-DD. Uses UTC so the
// result never drifts a day from timezone offsets.
function addNights(iso: string, n: number): string {
  if (!iso) return "";
  const d = new Date(iso + "T00:00:00Z");
  if (Number.isNaN(d.getTime())) return "";
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
type SetFn = <K extends keyof RetreatDraft>(key: K, value: RetreatDraft[K]) => void;

function StepContent({
  step, draft, set, setDraft, categories, destinations, validation, router, go, applicationBrief, draftId, isOwner, isLiveListing, liveSlug,
}: {
  step: number;
  draft: RetreatDraft;
  set: SetFn;
  setDraft: React.Dispatch<React.SetStateAction<RetreatDraft>>;
  categories: Opt[];
  destinations: { slug: string; name: string; country: string }[];
  validation: ReturnType<typeof validateForSubmit>;
  router: ReturnType<typeof useRouter>;
  go: (i: number) => void;
  applicationBrief?: string;
  draftId: string;
  isOwner: boolean;
  isLiveListing: boolean;
  liveSlug?: string;
}) {
  switch (step) {
    case 0:
      return (
        <Field label="How long is your retreat?" hint="Choose first — your name, strapline and itinerary are tailored to it.">
          <div className="grid gap-4 sm:grid-cols-2">
            {[7, 14].map((n) => (
              <button
                key={n}
                onClick={() => setDraft((d) => ({ ...d, duration: n as 7 | 14, durationChosen: true, itinerary: resizeItinerary({ ...d, duration: n as 7 | 14 }) }))}
                className={cn("rounded-xl2 border p-6 text-left transition-all", draft.durationChosen && draft.duration === n ? "border-ink bg-ink text-sand-50" : "border-ink/15 hover:border-ink/40")}
              >
                <p className="font-display text-3xl font-semibold">{n} Days</p>
                <p className={cn("mt-1 text-sm", draft.duration === n ? "text-sand-100/80" : "text-ink-muted")}>
                  {n === 7 ? "A week away from ordinary." : "Go deeper. Stay longer. Come back different."}
                </p>
              </button>
            ))}
          </div>
        </Field>
      );
    case 1:
      return (
        <div className="space-y-5">
          <AiDraftPanel draft={draft} setDraft={setDraft} applicationBrief={applicationBrief} />
          <Field label="Retreat name" hint="Evocative, not generic. e.g. “Zanzibar Reconnection”">
            <input className={inp} value={draft.name} onChange={(e) => set("name", e.target.value)} placeholder="Zanzibar Reconnection" />
          </Field>
          <Field label="Strapline" suggest={<Suggest kind="strapline" draft={draft} apply={(v) => set("strapline", v[0] ?? "")} />}>
            <input className={inp} value={draft.strapline} onChange={(e) => set("strapline", e.target.value)} placeholder={`${draft.duration} days to come back to yourself.`} />
          </Field>
          <Field label="Categories" hint={draft.categorySlugs.length === 0 ? "Pick at least one — e.g. Wellness. Required before you can continue." : "Pick all that fit."}>
            <Chips options={categories} selected={draft.categorySlugs} onToggle={(v) => setDraft((d) => ({ ...d, categorySlugs: toggle(d.categorySlugs, v) }))} />
          </Field>
          <Field label="This experience is for you if…" suggest={<Suggest kind="idealGuest" draft={draft} apply={(v) => set("idealGuest", v)} />}>
            <ListEditor items={draft.idealGuest} onChange={(v) => set("idealGuest", v)} placeholder="You've been running on empty…" />
          </Field>
          <Field label="The story" hint="Tell it, don't list features." suggest={<Suggest kind="story" draft={draft} apply={(v) => set("story", v)} />}>
            <ListEditor items={draft.story} onChange={(v) => set("story", v)} textarea placeholder={`A ${draft.duration === 14 ? "fortnight" : "week"} built around one idea…`} />
          </Field>
        </div>
      );
    case 2:
      return (
        <div className="space-y-5">
          <Field label="Destination">
            <select className={inp} value={draft.destinationSlug} onChange={(e) => {
              const d = destinations.find((x) => x.slug === e.target.value);
              setDraft((s) => ({ ...s, destinationSlug: e.target.value, destinationName: d?.name ?? s.destinationName, country: d?.country ?? s.country }));
            }}>
              {destinations.map((d) => <option key={d.slug} value={d.slug}>{d.name}, {d.country}</option>)}
            </select>
          </Field>
          <Field label="Location label" hint="Where guests will actually be. e.g. “Kendwa, Zanzibar”">
            <input className={inp} value={draft.locationLabel} onChange={(e) => set("locationLabel", e.target.value)} placeholder="Kendwa, Zanzibar" />
          </Field>
        </div>
      );
    case 3:
      return (
        <Field label="Departures" hint="Each set of dates guests can book. Add as many as you run.">
          <div className="space-y-3">
            {draft.departures.map((dep, i) => (
              <div key={i} className="grid items-end gap-3 rounded-xl border border-ink/10 p-4 sm:grid-cols-[1fr_1fr_100px_auto]">
                <Sub label="Start"><input type="date" className={inp} value={dep.startDate} onChange={(e) => {
                  const startDate = e.target.value;
                  // Default the End to the retreat's length (7 or 14 nights) later,
                  // but don't overwrite an End the host has already picked.
                  const patch: Partial<typeof dep> = { startDate };
                  if (startDate && !dep.endDate) patch.endDate = addNights(startDate, draft.duration);
                  updateArr(setDraft, "departures", i, patch);
                }} /></Sub>
                <Sub label={`End${dep.startDate && dep.endDate ? "" : ` (defaults to +${draft.duration} nights)`}`}><input type="date" className={inp} value={dep.endDate} onChange={(e) => updateArr(setDraft, "departures", i, { endDate: e.target.value })} /></Sub>
                <Sub label="Capacity"><input type="number" min={0} inputMode="numeric" placeholder="8" className={inp} value={dep.capacity || ""} onChange={(e) => updateArr(setDraft, "departures", i, { capacity: Number(e.target.value) })} /></Sub>
                <RemoveBtn onClick={() => set("departures", draft.departures.filter((_, j) => j !== i))} />
              </div>
            ))}
            <AddBtn onClick={() => set("departures", [...draft.departures, { startDate: "", endDate: "", capacity: draft.departures[draft.departures.length - 1]?.capacity || 12 }])}>Add a departure</AddBtn>
          </div>
        </Field>
      );
    case 4:
      return (
        <Field label="Hotels / properties" hint="Add every hotel guests can choose from. You'll set room options and rates for each on the Rooms step.">
          <div className="space-y-3">
            {(draft.hotels ?? []).map((h, i) => (
              <div key={i} className="space-y-3 rounded-xl border border-ink/10 p-4">
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-clay-500 text-xs font-semibold text-sand-50">{i + 1}</span>
                  <input className={inp} placeholder="Hotel / property name (e.g. Sunset Hotel)" value={h.name} onChange={(e) => updateArr(setDraft, "hotels", i, { name: e.target.value })} />
                  <RemoveBtn onClick={() => set("hotels", (draft.hotels ?? []).filter((_, j) => j !== i))} />
                </div>
                <textarea rows={3} className={cn(inp, "ml-8 w-[calc(100%-2rem)]")} placeholder="Describe where guests stay — the feel, the location, why you chose it…" value={h.description} onChange={(e) => updateArr(setDraft, "hotels", i, { description: e.target.value })} />
                <div className="ml-8">
                  <p className="mb-1 text-[0.7rem] uppercase tracking-eyebrow text-ink-muted">Photos of this property</p>
                  <p className="mb-2 text-xs text-ink-muted">
                    Select several at once to add them together. Drag photos to reorder them (on a
                    phone, press and hold first) — the first photo leads the carousel on your listing.
                  </p>
                  <SortablePhotoGrid
                    className="grid grid-cols-3 gap-2 sm:grid-cols-4"
                    urls={h.images ?? []}
                    onReorder={(images) => updateArr(setDraft, "hotels", i, { images })}
                    renderTile={(u, j) => (
                      // The square lives on the wrapper, not the image, so a
                      // dead link (easy to paste) still holds its tile.
                      <div className="relative aspect-square overflow-hidden rounded-lg bg-sand-200">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={u} alt="" draggable={false} className="pointer-events-none h-full w-full object-cover" />
                        {/* Position, so the running order is readable at a glance. */}
                        <span className="absolute left-1 top-1 rounded-full bg-ink/70 px-1.5 py-0.5 text-[0.55rem] font-semibold text-sand-50">
                          {j + 1}
                        </span>
                        <PhotoRemoveBtn
                          label={`Remove photo ${j + 1}`}
                          onClick={() => updateArr(setDraft, "hotels", i, { images: (h.images ?? []).filter((_, k) => k !== j) })}
                        />
                      </div>
                    )}
                    trailing={
                      <PhotoUpload
                        draftId={draft.id}
                        slot={`hotel-${i}-${(h.images ?? []).length}`}
                        url=""
                        compact
                        multiple
                        onUploaded={(u) => updateArr(setDraft, "hotels", i, { images: [...(h.images ?? []), u] })}
                        onUploadedMany={(urls) => updateArr(setDraft, "hotels", i, { images: [...(h.images ?? []), ...urls] })}
                      />
                    }
                  />
                  {/* The compact tile has no room for the URL fallback, so it sits here. */}
                  <div className="mt-2">
                    <UrlPasteRow
                      label="…or paste an image URL (https://…)"
                      onAdd={(u) => updateArr(setDraft, "hotels", i, { images: [...(h.images ?? []), u] })}
                    />
                  </div>
                </div>
              </div>
            ))}
            <AddBtn onClick={() => set("hotels", [...(draft.hotels ?? []), { name: "", description: "", images: [] }])}>Add a hotel</AddBtn>
          </div>
        </Field>
      );
    case 5:
      return (
        <div className="grid gap-8 sm:grid-cols-2">
          <Field label="What's included" hint="Nights, meals, activities, transfers…">
            <ListEditor items={draft.inclusions} onChange={(v) => set("inclusions", v)} placeholder="7 nights accommodation" />
          </Field>
          <Field label="What's not included" hint="Flights are never included — keep it clear, not cold.">
            <ListEditor items={draft.exclusions} onChange={(v) => set("exclusions", v)} placeholder="International flights" />
          </Field>
          <div className="sm:col-span-2">
          <Field label="Note under “What's not included”" hint="Shown beneath your exclusions. Leave blank to use the default wording.">
            <textarea
              rows={3}
              className={inp}
              value={draft.flightsNote ?? ""}
              onChange={(e) => set("flightsNote", e.target.value)}
              placeholder={flightsNoteDefault(draft.destinationName || "your destination")}
            />
          </Field>
          </div>
        </div>
      );
    case 6:
      return (
        <Field label="Signature activities" hint="The moments guests will remember. Each one shows as a card with a photo — choose one, or leave it on automatic to use one of your retreat photos.">
          <div className="space-y-3">
            {draft.highlights.map((h, i) => {
              // The live card for this activity uses the slot of its position
              // among the non-blank activities (as publish numbers them).
              const filled = (x: { title: string; description: string }) => Boolean(x.title?.trim() || x.description?.trim());
              const liveIndex = filled(h) ? draft.highlights.slice(0, i).filter(filled).length : -1;
              const currentUrl = liveSlug && liveIndex >= 0 ? `/api/img?seed=${encodeURIComponent(slotKey(`${liveSlug}-h${liveIndex}`))}&w=640&h=400` : undefined;
              return (
                <div key={i} className="space-y-3 rounded-xl border border-ink/10 p-4">
                  <div className="grid gap-3 sm:grid-cols-[1fr_2fr_auto]">
                    <input className={inp} placeholder="Daily beachfront yoga" value={h.title} onChange={(e) => updateArr(setDraft, "highlights", i, { title: e.target.value })} />
                    <input className={inp} placeholder="Two unhurried practices a day…" value={h.description} onChange={(e) => updateArr(setDraft, "highlights", i, { description: e.target.value })} />
                    <RemoveBtn onClick={() => set("highlights", draft.highlights.filter((_, j) => j !== i))} />
                  </div>
                  <ActivityPhoto
                    draft={draft}
                    slot={`activity-${i}`}
                    chosenUrl={h.imageUrl}
                    currentUrl={currentUrl}
                    onChange={(u) => updateArr(setDraft, "highlights", i, { imageUrl: u || undefined })}
                  />
                </div>
              );
            })}
            <AddBtn onClick={() => set("highlights", [...draft.highlights, { title: "", description: "" }])}>Add an activity</AddBtn>
          </div>
        </Field>
      );
    case 7: {
      const days = draft.itinerary.length ? draft.itinerary : resizeItinerary(draft);
      if (!draft.itinerary.length) setTimeout(() => set("itinerary", days), 0);
      return (
        <Field label={`Day-by-day (${draft.duration} days)`} hint="A title per day, an optional one-line summary, plus the moments in it. Use ↑ ↓ to reorder days or moments.">
          <div className="space-y-3">
            {days.map((d, i) => (
              <div key={d.day} className="rounded-xl border border-ink/10 p-4">
                <div className="flex items-center gap-3">
                  <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-clay-500 text-xs font-semibold text-sand-50">{d.day}</span>
                  <input className={inp} placeholder={`Day ${d.day} title — e.g. Arrive`} value={d.title} onChange={(e) => updateArr(setDraft, "itinerary", i, { title: e.target.value })} />
                  {/* Move the whole day's content; day numbers stay 1…N in order. */}
                  <MoveBtns
                    label={`day ${d.day}`}
                    index={i}
                    count={days.length}
                    onMove={(to) => set("itinerary", moveInArray(days, i, to).map((x, n) => ({ ...x, day: n + 1 })))}
                  />
                </div>
                {/* Shown under the day title on the listing. "Draft with AI" fills this
                    in, so it must be editable (and clearable) here. */}
                <div className="mt-3 pl-10">
                  <textarea rows={2} className={cn(inp, "py-2 text-sm")} placeholder="Optional summary shown under the day title — leave blank to hide" value={d.summary ?? ""} onChange={(e) => updateArr(setDraft, "itinerary", i, { summary: e.target.value })} />
                </div>
                <div className="mt-3 pl-10">
                  <ListEditor items={d.items} onChange={(items) => updateArr(setDraft, "itinerary", i, { items })} placeholder="Airport pickup" small reorderable />
                </div>
              </div>
            ))}
          </div>
        </Field>
      );
    }
    case 8:
      return (
        <Field label="Accommodation options" hint="Add as many as you offer — guests pick one, and its price is added to the base. Shown to guests highest price first.">
          <div className="space-y-3">
            {draft.rooms.map((r, i) => (
              <div key={i} className="space-y-3 rounded-xl border border-ink/10 p-4">
                <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
                  <select className={inp} value={r.property ?? ""} onChange={(e) => updateArr(setDraft, "rooms", i, { property: e.target.value })}>
                    <option value="">Which hotel?</option>
                    {(draft.hotels ?? []).filter((h) => h.name.trim()).map((h) => <option key={h.name} value={h.name}>{h.name}</option>)}
                  </select>
                  <input className={inp} placeholder="Room name (e.g. Sea-view Suite)" value={r.name} onChange={(e) => updateArr(setDraft, "rooms", i, { name: e.target.value })} />
                  <RemoveBtn onClick={() => set("rooms", draft.rooms.filter((_, j) => j !== i))} />
                </div>
                <div className="grid gap-3 sm:grid-cols-[1.6fr_130px_130px]">
                  <input className={inp} placeholder="Short description" value={r.description} onChange={(e) => updateArr(setDraft, "rooms", i, { description: e.target.value })} />
                  <select className={inp} value={r.occupancy} onChange={(e) => updateArr(setDraft, "rooms", i, { occupancy: e.target.value as never })}>
                    <option value="shared">Shared</option><option value="private">Private</option><option value="single">Single</option>
                  </select>
                  <Sub label={`Rate + USD ${draft.priceUnit === "room" ? "per room" : "pp"}`}><input type="number" min={0} inputMode="numeric" placeholder="0" className={inp} value={r.priceDeltaUsd || ""} onChange={(e) => updateArr(setDraft, "rooms", i, { priceDeltaUsd: Number(e.target.value) })} /></Sub>
                </div>
              </div>
            ))}
            <AddBtn onClick={() => set("rooms", [...draft.rooms, { property: "", name: "", description: "", occupancy: "private", priceDeltaUsd: 0 }])}>Add an accommodation option</AddBtn>
          </div>
        </Field>
      );
    case 9:
      return (
        <div className="grid gap-5 sm:grid-cols-2">
          <Field
            label="Price is charged"
            hint={draft.priceUnit === "room"
              ? "One price per booking: covers the room whether one or two guests share it (single rooms: one guest). The deposit is per room too."
              : "Each guest pays the price. The deposit is per person too."}
          >
            <select className={inp} value={draft.priceUnit === "room" ? "room" : "person"} onChange={(e) => set("priceUnit", e.target.value === "room" ? "room" : undefined)}>
              <option value="person">Per person</option>
              <option value="room">Per room</option>
            </select>
          </Field>
          <div className="hidden sm:block" />
          <Field label={`Starting price (${draft.priceUnit === "room" ? "per room" : "per person"})`}><MoneyInput value={draft.priceFromUsd} onChange={(v) => set("priceFromUsd", v)} currency={draft.currency} /></Field>
          <Field label="Currency">
            <select className={inp} value={draft.currency} onChange={(e) => set("currency", e.target.value)}>
              {["USD", "EUR", "GBP"].map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
        </div>
      );
    case 10:
      return (
        <div className="space-y-5">
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label={`Deposit to reserve (${draft.priceUnit === "room" ? "per room" : "per person"})`}><MoneyInput value={draft.depositUsd} onChange={(v) => set("depositUsd", v)} currency={draft.currency} /></Field>
            <Field label="Balance due (days before start)"><input type="number" min={0} inputMode="numeric" placeholder="60" className={inp} value={draft.balanceDueDays || ""} onChange={(e) => set("balanceDueDays", Number(e.target.value))} /></Field>
          </div>
          <div className="flex flex-wrap gap-3">
            <Toggle label="Allow deposit" on={draft.allowDeposit} onClick={() => set("allowDeposit", !draft.allowDeposit)} />
            <Toggle label="Allow pay in full" on={draft.allowFull} onClick={() => set("allowFull", !draft.allowFull)} />
          </div>
          <p className="text-sm text-ink-muted">Paradise Beyond takes a configurable commission on each sale; your net is calculated automatically and shown before payout.</p>
        </div>
      );
    case 11:
      return (
        <div className="space-y-6">
          <Field label="Cancellation policy" hint="Be clear and fair. Guests read this before booking.">
            <textarea rows={5} className={inp} value={draft.cancellationPolicy} onChange={(e) => set("cancellationPolicy", e.target.value)} />
          </Field>
          <Field label="Community guidelines" hint="How guests are expected to treat each other, your hosts and the place. Shown on your retreat page — edit the starter text or write your own.">
            <textarea rows={7} className={inp} value={draft.communityGuidelines} onChange={(e) => set("communityGuidelines", e.target.value)} placeholder="We want everyone to feel safe and welcome…" />
          </Field>
        </div>
      );
    case 12:
      return (
        <div className="space-y-6">
          <Field label="Hero photo" hint={`The one image that sells the whole experience. Recommended: ${HERO_RECOMMENDED}.`}>
            {draft.heroImageUrl ? (
              <HeroFocalPicker
                url={draft.heroImageUrl}
                focal={draft.heroFocal}
                onChange={(f) => set("heroFocal", f)}
                onReplace={() => setDraft((d) => ({ ...d, heroImageUrl: "", heroFocal: undefined }))}
              />
            ) : (
              <PhotoUpload
                draftId={draft.id}
                slot="hero"
                url=""
                onUploaded={(u) => setDraft((d) => ({ ...d, heroImageUrl: u, heroFocal: undefined }))}
              />
            )}
          </Field>
          <Field label="Gallery" hint="A handful of images that tell the story — select several at once to add them together. Drag to reorder (on a phone, press and hold first).">
            <SortablePhotoGrid
              className="grid grid-cols-2 gap-3 sm:grid-cols-3"
              urls={draft.galleryUrls}
              onReorder={(next) => set("galleryUrls", next)}
              renderTile={(u, i) => (
                <div className="relative aspect-square overflow-hidden rounded-lg bg-sand-200">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={u} alt="" draggable={false} className="pointer-events-none h-full w-full object-cover" />
                  <span className="absolute left-1 top-1 rounded-full bg-ink/70 px-1.5 py-0.5 text-[0.55rem] font-semibold text-sand-50">
                    {i + 1}
                  </span>
                  <PhotoRemoveBtn
                    label={`Remove photo ${i + 1}`}
                    onClick={() => set("galleryUrls", draft.galleryUrls.filter((_, j) => j !== i))}
                  />
                </div>
              )}
              trailing={
                <PhotoUpload
                  draftId={draft.id}
                  slot={`g${draft.galleryUrls.length}`}
                  url=""
                  compact
                  multiple
                  onUploaded={(u) => set("galleryUrls", [...draft.galleryUrls, u])}
                  onUploadedMany={(urls) => set("galleryUrls", [...draft.galleryUrls, ...urls])}
                />
              }
            />
            <GalleryUrlAdd onAdd={(u) => set("galleryUrls", [...draft.galleryUrls, u])} />
          </Field>
          <p className="text-xs text-ink-muted">Photos are optional to save a draft; add them before you submit for the best listing. You can upload a file or paste an image link from the web.</p>
        </div>
      );
    case 13:
      return (
        <div className="space-y-5">
          <Field label="Your name (as host)"><input className={inp} value={draft.hostName} onChange={(e) => set("hostName", e.target.value)} placeholder="Amina Yusuf" /></Field>
          <Field label="Headline"><input className={inp} value={draft.hostHeadline} onChange={(e) => set("hostHeadline", e.target.value)} placeholder="Yoga teacher & breathwork guide" /></Field>
          <Field label="Short bio"><textarea rows={4} className={inp} value={draft.hostBio} onChange={(e) => set("hostBio", e.target.value)} placeholder="Amina has taught yoga on the Zanzibari coast for over a decade…" /></Field>
          <CoHostManager draftId={draftId} isOwner={isOwner} />
        </div>
      );
    case 14:
      return <Preview draft={draft} />;
    case 15:
      return <SubmitStep draft={draft} validation={validation} router={router} go={go} isLiveListing={isLiveListing} />;
    default:
      return null;
  }
}

// ---- Submit step -----------------------------------------------------------
export function SubmitStep({ draft, validation, router, go, isLiveListing }: { draft: RetreatDraft; validation: ReturnType<typeof validateForSubmit>; router: ReturnType<typeof useRouter>; go: (i: number) => void; isLiveListing: boolean }) {
  const offGrid = draft.marketplace === "spendtimeoffgrid";
  const submitStep = offGrid ? OFFGRID_SUBMIT_STEP : 15;
  const team = offGrid ? "Spend Time Off Grid" : "Paradise Beyond";
  const noun = offGrid ? "listing" : "retreat";
  const [pending, start] = useTransition();
  const [serverErrors, setServerErrors] = useState<{ message: string; step: number }[] | null>(null);
  // Live client validation until the server rejects (which shouldn't happen
  // while the button is gated, but keep the fallback honest).
  const errors = serverErrors ?? (validation.ok ? [] : validation.errors);

  function doSubmit() {
    start(async () => {
      try {
        const res = await submitRetreat(draft);
        if (res.ok) {
          try { localStorage.removeItem(`pb:retreat:${draft.id}`); } catch { /* ignore */ }
          // Admin direct-publish returns the live slug; hosts go to the queue.
          router.push(res.slug ? `/experiences/${res.slug}` : "/studio/retreats?submitted=1");
        } else {
          setServerErrors((res.errors ?? ["Something went wrong."]).map((m) => ({ message: m, step: submitStep })));
        }
      } catch (e) {
        // Keep the host on the page with a clear message instead of the generic
        // error screen; their work is still saved.
        setServerErrors([{ message: e instanceof Error && e.message ? e.message : "Something went wrong submitting. Your work is saved — please try again.", step: submitStep }]);
      }
    });
  }

  return (
    <div className="max-w-xl">
      <p className="text-ink-muted">
        {isLiveListing ? (
          <>Because this {noun} is already live, your changes publish as soon as
          you submit — no waiting for approval. The {team} team is
          notified of what changed.</>
        ) : (
          <>When you submit, the {team} team reviews your {noun} by hand.
          Nothing goes live automatically — you&apos;ll hear back by email, and we
          may suggest a few refinements first.</>
        )}
      </p>
      {errors.length > 0 ? (
        <div className="mt-6 rounded-xl2 border border-clay-500/40 bg-clay-500/5 p-5">
          <p className="font-medium text-clay-600">A few things to finish first:</p>
          <p className="mt-1 text-xs text-ink-muted">Click any item to jump straight to the step that fixes it.</p>
          <ul className="mt-3 space-y-1.5 text-sm">
            {errors.map((e) => (
              <li key={`${e.step}:${e.message}`}>
                <button
                  type="button"
                  onClick={() => go(e.step)}
                  className="group flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-ink-soft transition-colors hover:bg-clay-500/10 hover:text-ink"
                >
                  <span className="mt-0.5 flex-none text-clay-500">•</span>
                  <span className="underline decoration-clay-500/40 underline-offset-2 group-hover:decoration-clay-500">{e.message}</span>
                  <span className="ml-auto flex-none pl-2 text-[0.65rem] uppercase tracking-eyebrow text-clay-600 opacity-0 transition-opacity group-hover:opacity-100">Fix →</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="mt-6 rounded-xl2 border border-palm-500/40 bg-palm-500/5 p-5 text-sm text-palm-600">
          Everything looks ready. Submit whenever you&apos;re happy.
        </div>
      )}
      <button
        onClick={doSubmit}
        disabled={pending || !validation.ok}
        className="mt-6 rounded-full bg-clay-500 px-8 py-4 text-sm uppercase tracking-[0.16em] text-sand-50 shadow-soft transition-all hover:bg-clay-600 disabled:opacity-50"
      >
        {pending ? "Submitting…" : isLiveListing ? "Publish changes" : "Submit for approval"}
      </button>
    </div>
  );
}

// ---- Preview ---------------------------------------------------------------
function Preview({ draft }: { draft: RetreatDraft }) {
  return (
    <div className="overflow-hidden rounded-xl2 border border-ink/10">
      <div className="relative aspect-[16/9] bg-sand-200">
        {draft.heroImageUrl
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={draft.heroImageUrl} alt="" className="h-full w-full object-cover" style={focalStyle(draft.heroFocal)} />
          : <div className="flex h-full items-center justify-center text-ink-muted">Add a hero photo</div>}
      </div>
      <div className="p-6">
        <p className="eyebrow text-ocean-700">{draft.categorySlugs.join(" · ") || "Category"} · {draft.locationLabel || "Location"}</p>
        <h3 className="mt-1 font-display text-3xl font-semibold text-ink">{draft.name || "Your retreat name"}</h3>
        <p className="mt-1 text-ink-muted">{draft.strapline}</p>
        <div className="mt-4 flex flex-wrap gap-4 text-sm text-ink-soft">
          <span>{draft.duration} days</span>
          <span>From {draft.currency} {draft.priceFromUsd || "—"} {draft.priceUnit === "room" ? "per room" : "pp"}</span>
          <span>{draft.departures.filter((d) => d.startDate).length} departures</span>
          <span>Max {groupSizeOf(draft)}</span>
        </div>
        {draft.inclusions.filter(Boolean).length > 0 && (
          <ul className="mt-4 grid gap-1 text-sm text-ink-soft sm:grid-cols-2">
            {draft.inclusions.filter(Boolean).map((i) => <li key={i}>✓ {i}</li>)}
          </ul>
        )}
      </div>
    </div>
  );
}

// ---- Field primitives ------------------------------------------------------
export const inp = "w-full rounded-xl border border-ink/15 bg-sand-50 px-4 py-3 text-ink placeholder:text-ink-muted/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-ocean-500";

export function Field({ label, hint, suggest, children }: { label: string; hint?: string; suggest?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-3">
        <label className="text-sm font-medium text-ink">{label}</label>
        {suggest}
      </div>
      {hint && <p className="mb-2 text-xs text-ink-muted">{hint}</p>}
      {children}
    </div>
  );
}
export function Sub({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block"><span className="mb-1 block text-[0.66rem] uppercase tracking-eyebrow text-ink-muted">{label}</span>{children}</label>;
}

export function ListEditor({ items, onChange, placeholder, textarea, small, reorderable }: { items: string[]; onChange: (v: string[]) => void; placeholder?: string; textarea?: boolean; small?: boolean; reorderable?: boolean }) {
  return (
    <div className="space-y-2">
      {items.map((it, i) => (
        <div key={i} className="flex items-start gap-2">
          {textarea
            ? <textarea rows={2} className={inp} value={it} placeholder={placeholder} onChange={(e) => onChange(items.map((x, j) => j === i ? e.target.value : x))} />
            : <input className={cn(inp, small && "py-2 text-sm")} value={it} placeholder={placeholder} onChange={(e) => onChange(items.map((x, j) => j === i ? e.target.value : x))} />}
          {reorderable && items.length > 1 && (
            <MoveBtns label={`item ${i + 1}`} index={i} count={items.length} onMove={(to) => onChange(moveInArray(items, i, to))} />
          )}
          <RemoveBtn onClick={() => onChange(items.filter((_, j) => j !== i))} />
        </div>
      ))}
      <AddBtn onClick={() => onChange([...items, ""])}>Add</AddBtn>
    </div>
  );
}

export function Chips({ options, selected, onToggle }: { options: Opt[]; selected: string[]; onToggle: (v: string) => void }) {
  // On a phone, a scroll that starts with a finger resting on a chip can end as
  // a "tap" if the finger lifts after only a small movement — the browser then
  // fires a click, which toggled the chip the host had just picked. Browsers
  // hold back touchmove events inside that small movement, so measure how far
  // the finger travelled when it lifts as well, and ignore the click that
  // follows a touch that moved: that was a scroll, not a choice.
  const touch = useRef<{ x: number; y: number; moved: boolean; suppressClickUntil: number }>({ x: 0, y: 0, moved: false, suppressClickUntil: 0 });
  const SCROLL_PX = 8;
  const note = (t: React.Touch | undefined) => {
    const s = touch.current;
    if (t && !s.moved && Math.hypot(t.clientX - s.x, t.clientY - s.y) > SCROLL_PX) s.moved = true;
  };
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = selected.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            onTouchStart={(e) => {
              const t = e.touches[0];
              if (t) touch.current = { x: t.clientX, y: t.clientY, moved: false, suppressClickUntil: 0 };
            }}
            onTouchMove={(e) => note(e.touches[0])}
            onTouchEnd={(e) => {
              note(e.changedTouches[0]);
              // The click, if the browser sends one, arrives right after touchend.
              if (touch.current.moved) touch.current.suppressClickUntil = Date.now() + 1000;
            }}
            onClick={() => {
              const s = touch.current;
              if (Date.now() < s.suppressClickUntil) {
                s.suppressClickUntil = 0;
                return;
              }
              onToggle(o.value);
            }}
            className={cn("rounded-full px-4 py-2 text-xs uppercase tracking-eyebrow transition-colors", on ? "bg-ink text-sand-50" : "border border-ink/15 text-ink-soft hover:border-ink/40")}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function MoneyInput({ value, onChange, currency }: { value: number; onChange: (v: number) => void; currency: string }) {
  return (
    <div className="flex items-center rounded-xl border border-ink/15 bg-sand-50 focus-within:ring-2 focus-within:ring-ocean-500">
      <span className="px-3 text-sm text-ink-muted">{currency}</span>
      <input type="number" min={0} className="w-full bg-transparent px-1 py-3 text-ink focus:outline-none" value={value || ""} onChange={(e) => onChange(Number(e.target.value))} placeholder="1650" />
    </div>
  );
}

export function Toggle({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className={cn("inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs uppercase tracking-eyebrow transition-colors", on ? "border-ink bg-ink text-sand-50" : "border-ink/15 text-ink-muted")}>
      <span className={cn("h-2 w-2 rounded-full", on ? "bg-palm-500" : "bg-ink/20")} />{label}
    </button>
  );
}

export function AddBtn({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return <button onClick={onClick} className="rounded-full border border-dashed border-ink/25 px-4 py-2 text-xs uppercase tracking-eyebrow text-ink-muted hover:border-ink/50 hover:text-ink">+ {children}</button>;
}
/**
 * Photo for one "moments you'll remember" card. The host can pick one of the
 * retreat's own photos, upload a new one or paste a link — or leave it on
 * automatic (publish then picks from the gallery, and on a live listing keeps
 * whatever the card already shows).
 */
function ActivityPhoto({
  draft,
  slot,
  chosenUrl,
  currentUrl,
  onChange,
}: {
  draft: RetreatDraft;
  slot: string;
  chosenUrl?: string;
  /** What the live listing shows for this card now, if it's published. */
  currentUrl?: string;
  onChange: (url: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const shown = chosenUrl || currentUrl;
  // The retreat's own photos, deduped: gallery, hero, then hotel photos.
  const choices = Array.from(new Set([
    ...draft.galleryUrls,
    draft.heroImageUrl,
    ...(draft.hotels ?? []).flatMap((h) => h.images ?? []),
  ].map((u) => (u ?? "").trim()).filter(Boolean)));

  return (
    <div className="flex flex-wrap items-start gap-4 sm:pl-0">
      <div className="relative aspect-[16/10] w-40 flex-none overflow-hidden rounded-lg bg-sand-200">
        {shown ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={shown} alt="" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full items-center justify-center px-2 text-center text-[0.65rem] text-ink-muted">Auto — from your photos</div>
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-xs text-ink-muted">
          {chosenUrl
            ? "Your chosen photo for this activity."
            : currentUrl
              ? "The photo this card shows now. Choose a different one to replace it."
              : "Automatic: one of your retreat photos is used. Choose one to pick it yourself."}
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className="rounded-full border border-ink/15 px-3 py-1.5 text-[0.65rem] uppercase tracking-eyebrow text-ink-soft hover:border-ink/40"
          >
            {open ? "Close" : chosenUrl || currentUrl ? "Change photo" : "Choose photo"}
          </button>
          {chosenUrl && (
            <button
              type="button"
              onClick={() => onChange("")}
              className="rounded-full px-3 py-1.5 text-[0.65rem] uppercase tracking-eyebrow text-ink-muted hover:text-ink"
            >
              {currentUrl ? "Keep current photo" : "Use automatic"}
            </button>
          )}
        </div>
        {open && (
          <div className="space-y-3 rounded-lg border border-ink/10 p-3">
            {choices.length > 0 && (
              <div>
                <p className="mb-2 text-[0.7rem] uppercase tracking-eyebrow text-ink-muted">Your retreat photos</p>
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                  {choices.map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => { onChange(u); setOpen(false); }}
                      aria-label="Use this photo"
                      aria-pressed={u === chosenUrl}
                      className={cn("aspect-square overflow-hidden rounded-md ring-offset-2 hover:opacity-90", u === chosenUrl && "ring-2 ring-clay-500")}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={u} alt="" className="h-full w-full object-cover" />
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="grid gap-2 sm:grid-cols-[8rem_1fr] sm:items-start">
              <PhotoUpload draftId={draft.id} slot={slot} url="" compact onUploaded={(u) => { onChange(u); setOpen(false); }} />
              <UrlPasteRow onAdd={(u) => { onChange(u); setOpen(false); }} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** ↑ / ↓ buttons that move an entry one place within its list. */
export function MoveBtns({ index, count, onMove, label }: { index: number; count: number; onMove: (to: number) => void; label: string }) {
  const btn = "flex h-8 w-7 items-center justify-center rounded-full text-ink-muted hover:bg-ink/5 hover:text-ink disabled:pointer-events-none disabled:opacity-25";
  return (
    <div className="mt-1 flex flex-none items-center">
      <button type="button" onClick={() => onMove(index - 1)} disabled={index === 0} aria-label={`Move ${label} up`} title="Move up" className={btn}>↑</button>
      <button type="button" onClick={() => onMove(index + 1)} disabled={index === count - 1} aria-label={`Move ${label} down`} title="Move down" className={btn}>↓</button>
    </div>
  );
}
export function RemoveBtn({ onClick }: { onClick: () => void }) {
  return <button onClick={onClick} aria-label="Remove" className="mt-1 flex h-8 w-8 flex-none items-center justify-center rounded-full text-ink-muted hover:bg-clay-500/10 hover:text-clay-600">✕</button>;
}

/**
 * "Draft with AI" — the host describes their retreat in a sentence or two and we
 * generate starter copy for the whole listing (name, story, itinerary, and
 * more). Everything lands in the wizard as an editable draft: the host reviews
 * and changes anything before submitting, and admin still approves by hand
 * before it goes live. AI assists; it never publishes.
 */
function AiDraftPanel({ draft, setDraft, applicationBrief = "" }: { draft: RetreatDraft; setDraft: React.Dispatch<React.SetStateAction<RetreatDraft>>; applicationBrief?: string }) {
  // Prefill the brief from the host's approved application and open the panel,
  // so they can just press "Draft my retreat" instead of retyping their idea.
  const [open, setOpen] = useState(Boolean(applicationBrief));
  const [brief, setBrief] = useState(applicationBrief);
  const [pending, start] = useTransition();
  const [note, setNote] = useState<string | null>(null);

  const hasContent = Boolean(draft.name || draft.strapline || draft.story.some(Boolean) || draft.itinerary.some((d) => d.title));

  function generate() {
    if (!brief.trim()) return;
    if (hasContent && !confirm("This replaces the copy fields on this step (name, strapline, story, ideal guest) and your itinerary, accommodation, inclusions and activities with AI suggestions you can then edit. Continue?")) return;
    setNote(null);
    start(async () => {
      const s = await aiDraftRetreat(brief, draft);
      setDraft((d) => ({
        ...d,
        name: s.name || d.name,
        strapline: s.strapline || d.strapline,
        idealGuest: s.idealGuest.length ? s.idealGuest : d.idealGuest,
        story: s.story.length ? s.story : d.story,
        hotels: s.propertyDescription
          ? [{ name: (d.hotels ?? [])[0]?.name || "", description: s.propertyDescription }, ...(d.hotels ?? []).slice(1)]
          : (d.hotels ?? [{ name: "", description: "" }]),
        inclusions: s.inclusions.length ? s.inclusions : d.inclusions,
        highlights: s.highlights.length ? s.highlights : d.highlights,
        itinerary: s.itinerary.length
          ? resizeItinerary({ ...d, itinerary: s.itinerary.map((x) => ({ ...x, items: x.items.length ? x.items : [""] })) })
          : d.itinerary,
      }));
      setNote(
        s.ai
          ? "Drafted with AI. Review and edit everything below — nothing is submitted until you say so."
          : "Drafted from a template (AI isn't configured on this site). Edit everything below to make it yours.",
      );
    });
  }

  if (!open) {
    return (
      <div className="flex items-center justify-between gap-4 rounded-xl2 border border-ocean-500/30 bg-ocean-500/5 p-5">
        <div>
          <p className="font-display text-lg font-semibold text-ink">✨ Draft with AI</p>
          <p className="mt-0.5 text-sm text-ink-muted">Describe your retreat in a sentence and we&apos;ll write a first draft you can edit.</p>
        </div>
        <button onClick={() => setOpen(true)} className="flex-none rounded-full bg-ocean-600 px-5 py-2.5 text-xs uppercase tracking-eyebrow text-sand-50 hover:bg-ocean-700">
          Try it
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-xl2 border border-ocean-500/30 bg-ocean-500/5 p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="font-display text-lg font-semibold text-ink">✨ Draft with AI</p>
        <button onClick={() => setOpen(false)} className="text-xs uppercase tracking-eyebrow text-ink-muted hover:text-ink">Close</button>
      </div>
      <p className="mt-1 text-sm text-ink-muted">
        {applicationBrief
          ? "We've filled in the idea from your application — tweak it if you like, then draft your retreat."
          : "e.g. “A yoga & breathwork retreat for women wanting to reset after burnout, slow mornings and beach walks.”"}
      </p>
      <textarea
        rows={applicationBrief ? 5 : 3}
        value={brief}
        onChange={(e) => setBrief(e.target.value)}
        placeholder="Describe the retreat, who it's for, and the feeling you want guests to leave with…"
        className={cn(inp, "mt-3")}
      />
      <div className="mt-3 flex items-center gap-3">
        <button
          onClick={generate}
          disabled={pending || !brief.trim()}
          className="rounded-full bg-ocean-600 px-6 py-2.5 text-xs uppercase tracking-eyebrow text-sand-50 hover:bg-ocean-700 disabled:opacity-50"
        >
          {pending ? "Drafting…" : "Draft my retreat"}
        </button>
        <span className="text-xs text-ink-muted">Uses your duration ({draft.duration} days) &amp; destination ({draft.destinationName}).</span>
      </div>
      {note && <p className="mt-3 rounded-lg bg-palm-500/10 px-3 py-2 text-xs text-palm-600">{note}</p>}
    </div>
  );
}

function Suggest({ kind, draft, apply }: { kind: string; draft: RetreatDraft; apply: (v: string[]) => void }) {
  const [pending, start] = useTransition();
  return (
    <button
      onClick={() => start(async () => apply(await suggestCopy(kind, draft)))}
      disabled={pending}
      className="rounded-full bg-ocean-500/12 px-3 py-1 text-[0.62rem] uppercase tracking-eyebrow text-ocean-700 hover:bg-ocean-500/20 disabled:opacity-50"
    >
      {pending ? "…" : "✨ Suggest"}
    </button>
  );
}

export function GalleryUrlAdd({ onAdd }: { onAdd: (u: string) => void }) {
  const [v, setV] = useState("");
  const [err, setErr] = useState<string | null>(null);
  function add() {
    const url = v.trim();
    if (!/^https?:\/\/\S+/i.test(url)) { setErr("Enter a link starting with http:// or https://"); return; }
    setErr(null); onAdd(url); setV("");
  }
  return (
    <div className="mt-3">
      <div className="flex gap-2">
        <input
          value={v}
          onChange={(e) => setV(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
          placeholder="Paste an image URL to add to the gallery (https://…)"
          className="w-full rounded-lg border border-ink/15 bg-sand-50 px-3 py-2 text-sm text-ink placeholder:text-ink-muted/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-ocean-500"
        />
        <button type="button" onClick={add} className="flex-none rounded-full border border-ink/15 px-4 py-2 text-xs uppercase tracking-eyebrow text-ink-soft hover:border-ink/40">Add</button>
      </div>
      {err && <p className="mt-1 text-xs text-clay-600">{err}</p>}
    </div>
  );
}

export function PhotoUpload({ draftId, slot, url, onUploaded, onUploadedMany, onClear, compact, multiple }: { draftId: string; slot: string; url: string; onUploaded: (u: string) => void; onUploadedMany?: (urls: string[]) => void; onClear?: () => void; compact?: boolean; multiple?: boolean }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (!files.length) return;
    setErr(null);
    start(async () => {
      const uploaded: string[] = [];
      let failures = 0;
      for (let i = 0; i < files.length; i++) {
        if (files.length > 1) setProgress(`Uploading ${i + 1} of ${files.length}…`);
        // Downscale/compress big phone photos in the browser first so they
        // don't hit the server size cap and upload fast on mobile data.
        const ready = await prepareImageForUpload(files[i]);
        const fd = new FormData();
        fd.set("file", ready);
        // Unique slot per file so concurrent images don't overwrite each other.
        const fileSlot = files.length > 1 ? `${slot}-${i}` : slot;
        try {
          const u = await uploadRetreatPhoto(draftId, fileSlot, fd);
          if (u) uploaded.push(u);
          else failures++;
        } catch (err) {
          failures++;
          if (files.length === 1) setErr(err instanceof Error ? err.message : "Upload failed — paste an image URL instead.");
        }
      }
      setProgress(null);
      if (uploaded.length) {
        if (onUploadedMany) onUploadedMany(uploaded);
        else uploaded.forEach(onUploaded);
      }
      if (failures) setErr(`${failures} photo${failures > 1 ? "s" : ""} didn’t go through — try again or paste a URL.`);
      if (ref.current) ref.current.value = "";
    });
  }

  if (url && !compact) {
    return (
      <div className="relative inline-block">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt="" className="aspect-[16/9] w-full max-w-md rounded-xl object-cover" />
        <button onClick={onClear} className="absolute right-2 top-2 rounded-full bg-ink/70 px-3 py-1 text-[0.6rem] uppercase tracking-eyebrow text-sand-50">Replace</button>
      </div>
    );
  }
  return (
    <div className={compact ? "" : "space-y-2"}>
      <label className={cn("flex cursor-pointer items-center justify-center rounded-xl border border-dashed border-ink/25 px-2 text-center text-xs text-ink-muted hover:border-ink/50", compact ? "aspect-square" : "h-32")}>
        <input ref={ref} type="file" accept="image/*" multiple={multiple} className="hidden" onChange={onFile} />
        {pending ? (progress ?? "Uploading…") : compact ? (multiple ? "+ Add photos" : "+ Add") : "Click to upload a photo"}
      </label>
      {!compact && <UrlPasteRow onAdd={onUploaded} />}
      {err && <p className="text-xs text-clay-600">{err}</p>}
    </div>
  );
}

/**
 * "…or paste an image URL" — the fallback for when an upload won't go through,
 * or the photo already lives somewhere. Shared so the compact uploaders (which
 * have no room for it in their tile) can offer it alongside the grid.
 */
export function UrlPasteRow({ onAdd, label }: { onAdd: (u: string) => void; label?: string }) {
  const [value, setValue] = useState("");
  const [err, setErr] = useState<string | null>(null);

  function apply() {
    const v = value.trim();
    if (!/^https?:\/\/\S+/i.test(v)) { setErr("Enter a link starting with http:// or https://"); return; }
    setErr(null);
    onAdd(v);
    setValue("");
  }

  return (
    <div>
      <div className="flex gap-2">
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); apply(); } }}
          placeholder={label ?? "…or paste an image URL (https://…)"}
          className="w-full rounded-lg border border-ink/15 bg-sand-50 px-3 py-2 text-sm text-ink placeholder:text-ink-muted/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-ocean-500"
        />
        <button type="button" onClick={apply} className="flex-none rounded-full border border-ink/15 px-4 py-2 text-xs uppercase tracking-eyebrow text-ink-soft hover:border-ink/40">Use</button>
      </div>
      {err && <p className="mt-1 text-xs text-clay-600">{err}</p>}
    </div>
  );
}

/** A small move-earlier / move-later control for ordering photos. */
/** ✕ on a photo tile. Stops pointer/key events so it never starts a drag. */
function PhotoRemoveBtn({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title="Remove"
      onClick={onClick}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      className="absolute right-1 top-1 rounded-full bg-ink/70 p-1 text-sand-50 hover:bg-ink"
    >
      <svg viewBox="0 0 20 20" aria-hidden className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2.5">
        <path d="M5 5l10 10M15 5L5 15" />
      </svg>
    </button>
  );
}

// ---- helpers ---------------------------------------------------------------
export function toggle(list: string[], v: string) { return list.includes(v) ? list.filter((x) => x !== v) : [...list, v]; }
/** Move one item within a list, ignoring moves that would fall off either end. */
function moveInArray<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length || from === to) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}
export function updateArr<K extends keyof RetreatDraft>(setDraft: React.Dispatch<React.SetStateAction<RetreatDraft>>, key: K, i: number, patch: object) {
  setDraft((d) => {
    const arr = [...(d[key] as unknown as object[])];
    arr[i] = { ...(arr[i] as object), ...patch };
    return { ...d, [key]: arr } as RetreatDraft;
  });
}
