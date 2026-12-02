import type { Metadata, Viewport } from 'next';
import { JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';

/**
 * Plus Jakarta Sans is the executive fallback for Graphik on the web: distinctive
 * but highly legible in a dense UI, which is what the brand guidance recommends
 * for a tool. JetBrains Mono carries the depth readout and every number, so the
 * digits are tabular and the depth does not jitter as it counts.
 */
const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['300', '400', '500', '600', '700'],
  variable: '--font-jakarta',
  display: 'swap',
});

const mono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '700'],
  variable: '--font-mono-face',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Deep Tier',
  description:
    'A weekly supply chain and technology quiz for Accenture SC&O teams in ANZ and SEA. Seven questions, one descent.',
};

export const viewport: Viewport = {
  themeColor: '#000000',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${jakarta.variable} ${mono.variable}`}>
      <body className="min-h-dvh bg-acc-black text-acc-white antialiased">{children}</body>
    </html>
  );
}
