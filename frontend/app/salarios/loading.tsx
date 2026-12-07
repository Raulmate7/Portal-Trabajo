export default function SalariosLoading() {
  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-16">
      <div className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-4 animate-pulse">
          <div className="h-4 w-44 bg-[var(--bg-subtle)] rounded-[var(--r-sm)]" />
          <div className="h-9 w-96 max-w-full bg-[var(--bg-subtle)] rounded-[var(--r-md)]" />
          <div className="h-5 w-80 max-w-full bg-[var(--bg-subtle)] rounded-[var(--r-sm)]" />
        </div>
      </div>

      <div className="wrap py-8 space-y-6 animate-pulse">
        <div className="ledger-card p-6 grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="h-12 bg-[var(--bg-subtle)] rounded-[var(--r-md)]" />
          <div className="h-12 bg-[var(--bg-subtle)] rounded-[var(--r-md)]" />
          <div className="h-12 bg-[var(--bg-subtle)] rounded-[var(--r-md)]" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} className="ledger-card p-6 space-y-3">
              <div className="h-3.5 w-24 bg-[var(--bg-subtle)] rounded-[var(--r-sm)]" />
              <div className="h-8 w-32 bg-[var(--bg-subtle)] rounded-[var(--r-md)]" />
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
