export default function Loading() {
  return (
    <div className="wrap pt-[calc(var(--nav)+24px)] pb-12 animate-pulse">
      <div className="ledger-card p-6 md:p-8">
        <div className="flex gap-4 items-start">
          <div className="w-16 h-16 bg-[var(--bg-subtle)] rounded-[var(--r-md)] shrink-0" />
          <div className="flex-1 space-y-4 py-1">
            <div className="h-6 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] w-3/4" />
            <div className="space-y-2">
              <div className="h-4 bg-[var(--bg-subtle)] rounded-[var(--r-sm)]" />
              <div className="h-4 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] w-5/6" />
            </div>
          </div>
        </div>
        <div className="mt-8 space-y-4">
          <div className="h-4 bg-[var(--bg-subtle)] rounded-[var(--r-sm)]" />
          <div className="h-4 bg-[var(--bg-subtle)] rounded-[var(--r-sm)]" />
          <div className="h-4 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] w-2/3" />
        </div>
      </div>
    </div>
  );
}
