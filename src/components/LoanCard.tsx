"use client";

import type { ReactNode } from "react";
import { Badge, Card } from "@/components/ui";
import { timeAgo } from "@/lib/format";

export type LoanView = {
  _id: string;
  toolName: string;
  ownerName: string;
  borrowerName: string;
  startDate: string;
  endDate: string;
  status: "requested" | "approved" | "declined" | "returned" | "cancelled";
  overdue: boolean;
  daysOverdue: number;
  lastReminderAt?: number;
};

const statusTone = {
  requested: "amber",
  approved: "green",
  declined: "red",
  returned: "gray",
  cancelled: "gray",
} as const;

const statusLabel = {
  requested: "Waiting for answer",
  approved: "Approved",
  declined: "Declined",
  returned: "Returned",
  cancelled: "Cancelled",
} as const;

export function LoanCard({
  loan,
  perspective,
  actions,
}: {
  loan: LoanView;
  /** "borrower": show who owns the tool. "owner": show who wants it. "admin": show both. */
  perspective: "borrower" | "owner" | "admin";
  actions?: ReactNode;
}) {
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold">{loan.toolName}</h3>
          <p className="text-sm text-stone-600">
            {loan.startDate} → {loan.endDate}
          </p>
          <p className="mt-1 text-sm text-stone-600">
            {perspective === "borrower" && <>Lender: {loan.ownerName}</>}
            {perspective === "owner" && <>Requested by: {loan.borrowerName}</>}
            {perspective === "admin" && (
              <>
                {loan.ownerName} → {loan.borrowerName}
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={statusTone[loan.status]}>{statusLabel[loan.status]}</Badge>
          {loan.overdue ? (
            <Badge tone="red">
              Overdue {loan.daysOverdue} day{loan.daysOverdue === 1 ? "" : "s"}
            </Badge>
          ) : null}
        </div>
      </div>

      {loan.lastReminderAt ? (
        <p className="mt-2 text-xs text-stone-500">
          Reminder sent {timeAgo(loan.lastReminderAt)}
        </p>
      ) : null}

      {actions ? <div className="mt-3 flex flex-wrap gap-2">{actions}</div> : null}
    </Card>
  );
}
