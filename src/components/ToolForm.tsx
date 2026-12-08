"use client";

import { useState, type FormEvent } from "react";
import { CATEGORIES, CONDITIONS, LIMITS } from "@convex/lib/constants";
import { Button, ErrorText } from "@/components/ui";
import { errorMessage } from "@/lib/format";

export type ToolFormValues = {
  name: string;
  category: (typeof CATEGORIES)[number];
  condition: (typeof CONDITIONS)[number];
  description: string;
};

const emptyValues: ToolFormValues = {
  name: "",
  category: "power tools",
  condition: "good",
  description: "",
};

const inputClass =
  "mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm";

export default function ToolForm({
  initial = emptyValues,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial?: ToolFormValues;
  submitLabel: string;
  onSubmit: (values: ToolFormValues) => Promise<void>;
  onCancel?: () => void;
}) {
  const [values, setValues] = useState<ToolFormValues>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit(values);
      if (initial === emptyValues) setValues(emptyValues);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm font-medium sm:col-span-2">
        Name
        <input
          required
          maxLength={LIMITS.nameMax}
          className={inputClass}
          value={values.name}
          onChange={(e) => setValues({ ...values, name: e.target.value })}
          placeholder="Cordless drill"
        />
      </label>

      <label className="text-sm font-medium">
        Category
        <select
          className={inputClass}
          value={values.category}
          onChange={(e) =>
            setValues({ ...values, category: e.target.value as ToolFormValues["category"] })
          }
        >
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </label>

      <label className="text-sm font-medium">
        Condition
        <select
          className={inputClass}
          value={values.condition}
          onChange={(e) =>
            setValues({ ...values, condition: e.target.value as ToolFormValues["condition"] })
          }
        >
          {CONDITIONS.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </label>

      <label className="text-sm font-medium sm:col-span-2">
        Short description
        <textarea
          rows={2}
          maxLength={LIMITS.descriptionMax}
          className={inputClass}
          value={values.description}
          onChange={(e) => setValues({ ...values, description: e.target.value })}
          placeholder="Includes two batteries and a charger."
        />
      </label>

      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" disabled={busy}>
          {busy ? "Saving…" : submitLabel}
        </Button>
        {onCancel ? (
          <Button type="button" variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
      </div>
      <div className="sm:col-span-2">
        <ErrorText message={error} />
      </div>
    </form>
  );
}
