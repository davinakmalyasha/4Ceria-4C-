'use client';

import dynamic from 'next/dynamic';

const BiddingWidget = dynamic(() => import('./widgets/BiddingWidget'), { ssr: false });
const MilestoneWidget = dynamic(() => import('./widgets/MilestoneWidget'), { ssr: false });
const RadarWidget = dynamic(() => import('./widgets/RadarWidget'), { ssr: false });
const PostProjectWidget = dynamic(() => import('./widgets/PostProjectWidget'), { ssr: false });
const HireProWidget = dynamic(() => import('./widgets/HireProWidget'), { ssr: false });
const BuyMaterialWidget = dynamic(() => import('./widgets/BuyMaterialWidget'), { ssr: false });
const VerificationWidget = dynamic(() => import('./widgets/VerificationWidget'), { ssr: false });
const ShortlistInterviewWidget = dynamic(() => import('./widgets/ShortlistInterviewWidget'), { ssr: false });
// Every widget is lazy: an article renders exactly one of them, so shipping
// all seventeen in the help route's first chunk was pure waste.
const SellHouseWidget = dynamic(() => import('./widgets/SellHouseWidget'), { ssr: false });
const ChatWidget = dynamic(() => import('./widgets/ChatWidget'), { ssr: false });
const ContractWidget = dynamic(() => import('./widgets/ContractWidget'), { ssr: false });
const PhaseTimelineWidget = dynamic(() => import('./widgets/PhaseTimelineWidget'), { ssr: false });
const ProjectBoardWidget = dynamic(() => import('./widgets/ProjectBoardWidget'), { ssr: false });
const FirmSquadWidget = dynamic(() => import('./widgets/FirmSquadWidget'), { ssr: false });
const CheckoutWidget = dynamic(() => import('./widgets/CheckoutWidget'), { ssr: false });
const PMScheduleWidget = dynamic(() => import('./widgets/PMScheduleWidget'), { ssr: false });
const NotificationWidget = dynamic(() => import('./widgets/NotificationWidget'), { ssr: false });

/**
 * The widget switch.
 *
 * The seventeen widgets are native copies of the previous simulations (same
 * markup, same classes, same state machines). This switch names them.
 */
export function InteractiveWidgets({ name }: { name: string }) {
    switch (name) {
        case 'bidding': return <BiddingWidget />;
        case 'milestone': return <MilestoneWidget />;
        case 'radar': return <RadarWidget />;
        case 'postproject': return <PostProjectWidget />;
        case 'sellhouse': return <SellHouseWidget />;
        case 'hirepro': return <HireProWidget />;
        case 'buymaterial': return <BuyMaterialWidget />;
        case 'verification': return <VerificationWidget />;
        case 'shortlistinterview': return <ShortlistInterviewWidget />;
        case 'chat': return <ChatWidget />;
        case 'contract': return <ContractWidget />;
        case 'phasetimeline': return <PhaseTimelineWidget />;
        case 'projectboard': return <ProjectBoardWidget />;
        case 'firmsquad': return <FirmSquadWidget />;
        case 'checkout': return <CheckoutWidget />;
        case 'pmschedule': return <PMScheduleWidget />;
        case 'notification': return <NotificationWidget />;
        default: return null;
    }
}
