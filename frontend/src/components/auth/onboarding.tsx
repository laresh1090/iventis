"use client";

/**
 * <OnboardingWizard /> pieces. The step, the brand (step 2) and the invites
 * (step 4) live in context at the wizard root; each part that changes reads
 * it, while the step content itself stays server-rendered.
 *
 * "Finish setup" (end of step 4) creates the workspace through the auth API
 * (name, address, brand colour), makes it active and sends the invitations.
 */
import { createContext, useContext, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { authClient } from "@iventis/backend/auth/client";
import type { RoleName } from "@iventis/backend/auth/permissions";
import { FormAlert, friendlyError } from "./auth-forms";

const TOTAL = 5;
const FINISH_STEP = TOTAL - 1;
type WizardState = { step: number; go: (n: number) => void; next: () => void; busy: boolean; error: string };
const Wizard = createContext<WizardState>({ step: 1, go: () => {}, next: () => {}, busy: false, error: "" });

// ---------- step 2 state: brand name → address + live preview ----------
const slugify = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
type Brand = { name: string; slug: string; accent: string; setName: (v: string) => void; setSlug: (v: string) => void; setAccent: (v: string) => void };
const BrandCtx = createContext<Brand | null>(null);
const useBrand = () => useContext(BrandCtx)!;

// ---------- step 4 state: team invite rows ----------
type InviteRow = { id: number; email: string; role: RoleName };
type Invites = { rows: InviteRow[]; update: (id: number, patch: Partial<InviteRow>) => void; add: () => void };
const InvitesCtx = createContext<Invites | null>(null);
const ROLE_OPTIONS: { value: RoleName; label: string }[] = [
  { value: "organiser", label: "Organiser" },
  { value: "editor", label: "Editor" },
  { value: "door_staff", label: "Door staff" },
];

export function WizardRoot({ className, children }: { className: string; children: ReactNode }) {
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // brand
  const [name, setNameRaw] = useState("");
  const [slug, setSlugRaw] = useState("");
  const [accent, setAccent] = useState("#0E8F62");
  const slugEdited = useRef(false);
  const setName = (v: string) => {
    setNameRaw(v);
    if (!slugEdited.current) setSlugRaw(slugify(v.trim()));
  };
  const setSlug = (v: string) => {
    slugEdited.current = true;
    setSlugRaw(slugify(v));
  };

  // invites
  const [rows, setRows] = useState<InviteRow[]>([{ id: 0, email: "", role: "organiser" }]);
  const invites: Invites = {
    rows,
    update: (id, patch) => setRows((r) => r.map((row) => (row.id === id ? { ...row, ...patch } : row))),
    add: () => setRows((r) => [...r, { id: r.length, email: "", role: "organiser" }]),
  };

  const go = (n: number) => {
    setError("");
    setStep(Math.max(1, Math.min(TOTAL, n)));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  /** Creates the workspace and sends invites; on success shows the last step. */
  const finish = async () => {
    if (!name.trim() || !slug) {
      setError("Give your workspace a name and address first.");
      go(2);
      return;
    }
    setBusy(true);
    setError("");
    const { data: workspace, error: createError } = await authClient.organization.create({
      name: name.trim(),
      slug,
      brandColor: accent,
    });
    if (createError || !workspace) {
      setBusy(false);
      setError(friendlyError(createError));
      if (createError?.code === "ORGANIZATION_ALREADY_EXISTS" || createError?.code === "SLUG_IS_TAKEN") go(2);
      return;
    }
    await authClient.organization.setActive({ organizationId: workspace.id });
    const emails = rows.filter((r) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email.trim()));
    await Promise.all(
      emails.map((r) => authClient.organization.inviteMember({ email: r.email.trim(), role: r.role, organizationId: workspace.id })),
    );
    setBusy(false);
    go(TOTAL);
  };

  const next = () => (step === FINISH_STEP ? void finish() : go(step + 1));

  return (
    <Wizard.Provider value={{ step, go, next, busy, error }}>
      <BrandCtx.Provider value={{ name, slug, accent, setName, setSlug, setAccent }}>
        <InvitesCtx.Provider value={invites}>
          <div data-onboarding="" data-step={step} className={className}>
            {children}
          </div>
        </InvitesCtx.Provider>
      </BrandCtx.Provider>
    </Wizard.Provider>
  );
}

export function StepItem({ n, ...rest }: ComponentProps<"li"> & { n: number }) {
  const { step } = useContext(Wizard);
  return <li data-step-item={n} aria-current={n === step ? "step" : undefined} data-done={String(n < step)} {...rest} />;
}

export function StepNum() {
  return <span data-step-num="">{useContext(Wizard).step}</span>;
}

export function WizardProgress() {
  const { step } = useContext(Wizard);
  return <div data-progress="" className="h-full bg-brand-500 transition-all duration-500" style={{ width: (step / TOTAL) * 100 + "%" }} />;
}

export function StepPanel({ n, children }: { n: number; children: ReactNode }) {
  const { step } = useContext(Wizard);
  return (
    <section data-step-panel={n} hidden={n !== step}>
      {children}
    </section>
  );
}

export function WizardFooter() {
  const { step, go, next, busy, error } = useContext(Wizard);
  return (
    <footer data-actions="" hidden={step === TOTAL} className="sticky bottom-0 z-20 border-t border-forest-900/10 bg-paper/95 backdrop-blur">
      {error ? (
        <div className="mx-auto max-w-4xl px-5 pt-4 sm:px-8 lg:px-0">
          <FormAlert>{error}</FormAlert>
        </div>
      ) : null}
      <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-5 py-4 sm:px-8 lg:px-0">
        <button type="button" data-back="" onClick={() => go(step - 1)} className={`${step === 1 ? "invisible " : ""}inline-flex items-center gap-2 rounded-full px-4 py-3 font-medium text-forest-900 transition hover:bg-forest-900/5`}>
          <i className="fa-regular fa-arrow-left text-sm" />
          Back
        </button>
        <div className="flex items-center gap-2">
          <button type="button" data-skip="" onClick={next} className={`rounded-full px-4 py-3 text-sm font-medium text-ink-500 transition hover:text-forest-900${step === 1 || step === TOTAL ? " hidden" : ""}`}>
            Skip
          </button>
          <button type="button" data-next="" onClick={next} disabled={busy} aria-busy={busy} className="inline-flex items-center gap-2 rounded-full bg-forest-900 px-7 py-3.5 font-semibold text-white transition hover:bg-forest-800 disabled:opacity-60">
            <span data-next-label="">{step === FINISH_STEP ? (busy ? "Setting up…" : "Finish setup") : "Continue"}</span>
            <i className={`fa-regular ${busy ? "fa-spinner-third animate-spin" : "fa-arrow-right"} text-sm`} />
          </button>
        </div>
      </div>
    </footer>
  );
}

// ---------- step 2: brand fields and preview ----------
export function BrandNameInput(props: ComponentProps<"input">) {
  const { name, setName } = useBrand();
  return <input data-slug-source="" {...props} value={name} onChange={(e) => setName(e.target.value)} />;
}

export function SlugInput(props: ComponentProps<"input">) {
  const { slug, setSlug } = useBrand();
  return <input data-slug-out="" {...props} value={slug} onChange={(e) => setSlug(e.target.value)} />;
}

export function SlugPreview() {
  return <span data-slug-preview="">{useBrand().slug || "your-brand"}</span>;
}

export function BrandInitials({ className }: { className: string }) {
  const name = useBrand().name.trim();
  return (
    <span className={className} data-brand-initials="">
      {(name.match(/\b[a-z0-9]/gi) ?? ["Y"]).slice(0, 2).join("").toUpperCase()}
    </span>
  );
}

export function BrandName({ className }: { className: string }) {
  return (
    <p className={className} data-brand-name="">
      {useBrand().name.trim() || "Your brand"}
    </p>
  );
}

export function BrandPreview(props: ComponentProps<"div">) {
  return <div data-brand-preview="" style={{ "--accent": useBrand().accent }} {...props} />;
}

export function Swatch({ value, ...rest }: ComponentProps<"input"> & { value: string }) {
  const { accent, setAccent } = useBrand();
  return <input type="radio" data-swatch="" {...rest} value={value} checked={accent === value} onChange={() => setAccent(value)} />;
}

// ---------- step 3: fake extension install ----------
const ExtCtx = createContext<[boolean, () => void]>([false, () => {}]);

export function ExtCard({ className, children }: { className: string; children: ReactNode }) {
  const [installed, setInstalled] = useState(false);
  return (
    <ExtCtx.Provider value={[installed, () => setInstalled(true)]}>
      <div data-ext="" data-installed={String(installed)} className={className}>
        {children}
      </div>
    </ExtCtx.Provider>
  );
}

export function ExtInstall(props: ComponentProps<"button">) {
  const [, install] = useContext(ExtCtx);
  return <button type="button" data-ext-install="" {...props} onClick={install} />;
}

// ---------- step 4: team invite rows ----------
export function Invites() {
  const { rows, update, add } = useContext(InvitesCtx)!;
  return (
    <>
      <div data-invites="" className="mt-5 space-y-3">
        {rows.map((row) => (
          <div key={row.id} data-invite-row="" className="flex gap-2">
            <input type="email" value={row.email} onChange={(e) => update(row.id, { email: e.target.value })} autoFocus={row.id > 0 && row.id === rows[rows.length - 1].id} placeholder="teammate@email.com" aria-label="Teammate email" className="h-11 min-w-0 flex-1 rounded-xl border border-ink-100 px-3.5 text-sm text-forest-900 outline-none transition placeholder:text-ink-300 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
            <select value={row.role} onChange={(e) => update(row.id, { role: e.target.value as RoleName })} aria-label="Role" className="h-11 rounded-xl border border-ink-100 bg-white px-3 text-sm text-forest-900 outline-none focus:border-brand-500">
              {ROLE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>
      <button type="button" data-invite-add="" onClick={add} className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-brand-600 hover:text-brand-700">
        <i className="fa-regular fa-plus" />
        Add another
      </button>
    </>
  );
}
