'use client';

import { useEffect } from 'react';
import { reportarErrorCliente } from '@/app/utils/reporteErrores';

/** Pantalla que se rompe al renderizar: se reporta y se ofrece reintentar. */
export default function ErrorDePantalla({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
	useEffect(() => {
		reportarErrorCliente({ tipo: 'pantalla', mensaje: error.message || 'Error al mostrar la pantalla', stack: error.stack });
	}, [error]);

	return (
		<div className="flex min-h-[50vh] flex-col items-center justify-center gap-4 p-8 text-center">
			<h2 className="text-lg font-semibold text-gray-800">Esta pantalla tuvo un error</h2>
			<p className="max-w-md text-sm text-gray-600">Ya quedó reportado al equipo de iMedic. Podés reintentar o volver al inicio.</p>
			<div className="flex gap-3">
				<button type="button" onClick={reset} className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700">
					Reintentar
				</button>
				<a href="/dashboard" className="rounded-md border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
					Ir al inicio
				</a>
			</div>
		</div>
	);
}
