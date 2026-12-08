"use client";

import { UserButton } from "@clerk/nextjs";
import { api } from "@convex/_generated/api";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { ErrorText } from "@/components/ui";
import { errorMessage } from "@/lib/format";

const links = [
  { href: "/dashboard", label: "Browse tools" },
  { href: "/dashboard/listings", label: "My listings" },
  { href: "/dashboard/requests", label: "My requests" },
  { href: "/dashboard/incoming", label: "Incoming requests" },
];

export default function DashboardLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { isAuthenticated, isLoading } = useConvexAuth();
  const storeUser = useMutation(api.users.store);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Create (or refresh) this person's row in Convex before showing any page that needs it.
  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    storeUser({})
      .then(() => !cancelled && setReady(true))
      .catch((err) => !cancelled && setError(errorMessage(err)));
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, storeUser]);

  const me = useQuery(api.users.me, ready ? {} : "skip");

  if (isLoading) {
    return <p className="p-8 text-center text-stone-500">Loading…</p>;
  }
  if (!isAuthenticated) {
    return (
      <p className="p-8 text-center text-stone-600">
        Please <Link className="underline" href="/">sign in</Link> to continue.
      </p>
    );
  }

  const allLinks = me?.role === "admin" ? [...links, { href: "/dashboard/admin", label: "Admin" }] : links;

  return (
    <div className="mx-auto max-w-5xl px-4 py-6">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 pb-4">
        <Link href="/" className="text-lg font-semibold tracking-tight text-green-900">
          LendLoop
        </Link>
        <nav aria-label="Main" className="flex flex-wrap gap-1 text-sm">
          {allLinks.map((link) => {
            const active = pathname === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={`rounded-lg px-3 py-1.5 ${
                  active ? "bg-green-800 text-white" : "text-stone-700 hover:bg-stone-200"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>
        <UserButton />
      </header>

      <ErrorText message={error} />
      {ready ? <main>{children}</main> : error ? null : <p className="text-stone-500">Setting up your account…</p>}
    </div>
  );
}
