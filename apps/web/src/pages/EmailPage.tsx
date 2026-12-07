import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { startSession } from "../api.ts";
import { getSavedEmail, saveCustomer, saveEmail } from "../session.ts";

const looksLikeEmail = (text: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text);

export function EmailPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState(getSavedEmail());
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (checking) return; // one click = one request
    const trimmed = email.trim().toLowerCase();
    if (!looksLikeEmail(trimmed)) {
      setError("Please enter a full email, like name@example.com.");
      return;
    }
    setError("");
    setChecking(true);
    try {
      const customer = await startSession(trimmed);
      saveEmail(trimmed);
      saveCustomer(customer);
      navigate("/shop");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setChecking(false);
    }
  }

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="flex w-full max-w-110 flex-col gap-5 rounded-card border border-line bg-white p-6 md:p-10"
    >
      <div className="flex flex-col gap-2">
        <h1 className="m-0 text-2xl font-bold">Enter your email</h1>
        <p className="m-0 text-base text-slate">
          We use it to show your prices, your coupons and your orders.
        </p>
      </div>
      <div>
        <label htmlFor="email" className="mb-2 block text-sm font-semibold">
          Email address
        </label>
        <input
          id="email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={error !== ""}
          aria-describedby={error ? "email-error" : undefined}
          className={`h-12 w-full rounded-input border-[1.5px] bg-white px-4 text-base font-medium text-navy ${
            error ? "border-red-fg" : "border-line-strong"
          }`}
        />
      </div>
      {error && (
        <div
          id="email-error"
          role="alert"
          className="rounded-input bg-red-bg px-4 py-3 text-sm text-red-fg"
        >
          {error}
        </div>
      )}
      <div className="rounded-input bg-blue-bg px-4 py-3 text-sm text-blue-fg">
        Demo tip: try <b>alice.gb@example.com</b> (GB, GBP) or <b>brian.ie@example.com</b> (IE,
        EUR).
      </div>
      <button
        type="submit"
        className="min-h-12 w-full cursor-pointer rounded-full border-0 bg-mint text-base font-semibold text-navy"
      >
        {checking ? "Checking…" : "Continue"}
      </button>
      <p className="m-0 text-sm text-slate">
        Demo app. Payments are simulated and no real money moves.
      </p>
    </form>
  );
}
