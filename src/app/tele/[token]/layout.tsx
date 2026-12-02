import type { Metadata } from 'next';

export const metadata: Metadata = {
	title: 'Teleconsulta — iMedic',
	robots: 'noindex, nofollow',
	referrer: 'no-referrer',
};

export default function TeleLayout({ children }: { children: React.ReactNode }) {
	return <div style={{ minHeight: '100vh', margin: 0 }}>{children}</div>;
}
