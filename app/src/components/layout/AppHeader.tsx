import Image from 'next/image';
import Link from 'next/link';
import { S } from '@/ui/strings.pl';
import { BusinessDate } from './BusinessDate';

const phase2 = process.env.NEXT_PUBLIC_PHASE2 === '1';

export function AppHeader() {
  return (
    <header>
      <div className="mx-auto flex w-full max-w-[1400px] items-center gap-6 px-6 py-3">
        <Link href="/" className="flex items-center gap-4">
          <Image src="/logo.png" alt="CEMET" width={103} height={48} priority />
          <span className="text-[20px] font-bold italic text-brand-accent">{S.appName}</span>
        </Link>
        <div className="ml-auto text-[13px] text-brand-primary">
          <BusinessDate />
        </div>
      </div>
      <nav className="bg-brand-primary">
        <ul className="mx-auto flex w-full max-w-[1400px] px-6 text-[14px] font-semibold text-white">
          <li>
            <Link className="block px-5 py-3 hover:bg-white/10" href="/">
              {S.nav.newCase}
            </Link>
          </li>
          <li>
            <Link className="block px-5 py-3 hover:bg-white/10" href="/cases">
              {S.nav.cases}
            </Link>
          </li>
          {phase2 && (
            <>
              <li>
                <Link className="block px-5 py-3 hover:bg-white/10" href="/analytics">
                  {S.nav.analytics}
                </Link>
              </li>
              <li>
                <Link className="block bg-brand-green px-5 py-3 uppercase" href="/stats">
                  {S.nav.stats}
                </Link>
              </li>
            </>
          )}
        </ul>
      </nav>
    </header>
  );
}
