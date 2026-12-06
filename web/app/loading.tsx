'use client';

import { OfflineNotice } from '@/components/feedback/OfflineNotice';

/**
 * Root fallback: any route without its own segment loading state (the
 * landing page, auth screens, help) shows this instantly while the server
 * component streams, instead of a blank viewport. Dashboard/admin/project
 * segments keep their closer, shape-matching skeletons.
 */
export default function RootLoading() {
    return (
        <div className="mx-auto w-full max-w-5xl px-6 py-16" aria-busy="true" aria-label="Loading page">
            <OfflineNotice label="this page" />
            <div className="h-9 w-72 max-w-full rounded bg-neutral-200 animate-pulse" />
            <div className="mt-3 h-4 w-96 max-w-full rounded bg-neutral-200 animate-pulse" />
            <div className="mt-10 grid gap-4 sm:grid-cols-2">
                {[0, 1, 2, 3].map((i) => (
                    <div key={i} className="rounded-2xl border border-neutral-200 bg-white p-5">
                        <div className="h-3 w-20 rounded bg-neutral-200 animate-pulse" />
                        <div className="mt-3 h-7 w-28 rounded bg-neutral-200 animate-pulse" />
                        <div className="mt-3 h-3 w-40 max-w-full rounded bg-neutral-200 animate-pulse" />
                    </div>
                ))}
            </div>
        </div>
    );
}
