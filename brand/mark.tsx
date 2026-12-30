// Compact, high-contrast version of the Harness Pocket mark.
export function LhMark({ className = "" }: { className?: string }) {
  return <svg aria-hidden="true" className={className} viewBox="0 0 24 24" fill="none">
    <path d="M5 13C3 3 14 0 18 6Q22 10 18 16" stroke="currentColor" strokeWidth="1.8"/>
    <path d="M2 11Q2 10 3 10.4L12 14L21 10.4Q22 10 22 11V14Q22 19 12 23Q2 19 2 14Z" fill="#f77859"/>
    <circle cx="6" cy="13" r="3.7" fill="currentColor"/>
    <circle cx="17" cy="6" r="3.5" fill="var(--background)" stroke="currentColor" strokeWidth="2"/>
  </svg>
}
