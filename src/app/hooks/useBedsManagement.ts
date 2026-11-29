'use client';

import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { bedsService } from '../services/bedsService';
import { Bed, BedState, BedTipoRecurso } from '../types/beds';
import { useAppContext } from '../contexts/AppContext';
import { getIdSectorFromToken } from '../utils/jwtSession';
import {
	bedsListSignature,
	getCachedBedMeta,
	applyIndicacionesNuevasVistoLocal,
	getCachedBedsList,
	getCachedBedsSector,
	mergeBedsPreservingRefs,
	normalizarSectorCamas,
	sectorCamasCubre,
	setCachedBedMeta,
	setCachedBedsList,
} from '../utils/bedsListCache';
import {
	getStoredBedsListFilters,
	setStoredBedsListFilters,
} from '../utils/bedsListFilters';

const ORDEN_TIPO_RECURSO: Record<BedTipoRecurso, number> = {
	cama: 0,
	consultorio: 1,
	insumos: 2,
};

function readSessionSector(): string {
	if (typeof window === 'undefined') return '';
	try {
		const raw = localStorage.getItem('sectorSeleccionado');
		if (raw) {
			const parsed = JSON.parse(raw) as { idSector?: string; descripcion?: string };
			const id = String(parsed?.idSector || '').trim();
			if (id) return id;
		}
	} catch {
		/* ignore */
	}
	try {
		return String(getIdSectorFromToken() || '').trim();
	} catch {
		return '';
	}
}

function readSessionSectorLabel(id: string): string {
	if (typeof window === 'undefined') return id;
	try {
		const raw = localStorage.getItem('sectorSeleccionado');
		if (raw) {
			const parsed = JSON.parse(raw) as { idSector?: string; descripcion?: string };
			const desc = String(parsed?.descripcion || '').trim();
			if (desc) return desc;
		}
	} catch {
		/* ignore */
	}
	return id;
}

function seedSectorFromSession(): { id: string; valor: string; descripcion: string }[] {
	const id = readSessionSector();
	if (!id) return [];
	return [{ id, valor: id, descripcion: readSessionSectorLabel(id) }];
}

function readPreferredSector(urlSector?: string | null): string {
	if (typeof window !== 'undefined') {
		try {
			const stored = String(getStoredBedsListFilters()?.sector || '').trim();
			if (stored) return stored.toLowerCase() === 'all' ? 'all' : stored;
		} catch {
			/* ignore */
		}
	}
	const url = String(urlSector || '').trim();
	if (url && url.toLowerCase() !== 'all') return url;
	if (typeof window === 'undefined') return 'all';
	const session = readSessionSector();
	return session || 'all';
}

function bedsErrorMessage(err: unknown): string {
	const raw = err instanceof Error ? err.message : 'Error al cargar camas';
	if (/timeout/i.test(raw) || /ECONNABORTED/i.test(raw)) {
		return 'El hospital tardó en responder. Reintentá en unos segundos.';
	}
	return raw;
}

export type UseBedsManagementOptions = {
	/**
	 * Polling periódico silencioso de GET /beds (sin loader).
	 * Default false: activar solo en la grilla principal (`BedsList`).
	 */
	enableAutoRefresh?: boolean;
	/** Intervalo si enableAutoRefresh (default 15s). */
	refreshIntervalMs?: number;
	/** Sector de `?sector=` en la URL de la lista. */
	urlSector?: string | null;
};

