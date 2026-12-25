import JobCardSkeleton from '@/components/JobCardSkeleton';

export default function HomeLoading() {
  return (
    <main className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <section className="pt-[calc(var(--nav)+40px)] pb-12 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
        <div className="wrap grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-4">
            <div className="h-5 w-40 rounded bg-[var(--bg-subtle)] animate-pulse" />
            <div className="h-12 w-full max-w-xl rounded bg-[var(--bg-subtle)] animate-pulse" />
            <div className="h-5 w-3/4 rounded bg-[var(--bg-subtle)] animate-pulse" />
            <div className="h-12 w-full max-w-lg rounded-[var(--r-md)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] animate-pulse" />
          </div>
          <div className="lg:col-span-5 hidden lg:block">
            <div className="h-72 rounded-[var(--r-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] animate-pulse" />
          </div>
        </div>
      </section>

      <section className="bg-[var(--bg-surface)] py-10">
        <div className="wrap grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 space-y-4">
            <div className="h-24 rounded-[var(--r-lg)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] animate-pulse" />
            <JobCardSkeleton />
            <JobCardSkeleton />
            <JobCardSkeleton />
            <JobCardSkeleton />
          </div>
          <aside className="lg:col-span-4 space-y-4 hidden lg:block">
            <div className="h-56 rounded-[var(--r-lg)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] animate-pulse" />
            <div className="h-44 rounded-[var(--r-lg)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] animate-pulse" />
          </aside>
        </div>
      </section>
    </main>
  );
}
