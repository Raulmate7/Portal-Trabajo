// Skeleton para la página de detalle de oferta /job/[id]
// Previene pantalla en blanco durante el fetch de la oferta y reduce el bounce rate

export default function JobDetailLoading() {
  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] pt-[calc(var(--nav)+24px)] pb-16">
      <div className="wrap">
        {/* Breadcrumbs skeleton */}
        <div className="flex gap-2 items-center mb-6 animate-pulse">
          <div className="h-4 w-12 bg-[var(--bg-subtle)] rounded-[var(--r-sm)]" />
          <div className="h-4 w-3 bg-[var(--bg-subtle)] rounded-[var(--r-sm)]" />
          <div className="h-4 w-20 bg-[var(--bg-subtle)] rounded-[var(--r-sm)]" />
          <div className="h-4 w-3 bg-[var(--bg-subtle)] rounded-[var(--r-sm)]" />
          <div className="h-4 w-48 bg-[var(--bg-subtle)] rounded-[var(--r-sm)]" />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Contenido principal */}
          <div className="lg:col-span-8">
            <div className="ledger-card overflow-hidden animate-pulse">
              {/* Header de la oferta */}
              <div className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] p-6 md:p-8">
                <div className="flex gap-4 items-center">
                  <div className="w-16 h-16 rounded-[var(--r-md)] bg-[var(--bg-subtle)] shrink-0" />
                  <div className="flex-grow space-y-3">
                    <div className="h-7 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] w-3/4" />
                    <div className="flex gap-3">
                      <div className="h-5 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] w-32" />
                      <div className="h-5 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] w-28" />
                      <div className="h-5 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] w-24" />
                    </div>
                  </div>
                </div>
              </div>

              {/* Cuerpo de la descripción */}
              <div className="p-6 md:p-8 space-y-4">
                <div className="h-6 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] w-1/3" />
                <div className="space-y-2.5">
                  <div className="h-4 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] w-full" />
                  <div className="h-4 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] w-full" />
                  <div className="h-4 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] w-5/6" />
                  <div className="h-4 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] w-full" />
                  <div className="h-4 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] w-4/5" />
                  <div className="h-4 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] w-full" />
                  <div className="h-4 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] w-3/4" />
                </div>
                {/* Botón aplicar */}
                <div className="pt-4 flex gap-3">
                  <div className="h-12 bg-[var(--bg-subtle)] rounded-[var(--r-md)] w-48" />
                  <div className="h-12 bg-[var(--bg-subtle)] rounded-[var(--r-md)] w-12" />
                  <div className="h-12 bg-[var(--bg-subtle)] rounded-[var(--r-md)] w-12" />
                </div>
              </div>
            </div>
          </div>

          {/* Sidebar */}
          <div className="lg:col-span-4 space-y-6 animate-pulse">
            <div className="ledger-card p-5 space-y-3">
              <div className="h-5 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] w-1/2" />
              <div className="space-y-2">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="flex justify-between">
                    <div className="h-4 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] w-1/3" />
                    <div className="h-4 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] w-2/5" />
                  </div>
                ))}
              </div>
              <div className="h-11 bg-[var(--bg-subtle)] rounded-[var(--r-md)] w-full mt-2" />
            </div>
            <div className="h-48 ledger-card" />
          </div>
        </div>
      </div>
    </main>
  );
}
