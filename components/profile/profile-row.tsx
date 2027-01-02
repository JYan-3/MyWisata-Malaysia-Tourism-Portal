import type { ReactNode } from "react";

/** One line of account details: name, value, action, and the form that opens under them. */
export function ProfileRow({ id, label, value, action, children }: { id?: string; label: string; value: ReactNode; action?: ReactNode; children?: ReactNode }) {
  return (
    <div id={id} className="scroll-mt-24 py-3">
      <div className="grid min-h-11 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 sm:grid-cols-[10rem_minmax(0,1fr)_auto]">
        <p className="text-sm text-muted-foreground max-sm:col-span-2">{label}</p>
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm font-medium text-foreground [overflow-wrap:anywhere]">{value}</div>
        {action}
      </div>
      {children && <div className="mt-2 max-w-xl sm:ml-44">{children}</div>}
    </div>
  );
}
