"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import ToolForm from "@/components/ToolForm";
import { Badge, Button, Card, EmptyState, ErrorText, PageTitle } from "@/components/ui";
import { errorMessage } from "@/lib/format";

export default function MyListingsPage() {
  const listings = useQuery(api.tools.myListings);
  const createTool = useMutation(api.tools.create);
  const updateTool = useMutation(api.tools.update);
  const removeTool = useMutation(api.tools.remove);

  const [editingId, setEditingId] = useState<Id<"tools"> | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleDelete(toolId: Id<"tools">, name: string) {
    if (!window.confirm(`Delete "${name}"? Open requests for it will be cancelled.`)) return;
    setError(null);
    try {
      await removeTool({ toolId });
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <>
      <PageTitle title="My listings" subtitle="Tools you are willing to lend." />

      <Card>
        <h2 className="mb-3 font-semibold">List a new tool</h2>
        <ToolForm submitLabel="List tool" onSubmit={async (values) => void (await createTool(values))} />
      </Card>

      <h2 className="mb-3 mt-8 text-lg font-semibold">Your tools</h2>
      <ErrorText message={error} />

      {listings === undefined ? (
        <p className="text-sm text-stone-500">Loading…</p>
      ) : listings.length === 0 ? (
        <EmptyState>You have not listed anything yet.</EmptyState>
      ) : (
        <ul className="mt-2 grid gap-3">
          {listings.map((tool) => (
            <li key={tool._id}>
              <Card>
                {editingId === tool._id ? (
                  <ToolForm
                    initial={{
                      name: tool.name,
                      category: tool.category,
                      condition: tool.condition,
                      description: tool.description,
                    }}
                    submitLabel="Save changes"
                    onCancel={() => setEditingId(null)}
                    onSubmit={async (values) => {
                      await updateTool({ toolId: tool._id, ...values });
                      setEditingId(null);
                    }}
                  />
                ) : (
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="font-semibold">{tool.name}</h3>
                      <p className="text-sm text-stone-600">
                        {tool.category} · condition: {tool.condition}
                      </p>
                      {tool.description ? (
                        <p className="mt-1 text-sm text-stone-700">{tool.description}</p>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone={tool.available ? "green" : "amber"}>
                        {tool.available ? "Available" : "On loan"}
                      </Badge>
                      <Button variant="secondary" onClick={() => setEditingId(tool._id)}>
                        Edit
                      </Button>
                      <Button variant="danger" onClick={() => handleDelete(tool._id, tool.name)}>
                        Delete
                      </Button>
                    </div>
                  </div>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
