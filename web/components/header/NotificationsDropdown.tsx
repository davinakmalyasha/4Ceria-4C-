'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
    AlertTriangle,
    Bell,
    Briefcase,
    CalendarCheck,
    CheckCircle,
    Clock,
    FileText,
    Gavel,
    Info,
    MessageSquare,
    Package,
    ShieldAlert,
    ShieldCheck,
    Star,
    Users,
    X,
} from 'lucide-react';
import {
    markAllNotificationsRead,
    markNotificationRead,
    openConversationWith,
    saveNotificationPreference,
} from '@/app/dashboard/notification-actions';
import { usePushNotifications } from './usePushNotifications';

/**
 * The notification inbox — a native version of the `NotificationsDropdown`.
 *
 * THE LIST IS SERVER-FED. The dashboard page awaits `GET /notifications` and
 * `/me/unread-summary` and passes the rows down, so the badge is correct on the
 * first paint (the previous component fetched on mount and polled through a shared
 * heartbeat). Mark-read and mark-all are server actions followed by
 * `router.refresh()`; a click on a row also navigates, which is the behaviour the
 * previous custom-event bridge had to emulate.
 *
 * Push preferences are read through the BFF on open, and the device
 * subscription is this builded `usePushNotifications` hook (service worker +
 * VAPID key). Money/arbitration types are absent from the mute list on purpose:
 * the API refuses to disable them.
 */

export interface NotificationRow {
    id: number;
    type: string;
    title: string;
    body: string;
    read_at?: string | null;
    created_at: string;
    data?: Record<string, unknown> | null;
}

type PreferenceMap = Record<string, { webpush?: { enabled?: boolean } }>;

const MUTEABLE_TYPES: { type: string | null; label: string }[] = [
    // NOTE: bid_accepted and snag_overdue are intentionally absent — the API
    // lists them in notificationPreferenceAlwaysOn (projectsharing.go) and
    // 422s any attempt to disable them. Offering the switch would flip then
    // snap back.
    { type: null, label: 'All regular notifications' },
    { type: 'chat_message', label: 'Direct messages' },
    { type: 'project_message', label: 'Project messages' },
    { type: 'bid_received', label: 'New bids' },
    { type: 'bid_shortlisted', label: 'Shortlisted bids' },
    { type: 'bid_recommended', label: 'Recommended bids' },
    { type: 'bid_rejected', label: 'Rejected bids' },
    { type: 'new_review', label: 'New reviews' },
    { type: 'order_status', label: 'Material order status' },
    { type: 'schedule_delayed', label: 'Schedule delays' },
    { type: 'consultation_requested', label: 'Consultation requests' },
];

function iconFor(type: string) {
    switch (type) {
        case 'bid_received':
        case 'pm_bid_received':
        case 'bid_shortlisted':
        case 'bid_recommended':
        case 'pm_bid_shortlisted':
        case 'pm_hire_initiated':
            return <Briefcase size={16} className="text-indigo-500" />;
        case 'bid_accepted':
        case 'pm_bid_accepted':
        case 'payment_verified':
        case 'consultation_confirmed':
        case 'milestone_approved':
        case 'phase_verified':
        case 'kickoff_issued':
            return <CheckCircle size={16} className="text-green-500" />;
        case 'payment_rejected':
        case 'bid_rejected':
        case 'consultation_declined':
        case 'milestone_revision_requested':
        case 'addendum_rejected':
        case 'procurement_rejected':
            return <X size={16} className="text-red-500" />;
        case 'milestone_updated':
        case 'milestone_approval_needed':
        case 'termin_due':
        case 'contract_ready':
            return <Star size={16} className="text-amber-500" />;
        case 'budget_approved':
        case 'budget_counter_accepted':
            return <CheckCircle size={16} className="text-green-500" />;
        case 'budget_negotiation':
        case 'budget_approval_needed':
            return <Star size={16} className="text-amber-500" />;
        case 'budget_rejected':
            return <X size={16} className="text-red-500" />;
        case 'design_submitted':
        case 'design_approved':
        case 'design_revision_requested':
            return <FileText size={16} className="text-teal-500" />;
        case 'dispute_opened':
            return <ShieldAlert size={16} className="text-red-500" />;
        case 'dispute_reply':
        case 'project_message':
        case 'chat_message':
            return <MessageSquare size={16} className="text-blue-500" />;
        case 'dispute_resolved':
            return <Gavel size={16} className="text-emerald-500" />;
        case 'snag_overdue':
        case 'contract_terminated':
        case 'professional_resigned':
        case 'requirement_tagged':
            return <AlertTriangle size={16} className="text-amber-500" />;
        case 'order_payment_proof':
        case 'quote_payment_proof':
        case 'order_status':
            return <Package size={16} className="text-blue-500" />;
        case 'consultation_requested':
            return <CalendarCheck size={16} className="text-violet-500" />;
        case 'new_review':
        case 'review_received':
            return <Star size={16} className="text-yellow-500" />;
        case 'sub_professional_invite':
        case 'sub_professional_activated':
        case 'sub_professional_declined':
            return <Users size={16} className="text-sky-500" />;
        case 'schedule_delayed':
            return <Clock size={16} className="text-amber-500" />;
        case 'change_order':
        case 'addendum_approved':
            return <FileText size={16} className="text-emerald-500" />;
        case 'warranty_claim':
        case 'verification':
        case 'verification_required':
            return <ShieldCheck size={16} className="text-teal-500" />;
        default:
            return <Info size={16} className="text-neutral-500" />;
    }
}

