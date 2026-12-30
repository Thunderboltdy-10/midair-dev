import Link from 'next/link';
import { Player } from '@/components/player';
export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body><nav><Link id="home" href="/">Home</Link> <Link id="notes" href="/notes">Notes</Link></nav><Player />{children}</body></html>;
}
