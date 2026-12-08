"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { LoanCard } from "@/components/LoanCard";
import { Button, EmptyState, ErrorText, PageTitle } from "@/components/ui";
import { errorMessage } from "@/lib/format";

export default function IncomingPage() {
  const loans = useQuery(api.loans.incoming);
  const respond = useMutation(api.loans.respond);
  const markReturned = useMutation(api.loans.markReturned);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(loanId: string, action: () => Promise<unknown>) {
    setBusyId(loanId);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <PageTitle
        title="Incoming requests"
        subtitle="Neighbors who want to borrow your tools."
      />
      <ErrorText message={error} />

      {loans === undefined ? (
        <p className="text-sm text-stone-500">Loading…</p>
      ) : loans.length === 0 ? (
        <EmptyState>No requests yet.</EmptyState>
      ) : (
        <ul className="mt-2 grid gap-3">
          {loans.map((loan) => {
            const id = loan._id as Id<"loans">;
            const busy = busyId === loan._id;
            return (
              <li key={loan._id}>
                <LoanCard
                  loan={loan}
                  perspective="owner"
                  actions={
                    loan.status === "requested" ? (
                      <>
                        <Button
                          disabled={busy}
                          onClick={() => run(loan._id, () => respond({ loanId: id, decision: "approved" }))}
                        >
                          Approve
                        </Button>
                        <Button
                          variant="secondary"
                          disabled={busy}
                          onClick={() => run(loan._id, () => respond({ loanId: id, decision: "declined" }))}
                        >
                          Decline
                        </Button>
                      </>
                    ) : loan.status === "approved" ? (
                      <Button
                        disabled={busy}
                        onClick={() => run(loan._id, () => markReturned({ loanId: id }))}
                      >
                        Mark as returned
                      </Button>
                    ) : null
                  }
                />
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
