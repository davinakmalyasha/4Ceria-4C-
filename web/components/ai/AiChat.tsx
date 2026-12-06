'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Markdown } from './markdown';

/**
 * Ceria — the 4Ceria AI assistant chat (Vercel-style: sidebar + thread).
 *
 * Server delivers the first paint (status, session list, active thread);
 * this island owns sending (streaming SSE via the BFF), history switching,
 * rename and delete. The token never touches the browser: every fetch goes
 * to `/api/ai/...`, which the BFF forwards with the session cookie.
 */

export type AiSession = {
    id: string;
    title: string;
    created_at?: string;
    updated_at?: string;
};

export type AiMessage = {
    id?: number;
    role: 'user' | 'assistant' | 'system';
    content: string;
};

const SUGGESTIONS = [
    'How does escrow work on 4Ceria?',
    'Find me a house in Bandung under Rp 1.000.000.000',
    'Recommend an arsitek for a new build',
    'What are the steps to hire a kontraktor?',
    'Explain payment termin and retention',
    'Estimate a 120 m2 new build, middle quality',
];

type SSEEvent = {
    delta?: string;
    replace?: string;
    tool?: string;
    status?: string;
    done?: boolean;
    refused?: boolean;
    error?: string;
    session_id?: string;
    tools?: string[];
};

/**
 * Parse complete SSE frames from a buffer and return the unparsed tail.
 * Network chunks are not frame boundaries: a `data:` line can be split across
 * two reads, and the old implementation dropped exactly that frame.
 */
function parseSSEFrames(buffer: string): { events: SSEEvent[]; rest: string } {
    const frames = buffer.split(/\r?\n\r?\n/);
    const rest = frames.pop() ?? '';
    const events: SSEEvent[] = [];
    for (const frame of frames) {
        const data = frame
            .split(/\r?\n/)
            .filter((line) => line.startsWith('data:'))
            .map((line) => line.slice(5).trim())
            .join('\n');
        if (!data) continue;
        try {
            events.push(JSON.parse(data) as SSEEvent);
        } catch {
            // A malformed frame is ignored; the terminal event still ends the
            // turn, and the user can retry.
        }
    }
    return { events, rest };
}

const TOOL_LABELS: Record<string, string> = {
    search_houses: 'Searching property listings',
    get_house: 'Reading the property',
    search_professionals: 'Searching the professional directory',
    search_materials: 'Searching materials',
    my_projects: 'Reading your projects',
    get_project: 'Reading the project',
    project_finance: 'Checking escrow and termins',
    project_schedule: 'Checking milestones',
    project_bids: 'Reading proposals',
    my_bids: 'Reading your bids',
    platform_help: 'Checking platform guidance',
    estimate_budget: 'Estimating a budget range',
    search_memory: 'Searching your memory',
    remember: 'Saving a memory',
    property_scout: 'Comparing properties',
    project_auditor: 'Auditing the project',
    list_skills: 'Looking for a skill',
    load_skill: 'Loading a skill',
    load_skill_resource: 'Reading skill notes',
};

