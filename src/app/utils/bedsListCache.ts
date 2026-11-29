import type { Bed } from '../types/beds';
import { getIdEmpresaFromToken } from './jwtSession';

type BedsListCache = {
	ts: number;
	idEmpresa: string | null;
	/** Sector pedido al backend ('all' = todos); solo sirve para sectores que cubre. */
	sector?: string;
	beds: Bed[];
	states?: { id: string; valor: string; descripcion: string }[];
	sectores?: { id: string; valor: string; descripcion: string }[];
};

let cache: BedsListCache | null = null;

/** Visitas marcadas como vistas al cerrar el detalle: el GET /beds no debe reponer el badge. */
const VISTO_ENFERMERIA_TTL_MS = 90_000;
const vistasEnfermeriaRecientes = new Map<number, number>();

/** TTL corto: sirve para no re-pedir al abrir modales desde la lista. */
const DEFAULT_TTL_MS = 45_000;

function resolveEmpresaId(explicit?: string | number | null): string | null {
	if (explicit != null && String(explicit).trim() !== '') {
		return String(explicit).trim();
	}
	try {
		const fromToken = getIdEmpresaFromToken();
		if (fromToken != null && String(fromToken).trim() !== '') {
			return String(fromToken).trim();
		}
	} catch {
		/* ignore */
	}
	try {
		const raw =
			typeof localStorage !== 'undefined'
				? localStorage.getItem('empresaSeleccionada') || localStorage.getItem('empresaInfo')
				: null;
		if (!raw) return null;
		const parsed = JSON.parse(raw) as { idEmpresa?: string | number; id?: string | number };
		const id = parsed.idEmpresa ?? parsed.id;
		return id != null && String(id).trim() !== '' ? String(id).trim() : null;
	} catch {
		return null;
	}
}

function isSameEmpresa(cachedId: string | null, currentId: string | null): boolean {
	if (!cachedId || !currentId) return !cachedId && !currentId;
	return String(cachedId) === String(currentId);
}

export function clearCachedBedsList(): void {
	cache = null;
}

export function normalizarSectorCamas(sector?: string | null): string {
	const s = String(sector || '').trim();
	return !s || s.toLowerCase() === 'all' ? 'all' : s.toUpperCase();
}

/** ¿Las camas pedidas para `cargado` sirven para mostrar `pedido`? */
export function sectorCamasCubre(cargado: string | null | undefined, pedido: string | null | undefined): boolean {
	if (cargado == null) return false;
	const c = normalizarSectorCamas(cargado);
	return c === 'all' || c === normalizarSectorCamas(pedido);
}

export function getCachedBedsList(
	maxAgeMs = DEFAULT_TTL_MS,
	idEmpresa?: string | number | null,
	sector?: string | null,
): Bed[] | null {
	if (!cache?.beds?.length) return null;
	const current = resolveEmpresaId(idEmpresa);
	if (!isSameEmpresa(cache.idEmpresa, current)) return null;
	if (Date.now() - cache.ts > maxAgeMs) return null;
	if (sector !== undefined && !sectorCamasCubre(cache.sector, sector)) return null;
	return applyIndicacionesNuevasVistoLocal(cache.beds);
}

export function getCachedBedsSector(): string | null {
	return cache?.sector ?? null;
}

export function getCachedBedMeta(
	maxAgeMs = 5 * 60_000,
	idEmpresa?: string | number | null,
): {
	states?: BedsListCache['states'];
	sectores?: BedsListCache['sectores'];
} | null {
	if (!cache) return null;
	const current = resolveEmpresaId(idEmpresa);
	if (!isSameEmpresa(cache.idEmpresa, current)) return null;
	if (Date.now() - cache.ts > maxAgeMs) return null;
	return { states: cache.states, sectores: cache.sectores };
}