function timeAgo(value: string): string {
    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return '';
    }

    const minutes = Math.floor((Date.now() - date.getTime()) / 60000);

    if (minutes < 1) return 'Just now';
    if (minutes < 60) return `${minutes}m ago`;

    const hours = Math.floor(minutes / 60);

    if (hours < 24) return `${hours}h ago`;

    return date.toLocaleDateString('en-GB');
}

export function NotificationsDropdown({
    notifications,
    unreadCount,
    setActiveTab,
    isAdmin = false,
}: {
    notifications: NotificationRow[];
    unreadCount: number;
    setActiveTab: (tab: string) => void;
    isAdmin?: boolean;
}) {
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const [preferences, setPreferences] = useState<PreferenceMap>({});
    const [showPreferences, setShowPreferences] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [markingAll, setMarkingAll] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    const push = usePushNotifications();

    useEffect(() => {
        if (!open) {
            return;
        }

        let cancelled = false;

        (async () => {
            try {
                const response = await fetch('/api/notification-preferences');

                if (!response.ok) {
                    return;
                }

                const body = (await response.json()) as { preferences?: PreferenceMap };

                if (!cancelled) {
                    setPreferences(body.preferences ?? {});
                }
            } catch {
                // The panel shows platform defaults.
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [open]);

    useEffect(() => {
        const handler = (event: MouseEvent) => {
            if (ref.current && !ref.current.contains(event.target as Node)) {
                setOpen(false);
            }
        };
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setOpen(false);
        };

        document.addEventListener('mousedown', handler);
        document.addEventListener('keydown', onKey);

        return () => {
            document.removeEventListener('mousedown', handler);
            document.removeEventListener('keydown', onKey);
        };
    }, []);

    async function handleNotification(notification: NotificationRow) {
        setError(null);

        if (!notification.read_at) {
            const result = await markNotificationRead(notification.id);

            if (!result.ok) {
                setError(result.message);
            } else {
                router.refresh();
            }
        }

        const data = (notification.data ?? {}) as Record<string, unknown>;
        const projectId = Number(data.project_id ?? data.projectId ?? 0);

        if (notification.type === 'chat_message' && Number(data.sender_id) > 0) {
            setOpen(false);
            const result = await openConversationWith(Number(data.sender_id));

            if (result.ok) {
                router.push(result.href);
            } else {
                setActiveTab('chat');
            }

            return;
        }

        if (notification.type === 'project_invitation') {
            setOpen(false);
            setActiveTab('my-bids');
            return;
        }

        if (notification.type.startsWith('consultation_')) {
            setOpen(false);
            setActiveTab('consultations');
            return;
        }

        if (notification.type === 'order_payment_proof' || notification.type === 'order_status') {
            setOpen(false);
            setActiveTab('orders');
            return;
        }

        if (notification.type === 'verification' || notification.type === 'verification_required') {
            setOpen(false);
            setActiveTab('verification');
            return;
        }

        if (
            notification.type === 'bid_shortlisted' ||
            notification.type === 'bid_recommended' ||
            notification.type === 'pm_bid_shortlisted' ||
            notification.type === 'bid_accepted' ||
            notification.type === 'pm_bid_accepted' ||
            notification.type === 'bid_rejected'
        ) {
            setOpen(false);
            setActiveTab('my-bids');
            return;
        }

        if (
            notification.type === 'bid_received' ||
            notification.type === 'pm_bid_received' ||
            notification.type === 'pm_hire_initiated'
        ) {
            setOpen(false);
            if (projectId > 0) {
                router.push(`/projects/${projectId}/interviews`);
            } else {
                setActiveTab('my-bids');
            }
            return;
        }

        // Disputes freeze money: admins land on the dispute itself, everyone
        // else on the project workspace where the freeze banner explains why
        // payments are held. Payload carries {project_id, dispute_id}.
        if (
            notification.type === 'dispute_opened' ||
            notification.type === 'dispute_reply' ||
            notification.type === 'dispute_resolved'
        ) {
            setOpen(false);
            const disputeId = Number(data.dispute_id ?? data.disputeId ?? 0);
            if (isAdmin && disputeId > 0) {
                router.push(`/admin/disputes?dispute=${disputeId}`);
            } else if (projectId > 0) {
                router.push(`/projects/${projectId}/overview`);
            }
            return;
        }

        // Money, milestone, design and specialist events deep-link to the
        // project tab that owns them instead of the generic overview.
        if (projectId > 0) {
            const tabForType: Record<string, string> = {
                milestone_updated: 'process',
                milestone_approved: 'process',
                milestone_approval_needed: 'process',
                milestone_revision_requested: 'process',
                phase_verified: 'process',
                schedule_delayed: 'process',
                design_submitted: 'process',
                design_approved: 'process',
                design_revision_requested: 'process',
                budget_approved: 'budget',
                budget_negotiation: 'budget',
                budget_counter_accepted: 'budget',
                budget_rejected: 'budget',
                budget_approval_needed: 'budget',
                procurement_rejected: 'budget',
                addendum_approved: 'budget',
                addendum_rejected: 'budget',
                change_order: 'budget',
                sub_professional_invite: 'engineering',
                sub_professional_activated: 'engineering',
                sub_professional_declined: 'engineering',
                warranty_claim: 'overview',
                professional_resigned: 'activity',
            };
            const tab = tabForType[notification.type];
            if (tab) {
                setOpen(false);
                router.push(`/projects/${projectId}/${tab}`);
                return;
            }
        }

        // Marketplace money events have no project context — they live on the
        // dashboard commerce tabs. Payload carries material_quote_id /
        // material_order_id; the lists are small enough to scan visually.
        // (order_payment_proof and order_status are handled with the orders
        // tab above; quote proofs and verifications route here.)
        if (notification.type === 'payment_verified' || notification.type === 'quote_payment_proof') {
            setOpen(false);
            setActiveTab(notification.type === 'quote_payment_proof' ? 'quotes' : 'orders');
            return;
        }

        if (projectId > 0) {
            setOpen(false);
            router.push(`/projects/${projectId}`);
        }
    }

    async function handleMarkAll() {
        setMarkingAll(true);
        setError(null);

        const result = await markAllNotificationsRead();

        if (!result.ok) {
            setError(result.message);
        } else {
            router.refresh();
        }

        setMarkingAll(false);
    }

    async function togglePreference(type: string | null, enabled: boolean) {
        const key = type ?? '*';
        const previous = preferences;

        setPreferences((current) => ({
            ...current,
            [key]: { ...(current[key] || {}), webpush: { ...(current[key]?.webpush || {}), enabled } },
        }));

        const result = await saveNotificationPreference(type, enabled);

        if (!result.ok) {
            setPreferences(previous);
            setError(result.message);
        }
    }

    return (
        <div ref={ref} className="relative">
            <button
                type="button"
                onClick={() => setOpen((value) => !value)}
                aria-label="Notifications"
                aria-expanded={open}
                aria-haspopup="true"
                className="relative p-2 rounded-xl text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 transition-colors"
            >
                <Bell size={20} />
                {unreadCount > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-5 h-5 px-1 bg-[#FF2D20] text-white text-[10px] font-black rounded-full flex items-center justify-center ring-2 ring-white">
                        {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                )}
            </button>

            {open && (
                <div className="fixed right-4 top-[4.25rem] w-[min(380px,calc(100vw-2rem))] sm:absolute sm:right-0 sm:top-full sm:mt-2 bg-white rounded-2xl shadow-[0_20px_60px_rgba(0,0,0,0.15)] border border-neutral-100 z-[110] overflow-hidden">
                    <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-100">
                        <h4 className="font-black text-neutral-900">Notifications</h4>
                        <div className="flex items-center gap-2">
                            {unreadCount > 0 && (
                                <button
                                    type="button"
                                    onClick={handleMarkAll}
                                    disabled={markingAll}
                                    className="text-xs font-bold text-[#FF2D20] hover:underline disabled:opacity-50"
                                >
                                    Mark all read
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => setOpen(false)}
                                aria-label="Close notifications"
                                className="inline-flex min-h-11 min-w-11 items-center justify-center p-1 text-neutral-500 hover:text-neutral-600 rounded-lg hover:bg-neutral-100"
                            >
                                <X size={16} />
                            </button>
                        </div>
                    </div>

                    {error && <p className="px-5 py-2 text-[11px] font-bold text-red-600 bg-red-50">{error}</p>}

                    <div className="max-h-[400px] overflow-y-auto">
                        {notifications.length === 0 ? (
                            <div className="px-5 py-12 text-center text-neutral-500">
                                <Bell size={32} className="mx-auto mb-3 opacity-30" aria-hidden="true" />
                                <p className="text-sm font-black text-neutral-700">No notifications yet</p>
                                <p className="mx-auto mt-1 max-w-[220px] text-[11px] leading-relaxed">
                                    Bids, payments, milestones and deliveries will ping you here.
                                </p>
                            </div>
                        ) : (
                            notifications.map((notification) => (
                                <button
                                    type="button"
                                    key={notification.id}
                                    data-native-notification={notification.id}
                                    onClick={() => void handleNotification(notification)}
                                    className={`w-full flex items-start gap-3 px-5 py-4 border-b border-neutral-50 text-left transition-colors hover:bg-neutral-50 ${
                                        !notification.read_at ? 'bg-red-50/40' : ''
                                    }`}
                                >
                                    <span
                                        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                                            !notification.read_at ? 'bg-white shadow-sm border border-neutral-100' : 'bg-neutral-100'
                                        }`}
                                    >
                                        {iconFor(notification.type)}
                                    </span>
                                    <span className="flex-1 min-w-0">
                                        <span className="flex items-center gap-2">
                                            <span
                                                className={`text-sm font-bold leading-tight ${
                                                    !notification.read_at ? 'text-neutral-900' : 'text-neutral-600'
                                                }`}
                                            >
                                                {notification.title}
                                            </span>
                                            {!notification.read_at && (
                                                <span className="w-2 h-2 bg-[#FF2D20] rounded-full shrink-0" />
                                            )}
                                        </span>
                                        <span className="block text-xs text-neutral-500 mt-0.5 line-clamp-2">
                                            {notification.body}
                                        </span>
                                        <span className="block text-[10px] text-neutral-500 font-semibold mt-1">
                                            {timeAgo(notification.created_at)}
                                        </span>
                                    </span>
                                </button>
                            ))
                        )}
                    </div>

                    {push.supported && (
                        <div className="px-5 py-3 border-t border-neutral-100 flex items-center justify-between gap-3">
                            <div className="min-w-0">
                                <p className="text-xs font-bold text-neutral-900">Push notifications</p>
                                {push.error ? (
                                    <p className="text-[11px] text-red-500 mt-0.5">{push.error}</p>
                                ) : (
                                    <p className="text-[11px] text-neutral-500 mt-0.5">
                                        {push.enabled ? 'Active on this device' : 'Delivered even when the tab is closed'}
                                    </p>
                                )}
                                <button
                                    type="button"
                                    onClick={() => setShowPreferences((value) => !value)}
                                    className="mt-1 text-[10px] font-black uppercase tracking-widest text-neutral-500 hover:text-neutral-700 transition-colors"
                                >
                                    {showPreferences ? 'Close settings' : 'Choose notification types'}
                                </button>
                            </div>
                            <button
                                type="button"
                                onClick={push.enabled ? push.disable : push.enable}
                                disabled={push.busy}
                                className={`shrink-0 px-3 py-1.5 rounded-lg text-[11px] font-black transition-colors disabled:opacity-50 ${
                                    push.enabled
                                        ? 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'
                                        : 'bg-[#FF2D20] text-white hover:bg-red-600'
                                }`}
                            >
                                {push.busy ? '…' : push.enabled ? 'Disable' : 'Enable'}
                            </button>
                        </div>
                    )}

                    {showPreferences && (
                        <div className="px-5 py-3 border-t border-neutral-100 max-h-[220px] overflow-y-auto space-y-1">
                            <p className="text-[10px] font-black uppercase tracking-widest text-neutral-500 mb-2">
                                Send push for
                            </p>

                            {MUTEABLE_TYPES.map(({ type, label }) => {
                                const key = type ?? '*';
                                const rule = preferences[key]?.webpush;
                                const enabled = rule ? rule.enabled !== false : true;

                                return (
                                    <label key={key} className="flex items-center justify-between gap-3 py-1 cursor-pointer">
                                        <span className="text-[11px] text-neutral-700 font-medium">{label}</span>
                                        <input
                                            type="checkbox"
                                            checked={enabled}
                                            onChange={(event) => void togglePreference(type, event.target.checked)}
                                            className="w-4 h-4 accent-[#FF2D20] cursor-pointer"
                                        />
                                    </label>
                                );
                            })}

                            <p className="text-[10px] text-neutral-500 leading-relaxed pt-2 border-t border-neutral-100 mt-2">
                                Payment, dispute and contract notifications cannot be muted, so you always know
                                when money is held or frozen.
                            </p>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
