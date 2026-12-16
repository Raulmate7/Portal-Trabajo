// Skeleton global de la homepage — se activa durante SSR/ISR
// Evita pantalla en blanco y reduce el CLS frente al Hero Split real

function JobCardSkeleton() {
  return (
    <div className="ledger-card p-5 sm:p-6 animate-pulse">
      <div className="flex gap-3.5 items-start">
        <div className="w-10 h-10 rounded-[var(--r-md)] bg-[var(--bg-subtle)] shrink-0" />
        <div className="flex-grow space-y-2.5">
          <div className="h-5 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] w-3/4" />
          <div className="h-4 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] w-1/2" />
          <div className="flex gap-2 pt-1">
            <div className="h-6 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] w-28" />
            <div className="h-6 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] w-20" />
          </div>
        </div>
        <div className="h-9 w-20 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] shrink-0" />
      </div>
    </div>
  );
}

export default function HomeLoading() {
  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] pb-16">
      {/* Hero Split skeleton (cols 7 / 5) */}
      <div className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+28px)] pb-12">
        <div className="wrap grid grid-cols-1 lg:grid-cols-12 gap-8 items-center animate-pulse">
          <div className="lg:col-span-7 space-y-4">
            <div className="h-5 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] w-48" />
            <div className="h-12 bg-[var(--bg-subtle)] rounded-[var(--r-md)] w-4/5" />
            <div className="h-5 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] w-3/4" />
            <div className="flex flex-wrap gap-3 pt-2">
              <div className="h-11 w-40 bg-[var(--bg-subtle)] rounded-[var(--r-md)]" />
              <div className="h-11 w-36 bg-[var(--bg-subtle)] rounded-[var(--r-md)]" />
            </div>
          </div>
          <div className="lg:col-span-5 ledger-card p-5 space-y-3">
            <div className="h-4 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] w-1/3" />
            <div className="h-12 bg-[var(--bg-subtle)] rounded-[var(--r-md)] w-full" />
            <div className="h-12 bg-[var(--bg-subtle)] rounded-[var(--r-md)] w-full" />
            <div className="h-12 bg-[var(--bg-subtle)] rounded-[var(--r-md)] w-full" />
          </div>
        </div>
      </div>

      {/* Feed + Sidebar skeleton */}
      <div className="wrap py-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-8 space-y-4">
            <div className="h-24 ledger-card animate-pulse" />
            {Array.from({ length: 6 }).map((_, i) => (
              <JobCardSkeleton key={i} />
            ))}
          </div>
          <div className="hidden lg:block lg:col-span-4 space-y-6 animate-pulse">
            <div className="h-64 ledger-card" />
            <div className="h-44 ledger-card" />
            <div className="h-32 ledger-card" />
          </div>
        </div>
      </div>
    </main>
  );
}
