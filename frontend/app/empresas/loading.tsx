export default function EmpresasLoading() {
  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-16">
      <div className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-4 animate-pulse">
          <div className="h-4 w-36 bg-[var(--bg-subtle)] rounded-[var(--r-sm)]" />
          <div className="h-9 w-80 max-w-full bg-[var(--bg-subtle)] rounded-[var(--r-md)]" />
          <div className="h-5 w-96 max-w-full bg-[var(--bg-subtle)] rounded-[var(--r-sm)]" />
        </div>
      </div>

      <div className="wrap py-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 animate-pulse">
        {Array.from({ length: 9 }).map((_, idx) => (
          <div key={idx} className="ledger-card p-5 space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-[var(--r-md)] bg-[var(--bg-subtle)] shrink-0" />
              <div className="space-y-2 flex-1">
                <div className="h-5 w-3/4 bg-[var(--bg-subtle)] rounded-[var(--r-sm)]" />
                <div className="h-3.5 w-1/2 bg-[var(--bg-subtle)] rounded-[var(--r-sm)]" />
              </div>
            </div>
            <div className="h-4 w-2/3 bg-[var(--bg-subtle)] rounded-[var(--r-sm)]" />
          </div>
        ))}
      </div>
    </main>
  );
}
