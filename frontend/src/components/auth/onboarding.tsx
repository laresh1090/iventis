"use client";

/**
 * <OnboardingWizard /> pieces. The step lives in context; each part that
 * changes with it (stepper, panels, progress, action bar) reads it, while the
 * step content itself stays server-rendered.
 */
import { createContext, useContext, useRef, useState, type ComponentProps, type ReactNode } from "react";

const TOTAL = 5;
const Wizard = createContext<{ step: number; go: (n: number) => void }>({ step: 1, go: () => {} });

export function WizardRoot({ className, children }: { className: string; children: ReactNode }) {
  const [step, setStep] = useState(1);
  const go = (n: number) => {
    setStep(Math.max(1, Math.min(TOTAL, n)));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  return (
    <Wizard.Provider value={{ step, go }}>
      <div data-onboarding="" data-step={step} className={className}>
        {children}
      </div>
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
  const { step, go } = useContext(Wizard);
  return (
    <footer data-actions="" hidden={step === TOTAL} className="sticky bottom-0 z-20 border-t border-forest-900/10 bg-paper/95 backdrop-blur">
      <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-5 py-4 sm:px-8 lg:px-0">
        <button type="button" data-back="" onClick={() => go(step - 1)} className={`${step === 1 ? "invisible " : ""}inline-flex items-center gap-2 rounded-full px-4 py-3 font-medium text-forest-900 transition hover:bg-forest-900/5`}>
          <i className="fa-regular fa-arrow-left text-sm" />
          Back
        </button>
        <div className="flex items-center gap-2">
          <button type="button" data-skip="" onClick={() => go(step + 1)} className={`rounded-full px-4 py-3 text-sm font-medium text-ink-500 transition hover:text-forest-900${step === 1 || step === TOTAL ? " hidden" : ""}`}>
            Skip
          </button>
          <button type="button" data-next="" onClick={() => go(step + 1)} className="inline-flex items-center gap-2 rounded-full bg-forest-900 px-7 py-3.5 font-semibold text-white transition hover:bg-forest-800">
            <span data-next-label="">{step === TOTAL - 1 ? "Finish setup" : "Continue"}</span>
            <i className="fa-regular fa-arrow-right text-sm" />
          </button>
        </div>
      </div>
    </footer>
  );
}

// ---------- step 2: brand name → address + live preview ----------
const slugify = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
type Brand = { name: string; slug: string; accent: string; setName: (v: string) => void; setSlug: (v: string) => void; setAccent: (v: string) => void };
const BrandCtx = createContext<Brand | null>(null);
const useBrand = () => useContext(BrandCtx)!;

export function BrandScope({ children }: { children: ReactNode }) {
  const [name, setNameRaw] = useState("Lagos Founders Meetup");
  const [slug, setSlugRaw] = useState("lagos-founders-meetup");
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
  return <BrandCtx.Provider value={{ name, slug, accent, setName, setSlug, setAccent }}>{children}</BrandCtx.Provider>;
}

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
  const [rows, setRows] = useState([0]);
  return (
    <>
      <div data-invites="" className="mt-5 space-y-3">
        {rows.map((id) => (
          <div key={id} data-invite-row="" className="flex gap-2">
            <input type="email" autoFocus={id > 0 && id === rows[rows.length - 1]} placeholder="teammate@email.com" aria-label="Teammate email" className="h-11 min-w-0 flex-1 rounded-xl border border-ink-100 px-3.5 text-sm text-forest-900 outline-none transition placeholder:text-ink-300 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
            <select aria-label="Role" className="h-11 rounded-xl border border-ink-100 bg-white px-3 text-sm text-forest-900 outline-none focus:border-brand-500">
              <option>Organiser</option>
              <option>Editor</option>
              <option>Door staff</option>
            </select>
          </div>
        ))}
      </div>
      <button type="button" data-invite-add="" onClick={() => setRows((r) => [...r, r.length])} className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-brand-600 hover:text-brand-700">
        <i className="fa-regular fa-plus" />
        Add another
      </button>
    </>
  );
}
