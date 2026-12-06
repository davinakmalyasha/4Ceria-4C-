import type { NextConfig } from 'next';
import { fileURLToPath } from 'node:url';

// Turbopack otherwise treats the REPOSITORY root (the legacy SPA's lockfile)
// as the workspace and scans files this app does not own.
const root = fileURLToPath(new URL('.', import.meta.url));

const config: NextConfig = {
    reactStrictMode: true,
    poweredByHeader: false,
    compress: true,

    // The dev server is opened as both localhost and 127.0.0.1 in local work.
    allowedDevOrigins: ['127.0.0.1', 'localhost'],

    // lucide-react ships per-icon modules: this rewrites the barrel import
    // into direct paths so a 40-file icon list does not pull the whole set.
    experimental: {
        optimizePackageImports: ['lucide-react'],
        // Offline detection + automatic retry of blocked navigations, RSC
        // fetches and Server Actions. Without it a network drop mid-action
        // rejects and every form needs its own retry loop; with it the
        // request stays pending, `useOffline()` reports the state, and the
        // framework replays the request when connectivity returns.
        useOffline: true,
    },

    async headers() {
        const isDev = process.env.NODE_ENV !== 'production';
        const security = [
            { key: 'X-Content-Type-Options', value: 'nosniff' },
            { key: 'X-Frame-Options', value: 'DENY' },
            { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
            { key: 'X-DNS-Prefetch-Control', value: 'off' },
            { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
            {
                key: 'Permissions-Policy',
                value: 'camera=(), microphone=(), geolocation=(self), payment=(), usb=()',
            },
            {
                key: 'Content-Security-Policy',
                value: [
                    "default-src 'self'",
                    // 'unsafe-eval' is only needed by the dev server (HMR); a
                    // production build never evaluates strings.
                    `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
                    "style-src 'self' 'unsafe-inline'",
                    "font-src 'self'",
                    "img-src 'self' data: blob: https://images.unsplash.com https://*.unsplash.com",
                    isDev ? "connect-src 'self' ws: wss:" : "connect-src 'self'",
                    "object-src 'none'",
                    "base-uri 'self'",
                    "form-action 'self'",
                    "frame-ancestors 'none'",
                ].join('; '),
            },
        ];

        return [
            { source: '/:path*', headers: security },
            {
                source: '/sw.js',
                headers: [
                    { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
                    { key: 'Service-Worker-Allowed', value: '/' },
                ],
            },
            {
                source: '/manifest.webmanifest',
                headers: [{ key: 'Cache-Control', value: 'public, max-age=3600' }],
            },
            {
                // Brand assets change rarely but do change (the logo did); a
                // day of shared caching with stale-while-revalidate beats the
                // default revalidate-on-every-request without pinning forever.
                source: '/assets/:path*',
                headers: [
                    { key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' },
                ],
            },
        ];
    },

    // The API's origin is read at RUNTIME (`lib/session.ts`), not inlined here.
    //
    // Next's `env` block substitutes the value at BUILD time, so an image built
    // for staging would keep pointing at staging when it is deployed to
    // production — and the failure is a connection refused from a server
    // component, which reads as "the API is down".

    // The Next app is NOT in a workspace with the legacy SPA. The output is
    // standalone so the deploy ships a server, not a directory of sources.
    output: 'standalone',

    // Sized variants for the card/cover images (`CoverImage`). Absolute seeds
    // come from `images.unsplash.com`; uploads resolve to `{API_ORIGIN}/storage`.
    // The API host is runtime (`API_ORIGIN`), so local entries pin the local
    // gateway — a deploy adds its own API host here.
    images: {
        // AVIF/WebP first; remote seed photos (Unsplash) are revalidated at
        // least daily instead of on Next's short default TTL.
        formats: ['image/avif', 'image/webp'],
        minimumCacheTTL: 86400,
        deviceSizes: [640, 750, 828, 1080, 1200, 1920],
        imageSizes: [32, 48, 64, 96, 128, 256, 384],
        remotePatterns: [
            { protocol: 'https', hostname: 'images.unsplash.com' },
            { protocol: 'http', hostname: '127.0.0.1', port: '8099', pathname: '/storage/**' },
            { protocol: 'http', hostname: 'localhost', port: '8099', pathname: '/storage/**' },
        ],
    },
    turbopack: {
        root,
    },
    outputFileTracingRoot: root,
};

export default config;
