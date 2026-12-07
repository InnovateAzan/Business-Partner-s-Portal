/** Neutral placeholder shown on the very first load of a page (instead of a blocking "Loading..." text). */
export function PageSkeleton() {
  return (
    <div className="page-skeleton" aria-busy="true" aria-live="polite">
      <div className="page-skeleton-row kpis">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="page-skeleton-block kpi" />
        ))}
      </div>
      <div className="page-skeleton-block table" />
    </div>
  );
}
