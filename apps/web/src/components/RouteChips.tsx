const ringClass = (label: string) =>
  label === 'Bull' ? 'r-bull' : label === '25' ? 'r-ob' : label === 'Miss' ? 'r-miss' : `r-${label[0]!.toLowerCase()}`;

export function RouteChips({ route, size = 'md', placeholder }: { route: readonly string[] | null; size?: 'sm' | 'md' | 'lg'; placeholder?: string }) {
  if (!route || route.length === 0) return <span className="chips-empty">{placeholder ?? '—'}</span>;
  return (
    <span className={`chips chips-${size}`} aria-label={route.join(' ')}>
      {route.map((l, i) => (
        <span key={i} className={`chip ${ringClass(l)}`}>{l}</span>
      ))}
    </span>
  );
}
