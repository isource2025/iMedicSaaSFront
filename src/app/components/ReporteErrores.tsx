'use client';

import { useEffect } from 'react';
import { escucharErroresGlobales } from '@/app/utils/reporteErrores';
import { iniciarRastro } from '@/app/utils/rastroCliente';

/** Monta los escuchas globales del detector de bugs y el rastro de acciones. No renderiza nada. */
export default function ReporteErrores() {
	useEffect(() => {
		const dejarRastro = iniciarRastro();
		const dejarErrores = escucharErroresGlobales();
		return () => {
			dejarErrores();
			dejarRastro();
		};
	}, []);
	return null;
}
