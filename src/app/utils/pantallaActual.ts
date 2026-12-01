/** Ruta de la pantalla abierta, con los números como :id (no viaja un DNI ni una visita). */
export function pantallaActual(): string {
	if (typeof window === 'undefined') return '';
	return window.location.pathname.replace(/\/\d+(?=\/|$)/g, '/:id').slice(0, 160);
}