export const useBedsManagement = (options: UseBedsManagementOptions = {}) => {
	const {
		enableAutoRefresh: enableAutoRefreshOpt = false,
		refreshIntervalMs = 15_000,
		urlSector = null,
	} = options;

	const { sectorSeleccionado, idsector, isAuthenticated, empresaInfo } = useAppContext();
	const idEmpresa = empresaInfo?.id ?? null;

	const [sectorFilter, setSectorFilter] = useState<string>(() => readPreferredSector(urlSector));
	const cachedBeds =
		typeof window !== 'undefined' ? getCachedBedsList(undefined, idEmpresa, sectorFilter) : null;
	const cachedMeta =
		typeof window !== 'undefined' ? getCachedBedMeta(undefined, idEmpresa) : null;

	const [beds, setBeds] = useState<Bed[]>(() => cachedBeds || []);
	/** Sector con el que se pidieron las camas que hay en `beds` (null = ninguna todavía). */
	const [loadedSector, setLoadedSector] = useState<string | null>(() =>
		cachedBeds ? getCachedBedsSector() : null,
	);
	const [bedStates, setBedStates] = useState<BedState[]>(
		() => (cachedMeta?.states as BedState[]) || [],
	);
	const [loading, setLoading] = useState(() => !cachedBeds);
	const [error, setError] = useState<string | null>(null);
	const [filter, setFilter] = useState<string>('all');
	const [servicioFilter, setServicioFilter] = useState<string>('all');
	const [searchTerm, setSearchTerm] = useState('');
	const [tipoRecursoFilter, setTipoRecursoFilter] = useState<'all' | BedTipoRecurso>('all');
	const [sectors, setSectors] = useState<{ id: string; valor: string; descripcion: string }[]>(
		() => cachedMeta?.sectores?.length ? cachedMeta.sectores : seedSectorFromSession(),
	);
	const [autoRefresh, setAutoRefresh] = useState<boolean>(enableAutoRefreshOpt);
	const [refreshInterval, setRefreshInterval] = useState<number>(refreshIntervalMs);
	const pollingIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
	const signatureRef = useRef<string>(cachedBeds ? bedsListSignature(cachedBeds) : '');
	const fetchGenRef = useRef(0);
	const lastEmpresaRef = useRef<string | null>(idEmpresa != null ? String(idEmpresa) : null);

	const fetchSectores = useCallback(async () => {
		try {
			const sectoresData = await bedsService.getSectores();
			if (sectoresData.length) {
				setSectors(sectoresData);
				setCachedBedMeta({ sectores: sectoresData }, idEmpresa);
				return;
			}
			const seeded = seedSectorFromSession();
			if (seeded.length) setSectors(seeded);
		} catch (err) {
			console.error('Error al cargar sectores:', err);
			const seeded = seedSectorFromSession();
			if (seeded.length) setSectors(seeded);
		}
	}, [idEmpresa]);

	const fetchBedStates = useCallback(async () => {
		try {
			const states = await bedsService.getBedStates();
			setBedStates(states);
			setCachedBedMeta({ states }, idEmpresa);
		} catch (err) {
			console.error('Error al cargar estados de cama:', err);
		}
	}, [idEmpresa]);

	const fetchBeds = useCallback(
		async (opts?: { silent?: boolean; sector?: string }) => {
			const silent = opts?.silent === true;
			const sector = String(opts?.sector ?? sectorFilter).trim() || 'all';
			const gen = ++fetchGenRef.current;
			if (!silent) {
				setLoading(true);
				setError(null);
			}
			try {
				const data = applyIndicacionesNuevasVistoLocal(
					await bedsService.getAllBeds(sector),
				);
				if (gen !== fetchGenRef.current) return;
				const nextSig = bedsListSignature(data);
				const sectorNorm = normalizarSectorCamas(sector);
				const sameData = nextSig === signatureRef.current;
				setCachedBedsList(data, undefined, idEmpresa, sector);
				// Silencioso: solo tocar estado React si cambió algo (evita flicker / re-pintado).
				if (silent && sameData) {
					setLoadedSector(sectorNorm);
					return;
				}
				signatureRef.current = nextSig;
				if (silent) {
					// Solo reemplaza referencias de camas distintas; el resto no se re-pinta.
					setBeds((prev) => mergeBedsPreservingRefs(prev, data));
					setError(null);
				} else {
					setBeds(data);
				}
				setLoadedSector(sectorNorm);
			} catch (err: unknown) {
				if (gen !== fetchGenRef.current) return;
				// Fallo en background: no reemplazar la grilla por un error
				if (!silent) setError(bedsErrorMessage(err));
			} finally {
				if (gen === fetchGenRef.current && !silent) setLoading(false);
			}
		},
		[idEmpresa, sectorFilter],
	);

	/**
	 * Carga inicial en UNA request (GET /beds/bootstrap: camas + sectores + estados).
	 * Si el agregado no está disponible, cae al camino de 3 requests.
	 */
	const fetchInicial = useCallback(
		async (opts: { silent: boolean; necesitaEstados: boolean }) => {
			const { silent, necesitaEstados } = opts;
			const sector = String(sectorFilter).trim() || 'all';
			const gen = ++fetchGenRef.current;
			if (!silent) {
				setLoading(true);
				setError(null);
			}
			try {
				const boot = await bedsService.getBootstrap(sector);
				if (gen !== fetchGenRef.current) return;
				const data = applyIndicacionesNuevasVistoLocal(boot.beds);
				const nextSig = bedsListSignature(data);
				const sectorNorm = normalizarSectorCamas(sector);
				const sameData = nextSig === signatureRef.current;
				if (boot.sectores.length) {
					setSectors(boot.sectores);
				} else {
					const seeded = seedSectorFromSession();
					if (seeded.length) setSectors(seeded);
				}
				if (boot.states.length) setBedStates(boot.states);
				setCachedBedsList(
					data,
					{
						sectores: boot.sectores.length ? boot.sectores : undefined,
						states: boot.states.length ? boot.states : undefined,
					},
					idEmpresa,
					sector,
				);
				if (!(silent && sameData)) {
					signatureRef.current = nextSig;
					if (silent) {
						setBeds((prev) => mergeBedsPreservingRefs(prev, data));
					} else {
						setBeds(data);
					}
				}
				setLoadedSector(sectorNorm);
				if (silent) setError(null);
				if (!silent) setLoading(false);
				return;
			} catch (err) {
				if (gen !== fetchGenRef.current) return;
				console.warn(
					'[beds] bootstrap no disponible, usando llamadas individuales:',
					err instanceof Error ? err.message : err,
				);
			}
			await Promise.all([
				fetchBeds({ silent, sector }),
				necesitaEstados ? fetchBedStates() : Promise.resolve(),
				fetchSectores(),
			]);
		},
		[fetchBeds, fetchBedStates, fetchSectores, idEmpresa, sectorFilter],
	);

	// Carga inicial / cambio de empresa: invalidar UI si el tenant cambió
	useEffect(() => {
		if (!isAuthenticated) {
			setLoading(false);
			return;
		}

		const empresaKey = idEmpresa != null ? String(idEmpresa) : null;
		const empresaChanged =
			lastEmpresaRef.current != null &&
			empresaKey != null &&
			lastEmpresaRef.current !== empresaKey;
		lastEmpresaRef.current = empresaKey;

		if (empresaChanged) {
			signatureRef.current = '';
			setBeds([]);
			setLoadedSector(null);
			setSectors(seedSectorFromSession());
			setBedStates([]);
			setSectorFilter(readPreferredSector(urlSector));
			setFilter('all');
			setServicioFilter('all');
			void fetchInicial({ silent: false, necesitaEstados: true });
			return;
		}

		const hasCache = Boolean(getCachedBedsList(undefined, idEmpresa, sectorFilter));
		const meta = getCachedBedMeta(undefined, idEmpresa);
		void fetchInicial({ silent: hasCache, necesitaEstados: !meta?.states?.length });
	}, [fetchInicial, isAuthenticated, idEmpresa, sectorFilter]);

	// Sector: filtro de esta sesión > URL > sector de login (principal) > Todos.
	// El combo lista todos los I; el del personal solo preselecciona.
	useEffect(() => {
		if (sectors.length === 0) return;
		const norm = (v: string) => String(v || '').trim().toUpperCase();
		const matchCatalog = (sectorId: string) => {
			const k = norm(sectorId);
			if (!k || k === 'ALL') return null;
			return sectors.find((s) => norm(s.valor) === k)?.valor || null;
		};

		const storedRaw = String(getStoredBedsListFilters()?.sector || '').trim();
		if (storedRaw.toLowerCase() === 'all') {
			setSectorFilter('all');
			return;
		}
		const stored = matchCatalog(storedRaw);
		if (stored) {
			setSectorFilter(stored);
			return;
		}

		const fromUrl = matchCatalog(String(urlSector || '').trim());
		if (fromUrl) {
			setSectorFilter(fromUrl);
			setStoredBedsListFilters({ sector: fromUrl });
			return;
		}

		const fromLogin =
			matchCatalog(idsector || '') ||
			matchCatalog(sectorSeleccionado?.idSector || '') ||
			matchCatalog(readSessionSector());
		if (fromLogin) {
			setSectorFilter(fromLogin);
			setStoredBedsListFilters({ sector: fromLogin });
			return;
		}
		setSectorFilter('all');
	}, [sectors, sectorSeleccionado, idsector, idEmpresa, urlSector]);

	const setSectorFilterPersist = useCallback((value: string) => {
		const next = String(value || '').trim() || 'all';
		setSectorFilter(next);
		setStoredBedsListFilters({ sector: next });
	}, []);

	// Polling opcional: solo con pestaña visible
	useEffect(() => {
		const clear = () => {
			if (pollingIntervalRef.current) {
				clearInterval(pollingIntervalRef.current);
				pollingIntervalRef.current = null;
			}
		};

		const start = () => {
			clear();
			if (!autoRefresh || !isAuthenticated) return;
			if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
				return;
			}
			pollingIntervalRef.current = setInterval(() => {
				void fetchBeds({ silent: true });
			}, refreshInterval);
		};

		start();

		const onVisibility = () => {
			if (document.visibilityState === 'hidden') {
				clear();
			} else if (autoRefresh) {
				void fetchBeds({ silent: true });
				start();
			}
		};

		document.addEventListener('visibilitychange', onVisibility);
		return () => {
			clear();
			document.removeEventListener('visibilitychange', onVisibility);
		};
	}, [autoRefresh, refreshInterval, fetchBeds, isAuthenticated]);

	const serviciosMedicos = useMemo(() => {
		return beds
			.map((bed) => bed.servicioMedicoDescripcion)
			.filter((servicio): servicio is string => Boolean(servicio && servicio.trim()))
			.filter((servicio, index, self) => self.indexOf(servicio) === index)
			.sort();
	}, [beds]);

	const filteredBeds = useMemo(() => {
		return beds
			.filter((bed) => {
				const estadoMatch = filter === 'all' || bed.valorEstadoOriginal === filter;
				const sectorMatch =
					sectorFilter === 'all' ||
					String(bed.sector || '').trim().toUpperCase() ===
						String(sectorFilter || '').trim().toUpperCase();
				const servicioMatch =
					servicioFilter === 'all' ||
					bed.servicioMedicoDescripcion === servicioFilter;
				const searchMatch =
					!searchTerm ||
					(bed.NombrePaciente &&
						bed.NombrePaciente.toLowerCase().includes(searchTerm.toLowerCase())) ||
					(bed.documentoPaciente &&
						bed.documentoPaciente.toString().includes(searchTerm)) ||
					(bed.numeroVisita && bed.numeroVisita.toString().includes(searchTerm)) ||
					(bed.mostrarNumeroVisita &&
						bed.mostrarNumeroVisita.toString().includes(searchTerm));
				const tipoMatch =
					tipoRecursoFilter === 'all' || bed.tipoRecurso === tipoRecursoFilter;
				return estadoMatch && sectorMatch && servicioMatch && searchMatch && tipoMatch;
			})
			.sort(
				(a, b) =>
					(ORDEN_TIPO_RECURSO[a.tipoRecurso] ?? 9) -
					(ORDEN_TIPO_RECURSO[b.tipoRecurso] ?? 9),
			);
	}, [beds, filter, sectorFilter, servicioFilter, searchTerm, tipoRecursoFilter]);

	/** Refresco de la grilla. `silent` (default false) evita loader/error y solo re-pinta si hay cambios. */
	const refreshBeds = useCallback(
		(opts?: { silent?: boolean }) => fetchBeds({ silent: opts?.silent === true }),
		[fetchBeds],
	);

	// Al cambiar de sector, las camas en memoria son del sector anterior: filtrarlas daría
	// "no se encontraron camas" hasta que llegue la respuesta. Se muestra el loader.
	const esperandoSector =
		isAuthenticated && !error && !sectorCamasCubre(loadedSector, sectorFilter);

	return {
		beds: filteredBeds,
		allBeds: beds,
		bedStates,
		sectors,
		serviciosMedicos,
		loading: loading || esperandoSector,
		error,
		filter,
		setFilter,
		sectorFilter,
		setSectorFilter: setSectorFilterPersist,
		servicioFilter,
		setServicioFilter,
		searchTerm,
		setSearchTerm,
		tipoRecursoFilter,
		setTipoRecursoFilter,
		refreshBeds,
		autoRefresh,
		setAutoRefresh,
		refreshInterval,
		setRefreshInterval,
	};
};
