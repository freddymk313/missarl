export default function NewQuotationLoading() {
  return (
    <div className="space-y-6 max-w-7xl mx-auto animate-pulse">
      {/* PageHeader skeleton */}
      <div className="space-y-2">
        <div className="h-7 w-72 rounded-lg bg-secondary" />
        <div className="h-4 w-96 max-w-full rounded-md bg-secondary/70" />
      </div>

      {/* Top Bar skeleton */}
      <div className="flex items-center justify-between pb-4 border-b border-border">
        <div className="h-4 w-32 rounded bg-secondary" />
      </div>

      {/* Main 12-col Grid matching QuotationWizard */}
      <div className="grid gap-6 lg:grid-cols-12 items-start">
        <div className="lg:col-span-8 min-w-0 space-y-6">
          <div className="rounded-2xl border border-border bg-card p-6 space-y-4">
            <div className="h-5 w-56 rounded bg-secondary" />
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-9 rounded-xl bg-secondary/60" />
              ))}
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-9 rounded-xl bg-secondary/60" />
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-card p-6 space-y-4">
            <div className="h-5 w-44 rounded bg-secondary" />
            <div className="h-40 rounded-xl bg-secondary/50" />
          </div>
        </div>

        <div className="lg:col-span-4 min-w-0">
          <div className="rounded-2xl border border-border bg-card p-6 space-y-4">
            <div className="h-5 w-40 rounded bg-secondary" />
            <div className="h-24 rounded-xl bg-secondary/50" />
            <div className="space-y-2.5 pt-2">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-4 rounded bg-secondary/60" />
              ))}
            </div>
            <div className="h-11 rounded-xl bg-secondary" />
          </div>
        </div>
      </div>
    </div>
  );
}
