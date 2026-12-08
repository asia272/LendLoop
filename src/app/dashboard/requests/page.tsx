"use client";

import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import { LoanCard } from "@/components/LoanCard";
import { EmptyState, PageTitle } from "@/components/ui";

export default function MyRequestsPage() {
  const loans = useQuery(api.loans.myRequests);

  return (
    <>
      <PageTitle title="My requests" subtitle="Tools you asked to borrow." />
      {loans === undefined ? (
        <p className="text-sm text-stone-500">Loading…</p>
      ) : loans.length === 0 ? (
        <EmptyState>You have not requested anything yet. Browse tools to get started.</EmptyState>
      ) : (
        <ul className="grid gap-3">
          {loans.map((loan) => (
            <li key={loan._id}>
              <LoanCard loan={loan} perspective="borrower" />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
