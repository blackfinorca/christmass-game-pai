import type { Metadata, Viewport } from 'next';
import './globals.css';

/**
 * Fonts are self-hosted from /public/fonts and declared in globals.css.
 *
 * Not `next/font/google`: that needs Google reachable at build time, which is a
 * fragile thing to put in a build, and it broke outright on Next 15.5.29 when
 * Google changed the shape of their CSS. Self-hosting also means the page makes
 * no third-party request, so it works on a locked-down corporate network and
 * leaks no viewer IP addresses to Google.
 *
 * Plus Jakarta Sans is the executive fallback for Graphik on the web — the brand
 * guidance names it for dense internal tools. JetBrains Mono carries the depth
 * readout and every number, so the digits are tabular and the depth does not
 * jitter as it counts. Both are variable fonts, 92 KB for all four subsets.
 */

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
    <html lang="en">
      <body className="min-h-dvh bg-acc-black text-acc-white antialiased">{children}</body>
    </html>
  );
}
