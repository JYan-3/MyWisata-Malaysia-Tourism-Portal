"use client";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/** The filter dropdown beside a 44px search field (My Orders, Saved, Notifications). The label is for screen readers; the choice shows itself. */
export function ToolbarSelect<T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <Select value={value} onValueChange={(next) => onChange(next as T)}>
      <SelectTrigger aria-label={label} className="min-w-0 flex-1 rounded-[8px] border-border bg-card font-semibold text-primary data-[size=default]:h-11 sm:w-52 sm:flex-none"><SelectValue /></SelectTrigger>
      <SelectContent>{options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
    </Select>
  );
}
