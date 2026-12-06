'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { resolveAsset } from '@/lib/assetUrl';
import { titleCase } from '@/lib/format';
import { ChatComposer } from './chatComposer';
import type { ChatMessage, ConversationRow } from './chat';
import { CoverImage } from '@/components/CoverImage';

// Ceria is only rendered in Agents mode; loading its chunk (and the markdown
// renderer it pulls in) on every dashboard page wasted ~57 kB of first paint.
const AiChat = dynamic(() => import('@/components/ai/AiChat').then((module) => module.AiChat), {
    ssr: false,
    loading: () => (
        <div className="flex h-full flex-col gap-3 p-3" aria-busy="true" aria-label="Loading assistant">
            <div className="h-12 rounded-2xl bg-neutral-200 animate-pulse" />
            <div className="h-16 w-3/4 rounded-2xl bg-neutral-100 animate-pulse" />
            <div className="ml-auto h-10 w-1/2 rounded-2xl bg-neutral-200 animate-pulse" />
            <div className="h-16 w-2/3 rounded-2xl bg-neutral-100 animate-pulse" />
            <div className="mt-auto h-11 rounded-xl bg-neutral-200 animate-pulse" />
        </div>
    ),
});

/**
 * The single floating launcher: black chat button, with two modes inside.
 *
 * "Chat" is the messenger (the inbox arrives from the server with the page,
 * the thread is read through the BFF on selection). "Agents" is Ceria, the AI
 * assistant, in its compact mode. The old red `AiLauncher` button is gone;
 * one button now owns both surfaces, so the bottom-right corner never shows a
 * duplicate dock.
 *
 * It is hidden on the full chat and assistant routes: the screen below is
 * already that conversation.
 */
