"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { CATEGORIES, type Category } from "@convex/lib/constants";
import { useMutation, useQuery } from "convex/react";
import { useState, type FormEvent } from "react";
import { Badge, Button, Card, EmptyState, ErrorText, PageTitle } from "@/components/ui";
import { errorMessage, todayIso } from "@/lib/format";

export default function BrowsePage() {
  const [category, setCategory] = useState<Category | "">("");
  const tools = useQuery(api.tools.list, { category: category || undefined });
  const [requestingId, setRequestingId] = useState<Id<"tools"> | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <>
      <PageTitle
        title="Browse tools"
        subtitle="Find something to borrow from your neighbors."
      />

      <div className="mb-4 flex items-center gap-2">
        <label htmlFor="category" className="text-sm font-medium">
          Category
        </label>
        <select
          id="category"
          className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm"
          value={category}
          onChange={(e) => setCategory(e.target.value as Category | "")}
        >
          <option value="">All categories</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      {notice ? (
        <p role="status" className="mb-4 rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">
          {notice}
        </p>
      ) : null}

      {tools === undefined ? (
        <p className="text-sm text-stone-500">Loading tools…</p>
      ) : tools.length === 0 ? (
        <EmptyState>No tools in this category yet.</EmptyState>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {tools.map((tool) => (
            <li key={tool._id}>
              <Card>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold">{tool.name}</h3>
                    <p className="text-sm text-stone-600">
                      {tool.category} · condition: {tool.condition}
                    </p>
                  </div>
                  <Badge tone={tool.available ? "green" : "amber"}>
                    {tool.available ? "Available" : "On loan"}
                  </Badge>
                </div>

                {tool.description ? (
                  <p className="mt-2 text-sm text-stone-700">{tool.description}</p>
                ) : null}

                <p className="mt-2 flex items-center gap-2 text-xs text-stone-500">
                  Owner: {tool.isMine ? "you" : tool.ownerName}
                  {tool.ownerTrusted ? <Badge tone="blue">Trusted Lender</Badge> : null}
                </p>

                {!tool.isMine ? (
                  requestingId === tool._id ? (
                    <RequestForm
                      toolId={tool._id}
                      onDone={(message) => {
                        setRequestingId(null);
                        setNotice(message);
                      }}
                      onCancel={() => setRequestingId(null)}
                    />
                  ) : (
                    <div className="mt-3">
                      <Button
                        onClick={() => {
                          setNotice(null);
                          setRequestingId(tool._id);
                        }}
                      >
                        Request to borrow
                      </Button>
                    </div>
                  )
                ) : null}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function RequestForm({
  toolId,
  onDone,
  onCancel,
}: {
  toolId: Id<"tools">;
  onDone: (message: string) => void;
  onCancel: () => void;
}) {
  const requestLoan = useMutation(api.loans.request);
  const today = todayIso();
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await requestLoan({ toolId, startDate, endDate });
      onDone("Request sent. The owner has been notified.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-3 grid gap-2 rounded-lg bg-stone-50 p-3">
      <div className="flex flex-wrap gap-3">
        <label className="text-sm font-medium">
          From
          <input
            type="date"
            required
            min={today}
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="mt-1 block rounded-lg border border-stone-300 px-2 py-1.5 text-sm"
          />
        </label>
        <label className="text-sm font-medium">
          Until
          <input
            type="date"
            required
            min={startDate}
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="mt-1 block rounded-lg border border-stone-300 px-2 py-1.5 text-sm"
          />
        </label>
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? "Sending…" : "Send request"}
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
      <ErrorText message={error} />
    </form>
  );
}
