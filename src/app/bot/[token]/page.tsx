import type { Metadata } from 'next';
import BotWebchatPublic from '@/app/components/Bot/BotWebchatPublic';

export const metadata: Metadata = {
	title: 'Asistente de turnos — iMedic',
	robots: 'noindex',
};

export default function BotPublicPage({ params }: { params: { token: string } }) {
	return <BotWebchatPublic token={params.token} />;
}
