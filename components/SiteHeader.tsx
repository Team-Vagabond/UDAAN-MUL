'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const NAV = [
  { href: '/', label: 'Map' },
  { href: '/signals', label: 'Watch log' },
  { href: '/escalated', label: 'Cases' },
];

/* a drop of water */
function Drop() {
  return (
    <svg width="16" height="20" viewBox="0 0 16 20" aria-hidden>
      <path d="M8 1C8 1 1.5 9 1.5 12.8a6.5 6.5 0 0 0 13 0C14.500 9 8 1 8 1Z" fill="var(--water)" />
    </svg>
  );
}

export function SiteHeader() {
  const path = usePathname();
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    fetch('/api/escalations')
      .then((r) => r.json())
      .then((d) => {
        if (alive) setOpen((d.escalations ?? []).filter((e: { status: string }) => e.status !== 'error' && e.status !== 'rejected').length);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [path]);

  const active = (href: string) => (href === '/' ? path === '/' : path.startsWith(href));

  return (
    <header className="fixed top-0 inset-x-0 z-[2000] h-[54px] bg-[var(--paper)] border-b border-[var(--rule)]">
      <div className="mx-auto max-w-[1120px] h-full px-4 sm:px-5 flex items-center gap-4 sm:gap-9">
        <Link href="/" className="flex items-center gap-2 shrink-0" aria-label="Mul, home">
          <Drop />
          <span className="serif text-[1.5rem] font-semibold text-[var(--ink)]">Mul</span>
          <span lang="ne" className="hidden sm:inline serif text-[1.1rem] text-[var(--ink-3)]">मूल</span>
        </Link>

        <nav className="flex items-stretch h-full gap-1 sm:gap-3">
          {NAV.map((n) => {
            const count = n.href === '/escalated' && open ? open : 0;
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-label={count ? `${n.label}, ${count} open` : undefined}
                aria-current={active(n.href) ? 'page' : undefined}
                className={`h-full flex items-center whitespace-nowrap px-1.5 sm:px-2 text-[0.95rem] sm:text-[1rem] border-b-[3px] -mb-px ${
                  active(n.href)
                    ? 'text-[var(--ink)] font-semibold border-[var(--water)]'
                    : 'text-[var(--ink-2)] hover:text-[var(--ink)] border-transparent'
                }`}
              >
                {n.label}
                {count > 0 && <span className="ml-1 tnum text-[var(--alert)] font-semibold">{count}</span>}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
