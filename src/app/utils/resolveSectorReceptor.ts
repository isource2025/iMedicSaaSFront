/**
 * Destino de pedidos = código de SERVICIO (imServicios.Valor) en IdSectorReceptor.
 * PrefijosPractica del servicio permiten auto-sugerir destino por práctica.
 */
export type SectorLoginLike = {
	idSector?: string | null;
	descripcion?: string | null;
	descripcionSector?: string | null;
} | null;

export type ReceptorLike = {
	valor: string;
	descripcion?: string;
	valorServicio?: string;
	descripcionServicio?: string;
	prefijos?: string[];
};

function fold(v: unknown): string {
	return String(v || '')
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^A-Z0-9]+/gi, ' ')
		.trim()
		.toUpperCase()
		.replace(/\s+/g, ' ');
}

function compact(v: unknown): string {
	return fold(v).replace(/\s+/g, '');
}

function matchEnLista(code: string, list: ReceptorLike[]): ReceptorLike | undefined {
	const id = compact(code);
	if (!id || !list?.length) return undefined;
	return list.find(
		(s) => compact(s.valor) === id || compact(s.valorServicio) === id,
	);
}

/** Coincide código de servicio del catálogo con un valor de sesión/login (legado). */
export function resolveSectorReceptor(
	sectorLogin: SectorLoginLike,
	list: ReceptorLike[],
): string {
	if (!list?.length) return '';
	const id = String(sectorLogin?.idSector || '').trim();
	if (!id) return '';
	const hit = matchEnLista(id, list);
	return hit ? String(hit.valor || '').trim() : '';
}

/**
 * Resuelve el valor a seleccionar en el combo de servicio destino.
 * Prioriza ServicioCodigo; si el pedido tiene un código legado de sector, lo mapea al servicio de la lista.
 */
export function resolveServicioDestinoEnLista(
	stored: string | null | undefined,
	list: ReceptorLike[],
	servicioCodigo?: string | null,
): string {
	const candidates = [servicioCodigo, stored]
		.map((c) => String(c || '').trim())
		.filter(Boolean);
	for (const c of candidates) {
		const hit = matchEnLista(c, list);
		if (hit) return String(hit.valor || '').trim();
	}
	return String(servicioCodigo || stored || '').trim();
}

/**
 * ¿El destino del catálogo coincide con el código o el texto de catálogo?
 * Sin stems inventados (CIRUGIA ≠ CIR).
 */
export function sectorCoincideServicio(
	sectorLogin: SectorLoginLike,
	srv: ReceptorLike,
): boolean {
	const id = compact(sectorLogin?.idSector);
	const codeVal = compact(srv?.valor);
	const codeSvc = compact(srv?.valorServicio);
	if (id && (id === codeVal || id === codeSvc)) return true;

	const needle = fold(
		sectorLogin?.descripcion || sectorLogin?.descripcionSector || '',
	);
	if (!needle) return false;
	const blob = `${fold(srv?.valor)} ${fold(srv?.valorServicio)} ${fold(srv?.descripcion)} ${fold(srv?.descripcionServicio)}`;
	if (compact(needle) && (compact(needle) === codeVal || compact(needle) === codeSvc)) {
		return true;
	}
	return needle.length >= 4 && blob.includes(needle);
}

/** Capítulo del nomenclador (misma regla que el backend: IdPractica / 10000). */
export function capituloDe(codPractica: number | string | null | undefined): number {
	const n = Math.trunc(Number(codPractica));
	if (!Number.isFinite(n) || n < 10000) return 0;
	return Math.floor(n / 10000);
}

/** Misma validación que POST /api/solicitudes-estudios (solo prefijos configurados en el catálogo). */
export function mensajePracticasFueraDelServicio(
	servicioDestino: string,
	servicios: ReceptorLike[],
	practicas: { idPractica?: number; descripcion?: string | null }[],
): string | null {
	const code = String(servicioDestino || '').trim();
	if (!code || !practicas.length) return null;
	const srv = servicios.find(
		(s) => compact(s.valor) === compact(code) || compact(s.valorServicio) === compact(code),
	);
	const prefijos = (srv?.prefijos || []).map((p) => Number(p)).filter((p) => Number.isFinite(p) && p > 0);
	if (!prefijos.length) return null;
	const fuera = practicas.filter((p) => !prefijos.includes(capituloDe(p.idPractica)));
	if (!fuera.length) return null;
	const nombres = fuera
		.slice(0, 3)
		.map((p) => String(p.descripcion || '').trim() || p.idPractica)
		.join(', ');
	return `Los estudios deben corresponder al servicio destino (${code}). No corresponden: ${nombres}${fuera.length > 3 ? '…' : ''}`;
}

/** Auto-destino: capítulo de la práctica (PrefijosPractica) y, si no hay match, texto del servicio. */
export function resolveReceptorPorTipo(
	tipo: { descripcion?: string | null; idPractica?: number | string | null } | null,
	list: ReceptorLike[],
): string {
	if (!tipo || !list?.length) return '';
	const cap = capituloDe(tipo.idPractica);
	if (cap > 0) {
		const byPref = list.find(
			(s) => Array.isArray(s.prefijos) && s.prefijos.some((p) => Number(p) === cap),
		);
		if (byPref) return String(byPref.valor || '').trim();
	}
	const byCatalog = list.find((s) =>
		sectorCoincideServicio({ descripcion: tipo.descripcion }, s),
	);
	if (byCatalog) return String(byCatalog.valor || '').trim();
	return '';
}

export function etiquetaSectorReceptor(s: ReceptorLike | null | undefined): string {
	if (!s?.valor) return '';
	const nombre = String(s.descripcion || s.descripcionServicio || s.valor).trim();
	return `${nombre} (${s.valor})`;
}
