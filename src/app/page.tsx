"use client";

import { SignInButton } from "@clerk/nextjs";
import { api } from "@convex/_generated/api";
import { Authenticated, Unauthenticated, useQuery } from "convex/react";
import Link from "next/link";
import { Badge, EmptyState } from "@/components/ui";

export default function HomePage() {
  // Public query: returns available tools with name and category ONLY.
  const tools = useQuery(api.tools.listPublic);

  return (
    <main className="mx-auto max-w-4xl px-4 py-12">
      <header className="mb-10 text-center">
        <p className="text-sm font-semibold uppercase tracking-widest text-green-800">LendLoop</p>
        <h1 className="mt-2 text-4xl font-semibold tracking-tight sm:text-5xl">
          Borrow what you need. Lend what you don&apos;t.
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-stone-600">
          A neighborhood board where neighbors share tools instead of buying them once and
          leaving them in the garage.
        </p>

        <div className="mt-6">
          <Unauthenticated>
            <SignInButton mode="modal" forceRedirectUrl="/dashboard">
              <button className="rounded-lg bg-green-800 px-5 py-2.5 font-medium text-white hover:bg-green-900">
                Sign in to lend or borrow
              </button>
            </SignInButton>
          </Unauthenticated>
          <Authenticated>
            <Link
              href="/dashboard"
              className="inline-block rounded-lg bg-green-800 px-5 py-2.5 font-medium text-white hover:bg-green-900"
            >
              Open my dashboard
            </Link>
          </Authenticated>
        </div>
      </header>

      <section aria-labelledby="available-heading">
        <h2 id="available-heading" className="mb-3 text-lg font-semibold">
          Available right now
        </h2>

        {tools === undefined ? (
          <p className="text-sm text-stone-500">Loading tools…</p>
        ) : tools.length === 0 ? (
          <EmptyState>No tools are listed yet. Sign in and add the first one.</EmptyState>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {tools.map((tool) => (
              <li
                key={tool._id}
                className="flex items-center justify-between rounded-xl border border-stone-200 bg-white px-4 py-3 shadow-sm"
              >
                <span className="font-medium">{tool.name}</span>
                <Badge tone="gray">{tool.category}</Badge>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
