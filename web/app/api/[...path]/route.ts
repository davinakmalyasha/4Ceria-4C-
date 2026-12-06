import { NextRequest, NextResponse } from 'next/server';
import { apiOrigin, clearSession, sessionToken } from '@/lib/session';

/**
 * The BFF: the browser's `/api/*`, forwarded to the real API with its identity.
 *
 * WHY THIS EXISTS
 * ---------------
 * The original SPA calls `/api/...` with a bearer token it read from
 * `localStorage`. This build has no bearer token in the browser — it has an
 * httpOnly cookie — so a client component that fetches `/api/unread-counts`
 * would arrive at the API anonymous and get a 401.
 *
 * Two ways out, and only one of them is right:
 *
 *   1. Read the token in the browser and attach it. That puts the token back
 *      where it was, which is the thing this rewrite removes.
 *   2. Forward the request HERE, where the cookie is readable, and attach the
 *      token server-side. The browser never sees it, and every client
 *      component keeps calling `/api/...` exactly as it does today.
 *
 * WHAT IT DOES NOT DO
 * -------------------
 * It does not merge, reshape, cache or retry. A proxy that "helps" is a proxy
 * whose behaviour nobody can predict from the API's own contract — this build is
 * supposed to make the wire format identical, not introduce a second one.
 *
 * A 401 from the API clears the session cookie: the token is dead, and leaving
 * it in place would make every later request fail the same way.
 *
 * NOT FOR SERVER-SIDE CALLS. A server component should call `apiFetch()`
 * (`lib/api.ts`) directly instead of round-tripping through its own host.
 */

export const dynamic = 'force-dynamic';

const METHODS_WITHOUT_BODY = new Set(['GET', 'HEAD', 'OPTIONS']);

async function forward(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
    // CSRF: the session cookie is SameSite=Lax, which stops cross-site POSTs
    // from compliant browsers but not same-site (subdomain) ones. A mutating
    // request that carries an Origin header from another host is refused
    // here, before any token is attached. Requests without Origin (curl,
    // server-to-server) hold no ambient credential to abuse.
    if (!METHODS_WITHOUT_BODY.has(request.method)) {
        const origin = request.headers.get('origin');
        if (origin) {
            let originHost = '';
            try {
                originHost = new URL(origin).host;
            } catch {
                originHost = '';
            }
            if (originHost !== (request.headers.get('host') ?? '')) {
                return NextResponse.json({ message: 'Forbidden.' }, { status: 403 });
            }
        }
    }

    const { path } = await context.params;

    const declared = Number.parseInt(request.headers.get('content-length') ?? '0', 10);
    if (Number.isFinite(declared) && declared > 80 * 1024 * 1024) {
        return NextResponse.json({ message: 'The request body is too large.' }, { status: 413 });
    }
    const target = new URL(`/api/${path.join('/')}`, apiOrigin());
    target.search = request.nextUrl.search;

    const headers = new Headers();

    // Only the headers the API actually reads. Forwarding `host`, `cookie` or
    // `content-length` from the incoming request would be wrong: the target
    // host is different, the cookie is the session we are deliberately not
    // sending, and the body is re-streamed.
    headers.set('Accept', request.headers.get('Accept') ?? 'application/json');
    headers.set('X-Requested-With', 'XMLHttpRequest');

    const contentType = request.headers.get('Content-Type');
    if (contentType) {
        headers.set('Content-Type', contentType);
    }

    const token = await sessionToken();
    if (token) {
        headers.set('Authorization', `Bearer ${token}`);
    }

    const init: RequestInit = {
        method: request.method,
        headers,
        redirect: 'manual',
        cache: 'no-store',
    };

    if (!METHODS_WITHOUT_BODY.has(request.method)) {
        init.body = await request.arrayBuffer();
    }

    const streaming = target.pathname.endsWith('/api/ai/chat/stream');
    let response: Response;
    try {
        response = await fetch(target, {
            ...init,
            ...(streaming ? {} : { signal: AbortSignal.timeout(30_000) }),
        });
    } catch (error) {
        // The gateway is down, DNS is broken, or the device lost its route:
        // `fetch` rejects instead of answering. A 503 tells the caller this
        // is the connection, not their request — retrying is correct.
        console.error('BFF: API unreachable', target.host, error);
        return NextResponse.json(
            { message: 'The 4Ceria service is unreachable. Check your connection and try again.' },
            { status: 503 },
        );
    }

    if (response.status === 401 && token) {
        await clearSession();
    }

    // The API's own status, headers and body. `set-cookie` from the API is not
    // forwarded: the session is this application's cookie, not the API's.
    const outgoing = new Headers();
    const responseType = response.headers.get('Content-Type');

    if (responseType) {
        outgoing.set('Content-Type', responseType);
    }

    // Conditional requests survive the proxy: a stale ETag is worse than none.
    for (const name of ['ETag', 'Cache-Control']) {
        const value = response.headers.get(name);
        if (value) {
            outgoing.set(name, value);
        }
    }

    return new Response(response.body, {
        status: response.status,
        headers: outgoing,
    });
}

export const GET = forward;
export const POST = forward;
export const PUT = forward;
export const PATCH = forward;
export const DELETE = forward;
export const HEAD = forward;
export const OPTIONS = forward;
