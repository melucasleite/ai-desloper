"use client";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function LoginForm() {
  const params = useSearchParams();
  const [signup, setSignup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(params.get("error") || "");
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    const form = new FormData(event.currentTarget);
    const credentials = {
      email: String(form.get("email")).trim(),
      password: String(form.get("password")),
    };
    try {
      const auth = createClient().auth;
      const { data, error } = signup
        ? await auth.signUp(credentials)
        : await auth.signInWithPassword(credentials);
      if (error || !data.session) {
        setMessage(error?.message || "Could not sign in.");
        setBusy(false);
        return;
      }
      window.location.assign(
        "/auth/callback?next=" +
          encodeURIComponent(params.get("next") || "/dashboard"),
      );
    } catch {
      setMessage("Unable to connect. Please try again.");
      setBusy(false);
    }
  }
  const field =
    "mt-2 w-full rounded-xl border border-ink/20 px-4 py-3 text-base";
  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <label>
        Email
        <input
          name="email"
          type="email"
          autoComplete="email"
          required
          className={field}
        />
      </label>
      <label>
        Password
        <input
          name="password"
          type="password"
          minLength={8}
          required
          autoComplete={signup ? "new-password" : "current-password"}
          className={field}
        />
      </label>
      {message && (
        <p role="alert" className="text-sm text-red-700">
          {message}
        </p>
      )}
      <button
        disabled={busy}
        type="submit"
        className="rounded-xl bg-ink px-4 py-3 font-medium text-white"
      >
        {busy ? "Please wait…" : signup ? "Create account" : "Sign in"}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setSignup(!signup);
          setMessage("");
        }}
        className="text-sm underline underline-offset-4"
      >
        {signup
          ? "Already have an account? Sign in"
          : "New here? Create an account"}
      </button>
    </form>
  );
}
