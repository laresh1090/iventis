"use client";

/**
 * Login, sign-up and password forms connected to the auth API
 * (/api/v1/auth/*, see backend/src/auth). The visual design is unchanged;
 * these components only add the behaviour and an error line.
 */
import { useRouter } from "next/navigation";
import { useState, type ComponentProps, type ReactNode } from "react";
import { authClient } from "@iventis/backend/auth/client";
import { SwapForm } from "@/components/ui/form-swap";

/** Where to go after login: the ?next= page if it is one of ours, else the dashboard. */
export function nextPath(fallback = "/dashboard"): string {
  const next = new URLSearchParams(window.location.search).get("next");
  // Only same-site paths: "/events", never "//evil.com" or "https://...".
  return next && next.startsWith("/") && !next.startsWith("//") ? next : fallback;
}

/** Turns API errors into sentences a person can act on. */
export function friendlyError(error: { code?: string; message?: string; status?: number } | null | undefined): string {
  switch (error?.code) {
    case "INVALID_EMAIL_OR_PASSWORD":
      return "That email and password don't match. Try again or reset your password.";
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return "An account with this email already exists. Log in instead.";
    case "PASSWORD_TOO_SHORT":
      return "Your password needs at least 8 characters.";
    case "INVALID_TOKEN":
      return "This link has expired or was already used. Ask for a new one.";
    case "ORGANIZATION_ALREADY_EXISTS":
    case "SLUG_IS_TAKEN":
      return "That workspace address is taken. Try another one.";
  }
  if (error?.status === 429) return "Too many attempts. Wait a minute and try again.";
  if (error?.code === "PROVIDER_NOT_FOUND" || /provider not found/i.test(error?.message ?? "")) {
    return "This sign-in option isn't switched on yet. Use your email instead.";
  }
  return error?.message || "Something went wrong. Please try again.";
}

/** The red error line shown at the top of a form. */
export function FormAlert({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="flex items-start gap-2 rounded-xl bg-[#FDECEC] px-4 py-3 text-sm font-medium text-[#B42318]">
      <i className="fa-regular fa-circle-exclamation mt-0.5" />
      <span>{children}</span>
    </p>
  );
}

const PENDING = "aria-busy:[&_button[type=submit]]:pointer-events-none aria-busy:[&_button[type=submit]]:opacity-60";

/** The Google and LinkedIn buttons (login and sign-up pages). */
export function SocialButtons({ className, buttonClassName }: { className: string; buttonClassName: string }) {
  const [error, setError] = useState("");
  const go = async (provider: "google" | "linkedin") => {
    setError("");
    const { error } = await authClient.signIn.social({
      provider,
      callbackURL: nextPath(),
      newUserCallbackURL: "/onboarding",
      errorCallbackURL: "/login",
    });
    if (error) setError(friendlyError(error));
  };
  return (
    <>
      <div className={className}>
        <button type="button" onClick={() => go("google")} className={buttonClassName}>
          <i className="fa-brands fa-google text-[#4285F4]" />
          Google
        </button>
        <button type="button" onClick={() => go("linkedin")} className={buttonClassName}>
          <i className="fa-brands fa-linkedin text-[#0A66C2]" />
          LinkedIn
        </button>
      </div>
      {error ? (
        <div className="mt-3">
          <FormAlert>{error}</FormAlert>
        </div>
      ) : null}
    </>
  );
}

/** Sign-up: creates the account, then continues to onboarding. */
export function SignupForm({ className, children, ...props }: ComponentProps<"form">) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  return (
    <form
      {...props}
      className={`${className ?? ""} ${PENDING}`}
      aria-busy={pending}
      onSubmit={async (e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        setError("");
        setPending(true);
        const { error } = await authClient.signUp.email({
          name: `${data.get("first")} ${data.get("last")}`.trim(),
          email: String(data.get("email")),
          password: String(data.get("password")),
        });
        if (error) {
          setPending(false);
          setError(friendlyError(error));
          return;
        }
        router.push("/onboarding");
      }}
    >
      <FormAlert>{error}</FormAlert>
      {children}
    </form>
  );
}

/** Forgot password: asks for a reset email, then shows "check your inbox". */
export function ResetRequestForm(props: ComponentProps<"form">) {
  return (
    <SwapForm
      {...props}
      submit={async (form) => {
        const email = String(new FormData(form).get("email"));
        // Always show "check your inbox", whether or not the account exists,
        // so the form can't be used to find out who has an account.
        await authClient.requestPasswordReset({ email, redirectTo: "/reset-password" });
      }}
    />
  );
}

/** Reset password: sets the new password using the token from the email link. */
export function NewPasswordForm({ className, children, ...props }: ComponentProps<"form">) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  return (
    <form
      {...props}
      className={`${className ?? ""} ${PENDING}`}
      aria-busy={pending}
      onSubmit={async (e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const password = String(data.get("password"));
        if (password !== String(data.get("confirm"))) {
          setError("The two passwords don't match.");
          return;
        }
        const params = new URLSearchParams(window.location.search);
        const token = params.get("token");
        if (!token || params.get("error")) {
          setError(friendlyError({ code: "INVALID_TOKEN" }));
          return;
        }
        setError("");
        setPending(true);
        const { error } = await authClient.resetPassword({ newPassword: password, token });
        if (error) {
          setPending(false);
          setError(friendlyError(error));
          return;
        }
        router.push("/login?reset=1");
      }}
    >
      <FormAlert>{error}</FormAlert>
      {children}
    </form>
  );
}
