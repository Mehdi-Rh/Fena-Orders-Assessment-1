import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api.ts";

type Settings = { emailFails: boolean; refundsFail: boolean };
type Job = {
  id: number;
  type: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
};
type EmailRow = {
  id: number;
  reference: string;
  toEmail: string;
  status: string;
  attempts: number;
  lastError: string | null;
};

// Where the demo tools live. Defaults match the local setup.
const MAILPIT_URL = "http://localhost:8025";
const BANK_URL = "http://localhost:4000";

const TOGGLES: { key: keyof Settings; label: string }[] = [
  { key: "emailFails", label: "Confirmation emails fail" },
  { key: "refundsFail", label: "Refunds fail" },
];

function SettingToggle({ name, label, on }: { name: keyof Settings; label: string; on: boolean }) {
  const queryClient = useQueryClient();
  const change = useMutation({
    mutationFn: () => api<Settings>("/api/dev/settings", { method: "PUT", body: { [name]: !on } }),
    onSuccess: (data) => queryClient.setQueryData(["dev-settings"], data),
  });
  return (
    <button
      type="button"
      onClick={() => change.mutate()}
      className="min-h-11 rounded-input border border-line bg-white px-4 text-left font-semibold text-navy"
    >
      {label}: {on ? "ON (click to turn off)" : "OFF (click to turn on)"}
    </button>
  );
}

export function SimulatorPage() {
  const settings = useQuery({
    queryKey: ["dev-settings"],
    queryFn: () => api<Settings>("/api/dev/settings"),
  });
  const jobs = useQuery({
    queryKey: ["dev-jobs"],
    queryFn: () => api<{ jobs: Job[] }>("/api/dev/jobs"),
    refetchInterval: 2000,
  });
  const emails = useQuery({
    queryKey: ["dev-emails"],
    queryFn: () => api<{ emails: EmailRow[] }>("/api/dev/emails"),
    refetchInterval: 2000,
  });

  const firstError = settings.error ?? jobs.error ?? emails.error;
  if (firstError) {
    return (
      <p role="alert" className="rounded-input bg-red-bg px-4 py-3 text-sm text-red-fg">
        {firstError.message}
      </p>
    );
  }

  return (
    <div className="flex w-full max-w-4xl flex-col gap-6">
      <h1 className="m-0 text-3xl font-bold">Demo tools</h1>
      <p className="m-0 text-slate">For the demo only. Not part of the shop.</p>

      <section className="flex flex-col gap-3">
        <h2 className="m-0 text-xl font-bold">Make things fail</h2>
        {settings.data ? (
          TOGGLES.map((t) => (
            <SettingToggle key={t.key} name={t.key} label={t.label} on={settings.data[t.key]} />
          ))
        ) : (
          <p className="text-slate">Loading settings…</p>
        )}
      </section>

      <section className="flex flex-wrap gap-4">
        <a
          href={MAILPIT_URL}
          target="_blank"
          rel="noreferrer"
          className="flex min-h-11 items-center"
        >
          Open Mailpit (inbox)
        </a>
        <a href={BANK_URL} target="_blank" rel="noreferrer" className="flex min-h-11 items-center">
          Open Demo Bank control panel
        </a>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="m-0 text-xl font-bold">Outbox jobs</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr>
                <th>Id</th>
                <th>Type</th>
                <th>Status</th>
                <th>Attempts</th>
                <th>Last error</th>
              </tr>
            </thead>
            <tbody>
              {(jobs.data?.jobs ?? []).map((job) => (
                <tr key={job.id}>
                  <td>{job.id}</td>
                  <td>{job.type}</td>
                  <td>{job.status}</td>
                  <td>
                    {job.attempts}/{job.maxAttempts}
                  </td>
                  <td>{job.lastError ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="m-0 text-xl font-bold">Emails</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr>
                <th>Order</th>
                <th>To</th>
                <th>Status</th>
                <th>Attempts</th>
                <th>Last error</th>
              </tr>
            </thead>
            <tbody>
              {(emails.data?.emails ?? []).map((email) => (
                <tr key={email.id}>
                  <td>{email.reference}</td>
                  <td>{email.toEmail}</td>
                  <td>{email.status}</td>
                  <td>{email.attempts}</td>
                  <td>{email.lastError ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