export function ChatLauncher({
    conversations,
    viewerId,
    activeTab,
    storageBase,
}: {
    conversations: ConversationRow[];
    viewerId: number;
    activeTab: string;
    /** The API origin relative storage paths resolve against. */
    storageBase: string;
}) {
    const router = useRouter();
    const threadSeqRef = useRef(0);
    const chatTabRef = useRef<HTMLButtonElement>(null);
    const agentsTabRef = useRef<HTMLButtonElement>(null);
    // Unread counts as last seen when a thread was opened here: opening a
    // thread marks it read server-side (the BFF GET does), and these offsets
    // keep the badge honest without a full-page refresh after every open.
    // A count that grows past the offset (a new message) shows again.
    const [readCounts, setReadCounts] = useState<Record<number, number>>({});
    const [open, setOpen] = useState(false);
    const [mode, setMode] = useState<'chat' | 'agents'>('chat');
    const [activeId, setActiveId] = useState<number | null>(null);
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [aiEnabled, setAiEnabled] = useState(true);
    const panelRef = useRef<HTMLDivElement>(null);

    const selectAgents = () => {
        setMode('agents');
        void fetch('/api/ai/status')
            .then((response) => (response.ok ? response.json() : null))
            .then((body: { enabled?: boolean } | null) => {
                if (body && typeof body.enabled === 'boolean') setAiEnabled(body.enabled);
            })
            .catch(() => {});
    };

    const loadThread = useCallback(async (id: number) => {
        const seq = ++threadSeqRef.current;
        setLoading(true);
        setError(null);

        try {
            const response = await fetch(`/api/conversations/${id}`);

            if (!response.ok) {
                throw new Error(`thread ${response.status}`);
            }

            const body = (await response.json()) as { data?: ChatMessage[] };
            if (threadSeqRef.current !== seq) return;
            setMessages(body.data ?? []);
        } catch {
            if (threadSeqRef.current === seq) setError('The conversation could not be loaded.');
        } finally {
            if (threadSeqRef.current === seq) setLoading(false);
        }
    }, []);

    useEffect(() => {
        if (open && activeId !== null) {
            void loadThread(activeId);
        }
    }, [open, activeId, loadThread]);

    // Open panel moves focus to the active tab; Escape closes.
    useEffect(() => {
        if (!open) return;
        panelRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setOpen(false);
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [open]);

    if (activeTab === 'chat' || activeTab === 'assistant' || !viewerId) {
        return null;
    }

    const active = conversations.find((conversation) => conversation.id === activeId) ?? null;
    const effectiveUnread = (conversation: ConversationRow) =>
        Math.max(0, (conversation.unread_count ?? 0) - (readCounts[conversation.id] ?? 0));
    const unread = conversations.reduce((sum, conversation) => sum + effectiveUnread(conversation), 0);

    return (
        <div className="fixed bottom-[calc(1.5rem+env(safe-area-inset-bottom))] right-6 z-[120] font-sans">
            <button
                type="button"
                onClick={() => {
                    setOpen((value) => !value);

                    if (open) {
                        setActiveId(null);
                    }
                }}
                aria-label={open ? 'Close chat' : 'Open chat'}
                aria-expanded={open}
                aria-controls="chat-launcher-panel"
                className="relative w-14 h-14 rounded-full bg-neutral-900 text-white flex items-center justify-center border border-white/10 shadow-[0_10px_30px_rgba(0,0,0,0.25)] hover:bg-black transition-colors"
            >
                {open ? (
                    <span className="text-xl leading-none">×</span>
                ) : (
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                    </svg>
                )}
                {unread > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1.5 rounded-full bg-red-500 text-white text-[10px] font-black flex items-center justify-center border-2 border-white shadow-md">
                        {unread}
                    </span>
                )}
            </button>

            {open && (
                <div
                    id="chat-launcher-panel"
                    ref={panelRef}
                    tabIndex={-1}
                    className="absolute bottom-[72px] right-0 w-[min(360px,calc(100vw-3rem))] sm:w-[420px] h-[560px] max-h-[calc(100dvh-96px)] bg-white rounded-3xl border border-neutral-100 shadow-[0_20px_50px_rgba(0,0,0,0.15)] overflow-hidden flex flex-col focus:outline-none"
                >
                    <div
                        role="tablist"
                        aria-label="Chat mode"
                        onKeyDown={(event) => {
                            if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
                            event.preventDefault();
                            if (mode === 'chat') {
                                selectAgents();
                                agentsTabRef.current?.focus();
                            } else {
                                setMode('chat');
                                chatTabRef.current?.focus();
                            }
                        }}
                        className="shrink-0 flex items-center gap-1 p-2 bg-neutral-100 border-b border-neutral-200"
                    >
                        <button
                            ref={chatTabRef}
                            type="button"
                            id="launcher-tab-chat"
                            role="tab"
                            aria-selected={mode === 'chat'}
                            aria-controls="launcher-panel-chat"
                            onClick={() => setMode('chat')}
                            className={`flex-1 inline-flex min-h-11 items-center justify-center px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-colors ${
                                mode === 'chat' ? 'bg-neutral-900 text-white shadow-sm' : 'text-neutral-500 hover:bg-neutral-200/70'
                            }`}
                        >
                            Chat
                        </button>
                        <button
                            ref={agentsTabRef}
                            type="button"
                            id="launcher-tab-agents"
                            role="tab"
                            aria-selected={mode === 'agents'}
                            aria-controls="launcher-panel-agents"
                            onClick={selectAgents}
                            className={`flex-1 inline-flex min-h-11 items-center justify-center px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-colors ${
                                mode === 'agents' ? 'bg-neutral-900 text-white shadow-sm' : 'text-neutral-500 hover:bg-neutral-200/70'
                            }`}
                        >
                            Agents
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setOpen(false);
                                router.push(mode === 'agents' ? '/dashboard/assistant' : activeId ? `/dashboard/chat?conversation=${activeId}` : '/dashboard/chat');
                            }}
                            title={mode === 'agents' ? 'Open full assistant' : 'Open full page chat'}
                            aria-label={mode === 'agents' ? 'Open full assistant page' : 'Open full chat page'}
                            className="shrink-0 inline-flex min-h-11 min-w-11 items-center justify-center px-2 py-1.5 rounded-xl text-sm leading-none text-neutral-500 hover:bg-neutral-200/70"
                        >
                            ⤢
                        </button>
                        <button
                            type="button"
                            onClick={() => setOpen(false)}
                            aria-label="Close chat"
                            className="shrink-0 inline-flex min-h-11 min-w-11 items-center justify-center px-2 py-1.5 rounded-xl text-sm leading-none text-neutral-500 hover:bg-neutral-200/70"
                        >
                            ×
                        </button>
                    </div>
                    {mode === 'chat' && (
                        <header className="h-14 shrink-0 bg-neutral-900 text-white flex items-center justify-between px-4">
                            <div className="flex items-center gap-2 min-w-0">
                                {active ? (
                                    <>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setActiveId(null);
                                                setMessages([]);
                                            }}
                                            aria-label="Back to conversations"
                                            className="inline-flex min-h-11 min-w-11 items-center justify-center p-1 rounded-lg hover:bg-white/10"
                                        >
                                            ←
                                        </button>
                                        <span className="text-sm font-extrabold truncate">{active.other_user.name}</span>
                                    </>
                                ) : (
                                    <span className="text-sm font-extrabold tracking-tight">Chat Messenger</span>
                                )}
                            </div>
                        </header>
                    )}

                    {mode === 'agents' ? (
                        <div id="launcher-panel-agents" role="tabpanel" aria-labelledby="launcher-tab-agents" className="flex-1 min-h-0 bg-neutral-50 p-2">
                            <AiChat
                                compact
                                enabled={aiEnabled}
                                initialSessions={[]}
                                initialMessages={[]}
                                initialSessionId={null}
                            />
                        </div>
                    ) : (
                    <div id="launcher-panel-chat" role="tabpanel" aria-labelledby="launcher-tab-chat" className="flex-1 min-h-0 flex flex-col bg-white">
                        {error && (
                            <p role="alert" className="px-4 py-2 text-[11px] font-bold text-red-600 border-b border-red-100 bg-red-50">
                                {error}
                            </p>
                        )}

                        {active ? (
                            <>
                                <div className="flex-1 overflow-y-auto p-3 space-y-2">
                                    {loading ? (
                                        <div className="space-y-2 py-1" aria-busy="true" aria-label="Loading conversation">
                                            <div className="h-12 w-2/3 rounded-2xl rounded-bl-md bg-neutral-100 animate-pulse" />
                                            <div className="ml-auto h-9 w-1/2 rounded-2xl rounded-br-md bg-neutral-200 animate-pulse" />
                                            <div className="h-14 w-3/4 rounded-2xl rounded-bl-md bg-neutral-100 animate-pulse" />
                                        </div>
                                    ) : messages.length === 0 ? (
                                        <p className="py-8 text-center text-xs text-neutral-500">
                                            No messages yet. Say hello.
                                        </p>
                                    ) : (
                                        messages.map((message) => {
                                            const mine = message.sender_id === viewerId;
                                            const image = resolveAsset(storageBase, message.image_url ?? message.image);

                                            return (
                                                <div key={message.id} className={mine ? 'flex justify-end' : 'flex justify-start'}>
                                                    <div
                                                        className={
                                                            mine
                                                                ? 'max-w-[80%] rounded-2xl rounded-br-md bg-neutral-900 text-white px-3 py-2'
                                                                : 'max-w-[80%] rounded-2xl rounded-bl-md bg-neutral-100 text-neutral-900 px-3 py-2'
                                                        }
                                                    >
                                                        {message.content && (
                                                            <p className="text-sm leading-relaxed whitespace-pre-line">
                                                                {message.content}
                                                            </p>
                                                        )}
                                                        {image && (
                                                            <CoverImage
                                                                src={image}
                                                                alt={mine ? 'Photo you sent' : `Photo from ${active.other_user.name}`}
                                                                sizes="320px"
                                                                className="mt-1.5 max-h-40 rounded-xl"
                                                            />
                                                        )}
                                                        <p className={`mt-1 text-[9px] font-bold uppercase tracking-wider ${mine ? 'text-neutral-300' : 'text-neutral-500'}`}>
                                                            {message.created_at ? message.created_at.slice(11, 16) : ''}
                                                        </p>
                                                    </div>
                                                </div>
                                            );
                                        })
                                    )}
                                </div>

                                <ChatComposer
                                    key={active.id}
                                    conversationId={active.id}
                                    onSent={() => void loadThread(active.id)}
                                />
                            </>
                        ) : (
                            <div className="flex-1 overflow-y-auto">
                                {conversations.length === 0 ? (
                                    <p className="p-6 text-center text-xs text-neutral-500">
                                        No conversations yet. Start one from a project or a professional profile.
                                    </p>
                                ) : (
                                    <ul className="divide-y divide-neutral-100">
                                        {conversations.map((conversation) => {
                                            const image = resolveAsset(storageBase, conversation.other_user.pic);

                                            return (
                                                <li key={conversation.id}>
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setActiveId(conversation.id);
                                                            setMessages([]);
                                                            setReadCounts((prev) => ({
                                                                ...prev,
                                                                [conversation.id]: conversation.unread_count ?? 0,
                                                            }));
                                                        }}
                                                        className="w-full flex items-start gap-3 px-4 py-3 text-left hover:bg-neutral-50"
                                                    >
                                                        <span className="h-10 w-10 shrink-0 rounded-full bg-neutral-900 text-white text-xs font-black flex items-center justify-center overflow-hidden">
                                                            {image ? (
                                                                <CoverImage src={image} alt="" sizes="40px" className="h-full" />
                                                            ) : (
                                                                (conversation.other_user.name ?? '?').trim().charAt(0).toUpperCase()
                                                            )}
                                                        </span>
                                                        <span className="min-w-0 flex-1">
                                                            <span className="flex items-baseline justify-between gap-2">
                                                                <span className="text-sm font-black text-neutral-900 truncate">
                                                                    {conversation.other_user.name ?? 'Conversation'}
                                                                </span>
                                                                <span className="text-[9px] font-bold uppercase tracking-wider text-neutral-500 shrink-0">
                                                                    {conversation.last_message_at
                                                                        ? conversation.last_message_at.slice(0, 10)
                                                                        : ''}
                                                                </span>
                                                            </span>
                                                            <span className="mt-0.5 block text-[10px] font-black uppercase tracking-wider text-neutral-500">
                                                                {titleCase(conversation.other_user.role_type)}
                                                            </span>
                                                            <span className="mt-1 block text-xs text-neutral-500 truncate">
                                                                {conversation.last_message?.content || 'No messages yet'}
                                                            </span>
                                                        </span>
                                                        {effectiveUnread(conversation) > 0 && (
                                                            <span className="shrink-0 mt-1 h-5 min-w-5 px-1 rounded-full bg-red-600 text-white text-[9px] font-black flex items-center justify-center">
                                                                {effectiveUnread(conversation)}
                                                            </span>
                                                        )}
                                                    </button>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                )}
                            </div>
                        )}
                    </div>
                    )}
                </div>
            )}
        </div>
    );
}
