'use client';

import { useEffect } from 'react';
import { escucharErroresGlobales } from '@/app/utils/reporteErrores';

/** Monta los escuchas globales del detector de bugs. No renderiza nada. */
export default function ReporteErrores() {
	useEffect(() => escucharErroresGlobales(), []);
	return null;
}