export function AiChat({
    initialSessions,
    initialMessages,
    initialSessionId,
    enabled,
    compact,
}: {
    initialSessions: AiSession[];
    initialMessages: AiMessage[];
    initialSessionId: string | null;
    enabled: boolean;
    /** Floating/launcher mode: no sidebar, tighter frame. */
    compact?: boolean;
}) {
    const router = useRouter();
    const [sessions, setSessions] = useState<AiSession[]>(initialSessions);
    const [sessionId, setSessionId] = useState<string | null>(initialSessionId);
    const [messages, setMessages] = useState<AiMessage[]>(initialMessages);
    const [input, setInput] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [renaming, setRenaming] = useState<string | null>(null);
    const [renameValue, setRenameValue] = useState('');
    const [toolNote, setToolNote] = useState<string | null>(null);
    const bottomRef = useRef<HTMLDivElement>(null);
    const abortRef = useRef<AbortController | null>(null);
    const scrollerRef = useRef<HTMLDivElement>(null);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    // Monotonic guard: only the newest open/send may paint. Switching
    // sessions aborts the stream and invalidates its paints, so a late
    // chunk can never land in the wrong thread.
    const loadSeqRef = useRef(0);
    const [showSessions, setShowSessions] = useState(false);

    // Unmount aborts any in-flight stream.
    useEffect(() => {
        return () => {
            loadSeqRef.current += 1;
            abortRef.current?.abort();
        };
    }, []);

    // Compact (floating) mode has no sidebar: load the session list itself.
    useEffect(() => {
        if (compact) void refreshSessions();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [compact]);

    // Autoscroll only when the reader is already at (or near) the bottom —
    // streaming must not yank someone reading history to the end. A forced
    // jump happens on session open (handled there via the same sentinel).
    useEffect(() => {
        const scroller = scrollerRef.current;
        if (!scroller) return;
        const nearBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 140;
        if (nearBottom) bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }, [messages, busy, toolNote]);

    // Composer grows with its content up to the max-h-32 cap.
    useEffect(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
    }, [input]);

    const refreshSessions = useCallback(async () => {
        try {
            const response = await fetch('/api/ai/sessions');
            if (!response.ok) return;
            const body = (await response.json()) as { data?: AiSession[] };
            setSessions(body.data ?? []);
        } catch {
            // The sidebar keeps its last known list.
        }
    }, []);

    const openSession = useCallback(async (id: string | null) => {
        const seq = ++loadSeqRef.current;
        abortRef.current?.abort();
        abortRef.current = null;
        setBusy(false);
        setToolNote(null);
        setShowSessions(false);
        if (id === null) {
            setSessionId(null);
            setMessages([]);
            setError(null);
            return;
        }
        setSessionId(id);
        setError(null);
        try {
            const response = await fetch(`/api/ai/sessions/${id}`);
            if (!response.ok) throw new Error(`session ${response.status}`);
            const body = (await response.json()) as { messages?: AiMessage[] };
            if (loadSeqRef.current !== seq) return;
            setMessages(body.messages ?? []);
            // Land at the newest message of the opened thread.
            requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ block: 'end' }));
        } catch {
            if (loadSeqRef.current === seq) setError('That conversation could not be loaded.');
        }
    }, []);

    const send = useCallback(
        async (text: string) => {
            const clean = text.trim();
            if (!clean || busy) return;
            if (clean.length > 4000) {
                setError('Please keep messages under 4,000 characters.');
                return;
            }
            const seq = ++loadSeqRef.current;
            setBusy(true);
            setError(null);
            setInput('');
            setMessages((prev) => [...prev, { role: 'user', content: clean }]);
            // The assistant bubble streams in place.
            setMessages((prev) => [...prev, { role: 'assistant', content: '' }]);

            const controller = new AbortController();
            abortRef.current = controller;
            let streamed = '';
            let nextSessionId: string | null = null;

            const paint = (snapshot: string) => {
                if (loadSeqRef.current !== seq) return;
                setMessages((prev) => {
                    const next = [...prev];
                    const last = next[next.length - 1];
                    if (!last || last.role !== 'assistant') return prev;
                    next[next.length - 1] = { role: 'assistant', content: snapshot };
                    return next;
                });
            };

            const handleEvents = (events: SSEEvent[]): boolean => {
                for (const event of events) {
                    if (event.session_id && !sessionId) nextSessionId = event.session_id;
                    if (event.error) throw new Error(event.error);
                    if (event.tool) {
                        setToolNote(
                            event.status === 'started'
                                ? (TOOL_LABELS[event.tool] ?? 'Working on your request') + '…'
                                : null,
                        );
                    }
                    if (event.replace !== undefined) {
                        streamed = event.replace;
                        paint(streamed);
                    }
                    if (event.delta) {
                        streamed += event.delta;
                        paint(streamed);
                    }
                    if (event.done) {
                        setToolNote(null);
                        return true;
                    }
                }
                return false;
            };

            try {
                const response = await fetch('/api/ai/chat/stream', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ session_id: sessionId, message: clean }),
                    signal: controller.signal,
                });
                if (!response.ok || !response.body) {
                    let detail = `The assistant answered ${response.status}.`;
                    try {
                        const body = (await response.json()) as { message?: string };
                        if (body.message) detail = body.message;
                    } catch {
                        // The status carries it.
                    }
                    throw new Error(detail);
                }
                const reader = response.body.getReader();
                const decoder = new TextDecoder();
                let buffer = '';
                for (;;) {
                    const { done, value } = await reader.read();
                    if (done) {
                        buffer += decoder.decode();
                        if (buffer.trim() !== '') {
                            handleEvents(parseSSEFrames(buffer + '\n\n').events);
                        }
                        break;
                    }
                    buffer += decoder.decode(value, { stream: true });
                    const { events, rest } = parseSSEFrames(buffer);
                    buffer = rest;
                    if (handleEvents(events)) break;
                }
                if (!streamed) {
                    setMessages((prev) => prev.slice(0, -1));
                    throw new Error('The assistant returned an empty reply. Please try again.');
                }
                if (nextSessionId && loadSeqRef.current === seq) {
                    setSessionId(nextSessionId);
                }
                void refreshSessions();
            } catch (failure) {
                if (loadSeqRef.current !== seq) return;
                if ((failure as Error).name === 'AbortError') {
                    setMessages((prev) => {
                        const next = [...prev];
                        const last = next[next.length - 1];
                        if (last && last.role === 'assistant' && !last.content) return next.slice(0, -1);
                        return next;
                    });
                } else {
                    // Drop the empty streaming bubble, keep the user message,
                    // and hand the text back so a retry is one keypress away.
                    setMessages((prev) => {
                        const next = [...prev];
                        const last = next[next.length - 1];
                        if (last && last.role === 'assistant' && !streamed) return next.slice(0, -1);
                        return next;
                    });
                    if (!streamed) setInput(clean);
                    setError(failure instanceof Error ? failure.message : 'The assistant hit a snag. Please try again.');
                }
            } finally {
                if (loadSeqRef.current === seq) {
                    setBusy(false);
                    setToolNote(null);
                }
                if (abortRef.current === controller) abortRef.current = null;
            }
        },
        [busy, sessionId, refreshSessions],
    );

    const removeSession = useCallback(
        async (id: string) => {
            try {
                const response = await fetch(`/api/ai/sessions/${id}`, { method: 'DELETE' });
                if (!response.ok && response.status !== 204) throw new Error();
                setSessions((prev) => prev.filter((s) => s.id !== id));
                if (sessionId === id) {
                    loadSeqRef.current += 1;
                    abortRef.current?.abort();
                    abortRef.current = null;
                    setBusy(false);
                    setSessionId(null);
                    setMessages([]);
                }
            } catch {
                setError('That conversation could not be deleted.');
            }
        },
        [sessionId],
    );

    const renameSession = useCallback(async (id: string, title: string) => {
        const clean = title.trim();
        if (!clean) {
            setRenaming(null);
            return;
        }
        try {
            const response = await fetch(`/api/ai/sessions/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ title: clean }),
            });
            if (!response.ok) throw new Error();
            setSessions((prev) => prev.map((s) => (s.id === id ? { ...s, title: clean } : s)));
        } catch {
            setError('That conversation could not be renamed.');
        } finally {
            setRenaming(null);
        }
    }, []);

    const sessionRow = (s: AiSession) => (
        <div
                                key={s.id}
                                className={`group flex items-center gap-1 rounded-xl px-2 py-2 text-left text-[13px] ${
                                    s.id === sessionId ? 'bg-red-50/60 text-neutral-900' : 'hover:bg-neutral-50 text-neutral-700'
                                }`}
                            >
                                {renaming === s.id ? (
                                    <input
                                        autoFocus
                                        value={renameValue}
                                        onChange={(e) => setRenameValue(e.target.value)}
                                        onBlur={() => void renameSession(s.id, renameValue)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') void renameSession(s.id, renameValue);
                                            if (e.key === 'Escape') setRenaming(null);
                                        }}
                                        className="flex-1 min-w-0 px-1 py-0.5 text-[13px] border border-neutral-300 rounded-lg"
                                    />
                                ) : (
                                    <button type="button" onClick={() => void openSession(s.id)} className="flex-1 min-w-0 text-left truncate font-bold">
                                        {s.title || 'New chat'}
                                    </button>
                                )}
                                <button
                                    type="button"
                                    title="Rename"
                                    aria-label="Rename conversation"
                                    onClick={() => {
                                        setRenaming(s.id);
                                        setRenameValue(s.title);
                                    }}
                                    className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center px-1 text-neutral-500 hover:text-neutral-700 text-xs opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100 focus:opacity-100"
                                >
                                    ✎
                                </button>
                                <button
                                    type="button"
                                    title="Delete"
                                    aria-label="Delete conversation"
                                    onClick={() => void removeSession(s.id)}
                                    className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center px-1 text-neutral-500 hover:text-red-600 text-xs opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100 focus:opacity-100"
                                >
                                    ×
                                </button>
                            </div>

    );

    return (
        <div className={compact ? 'flex flex-col h-full min-h-0' : 'grid md:grid-cols-[260px_1fr] gap-4 min-h-[70vh]'}>
            {!compact && (
                <aside className="bg-white rounded-2xl border border-neutral-200 p-3 flex flex-col min-h-0 max-h-[70vh]">
                    <button
                        type="button"
                        onClick={() => void openSession(null)}
                        className="mb-2 w-full px-3 py-2 rounded-xl bg-neutral-900 text-white text-xs font-black uppercase tracking-wider hover:bg-black transition-colors"
                    >
                        + New chat
                    </button>
                    <div className="flex-1 overflow-y-auto space-y-1">
                        {sessions.length === 0 && (
                            <p className="p-3 text-xs text-neutral-500">No conversations yet. Ask anything to start.</p>
                        )}
                        {sessions.map((s) => sessionRow(s))}
                    </div>
                    <button
                        type="button"
                        onClick={() => router.refresh()}
                        className="mt-2 text-[10px] font-black uppercase tracking-widest text-neutral-500 hover:text-neutral-600"
                    >
                        Refresh
                    </button>
                </aside>
            )}

            <section className="bg-white rounded-2xl border border-neutral-200 flex flex-col min-h-0 overflow-hidden">
                <header className="shrink-0 px-4 sm:px-5 py-3 border-b border-neutral-100 flex items-center gap-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/assets/Logo4C.png" alt="" width={32} height={32} className="w-8 h-8 shrink-0 rounded-lg object-contain" />
                    <div className="min-w-0">
                        <p className="text-sm font-black text-neutral-900 leading-tight">Ceria — AI Assistant</p>
                        <p className="text-[10px] font-bold uppercase tracking-widest text-neutral-500 leading-tight">
                            {enabled ? 'Projects · Houses · Materials · How-tos' : 'Unavailable right now'}
                        </p>
                    </div>
                    {compact && (
                        <>
                            <button
                                type="button"
                                onClick={() => {
                                    setShowSessions((value) => !value);
                                    void refreshSessions();
                                }}
                                aria-expanded={showSessions}
                                aria-controls="ai-compact-sessions"
                                title="Your chats"
                                className="ml-auto inline-flex min-h-11 items-center px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider bg-neutral-100 hover:bg-neutral-200"
                            >
                                Chats
                            </button>
                            <button
                                type="button"
                                onClick={() => void openSession(null)}
                                title="New chat"
                                className="inline-flex min-h-11 items-center px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider bg-neutral-100 hover:bg-neutral-200"
                            >
                                New
                            </button>
                        </>
                    )}
                </header>

                {compact && showSessions && (
                    <div id="ai-compact-sessions" className="shrink-0 max-h-56 space-y-1 overflow-y-auto border-b border-neutral-100 bg-neutral-50 p-2">
                        {sessions.length === 0 ? (
                            <p className="p-3 text-xs text-neutral-500">No conversations yet. Ask anything to start.</p>
                        ) : (
                            sessions.map((s) => sessionRow(s))
                        )}
                    </div>
                )}

                <div ref={scrollerRef} className={compact ? 'flex-1 overflow-y-auto p-3 space-y-3 min-h-0' : 'flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 min-h-[40vh] max-h-[62vh]'}>
                    {!enabled && (
                        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                            The AI assistant is unavailable right now. Your chats are saved and will work again as soon as it returns.
                        </p>
                    )}
                    {error && (
                        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700">{error}</p>
                    )}
                    {messages.length === 0 && (
                        <div>
                            <p className="text-sm text-neutral-600 leading-relaxed">
                                Hi, I&apos;m <strong>Ceria</strong>. I can search live houses, professionals and materials, explain escrow/termin/bids, check your projects, and estimate budgets. What are you working on?
                            </p>
                            <div className="mt-3 flex flex-wrap gap-2">
                                {SUGGESTIONS.map((s) => (
                                    <button
                                        key={s}
                                        type="button"
                                        disabled={busy}
                                        onClick={() => void send(s)}
                                        className="px-3 py-1.5 rounded-full border border-neutral-200 text-xs font-bold text-neutral-600 hover:border-neutral-900 hover:text-neutral-900 transition-colors disabled:opacity-50"
                                    >
                                        {s}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}
                    {messages.map((m, i) =>
                        m.role === 'user' ? (
                            <div key={i} className="flex justify-end">
                                <div className="max-w-[85%] rounded-2xl rounded-br-md bg-neutral-900 text-white px-3 py-2">
                                    <p className="text-sm leading-relaxed whitespace-pre-line">{m.content}</p>
                                </div>
                            </div>
                        ) : (
                            <div key={i} className="flex justify-start gap-2">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src="/assets/Logo4C.png" alt="" width={24} height={24} className="mt-1 w-6 h-6 shrink-0 rounded-md object-contain" />
                                <div className="max-w-[88%] rounded-2xl rounded-bl-md bg-neutral-100 text-neutral-900 px-3 py-2 min-w-0">
                                    {m.content ? (
                                        <Markdown text={m.content} />
                                    ) : (
                                        <p className="text-xs text-neutral-500 animate-pulse">
                                            {toolNote ?? 'Thinking…'}
                                        </p>
                                    )}
                                    {toolNote && m.content && i === messages.length - 1 && (
                                        <p className="mt-2 text-[10px] font-bold uppercase tracking-wider text-neutral-500">
                                            {toolNote}
                                        </p>
                                    )}
                                </div>
                            </div>
                        ),
                    )}
                    <div ref={bottomRef} />
                </div>

                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        void send(input);
                    }}
                    className="shrink-0 border-t border-neutral-100 p-3 flex items-end gap-2"
                >
                    <textarea
                        ref={textareaRef}
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault();
                                void send(input);
                            }
                        }}
                        rows={1}
                        maxLength={4000}
                        aria-label="Message the AI assistant"
                        placeholder={enabled ? 'Ask about projects, houses, materials…' : 'Assistant offline — history still works'}
                        className="flex-1 min-w-0 resize-none rounded-xl border border-neutral-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-neutral-900/20 focus:border-neutral-900 max-h-32"
                    />
                    {busy ? (
                        <button
                            type="button"
                            onClick={() => abortRef.current?.abort()}
                            className="shrink-0 px-3 py-2 rounded-xl bg-neutral-200 text-neutral-700 text-xs font-black uppercase tracking-wider hover:bg-neutral-300"
                        >
                            Stop
                        </button>
                    ) : (
                        <button
                            type="submit"
                            disabled={!input.trim()}
                            className="shrink-0 px-4 py-2 rounded-xl bg-neutral-900 text-white text-xs font-black uppercase tracking-wider hover:bg-black disabled:opacity-40"
                        >
                            Send
                        </button>
                    )}
                </form>
                <p className="shrink-0 px-4 pb-2 text-[10px] font-bold uppercase tracking-widest text-neutral-500">
                    AI answers can be wrong — verify prices &amp; project facts
                </p>
            </section>
        </div>
    );
}
