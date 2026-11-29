'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { epicrisisService } from '@/app/services/epicrisisService';
import type { EpicrisisIaDraft, EpicrisisIaTrabajo } from '@/app/types/epicrisis';

/**
 * Generaciones de epicrisis IA en segundo plano (una por visita).
 *
 * Vive fuera de React para que la generación siga aunque se cierre el modal o se cambie de
 * pantalla. Se guarda en sessionStorage para retomar el seguimiento si se recarga la pestaña.
 */

export type TrabajoEpicrisisIa = {
	idTrabajo: string;
	idVisita: number;
	paciente?: string;
	/** Pantalla desde la que se pidió (para volver a ella al abrir el resultado). */
	ruta: string;
	estado: EpicrisisIaTrabajo['estado'];
	progreso: number;
	etapa: string;
	detalle?: string | null;
	inicio: number;
	resultado?: EpicrisisIaDraft | null;
	error?: string | null;
	/** Reinicios automáticos tras perder el trabajo en el servidor (redeploy/reinicio). */
	reinicios: number;
	fallosRed: number;
};

const CLAVE_STORAGE = 'imedic.epicrisisIa.v1';
const INTERVALO_MS = 2000;
const MAX_REINICIOS = 1;
/** Fallos de red seguidos tolerados (~2 min) antes de darlo por perdido. */
const MAX_FALLOS_RED = 60;

let trabajos: TrabajoEpicrisisIa[] = [];
let solicitudAbrir: number | null = null;
const modalesAbiertos = new Map<number, number>();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;
let hidratado = false;

function emitir() {
	listeners.forEach((l) => l());
}

function suscribir(l: () => void) {
	listeners.add(l);
	return () => {
		listeners.delete(l);
	};
}

function guardar() {
	if (typeof window === 'undefined') return;
	try {
		window.sessionStorage.setItem(CLAVE_STORAGE, JSON.stringify(trabajos));
	} catch {
		/* storage lleno o bloqueado: el seguimiento sigue en memoria */
	}
}

function hidratar() {
	if (hidratado || typeof window === 'undefined') return;
	hidratado = true;
	try {
		const raw = window.sessionStorage.getItem(CLAVE_STORAGE);
		const lista = raw ? (JSON.parse(raw) as TrabajoEpicrisisIa[]) : [];
		if (Array.isArray(lista)) trabajos = lista.filter((t) => t && t.idTrabajo && t.idVisita);
	} catch {
		trabajos = [];
	}
	if (trabajos.length) emitir();
	if (trabajos.some((t) => t.estado === 'procesando')) programar(0);
}

function actualizar(idVisita: number, cambios: Partial<TrabajoEpicrisisIa>) {
	trabajos = trabajos.map((t) => (t.idVisita === idVisita ? { ...t, ...cambios } : t));
	guardar();
	emitir();
}

function programar(ms = INTERVALO_MS) {
	if (timer || typeof window === 'undefined') return;
	timer = setTimeout(() => {
		timer = null;
		void consultar();
	}, ms);
}

async function consultar() {
	const activos = trabajos.filter((t) => t.estado === 'procesando');
	await Promise.all(activos.map(consultarUno));
	if (trabajos.some((t) => t.estado === 'procesando')) programar();
}

async function consultarUno(t: TrabajoEpicrisisIa) {
	try {
		const remoto = await epicrisisService.estadoGeneracionIA(t.idTrabajo);
		if (!remoto) {
			// El servidor ya no lo tiene (se reinició): se vuelve a pedir una vez.
			if (t.reinicios < MAX_REINICIOS) {
				const nuevo = await epicrisisService.iniciarGeneracionIA(t.idVisita);
				actualizar(t.idVisita, {
					idTrabajo: nuevo.id,
					progreso: nuevo.progreso,
					etapa: 'Reintentando (el servidor se reinició)',
					detalle: null,
					reinicios: t.reinicios + 1,
					fallosRed: 0,
				});
				return;
			}
			actualizar(t.idVisita, {
				estado: 'error',
				error: 'La generación se interrumpió en el servidor. Volvé a intentarlo.',
			});
			return;
		}
		actualizar(t.idVisita, {
			estado: remoto.estado,
			progreso: Math.max(t.progreso, remoto.progreso),
			etapa: remoto.etapa,
			detalle: remoto.detalle ?? null,
			resultado: remoto.resultado ?? null,
			error: remoto.error ?? null,
			fallosRed: 0,
		});
	} catch (err) {
		const fallos = t.fallosRed + 1;
		actualizar(
			t.idVisita,
			fallos >= MAX_FALLOS_RED
				? {
						estado: 'error',
						error: err instanceof Error ? err.message : 'Sin conexión con el servidor',
						fallosRed: fallos,
					}
				: { fallosRed: fallos },
		);
	}
}

