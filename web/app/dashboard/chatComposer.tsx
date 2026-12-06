'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';

/**
 * The chat composer — the one interactive island on the chat screen.
 *
 * Posts `multipart/form-data` to the BFF (`/api/conversations/{id}/messages`),
 * which attaches the httpOnly token. On success a client-owned thread (the
 * floating launcher, via `onSent`) refetches itself; the full-page thread has
 * no client state to refetch, so the route refreshes instead — never both.
 */
export function ChatComposer({
    conversationId,
    onSent,
}: {
    conversationId: number;
    onSent?: () => void;
}) {
    const router = useRouter();
    const [content, setContent] = useState('');
    const [image, setImage] = useState<File | null>(null);
    const [sending, setSending] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const formRef = useRef<HTMLFormElement>(null);
    const fileRef = useRef<HTMLInputElement>(null);
    const textareaRef = useRef<HTMLTextAreaElement>(null);

    // Composer grows with its content up to ~5 rows.
    useEffect(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
    }, [content]);

    async function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const text = content.trim();
        if (text === '' && !image) {
            return;
        }

        setSending(true);
        setError(null);

        const data = new FormData();
        data.set('content', text);
        if (image) {
            data.set('image', image);
        }

        try {
            const response = await fetch(`/api/conversations/${conversationId}/messages`, {
                method: 'POST',
                body: data,
            });

            if (!response.ok) {
                const body = (await response.json().catch(() => null)) as
                    | { message?: string; errors?: Record<string, string[]> }
                    | null;
                const firstError = body?.errors ? Object.values(body.errors)[0]?.[0] : undefined;
                setError(firstError ?? body?.message ?? `The message could not be sent (${response.status}).`);
                return;
            }

            setContent('');
            setImage(null);
            if (fileRef.current) fileRef.current.value = '';
            // The launcher owns its thread state (onSent refetches it); the
            // full chat page is server-rendered, so it needs the refresh.
            // Doing both re-ran the whole dashboard fetch cascade per send.
            if (onSent) {
                onSent();
            } else {
                router.refresh();
            }
        } catch {
            setError('The message could not be sent. Check your connection and try again.');
        } finally {
            setSending(false);
        }
    }

    return (
        <form ref={formRef} onSubmit={handleSubmit} className="border-t border-neutral-100 p-3 space-y-2">
            {error && <p role="alert" className="text-[11px] font-bold text-red-600">{error}</p>}
            <div className="flex items-end gap-2">
                <label className="shrink-0 cursor-pointer rounded-xl border border-neutral-200 px-3 py-2 text-[10px] font-black uppercase tracking-wider text-neutral-500 hover:text-neutral-900">
                    Photo
                    <input
                        ref={fileRef}
                        type="file"
                        accept="image/jpeg,image/png,image/jpg"
                        className="hidden"
                        onChange={(event) => {
                            const file = event.target.files?.[0] ?? null;
                            if (file && file.size > 5 * 1024 * 1024) {
                                setError(`"${file.name}" exceeds the 5 MB image limit.`);
                                event.target.value = '';
                                setImage(null);
                                return;
                            }
                            setImage(file);
                        }}
                    />
                </label>
                <textarea
                    ref={textareaRef}
                    disabled={sending}
                    onKeyDown={(event) => {
                        if (event.key === 'Enter' && !event.shiftKey) {
                            event.preventDefault();
                            formRef.current?.requestSubmit();
                        }
                    }}
                    onChange={(event) => setContent(event.target.value)}
                    rows={1}
                    maxLength={4000}
                    aria-label="Message"
                    placeholder="Write a message…"
                    className="flex-1 resize-none rounded-xl border border-neutral-200 px-3 py-2 text-sm text-neutral-800 outline-none focus:border-neutral-900"
                />
                <button
                    type="submit"
                    disabled={sending}
                    className="shrink-0 px-4 py-2 rounded-xl bg-neutral-900 text-white text-[10px] font-black uppercase tracking-wider hover:bg-neutral-700 disabled:opacity-50"
                >
                    {sending ? 'Sending…' : 'Send'}
                </button>
            </div>
            {image && (
                <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
                    {image.name} ·{' '}
                    <button
                        type="button"
                        onClick={() => {
                            setImage(null);
                            if (fileRef.current) fileRef.current.value = '';
                        }}
                        className="text-red-500"
                    >
                        remove
                    </button>
                </p>
            )}
        </form>
    );
}
