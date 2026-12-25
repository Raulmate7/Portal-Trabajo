import JobCardSkeleton from '@/components/JobCardSkeleton';

export default function JobDetailLoading() {
  return (
    <main className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--text-primary)] pt-[calc(var(--nav)+24px)] pb-16">
      <div className="wrap space-y-6">
        <div className="h-5 w-64 rounded bg-[var(--bg-subtle)] animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 space-y-6">
            <div className="ledger-card p-6 md:p-8 space-y-5 bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
              <div className="flex items-start gap-4">
                <div className="w-16 h-16 rounded-[var(--r-md)] bg-[var(--bg-subtle)] animate-pulse shrink-0" />
                <div className="flex-1 space-y-2.5">
                  <div className="h-8 w-3/4 rounded bg-[var(--bg-subtle)] animate-pulse" />
                  <div className="h-4 w-1/2 rounded bg-[var(--bg-subtle)] animate-pulse" />
                </div>
              </div>
              <div className="h-16 rounded bg-[var(--bg-canvas)] border border-[var(--border-subtle)] animate-pulse" />
            </div>
            <div className="ledger-card p-6 md:p-8 space-y-3 bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
              <div className="h-5 w-48 rounded bg-[var(--bg-subtle)] animate-pulse" />
              <div className="h-4 w-full rounded bg-[var(--bg-subtle)] animate-pulse" />
              <div className="h-4 w-11/12 rounded bg-[var(--bg-subtle)] animate-pulse" />
              <div className="h-4 w-4/5 rounded bg-[var(--bg-subtle)] animate-pulse" />
            </div>
            <div className="space-y-3">
              <JobCardSkeleton />
              <JobCardSkeleton />
            </div>
          </div>

          <aside className="lg:col-span-4 space-y-4">
            <div className="ledger-card p-6 h-80 bg-[var(--bg-surface)] border border-[var(--border-subtle)] animate-pulse" />
            <div className="ledger-card p-6 h-48 bg-[var(--bg-surface)] border border-[var(--border-subtle)] animate-pulse" />
          </aside>
        </div>
      </div>
    </main>
  );
}