export function applyIndicacionesNuevasVistoLocal(beds: Bed[]): Bed[] {
	if (!beds?.length || !vistasEnfermeriaRecientes.size) return beds;
	const now = Date.now();
	return beds.map((b) => {
		const nro = Number(b.numeroVisita || b.NumeroVisita || 0);
		if (!nro) return b;
		const ts = vistasEnfermeriaRecientes.get(nro);
		if (!ts) return b;
		if (now - ts > VISTO_ENFERMERIA_TTL_MS) {
			vistasEnfermeriaRecientes.delete(nro);
			return b;
		}
		if (!b.indicacionesNuevasEnfermeria) return b;
		return { ...b, indicacionesNuevasEnfermeria: 0 };
	});
}

export function setCachedBedsList(
	beds: Bed[],
	extra?: { states?: BedsListCache['states']; sectores?: BedsListCache['sectores'] },
	idEmpresa?: string | number | null,
	sector?: string | null,
): void {
	const current = resolveEmpresaId(idEmpresa);
	const sameTenant = cache && isSameEmpresa(cache.idEmpresa, current);
	cache = {
		ts: Date.now(),
		idEmpresa: current,
		sector: normalizarSectorCamas(sector),
		beds: applyIndicacionesNuevasVistoLocal(beds),
		states: extra?.states ?? (sameTenant ? cache?.states : undefined),
		sectores: extra?.sectores ?? (sameTenant ? cache?.sectores : undefined),
	};
}

export function setCachedBedMeta(
	extra: {
		states?: BedsListCache['states'];
		sectores?: BedsListCache['sectores'];
	},
	idEmpresa?: string | number | null,
): void {
	const current = resolveEmpresaId(idEmpresa);
	if (!cache || !isSameEmpresa(cache.idEmpresa, current)) {
		cache = { ts: Date.now(), idEmpresa: current, beds: [], ...extra };
		return;
	}
	cache = {
		...cache,
		idEmpresa: current,
		states: extra.states ?? cache.states,
		sectores: extra.sectores ?? cache.sectores,
	};
}

/** Firma de una sola cama (para merge silencioso sin re-pintar el resto). */
export function bedItemSignature(b: Bed): string {
	return `${b.id}|${b.estado}|${b.valorEstadoOriginal ?? ''}|${b.numeroVisita}|${b.NombrePaciente}|${b.documentoPaciente}|${b.tipoRecurso}|${b.servicioMedicoDescripcion ?? ''}|${b.fechaIngresoSQL ?? b.fechaIngreso ?? ''}|${b.indicacionesNuevasEnfermeria ?? 0}|${b.estudiosRespondidos ?? 0}`;
}

export function bedsListSignature(beds: Bed[]): string {
	return beds.map(bedItemSignature).join(';');
}

/**
 * Une la lista nueva con la anterior reutilizando la misma referencia de objeto
 * en las camas sin cambios. Si nada cambió, devuelve `prev` (React no re-renderiza).
 */
export function mergeBedsPreservingRefs(prev: Bed[], next: Bed[]): Bed[] {
	if (!prev.length) return next;
	if (!next.length) return next;
	const prevById = new Map(prev.map((b) => [b.id, b]));
	let changed = prev.length !== next.length;
	const merged = next.map((n, i) => {
		const p = prevById.get(n.id);
		if (p && bedItemSignature(p) === bedItemSignature(n)) {
			if (prev[i] !== p) changed = true;
			return p;
		}
		changed = true;
		return n;
	});
	if (!changed) {
		for (let i = 0; i < prev.length; i++) {
			if (prev[i] !== merged[i]) {
				changed = true;
				break;
			}
		}
	}
	return changed ? merged : prev;
}

/** Tras entrar al detalle (enfermería), el badge debe desaparecer en la lista cacheada. */
export function clearIndicacionesNuevasEnfermeria(numeroVisita: number): void {
	const nro = Number(numeroVisita || 0);
	if (!nro) return;
	vistasEnfermeriaRecientes.set(nro, Date.now());
	if (!cache?.beds?.length) return;
	cache = {
		...cache,
		beds: applyIndicacionesNuevasVistoLocal(cache.beds),
	};
}
