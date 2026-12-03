'use client';

import { useEffect } from 'react';
import { reportarErrorCliente } from '@/app/utils/reporteErrores';

/**
 * Error del root layout: `error.tsx` no lo atrapa. Reporta al detector y
 * ofrece reintentar con su propio html/body (requisito de Next.js).
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
	useEffect(() => {
		reportarErrorCliente({
			tipo: 'pantalla',
			mensaje: error.message || 'Error al mostrar la aplicación',
			stack: error.stack,
		});
	}, [error]);

	return (
		<html lang="es-AR">
			<body style={{ margin: 0, fontFamily: 'system-ui, sans-serif' }}>
				<div style={{ display: 'flex', minHeight: '100vh', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16, padding: 32, textAlign: 'center' }}>
					<h2 style={{ margin: 0, fontSize: 18, color: '#1f2937' }}>La aplicación tuvo un error</h2>
					<p style={{ margin: 0, maxWidth: 420, fontSize: 14, color: '#4b5563' }}>
						Ya quedó reportado al equipo de iMedic. Podés reintentar o volver al inicio.
					</p>
					<div style={{ display: 'flex', gap: 12 }}>
						<button
							type="button"
							onClick={reset}
							style={{ border: 0, borderRadius: 6, background: '#2563eb', color: '#fff', padding: '8px 16px', fontSize: 14, cursor: 'pointer' }}
						>
							Reintentar
						</button>
						<a
							href="/dashboard"
							style={{ border: '1px solid #d1d5db', borderRadius: 6, padding: '8px 16px', fontSize: 14, color: '#374151', textDecoration: 'none' }}
						>
							Ir al inicio
						</a>
					</div>
				</div>
			</body>
		</html>
	);
}
