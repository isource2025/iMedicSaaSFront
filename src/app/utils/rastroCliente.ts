/**
 * Últimas acciones del usuario (pantallas, clics, pedidos a la API) para que
 * el detector de bugs sepa qué pasó antes de un error. Solo en memoria.
 *
 * Sin datos de pacientes: los números van como :id o se tapan, de un link se
 * guarda adónde lleva (no su texto) y de un botón su etiqueta acortada.
 */
import { pantallaActual } from '@/app/utils/pantallaActual';

const MAX = 25;
const rastro: string[] = [];
let inicio = 0;

function hora() {
	if (!inicio) inicio = Date.now();
	return `+${Math.round((Date.now() - inicio) / 1000)}s`;
}

function sinNumeros(s: string) {
	return s.replace(/\d{4,}/g, '#');
}

export function anotarRastro(texto: string) {
	rastro.push(`${hora()} ${sinNumeros(texto).slice(0, 160)}`);
	if (rastro.length > MAX) rastro.shift();
}

export function rastroActual(): string[] {
	return rastro.slice();
}

/** Id corto por pedido; el backend lo usa como X-Request-Id y lo repite en su reporte. */
export function nuevoRequestId(): string {
	const c = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Math.random().toString(16).slice(2);
	return `f-${c.replace(/-/g, '').slice(0, 10)}`;
}

function rutaApi(url: string): string {
	let p = String(url || '');
	try {
		p = new URL(p, 'http://x').pathname;
	} catch {
		p = p.split('?')[0];
	}
	return p.replace(/\/\d+(?=\/|$)/g, '/:id').slice(0, 100);
}

export function anotarPedido(metodo: string | undefined, url: string | undefined, status: number | undefined, requestId?: string) {
	const m = String(metodo || 'GET').toUpperCase();
	anotarRastro(`api ${m} ${rutaApi(url || '')} → ${status || 'sin respuesta'}${requestId ? ` #${requestId}` : ''}`);
}

function etiquetaDe(el: Element): string {
	const aria = el.getAttribute('aria-label') || el.getAttribute('title');
	if (aria) return aria.trim();
	if (el.tagName === 'A') {
		const href = (el as HTMLAnchorElement).getAttribute('href') || '';
		return `link ${rutaApi(href)}`;
	}
	return ((el as HTMLElement).innerText || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40);
}

let instalado = false;

/** Escucha clics y cambios de pantalla. Devuelve la función para dejar de escuchar. */
export function iniciarRastro(): () => void {
	if (typeof window === 'undefined' || instalado) return () => {};
	instalado = true;
	let ultimaPantalla = '';
	const pantalla = () => {
		const p = pantallaActual();
		if (p && p !== ultimaPantalla) {
			ultimaPantalla = p;
			anotarRastro(`pantalla ${p}`);
		}
	};
	const alClic = (ev: MouseEvent) => {
		const el = (ev.target as Element | null)?.closest?.('button, a, [role="button"], [role="tab"], [role="menuitem"]');
		if (!el) return;
		const etiqueta = etiquetaDe(el);
		if (etiqueta) anotarRastro(`clic «${etiqueta}»`);
	};
	const push = history.pushState;
	const replace = history.replaceState;
	history.pushState = function (...args) {
		const r = push.apply(this, args as Parameters<History['pushState']>);
		pantalla();
		return r;
	};
	history.replaceState = function (...args) {
		const r = replace.apply(this, args as Parameters<History['replaceState']>);
		pantalla();
		return r;
	};
	window.addEventListener('popstate', pantalla);
	document.addEventListener('click', alClic, true);
	pantalla();
	return () => {
		history.pushState = push;
		history.replaceState = replace;
		window.removeEventListener('popstate', pantalla);
		document.removeEventListener('click', alClic, true);
		instalado = false;
	};
}