/** Inicia la generación para la visita (si ya hay una en curso, la reutiliza). */
export async function iniciarEpicrisisIa(opts: {
	idVisita: number;
	paciente?: string;
	ruta?: string;
}): Promise<TrabajoEpicrisisIa> {
	hidratar();
	const existente = trabajos.find((t) => t.idVisita === opts.idVisita && t.estado === 'procesando');
	if (existente) return existente;

	const remoto = await epicrisisService.iniciarGeneracionIA(opts.idVisita);
	const ruta =
		opts.ruta ?? (typeof window !== 'undefined' ? window.location.pathname : `/dashboard/visita/${opts.idVisita}`);
	const nuevo: TrabajoEpicrisisIa = {
		idTrabajo: remoto.id,
		idVisita: opts.idVisita,
		paciente: opts.paciente,
		ruta,
		estado: remoto.estado,
		progreso: remoto.progreso,
		etapa: remoto.etapa,
		detalle: remoto.detalle ?? null,
		inicio: Date.now(),
		resultado: remoto.resultado ?? null,
		error: remoto.error ?? null,
		reinicios: 0,
		fallosRed: 0,
	};
	trabajos = [...trabajos.filter((t) => t.idVisita !== opts.idVisita), nuevo];
	guardar();
	emitir();
	programar();
	return nuevo;
}

export function descartarEpicrisisIa(idVisita: number) {
	trabajos = trabajos.filter((t) => t.idVisita !== idVisita);
	guardar();
	emitir();
}

/** Toma el borrador terminado de la visita y lo saca de la lista. */
export function consumirEpicrisisIa(idVisita: number): EpicrisisIaDraft | null {
	const t = trabajos.find((x) => x.idVisita === idVisita && x.estado === 'listo');
	if (!t) return null;
	descartarEpicrisisIa(idVisita);
	return t.resultado ?? null;
}

/** Pide abrir el modal de epicrisis de la visita con el borrador cargado. */
export function solicitarAbrirEpicrisisIa(idVisita: number) {
	solicitudAbrir = idVisita;
	emitir();
}

export function limpiarSolicitudEpicrisisIa() {
	if (solicitudAbrir == null) return;
	solicitudAbrir = null;
	emitir();
}

const getTrabajos = () => trabajos;
/** Referencia estable: getServerSnapshot no puede devolver un array nuevo en cada llamada. */
const TRABAJOS_SERVIDOR: TrabajoEpicrisisIa[] = [];
const getTrabajosServidor = () => TRABAJOS_SERVIDOR;

export function useTrabajosEpicrisisIa(): TrabajoEpicrisisIa[] {
	useEffect(hidratar, []);
	return useSyncExternalStore(suscribir, getTrabajos, getTrabajosServidor);
}

export function useTrabajoEpicrisisIa(idVisita: number | null | undefined): TrabajoEpicrisisIa | null {
	const lista = useTrabajosEpicrisisIa();
	return idVisita ? lista.find((t) => t.idVisita === idVisita) ?? null : null;
}

export function useSolicitudAbrirEpicrisisIa(): number | null {
	return useSyncExternalStore(
		suscribir,
		() => solicitudAbrir,
		() => null,
	);
}

/** El modal de nueva epicrisis de la visita está abierto: aplica el resultado él mismo. */
export function useRegistrarModalEpicrisisIa(idVisita: number | null | undefined) {
	useEffect(() => {
		if (!idVisita) return;
		modalesAbiertos.set(idVisita, (modalesAbiertos.get(idVisita) || 0) + 1);
		emitir();
		return () => {
			const n = (modalesAbiertos.get(idVisita) || 1) - 1;
			if (n <= 0) modalesAbiertos.delete(idVisita);
			else modalesAbiertos.set(idVisita, n);
			emitir();
		};
	}, [idVisita]);
}

let snapshotModales: number[] = [];
function getModales() {
	const actual = Array.from(modalesAbiertos.keys()).sort((a, b) => a - b);
	if (actual.length !== snapshotModales.length || actual.some((v, i) => v !== snapshotModales[i])) {
		snapshotModales = actual;
	}
	return snapshotModales;
}
const MODALES_SERVIDOR: number[] = [];
const getModalesServidor = () => MODALES_SERVIDOR;

export function useModalesEpicrisisIaAbiertos(): number[] {
	return useSyncExternalStore(suscribir, getModales, getModalesServidor);
}
