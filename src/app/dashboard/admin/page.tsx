"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { LoanCard } from "@/components/LoanCard";
import { Badge, Button, Card, EmptyState, ErrorText, PageTitle } from "@/components/ui";
import { errorMessage } from "@/lib/format";

export default function AdminPage() {
  // The UI hides this page from non-admins, but the real protection is in Convex:
  // the admin queries below throw "Admin access required." for everyone else.
  const me = useQuery(api.users.me);
  const isAdmin = me?.role === "admin";

  const users = useQuery(api.users.adminList, isAdmin ? {} : "skip");
  const loans = useQuery(api.loans.listAll, isAdmin ? {} : "skip");
  const tools = useQuery(api.tools.list, isAdmin ? {} : "skip");

  const setTrusted = useMutation(api.users.setTrustedLender);
  const removeTool = useMutation(api.tools.remove);
  const [error, setError] = useState<string | null>(null);

  if (me === undefined) return <p className="text-sm text-stone-500">Loading…</p>;
  if (!isAdmin) {
    return <EmptyState>This page is for admins only.</EmptyState>;
  }

  async function guarded(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <>
      <PageTitle title="Admin" subtitle="Moderate listings, review loans and recognize reliable lenders." />
      <ErrorText message={error} />

      <h2 className="mb-3 mt-4 text-lg font-semibold">People</h2>
      {users === undefined ? (
        <p className="text-sm text-stone-500">Loading…</p>
      ) : (
        <ul className="grid gap-2">
          {users.map((user) => (
            <li key={user._id}>
              <Card>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{user.name}</span>
                    {user.role === "admin" ? <Badge tone="blue">admin</Badge> : null}
                    {user.trustedLender ? <Badge tone="green">Trusted Lender</Badge> : null}
                  </div>
                  <Button
                    variant="secondary"
                    onClick={() =>
                      guarded(() =>
                        setTrusted({ userId: user._id as Id<"users">, trusted: !user.trustedLender }),
                      )
                    }
                  >
                    {user.trustedLender ? "Remove Trusted Lender" : "Mark as Trusted Lender"}
                  </Button>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}

      <h2 className="mb-3 mt-8 text-lg font-semibold">All listings</h2>
      {tools === undefined ? (
        <p className="text-sm text-stone-500">Loading…</p>
      ) : tools.length === 0 ? (
        <EmptyState>No listings.</EmptyState>
      ) : (
        <ul className="grid gap-2">
          {tools.map((tool) => (
            <li key={tool._id}>
              <Card>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-medium">{tool.name}</span>
                    <span className="ml-2 text-sm text-stone-600">
                      {tool.category} · owner: {tool.ownerName}
                    </span>
                  </div>
                  <Button
                    variant="danger"
                    onClick={() => {
                      if (window.confirm(`Remove "${tool.name}"? Open requests will be cancelled.`)) {
                        void guarded(() => removeTool({ toolId: tool._id }));
                      }
                    }}
                  >
                    Remove listing
                  </Button>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}

      <h2 className="mb-3 mt-8 text-lg font-semibold">All loans</h2>
      {loans === undefined ? (
        <p className="text-sm text-stone-500">Loading…</p>
      ) : loans.length === 0 ? (
        <EmptyState>No loans yet.</EmptyState>
      ) : (
        <ul className="grid gap-3">
          {loans.map((loan) => (
            <li key={loan._id}>
              <LoanCard loan={loan} perspective="admin" />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
