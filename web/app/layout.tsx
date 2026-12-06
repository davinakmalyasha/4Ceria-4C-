import type { Metadata, Viewport } from 'next';
import { Plus_Jakarta_Sans } from 'next/font/google';
import '@/styles/globals.css';
import { PwaProvider } from '@/components/pwa/PwaProvider';
import { PwaStatus } from '@/components/pwa/PwaStatus';
import { OfflineBanner } from '@/components/pwa/OfflineBanner';
import { ToastProvider } from '@/components/feedback/Toast';

const jakarta = Plus_Jakarta_Sans({
    subsets: ['latin'],
    weight: ['400', '500', '600', '700', '800'],
    display: 'swap',
    variable: '--font-jakarta',
});

/**
 * The document shell.
 *
 * The metadata describes the installed application as well as the web page:
 * 4Ceria is a PWA, so the manifest, icons, theme colour and standalone display
 * mode are part of the product surface, not decoration.
 */
export const metadata: Metadata = {
    metadataBase: new URL(process.env.SITE_URL ?? 'http://127.0.0.1:3000'),
    applicationName: '4Ceria',
    title: {
        default: '4Ceria — Construction, coordinated',
        template: '%s · 4Ceria',
    },
    description:
        'One workspace for construction: verified professionals, escrow-protected milestones, building materials, logistics and a project ledger.',
    manifest: '/manifest.webmanifest',
    keywords: [
        'construction marketplace',
        'contractor bidding',
        'escrow',
        'project management',
        'building materials',
        'Indonesia construction',
    ],
    icons: {
        icon: [
            { url: '/favicon.ico', sizes: 'any' },
            { url: '/pwa-192x192.png', type: 'image/png', sizes: '192x192' },
            { url: '/pwa-512x512.png', type: 'image/png', sizes: '512x512' },
        ],
        apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
    },
    appleWebApp: {
        capable: true,
        title: '4Ceria',
        statusBarStyle: 'default',
    },
    openGraph: {
        type: 'website',
        siteName: '4Ceria',
        title: '4Ceria — Construction, coordinated',
        description:
            'Bidding, escrow, materials and logistics in one workspace for owners and verified professionals.',
        images: [{ url: '/og.jpg', width: 1200, height: 630, type: 'image/jpeg', alt: '4Ceria Portal' }],
    },
    twitter: {
        card: 'summary_large_image',
        title: '4Ceria — Construction, coordinated',
        description:
            'Bidding, escrow, materials and logistics in one workspace for owners and verified professionals.',
        images: ['/og.jpg'],
    },
    formatDetection: { telephone: false, email: false, address: false },
};

export const viewport: Viewport = {
    themeColor: '#FF2D20',
    colorScheme: 'light',
    viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
    return (
        <html lang="en" data-scroll-behavior="smooth" className={jakarta.variable}>
            <body className="antialiased" style={{ fontFamily: 'var(--font-jakarta), system-ui, sans-serif' }}>
                <a
                    href="#main-content"
                    className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[300] focus:rounded-xl focus:bg-neutral-900 focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-white"
                >
                    Skip to content
                </a>
                <PwaProvider>
                    <ToastProvider>
                        {children}
                        <PwaStatus />
                        <OfflineBanner />
                    </ToastProvider>
                </PwaProvider>
            </body>
        </html>
    );
}
