import type { Metadata } from 'next';
import { Eczar, Mukta } from 'next/font/google';
import 'leaflet/dist/leaflet.css';
import './globals.css';
import { SiteHeader } from '@/components/SiteHeader';

// both families are drawn for Devanagari and Latin together, so Nepali and English match
const serif = Eczar({ subsets: ['latin', 'devanagari'], weight: ['500', '600'], display: 'swap', variable: '--font-serif' });
const sans = Mukta({ subsets: ['latin', 'devanagari'], weight: ['400', '500', '600', '700'], display: 'swap', variable: '--font-sans' });

export const metadata: Metadata = {
  title: 'Mul — early warning for spring villages',
  description:
    'Watches spring flow, warns villagers by SMS when it starts to drop, and investigates the springs that are failing.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${serif.variable} ${sans.variable}`}>
      <body className="min-h-screen">
        <SiteHeader />
        <div className="pt-[54px]">{children}</div>
      </body>
    </html>
  );
}
