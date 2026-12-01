/**
 * Errores que solo ve el navegador (JavaScript, pantalla rota, sin respuesta
 * del servidor) → `POST /errores-cliente` → detector de bugs.
 * Los 5xx/400/422 de la API los reporta el backend; acá no se repiten.
 */
import { apiPath, withAuthHeaders } from '@/app/utils/authFetch';
import { pantallaActual } from '@/app/utils/pantallaActual';
import { EVENTO_ERROR_RED } from '@/app/components/Asistente/erroresRecientes';
import { rastroActual } from '@/app/utils/rastroCliente';

const STREAMS = /\/notificaciones\/stream|\/events(\/|$)/;

export type ErrorCliente = {
	tipo: 'js' | 'pantalla' | 'red';
	mensaje: string;
	stack?: string;
	metodo?: string;
	ruta?: string;
	status?: number;
};

const MAX_LOTE = 20;
const ESPERA_MS = 2000;
const REPETIDO_MS = 60 * 1000;
const SHA = process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA || '';
const VERSION = SHA ? `front ${SHA.slice(0, 7)}` : undefined;

const cola: Array<ErrorCliente & { pantalla: string; version?: string; rastro: string[] }> = [];
const vistos = new Map<string, number>();
let timer: ReturnType<typeof setTimeout> | undefined;

function enviar() {
	timer = undefined;
	const eventos = cola.splice(0, MAX_LOTE);
	if (!eventos.length) return;
	const init = withAuthHeaders({ method: 'POST', body: JSON.stringify({ eventos }) });
	fetch(apiPath('/errores-cliente'), { ...init, credentials: 'include', keepalive: true }).catch(() => {});
	if (cola.length) timer = setTimeout(enviar, ESPERA_MS);
}

export function reportarErrorCliente(e: ErrorCliente) {
	if (typeof window === 'undefined' || !localStorage.getItem('token')) return;
	const mensaje = String(e.mensaje || '').replace(/\s+/g, ' ').trim().slice(0, 500);
	if (!mensaje) return;
	const clave = `${e.tipo}|${e.ruta || ''}|${mensaje}`;
	const ahora = Date.now();
	if (ahora - (vistos.get(clave) || 0) < REPETIDO_MS) return;
	if (vistos.size > 200) vistos.clear();
	vistos.set(clave, ahora);
	cola.push({ ...e, mensaje, stack: e.stack?.slice(0, 3000), pantalla: pantallaActual(), version: VERSION, rastro: rastroActual() });
	if (cola.length >= MAX_LOTE) enviar();
	else if (!timer) timer = setTimeout(enviar, ESPERA_MS);
}

/** Escucha errores globales del navegador. Devuelve la función para dejar de escuchar. */
export function escucharErroresGlobales(): () => void {
	const alError = (ev: ErrorEvent) => {
		if (!ev.message || ev.message === 'Script error.') return;
		reportarErrorCliente({ tipo: 'js', mensaje: ev.message, stack: ev.error?.stack });
	};
	const alRechazo = (ev: PromiseRejectionEvent) => {
		const r = ev.reason;
		const nombre = r?.name || '';
		// Las rechazadas por axios/fetch ya se cuentan como error de API o de red.
		if (r?.isAxiosError || nombre === 'AbortError' || nombre === 'CanceledError') return;
		reportarErrorCliente({ tipo: 'js', mensaje: r?.message || String(r), stack: r?.stack });
	};
	const alRed = (ev: Event) => {
		const d = (ev as CustomEvent).detail || {};
		// Los streams (SSE) se cortan y reconectan solos; sin red en la PC no hay nada que arreglar en iMedic.
		if (STREAMS.test(String(d.path || '')) || navigator.onLine === false) return;
		reportarErrorCliente({ tipo: 'red', metodo: d.metodo, ruta: d.path, status: 0, mensaje: d.mensaje || 'Sin respuesta del servidor' });
	};
	window.addEventListener('error', alError);
	window.addEventListener('unhandledrejection', alRechazo);
	window.addEventListener(EVENTO_ERROR_RED, alRed);
	return () => {
		window.removeEventListener('error', alError);
		window.removeEventListener('unhandledrejection', alRechazo);
		window.removeEventListener(EVENTO_ERROR_RED, alRed);
	};
}
