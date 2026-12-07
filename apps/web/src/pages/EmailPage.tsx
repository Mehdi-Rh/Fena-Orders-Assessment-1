import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { startSession } from "../api.ts";
import { getSavedEmail, saveCustomer, saveEmail } from "../session.ts";
import { buttonClass, InfoBox, inputClass, Spinner } from "../components/ui.tsx";

const looksLikeEmail = (text: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text);

// T39b: design 01 (Desktop-01-Email.png, M1). Wrong format = red border + red text under the input.
// Unknown email (or any server error) = red box, then the blue demo tip with the two seed emails.
export function EmailPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState(getSavedEmail());
  const [formatError, setFormatError] = useState("");
  const [serverError, setServerError] = useState("");
  const [checking, setChecking] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (checking) return; // one click = one request
    const trimmed = email.trim().toLowerCase();
    setServerError("");
    if (!looksLikeEmail(trimmed)) {
      setFormatError("Please enter a full email, like name@example.com.");
      return;
    }
    setFormatError("");
    setChecking(true);
    try {
      const customer = await startSession(trimmed);
      saveEmail(trimmed);
      saveCustomer(customer);
      navigate("/shop");
    } catch (err) {
      setServerError((err as Error).message);
    } finally {
      setChecking(false);
    }
  }

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="flex w-full max-w-110 flex-col gap-[22px] md:my-auto md:rounded-card md:border md:border-line md:bg-white md:p-10"
    >
      <div className="flex flex-col gap-2">
        <h1 className="m-0 text-[26px] font-bold">Enter your email</h1>
        <p className="m-0 text-[15px] leading-[1.55] text-slate">
          We use it to show your prices, your coupons and your orders.
        </p>
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor="email" className="block text-[13px] font-semibold">
          Email address
        </label>
        <input
          id="email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={formatError !== ""}
          aria-describedby={formatError ? "email-error" : undefined}
          className={inputClass(formatError ? "error" : "normal")}
        />
        {formatError && (
          <p id="email-error" role="alert" className="m-0 text-sm font-semibold text-red-fg">
            {formatError}
          </p>
        )}
      </div>
      {serverError && (
        <div className="flex flex-col gap-2">
          <InfoBox tone="red" role="alert">
            {serverError}
          </InfoBox>
          <InfoBox tone="blue">
            Demo tip: try <b>alice.gb@example.com</b> (GB, GBP) or <b>brian.ie@example.com</b> (IE,
            EUR).
          </InfoBox>
        </div>
      )}
      <button type="submit" className={buttonClass("primary") + " w-full"}>
        {checking ? (
          <>
            <Spinner />
            Checking…
          </>
        ) : (
          "Continue"
        )}
      </button>
      <p className="m-0 text-[13px] leading-normal text-slate">
        Demo app. Payments are simulated and no real money moves.
      </p>
    </form>
  );
}
