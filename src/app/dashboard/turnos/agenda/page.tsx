'use client';

import { useCallback, useEffect, useMemo, useState, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import {
	agendaService,
	type AgendaJornada,
	type AgendaProfesionalMeta,
	type AgendaSlot,
	type MedicoDisponible,
} from '@/app/services/agendaService';
import { authService } from '@/app/services/authService';
import { usePermiso } from '@/app/hooks/usePermiso';
import AgendaCalendar from '@/app/components/Agenda/AgendaCalendar';
import AsignarTurnoModal, {
	type ModalAsignarModo,
} from '@/app/components/Agenda/AsignarTurnoModal';
import SlotTurnoMenu, { type SlotMenuAction } from '@/app/components/Agenda/SlotTurnoMenu';
import AgendaEmptyState from '@/app/components/Agenda/AgendaEmptyState';
import AgendaResumenPanel from '@/app/components/Agenda/AgendaResumenPanel';
import AgendaOtrasFunciones from '@/app/components/Agenda/AgendaOtrasFunciones';
import AgendaPacienteBusqueda from '@/app/components/Agenda/AgendaPacienteBusqueda';
import AtencionTurnoModal from '@/app/components/Agenda/AtencionTurnoModal';
import DetalleTurnoModal from '@/app/components/Agenda/DetalleTurnoModal';
import ConfirmDialog from '@/app/components/Agenda/ConfirmDialog';
import {
	AgendaTurnoTablaHead,
	AgendaTurnoTablaRow,
} from '@/app/components/Agenda/AgendaTurnoTabla';
import PdfPreviewDialog from '@/app/components/pdf/PdfPreviewDialog';
import CustomSelect from '@/app/components/Patients/AddPatient/LoadingSelect';
import { personalService } from '@/app/services/personalService';
import { esFechaPasada } from '@/app/utils/agendaFecha';
import { claseFilaAgenda } from '@/app/utils/agendaFilaEstilos';
import { horaWallArgentina } from '@/app/utils/dateUtils';
import { previsualizarPDF } from '@/app/utils/pdfHeader';
import { generarPdfPlanillaTurnos } from '@/app/utils/pdfPlanillaTurnos';
import { generarPdfTicketTurno } from '@/app/utils/pdfTicketTurno';
import styles from './agenda.module.css';

function toIso(d: Date): string {
	const y = d.getFullYear();
	const m = String(d.getMonth() + 1).padStart(2, '0');
	const dd = String(d.getDate()).padStart(2, '0');
	return `${y}-${m}-${dd}`;
}

function formatFechaLarga(d: Date): string {
	return d
		.toLocaleDateString('es-AR', {
			weekday: 'long',
			day: '2-digit',
			month: 'long',
			year: 'numeric',
		})
		.replace(/^\w/, (c) => c.toUpperCase());
}

type FiltroSlots =
	| 'TODOS'
	| 'LIBRES'
	| 'OCUPADOS'
	| 'LLEGADA'
	| 'INGRESO'
	| 'ATENDIDO'
	| 'CANCELADO';

function badge(estado: string, esSobreturno?: boolean): string {
	if (estado === 'LIBRE') return `${styles.badge} ${styles.badgeLibre}`;
	if (estado === 'CANCELADO') return `${styles.badge} ${styles.badgeCancelado}`;
	if (estado === 'ATENDIDO') return `${styles.badge} ${styles.badgeAtendido}`;
	if (esSobreturno) return `${styles.badge} ${styles.badgeSobreturno}`;
	return `${styles.badge} ${styles.badgeOcupado}`;
}

function badgeText(estado: string, esSobreturno?: boolean): string {
	if (!esSobreturno || estado === 'LIBRE') return estado;
	// Sobreturno: mostrar la etiqueta base + su estado real (cancelado / atendido)
	if (estado === 'OCUPADO') return 'SOBRETURNO';
	return `SOBRETURNO ${estado}`;
}

function esLibre(s: AgendaSlot): boolean {
	return s.estado === 'LIBRE';
}

function esCancelado(s: AgendaSlot): boolean {
	return s.estado === 'CANCELADO' || s.status === 1;
}

function categoriaSlot(s: AgendaSlot): Exclude<FiltroSlots, 'TODOS'> {
	if (esCancelado(s)) return 'CANCELADO';
	if (esLibre(s)) return 'LIBRES';
	if (s.estado === 'ATENDIDO' || s.horaSalida) return 'ATENDIDO';
	if (s.horaIngreso) return 'INGRESO';
	if (s.horaLlegada) return 'LLEGADA';
	return 'OCUPADOS';
}

function ordenarSlotsAgenda(slots: AgendaSlot[]): AgendaSlot[] {
	return [...slots].sort((a, b) => {
		const ca = esCancelado(a) ? 1 : 0;
		const cb = esCancelado(b) ? 1 : 0;
		if (ca !== cb) return ca - cb;
		return (a.horaClarion ?? 0) - (b.horaClarion ?? 0);
	});
}

const KPI_FILTROS: { id: FiltroSlots; label: string; key: keyof StatsAgenda }[] = [
	{ id: 'TODOS', label: 'Total', key: 'total' },
	{ id: 'LIBRES', label: 'Libres', key: 'libres' },
	{ id: 'OCUPADOS', label: 'Ocupados', key: 'ocupados' },
	{ id: 'LLEGADA', label: 'Llegada', key: 'llegada' },
	{ id: 'INGRESO', label: 'En consultorio', key: 'ingreso' },
	{ id: 'ATENDIDO', label: 'Atendidos', key: 'atendido' },
	{ id: 'CANCELADO', label: 'Cancelados', key: 'cancelado' },
];

type StatsAgenda = {
	total: number;
	libres: number;
	ocupados: number;
	llegada: number;
	ingreso: number;
	atendido: number;
	cancelado: number;
};

function emptyFiltroCopy(filtro: FiltroSlots): { title: string; description: string } | null {
	if (filtro === 'TODOS') return null;
	const map: Record<Exclude<FiltroSlots, 'TODOS'>, { title: string; description: string }> = {
		LIBRES: {
			title: 'Sin turnos libres',
			description:
				'No hay cupos libres con el filtro actual. Probá ver «Total» u «Ocupados», o elegí otra fecha.',
		},
		OCUPADOS: {
			title: 'Sin turnos ocupados',
			description:
				'No hay turnos ocupados pendientes de llegada. Revisá «Llegada», «Atendidos» o «Total».',
		},
		LLEGADA: {
			title: 'Sin llegadas',
			description: 'Ningún paciente de esta agenda tiene llegada marcada.',
		},
		INGRESO: {
			title: 'Nadie en consultorio',
			description: 'No hay pacientes con ingreso a consultorio en esta agenda.',
		},
		ATENDIDO: {
			title: 'Sin atendidos',
			description: 'Todavía no hay turnos cerrados / atendidos en esta fecha.',
		},
		CANCELADO: {
			title: 'Sin cancelados',
			description: 'No hay turnos cancelados para esta fecha.',
		},
	};
	return map[filtro];
}

function AgendaKpis({
	filtro,
	onFiltro,
	stats,
}: {
	filtro: FiltroSlots;
	onFiltro: (f: FiltroSlots) => void;
	stats: StatsAgenda;
}) {
	return (
		<div className={styles.kpis}>
			{KPI_FILTROS.map((k) => (
				<button
					key={k.id}
					type='button'
					className={`${styles.kpi} ${filtro === k.id ? styles.kpiActive : ''}`}
					onClick={() =>
						onFiltro(k.id === 'TODOS' ? 'TODOS' : filtro === k.id ? 'TODOS' : k.id)
					}
				>
					<div className={styles.kpiValue}>{stats[k.key]}</div>
					<div className={styles.kpiLabel}>{k.label}</div>
				</button>
			))}
		</div>
	);
}

function BadgeEstadoSlot({ s }: { s: AgendaSlot }) {
	return (
		<div className={styles.estadoCelda}>
			<span className={badge(s.estado, s.esSobreturno)}>
				{badgeText(s.estado, s.esSobreturno)}
			</span>
			{esCancelado(s) ? (
				<span className={styles.canceloPor}>
					{s.canceladoPor ? `Canceló: ${s.canceladoPor}` : 'Canceló: sin registro'}
					{s.motivoCancelacion ? ` · ${s.motivoCancelacion}` : ''}
				</span>
			) : null}
		</div>
	);
}

function descServicioCatalogo(
	codigo: string | number | null | undefined,
	catalogo: { valor: string; descripcion: string }[],
): string | undefined {
	if (codigo == null || codigo === '') return undefined;
	const norm = String(codigo).trim().toUpperCase();
	const item = catalogo.find(
		(s) =>
			String(s.valor || '')
				.trim()
				.toUpperCase() === norm ||
			String(s.descripcion || '')
				.trim()
				.toUpperCase() === norm,
	);
	return item?.descripcion?.trim() || undefined;
}

function descEspecialidadCatalogo(
	valor: number | null | undefined,
	catalogo: { valor: number; descripcion: string }[],
): string | undefined {
	if (valor == null || valor === 0) return undefined;
	return catalogo.find((e) => e.valor === valor)?.descripcion?.trim() || undefined;
}

function AgendaPageContent() {
	const { puedeSubmodulo, puede } = usePermiso();
	const esMedico =
		puede('TURNOS.AGENDA.SOLO_PROPIA') && !puede('TURNOS.AGENDA.GESTIONAR');
	const puedeVer = puedeSubmodulo('TURNOS', 'AGENDA');
	const puedeCrearTurno = puede('TURNOS.AGENDA.CREAR');
	const puedeRacEnfermeria =
		puede('TURNOS.AGENDA.VER') || puede('INTERNACION.INDICACIONES.APLICAR');
	/** Recepción / quien registra presencia del paciente. */
	const puedeMarcarLlegada = puede('TURNOS.AGENDA.LLEGADA');
	/** Ingreso a consultorio + finalizar / editar atención clínica. */
	const puedeAtender = puede('TURNOS.AGENDA.CERRAR');
	const puedeBorrarTurno = !esMedico && puede('TURNOS.AGENDA.ELIMINAR');
	const puedeCancelarTurno = puede('TURNOS.AGENDA.EDITAR');

	const [user, setUser] = useState<{
		matricula?: number | null;
		nombre?: string;
		apellido?: string;
	} | null>(null);

	useEffect(() => {
		let cancel = false;
		(async () => {
			const local = authService.getCurrentUser() as {
				matricula?: number | null;
				nombre?: string;
				apellido?: string;
			} | null;
			if (!cancel) setUser(local);
			if (!esMedico) return;
			try {
				const me = await authService.me();
				const u = me?.usuario as { matricula?: number | null } | undefined;
				const mat =
					u?.matricula != null && Number(u.matricula) > 0 ? Number(u.matricula) : null;
				if (mat && !cancel) {
					authService.patchCurrentUser({ matricula: mat });
					setUser((prev) => ({ ...(prev || {}), matricula: mat }));
				}
			} catch {
				/* keep localStorage */
			}
		})();
		return () => {
			cancel = true;
		};
	}, [esMedico]);

	const matriculaPropia = user?.matricula ?? null;

	const [selectedDate, setSelectedDate] = useState<Date>(() => new Date());
	const fechaIso = useMemo(() => toIso(selectedDate), [selectedDate]);
	const fechaPasada = useMemo(() => esFechaPasada(selectedDate), [selectedDate]);

	// Vista admin/administrativo
	const [medicos, setMedicos] = useState<MedicoDisponible[]>([]);
	const [statsDia, setStatsDia] = useState<Map<number, MedicoDisponible>>(new Map());
	const [matriculaSel, setMatriculaSel] = useState<number | null>(null);
	const [recursoSel, setRecursoSel] = useState<{ tipo: string; valor: string; nombre: string } | null>(
		null,
	);
	const [recursosAgenda, setRecursosAgenda] = useState<
		{ tipo: string; valor: string; nombre: string; esRecurso: true }[]
	>([]);
	const [todosSlots, setTodosSlots] = useState<AgendaSlot[]>([]);
	const [jornadas, setJornadas] = useState<AgendaJornada[]>([]);
	const [jornadaSel, setJornadaSel] = useState(0);
	const [filtroSlots, setFiltroSlots] = useState<FiltroSlots>('TODOS');
	const [loadingMedicos, setLoadingMedicos] = useState(false);
	const [loadingSlots, setLoadingSlots] = useState(false);
	const [profesionalAgenda, setProfesionalAgenda] = useState<AgendaProfesionalMeta | null>(
		null,
	);
	const [servicioSel, setServicioSel] = useState<string>('');
	const [especialidadSel, setEspecialidadSel] = useState<number | ''>('');
	const [catalogoServicios, setCatalogoServicios] = useState<
		{ valor: string; descripcion: string }[]
	>([]);
	const [catalogoEspecialidades, setCatalogoEspecialidades] = useState<
		{ valor: number; descripcion: string }[]
	>([]);
	const [loadingCatalogos, setLoadingCatalogos] = useState(false);
	const [calendarioRefresh, setCalendarioRefresh] = useState(0);

	// Vista médico
	const [diaMotivo, setDiaMotivo] = useState<string | null>(null);
	const [diaMotivoLabel, setDiaMotivoLabel] = useState<string | null>(null);
	const [fechaMedicoLista, setFechaMedicoLista] = useState(false);
	/** Botón de sobreturno: no sólo a demanda / sin horario (antes quedaba oculto con grilla). */
	const puedeAgregarSobreturno =
		puedeCrearTurno && !fechaPasada && diaMotivo !== 'feriado';

	const [error, setError] = useState<string | null>(null);
	const [successCall, setSuccessCall] = useState<{
		paciente: string;
		displayPath?: string;
		publicadoEnPantalla?: boolean;
		pantallasPublicadas?: number;
	} | null>(null);

	// Menú contextual (posición del mouse) + modal asignar turno
	const [slotMenu, setSlotMenu] = useState<{
		slot: AgendaSlot;
		x: number;
		y: number;
	} | null>(null);
	const [modalSlot, setModalSlot] = useState<AgendaSlot | null>(null);
	const [modalModo, setModalModo] = useState<ModalAsignarModo>('asignar');
	const [cerrarSlot, setCerrarSlot] = useState<AgendaSlot | null>(null);
	const [cerrarModoEdicion, setCerrarModoEdicion] = useState(false);
	const [detalleTurnoId, setDetalleTurnoId] = useState<number | null>(null);
	const [ticketPdf, setTicketPdf] = useState<{
		busy: boolean;
		error: string;
		url: string | null;
		fileName: string;
	}>({ busy: false, error: '', url: null, fileName: '' });
	const [ticketPdfOpen, setTicketPdfOpen] = useState(false);
	const [planillaPdf, setPlanillaPdf] = useState<{
		busy: boolean;
		error: string;
		url: string | null;
		fileName: string;
	}>({ busy: false, error: '', url: null, fileName: '' });
	const [planillaPdfOpen, setPlanillaPdfOpen] = useState(false);
	const searchParams = useSearchParams();
	const router = useRouter();

	const cerrarTicketPdf = useCallback(() => {
		setTicketPdfOpen(false);
		setTicketPdf((prev) => {
			if (prev.url) URL.revokeObjectURL(prev.url);
			return { busy: false, error: '', url: null, fileName: '' };
		});
	}, []);

	const cerrarPlanillaPdf = useCallback(() => {
		setPlanillaPdfOpen(false);
		setPlanillaPdf((prev) => {
			if (prev.url) URL.revokeObjectURL(prev.url);
			return { busy: false, error: '', url: null, fileName: '' };
		});
	}, []);

	useEffect(() => {
		const bandeja = String(searchParams.get('bandeja') || '').toLowerCase();
		if (!bandeja) return;
		const qs = new URLSearchParams();
		if (bandeja === 'interconsultas' || bandeja === 'interconsulta') {
			qs.set('tab', 'interconsultas');
		} else {
			qs.set('tab', 'estudios');
		}
		const sectorQ = String(searchParams.get('sector') || '').trim();
		if (sectorQ) qs.set('sector', sectorQ);
		const pedidoQ = String(searchParams.get('pedido') || '').trim();
		if (pedidoQ) qs.set('pedido', pedidoQ);
		router.replace(`/dashboard/bandeja-pedidos?${qs.toString()}`);
	}, [searchParams, router]);

	const [confirmDialog, setConfirmDialog] = useState<{
		title: string;
		message: string;
		confirmLabel: string;
		tone: 'danger' | 'default';
		onConfirm: () => void | Promise<void>;
	} | null>(null);
	const [confirmBusy, setConfirmBusy] = useState(false);

	const abrirMenuSlot = (e: React.MouseEvent, slot: AgendaSlot) => {
		e.stopPropagation();
		setSlotMenu({ slot, x: e.clientX, y: e.clientY });
	};

	const matriculaMedicoActiva = esMedico
		? matriculaPropia
		: recursoSel
			? matriculaPropia || matriculaSel
			: matriculaSel;

	const hayFiltroCatalogo = Boolean(servicioSel || especialidadSel);

	const servicioParam = useMemo(() => {
		if (!servicioSel) return undefined;
		const raw = String(servicioSel).trim();
		const item = catalogoServicios.find(
			(s) =>
				String(s.valor || '').trim() === raw ||
				String(s.descripcion || '').trim().toUpperCase() === raw.toUpperCase(),
		);
		return item ? String(item.valor).trim() : raw;
	}, [servicioSel, catalogoServicios]);

	const opcionesMedicos = useMemo(() => {
		const base =
			medicos.length === 0 && !loadingMedicos
				? [
						{
							value: '',
							label: hayFiltroCatalogo
								? 'Sin profesionales para estos filtros'
								: 'Sin profesionales con agenda configurada',
						},
					]
				: [{ value: '', label: 'Seleccioná un profesional…' }];

		const enLista = medicos.map((m) => {
			const s = statsDia.get(m.matricula);
			let label = m.nombre;
			if (s) {
				if (s.aDemanda) {
					label =
						s.ocupados > 0
							? `${m.nombre} · A demanda · ${s.ocupados} turno${s.ocupados === 1 ? '' : 's'}`
							: `${m.nombre} · A demanda`;
				} else {
					label = `${m.nombre} · ${s.libres} libres / ${s.total} totales`;
				}
			}
			return { value: m.matricula, label };
		});

		return [...base, ...enLista];
	}, [medicos, statsDia, loadingMedicos, hayFiltroCatalogo]);

	// Catálogos servicio / especialidad (módulo personal)
	useEffect(() => {
		if (esMedico || !puedeVer) return;
		let cancel = false;
		setLoadingCatalogos(true);
		Promise.all([personalService.getServicios(), personalService.getEspecialidades()])
			.then(([srv, esp]) => {
				if (cancel) return;
				setCatalogoServicios(srv);
				setCatalogoEspecialidades(esp);
			})
			.catch(() => {
				if (!cancel) {
					setCatalogoServicios([]);
					setCatalogoEspecialidades([]);
				}
			})
			.finally(() => !cancel && setLoadingCatalogos(false));
		return () => {
			cancel = true;
		};
	}, [esMedico, puedeVer]);

	// Carga: profesionales + recursos sector/servicio
	useEffect(() => {
		if (!puedeVer) return;
		let cancel = false;
		if (!esMedico) {
			setLoadingMedicos(true);
			setError(null);
		}
		const loadProfs = esMedico
			? Promise.resolve([] as MedicoDisponible[])
			: agendaService.getProfesionales({
					servicio: servicioParam || undefined,
					especialidad: especialidadSel !== '' ? Number(especialidadSel) : undefined,
				});
		Promise.all([loadProfs, agendaService.getRecursosAgenda().catch(() => [])])
			.then(([rows, recursos]) => {
				if (cancel) return;
				if (!esMedico) setMedicos(rows);
				setRecursosAgenda(recursos || []);
			})
			.catch((e) => {
				if (!cancel && !esMedico)
					setError(
						e?.response?.data?.mensaje || e?.message || 'Error cargando médicos',
					);
			})
			.finally(() => {
				if (!cancel && !esMedico) setLoadingMedicos(false);
			});
		return () => {
			cancel = true;
		};
	}, [esMedico, puedeVer, servicioParam, especialidadSel]);

	// Cupos del día (solo actualiza estadísticas, no la lista de médicos)
	useEffect(() => {
		if (esMedico || !puedeVer) return;
		let cancel = false;
		agendaService
			.getDisponibilidad(fechaIso, {
				servicio: servicioParam || undefined,
				especialidad: especialidadSel !== '' ? Number(especialidadSel) : undefined,
			})
			.then((rows) => {
				if (!cancel) setStatsDia(new Map(rows.map((r) => [r.matricula, r])));
			})
			.catch(() => {
				if (!cancel) setStatsDia(new Map());
			});
		return () => {
			cancel = true;
		};
	}, [fechaIso, esMedico, puedeVer, servicioParam, especialidadSel]);

	// Carga: grilla del profesional o del recurso sector/servicio
	const cargarSlots = useCallback(async () => {
		if (recursoSel) {
			setLoadingSlots(true);
			try {
				const r = await agendaService.getSlotsRecurso(
					recursoSel.tipo,
					recursoSel.valor,
					fechaIso,
					fechaIso,
				);
				const dia = r.dias[0];
				setDiaMotivo(dia?.motivo ?? null);
				setDiaMotivoLabel(dia?.motivoLabel ?? null);
				setTodosSlots(dia?.slots ?? []);
				setJornadas([]);
				setJornadaSel(0);
				setProfesionalAgenda({
					matricula: 0,
					nombre: recursoSel.nombre,
				} as AgendaProfesionalMeta);
			} catch (e: unknown) {
				const err = e as { response?: { data?: { mensaje?: string } }; message?: string };
				setError(err?.response?.data?.mensaje || err?.message || 'Error cargando slots');
				setTodosSlots([]);
				setJornadas([]);
				setDiaMotivo(null);
				setDiaMotivoLabel(null);
			} finally {
				setLoadingSlots(false);
			}
			return;
		}

		const mat = esMedico ? matriculaPropia : matriculaSel;
		if (!mat) {
			setTodosSlots([]);
			setJornadas([]);
			setProfesionalAgenda(null);
			setDiaMotivo(null);
			setDiaMotivoLabel(null);
			return;
		}
		setLoadingSlots(true);
		try {
			const r = await agendaService.getSlots(mat, fechaIso, fechaIso);
			if (
				esMedico &&
				r?.matricula != null &&
				Number(r.matricula) > 0 &&
				Number(r.matricula) !== Number(mat)
			) {
				const correcta = Number(r.matricula);
				authService.patchCurrentUser({ matricula: correcta });
				setUser((prev) => ({ ...(prev || {}), matricula: correcta }));
			}
			const dia = r.dias[0];
			setDiaMotivo(dia?.motivo ?? null);
			setDiaMotivoLabel(dia?.motivoLabel ?? null);
			setTodosSlots(dia?.slots ?? []);
			const j = dia?.jornadas?.length ? dia.jornadas : [];
			setJornadas(j);
			setJornadaSel(0);
			setProfesionalAgenda(r.profesional ?? null);
		} catch (e: unknown) {
			const err = e as { response?: { data?: { mensaje?: string } }; message?: string };
			setError(err?.response?.data?.mensaje || err?.message || 'Error cargando slots');
			setTodosSlots([]);
			setJornadas([]);
			setDiaMotivo(null);
			setDiaMotivoLabel(null);
		} finally {
			setLoadingSlots(false);
		}
	}, [esMedico, matriculaPropia, matriculaSel, fechaIso, recursoSel]);

	useEffect(() => {
		cargarSlots();
	}, [cargarSlots]);

	useEffect(() => {
		if (!esMedico || !matriculaPropia || fechaMedicoLista) return;
		let cancel = false;
		const hoy = new Date();
		const desde = toIso(new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1));
		const hasta = toIso(new Date(hoy.getFullYear(), hoy.getMonth() + 4, 0));
		agendaService
			.getDiasConAgenda(matriculaPropia, desde, hasta)
			.then(({ fechas }) => {
				if (cancel) return;
				if (fechas.length > 0) {
					const hoyIso = toIso(hoy);
					const sorted = [...fechas].sort();
					const futuro = sorted.find((f) => f >= hoyIso);
					const elegida = futuro ?? sorted[sorted.length - 1];
					setSelectedDate(new Date(`${elegida}T12:00:00`));
				}
				setFechaMedicoLista(true);
			})
			.catch(() => {
				if (!cancel) setFechaMedicoLista(true);
			});
		return () => {
			cancel = true;
		};
	}, [esMedico, matriculaPropia, fechaMedicoLista]);

	useEffect(() => {
		setFiltroSlots('TODOS');
		setJornadaSel(0);
	}, [matriculaSel, matriculaPropia, fechaIso]);

	const refrescarAgenda = useCallback(() => {
		cargarSlots();
		setCalendarioRefresh((n) => n + 1);
		if (!esMedico) {
			agendaService
				.getDisponibilidad(fechaIso, {
					servicio: servicioParam || undefined,
					especialidad: especialidadSel !== '' ? Number(especialidadSel) : undefined,
				})
				.then((rows) => setStatsDia(new Map(rows.map((r) => [r.matricula, r]))))
				.catch(() => {});
		}
	}, [cargarSlots, esMedico, fechaIso, servicioParam, especialidadSel]);

	const abrirSobreturnoDia = useCallback(() => {
		const sector =
			profesionalAgenda?.sector?.trim() ||
			todosSlots.find((s) => s.sector)?.sector ||
			'';
		const hora = horaWallArgentina(false);
		setModalModo('sobreturno');
		setModalSlot({
			hora,
			sector,
			estado: 'LIBRE',
		});
	}, [profesionalAgenda, todosSlots]);

	const patchSlot = useCallback((idTurno: number, patch: Partial<AgendaSlot>) => {
		setTodosSlots((prev) =>
			prev.map((s) => (s.idTurno === idTurno ? { ...s, ...patch } : s)),
		);
	}, []);

	const handleAccionSlot = async (action: SlotMenuAction, slot: AgendaSlot) => {
		setSlotMenu(null);
		if (fechaPasada && action !== 'ver-detalle' && action !== 'exportar-ticket') {
			setError(
				'Solo se puede consultar el historial: la fecha está fuera del margen de 12 h tras medianoche.',
			);
			return;
		}
		if (action === 'rac-enfermeria') {
			// Mismo modal que ingreso a consultorio / atender (wizard completo, paso RAC).
			setCerrarModoEdicion(false);
			setCerrarSlot(slot);
			return;
		}
		if (action === 'asignar' || action === 'sobreturno') {
			setModalModo(action === 'sobreturno' ? 'sobreturno' : 'asignar');
			setModalSlot(slot);
			return;
		}
		if (action === 'exportar-ticket') {
			if (!slot.idTurno) return;
			const idTurno = slot.idTurno;
			setTicketPdfOpen(true);
			setTicketPdf((prev) => {
				if (prev.url) URL.revokeObjectURL(prev.url);
				return { busy: true, error: '', url: null, fileName: '' };
			});
			try {
				const ticket = await agendaService.getTicketTurno(idTurno);
				const result = await previsualizarPDF(() => generarPdfTicketTurno(ticket));
				if (!result) {
					setTicketPdf({
						busy: false,
						error: 'No se pudo generar el ticket',
						url: null,
						fileName: '',
					});
					return;
				}
				setTicketPdf({
					busy: false,
					error: '',
					url: URL.createObjectURL(result.blob),
					fileName: result.fileName,
				});
			} catch (e: unknown) {
				const err = e as { response?: { data?: { mensaje?: string } }; message?: string };
				setTicketPdf({
					busy: false,
					error:
						err?.response?.data?.mensaje ||
						err?.message ||
						'Error al exportar el ticket',
					url: null,
					fileName: '',
				});
			}
			return;
		}
		const mat = matriculaMedicoActiva;
		if (!mat || !slot.idTurno) return;

		if (action === 'cancelar') {
			if (!puedeCancelarTurno || !slot.idTurno) return;
			const idTurno = slot.idTurno;
			setConfirmDialog({
				title: 'Cancelar turno',
				message:
					'¿Seguro que querés cancelar este turno? Una vez cancelado no podrá recuperarse.',
				confirmLabel: 'Cancelar turno',
				tone: 'danger',
				onConfirm: async () => {
					setError(null);
					try {
						await agendaService.cancelarTurno(mat, idTurno);
						setConfirmDialog(null);
						refrescarAgenda();
					} catch (e: unknown) {
						const err = e as {
							response?: { data?: { mensaje?: string } };
							message?: string;
						};
						setConfirmDialog(null);
						setError(
							err?.response?.data?.mensaje || err?.message || 'Error al cancelar',
						);
					}
				},
			});
			return;
		}

		if (action === 'marcar-llegada') {
			if (!puedeMarcarLlegada || !slot.idTurno) return;
			setError(null);
			try {
				const resp = await agendaService.marcarLlegada(mat, slot.idTurno);
				patchSlot(slot.idTurno, { horaLlegada: resp.horaLlegada ?? slot.horaLlegada });
			} catch (e: unknown) {
				const err = e as { response?: { data?: { mensaje?: string } }; message?: string };
				setError(err?.response?.data?.mensaje || err?.message || 'Error al marcar llegada');
			}
			return;
		}

		if (action === 'marcar-ingreso') {
			if (!puedeAtender || !slot.idTurno) return;
			setError(null);
			try {
				const resp = await agendaService.marcarIngreso(mat, slot.idTurno);
				patchSlot(slot.idTurno, { horaIngreso: resp.horaIngreso ?? slot.horaIngreso });
				if (slot.idTurno) {
					setCerrarModoEdicion(false);
					setCerrarSlot({
						...slot,
						horaIngreso: resp.horaIngreso ?? slot.horaIngreso,
					});
				}
			} catch (e: unknown) {
				const err = e as { response?: { data?: { mensaje?: string } }; message?: string };
				setError(err?.response?.data?.mensaje || err?.message || 'Error al marcar ingreso');
			}
			return;
		}

		if (action === 'llamar-pantalla') {
			setError(null);
			setSuccessCall(null);
			try {
				const resp = await agendaService.llamarPorPantalla(mat, slot.idTurno);
				setSuccessCall({
					paciente: resp.paciente || slot.pacienteNombre || 'paciente',
					displayPath: resp.displayPath,
					publicadoEnPantalla: resp.publicadoEnPantalla !== false,
					pantallasPublicadas: resp.pantallasPublicadas,
				});
				window.setTimeout(() => setSuccessCall(null), 8000);
			} catch (e: unknown) {
				const err = e as { response?: { data?: { mensaje?: string } }; message?: string };
				setError(err?.response?.data?.mensaje || err?.message || 'Error al llamar por pantalla');
			}
			return;
		}

		if (action === 'teleconsulta') {
			if (!puedeAtender || !slot.idTurno) return;
			window.open(`/dashboard/turnos/teleconsulta/${slot.idTurno}`, '_blank', 'noopener');
			return;
		}

		if (action === 'ver-detalle') {
			if (slot.idTurno) setDetalleTurnoId(slot.idTurno);
			return;
		}

		if (action === 'editar-atencion') {
			if (!puedeAtender || !slot.idTurno) return;
			setError(null);
			setCerrarModoEdicion(true);
			setCerrarSlot(slot);
			return;
		}

		if (action === 'atender' || action === 'cerrar') {
			if (!puedeAtender) return;
			setError(null);
			setCerrarModoEdicion(false);
			setCerrarSlot(slot);
			return;
		}

		if (action === 'borrar') {
			if (!puedeBorrarTurno || !slot.idTurno) return;
			const idTurno = slot.idTurno;
			const esSt = slot.esSobreturno || slot.tipoTurno === 1;
			setConfirmDialog({
				title: esSt ? 'Eliminar sobreturno' : 'Borrar turno',
				message: esSt
					? '¿Eliminar este sobreturno por completo?'
					: '¿Borrar este turno y liberar el cupo para otro paciente?',
				confirmLabel: esSt ? 'Eliminar' : 'Borrar',
				tone: 'danger',
				onConfirm: async () => {
					setError(null);
					try {
						await agendaService.borrarTurno(mat, idTurno);
						setConfirmDialog(null);
						refrescarAgenda();
					} catch (e: unknown) {
						const err = e as {
							response?: { data?: { mensaje?: string } };
							message?: string;
						};
						setConfirmDialog(null);
						setError(err?.response?.data?.mensaje || err?.message || 'Error al borrar');
					}
				},
			});
		}
	};

	const slotsDeJornada = useMemo(() => {
		const base =
			jornadas.length <= 1
				? todosSlots
				: todosSlots.filter((s) => (s.jornadaIndex ?? 0) === jornadaSel);
		return ordenarSlotsAgenda(base);
	}, [todosSlots, jornadas, jornadaSel]);

	const statsSlots = useMemo(() => {
		const counts: StatsAgenda = {
			total: slotsDeJornada.length,
			libres: 0,
			ocupados: 0,
			llegada: 0,
			ingreso: 0,
			atendido: 0,
			cancelado: 0,
		};
		for (const s of slotsDeJornada) {
			const c = categoriaSlot(s);
			if (c === 'LIBRES') counts.libres += 1;
			else if (c === 'OCUPADOS') counts.ocupados += 1;
			else if (c === 'LLEGADA') counts.llegada += 1;
			else if (c === 'INGRESO') counts.ingreso += 1;
			else if (c === 'ATENDIDO') counts.atendido += 1;
			else if (c === 'CANCELADO') counts.cancelado += 1;
		}
		return counts;
	}, [slotsDeJornada]);

	const slotsFiltrados = useMemo(() => {
		if (filtroSlots === 'TODOS') return slotsDeJornada;
		return slotsDeJornada.filter((s) => categoriaSlot(s) === filtroSlots);
	}, [slotsDeJornada, filtroSlots]);

	const servicioLabel = useMemo(() => {
		if (!servicioSel) return undefined;
		return (
			descServicioCatalogo(servicioParam || servicioSel, catalogoServicios) || servicioSel
		);
	}, [servicioSel, servicioParam, catalogoServicios]);

	const especialidadLabel = useMemo(() => {
		if (especialidadSel === '') return undefined;
		return descEspecialidadCatalogo(
			typeof especialidadSel === 'number' ? especialidadSel : Number(especialidadSel),
			catalogoEspecialidades,
		);
	}, [especialidadSel, catalogoEspecialidades]);

	const resumenServicioLabel = useMemo(() => {
		if (servicioLabel) return servicioLabel;
		const prof = profesionalAgenda;
		if (!prof) return undefined;
		return (
			descServicioCatalogo(prof.sector, catalogoServicios) ||
			descServicioCatalogo(prof.valorServicio, catalogoServicios) ||
			undefined
		);
	}, [servicioLabel, profesionalAgenda, catalogoServicios]);

	const resumenEspecialidadLabel = useMemo(() => {
		if (especialidadLabel) return especialidadLabel;
		return descEspecialidadCatalogo(
			profesionalAgenda?.especialidad,
			catalogoEspecialidades,
		);
	}, [especialidadLabel, profesionalAgenda, catalogoEspecialidades]);

	const nombreProfesionalSel = useMemo(() => {
		return (
			medicos.find((m) => m.matricula === matriculaSel)?.nombre ||
			profesionalAgenda?.nombre ||
			undefined
		);
	}, [medicos, matriculaSel, profesionalAgenda?.nombre]);

	const nombreProfesionalPlanilla = useMemo(() => {
		if (esMedico) {
			return (
				`${user?.nombre || ''} ${user?.apellido || ''}`.trim() ||
				nombreProfesionalSel ||
				undefined
			);
		}
		return nombreProfesionalSel;
	}, [esMedico, user?.nombre, user?.apellido, nombreProfesionalSel]);

	const abrirPlanillaTurnos = useCallback(async () => {
		setPlanillaPdfOpen(true);
		setPlanillaPdf((prev) => {
			if (prev.url) URL.revokeObjectURL(prev.url);
			return { busy: true, error: '', url: null, fileName: '' };
		});
		try {
			const sector =
				profesionalAgenda?.sector?.trim() ||
				todosSlots.find((s) => s.sector)?.sector ||
				'';
			const sectoresCat = await personalService.getSectoresCatalogo().catch(() => []);
			const sectorDescripciones: Record<string, string> = {};
			for (const s of sectoresCat) {
				const codigo = String(s.IdSector || '')
					.trim()
					.toUpperCase();
				const desc = String(s.Descripcion || '').trim();
				if (!codigo || !desc) continue;
				sectorDescripciones[codigo] = desc;
				if (codigo.length > 3) sectorDescripciones[codigo.slice(0, 3)] = desc;
			}
			for (const s of catalogoServicios) {
				const codigo = String(s.valor || '')
					.trim()
					.toUpperCase();
				const desc = String(s.descripcion || '').trim();
				if (!codigo || !desc || sectorDescripciones[codigo]) continue;
				sectorDescripciones[codigo] = desc;
			}
			const result = await previsualizarPDF(() =>
				generarPdfPlanillaTurnos({
					fechaIso,
					profesional: nombreProfesionalPlanilla,
					servicio: resumenServicioLabel,
					especialidad: resumenEspecialidadLabel,
					sector,
					sectorDescripciones,
					slots: todosSlots,
				}),
			);
			if (!result) {
				setPlanillaPdf({
					busy: false,
					error: 'No se pudo generar la planilla de turnos',
					url: null,
					fileName: '',
				});
				return;
			}
			setPlanillaPdf({
				busy: false,
				error: '',
				url: URL.createObjectURL(result.blob),
				fileName: result.fileName,
			});
		} catch (e: unknown) {
			const err = e as { response?: { data?: { mensaje?: string } }; message?: string };
			setPlanillaPdf({
				busy: false,
				error:
					err?.response?.data?.mensaje ||
					err?.message ||
					'Error al generar la planilla de turnos',
				url: null,
				fileName: '',
			});
		}
	}, [
		catalogoServicios,
		fechaIso,
		nombreProfesionalPlanilla,
		profesionalAgenda?.sector,
		resumenEspecialidadLabel,
		resumenServicioLabel,
		todosSlots,
	]);

	const tituloAgendaAdmin = useMemo(() => {
		const item = KPI_FILTROS.find((k) => k.id === filtroSlots);
		if (filtroSlots === 'TODOS') return 'Agenda del día';
		return item ? `Turnos: ${item.label.toLowerCase()}` : 'Agenda del día';
	}, [filtroSlots]);

	if (!puedeVer) {
		return (
			<div className={styles.page}>
				<p className={styles.warning}>No tenés permiso para ver la agenda de turnos.</p>
			</div>
		);
	}

	return (
		<div className={styles.page}>
			<div className={styles.layout}>
				<aside className={styles.aside}>
					<AgendaCalendar
						selected={selectedDate}
						onSelect={setSelectedDate}
						matricula={matriculaMedicoActiva}
						refreshToken={calendarioRefresh}
					/>
					{!esMedico && matriculaSel && !loadingSlots && (
						<AgendaResumenPanel
							fechaLabel={formatFechaLarga(selectedDate)}
							nombreProfesional={nombreProfesionalSel}
							servicioLabel={resumenServicioLabel}
							especialidadLabel={resumenEspecialidadLabel}
							stats={statsSlots}
						/>
					)}
					{esMedico && matriculaPropia && !loadingSlots && (
						<AgendaResumenPanel
							fechaLabel={formatFechaLarga(selectedDate)}
							nombreProfesional={
								`${user?.nombre || ''} ${user?.apellido || ''}`.trim() || undefined
							}
							stats={statsSlots}
						/>
					)}
					{(esMedico ? !!matriculaPropia : !!matriculaSel || !!recursoSel) && (
						<AgendaOtrasFunciones
							disabledPlanilla={loadingSlots}
							onPlanillaTurnos={abrirPlanillaTurnos}
						/>
					)}
				</aside>
				<div className={styles.main}>
					<div className={styles.mainCard}>
						<div className={styles.cardHeader}>
							<div className={styles.cardHeaderTop}>
								<div>
									<h1 className={styles.cardTitle}>Agenda de turnos</h1>
									<p className={styles.cardSubtitle}>
										{esMedico
											? `${user?.nombre || ''} ${user?.apellido || ''}`.trim() || 'Mi agenda'
											: puede('TURNOS.AGENDA.GESTIONAR')
												? 'Gestión completa de agendas'
												: 'Vista administrativa'}
									</p>
								</div>
							</div>
							<div className={styles.fechaSel}>📅 {formatFechaLarga(selectedDate)}</div>
							{esMedico && recursosAgenda.length > 0 && (
								<div style={{ marginTop: 8, maxWidth: 320 }}>
									<CustomSelect
										label='Ver agenda'
										name='recursoAgendaMedico'
										value={
											recursoSel
												? `${recursoSel.tipo}:${recursoSel.valor}`
												: ''
										}
										isLoading={false}
										onChange={(v) => {
											if (v === '' || v == null) {
												setRecursoSel(null);
												return;
											}
											const [tipo, ...rest] = String(v).split(':');
											const valor = rest.join(':');
											const found = recursosAgenda.find(
												(r) => r.tipo === tipo && r.valor === valor,
											);
											setRecursoSel(
												found || {
													tipo,
													valor,
													nombre: `${tipo} ${valor}`,
												},
											);
										}}
										options={[
											{ value: '', label: 'Mi agenda profesional' },
											...recursosAgenda.map((r) => ({
												value: `${r.tipo}:${r.valor}`,
												label: r.nombre,
											})),
										]}
									/>
								</div>
							)}
						</div>

						<div className={styles.cardBody}>
					<AgendaPacienteBusqueda />

					{error && <div className={styles.error}>{error}</div>}
					{successCall && (
						<div
							className={
								successCall.publicadoEnPantalla === false
									? styles.warning
									: styles.success
							}
						>
							<span>
								{successCall.publicadoEnPantalla === false
									? `Llamado registrado (${successCall.paciente}) — sector no visible en ninguna pantalla`
									: (
										<>
											Llamado en pantalla: <strong>{successCall.paciente}</strong>
											{(successCall.pantallasPublicadas ?? 0) > 1 && (
												<> ({successCall.pantallasPublicadas} pantallas)</>
											)}
										</>
									)}
							</span>
							{successCall.displayPath && (
								<a
									className={styles.successLink}
									href={successCall.displayPath}
									target="_blank"
									rel="noopener noreferrer"
								>
									Abrir pantalla del turnero
								</a>
							)}
						</div>
					)}
					{fechaPasada && (
						<div className={styles.warning}>
							Historial de consultas: podés ver los turnos de días anteriores. No se
							pueden asignar ni modificar turnos fuera del margen de 12 h tras
							medianoche.
						</div>
					)}
					{diaMotivo === 'feriado' && (
						<div className={styles.warning}>
							{diaMotivoLabel
								? `Feriado nacional: ${diaMotivoLabel}. No se asignan turnos.`
								: 'Feriado nacional. No se asignan turnos.'}
						</div>
					)}

					{/* ───────────────── Vista MÉDICO ───────────────── */}
					{esMedico && (
						<>
							{!matriculaPropia && (
								<div className={styles.warning}>
									Tu usuario no tiene matrícula asociada. Cerrá sesión y volvé a entrar.
								</div>
							)}

							<div className={styles.agendaSection}>
								<div
									key={fechaIso}
									className={`${styles.tableWrap} ${!loadingSlots ? styles.tableWrapEnter : ''}`}
								>
									<header className={styles.tableHeader}>
										<div className={styles.tableHeaderTop}>
											<span>Mi agenda del día</span>
											<div className={styles.tableHeaderActions}>
												{slotsFiltrados.length > 0 && (
													<span className={styles.badge}>{slotsFiltrados.length}</span>
												)}
												{puedeAgregarSobreturno ? (
													<button
														type='button'
														className={styles.headerActionBtn}
														onClick={abrirSobreturnoDia}
													>
														+ Agregar sobreturno
													</button>
												) : null}
											</div>
										</div>
									</header>
									{jornadas.length > 1 && (
										<div className={styles.jornadaTabs} role='tablist'>
											{jornadas.map((j) => (
												<button
													key={j.index}
													type='button'
													role='tab'
													aria-selected={jornadaSel === j.index}
													className={`${styles.jornadaTab} ${
														jornadaSel === j.index ? styles.jornadaTabActive : ''
													}`}
													onClick={() => setJornadaSel(j.index)}
												>
													{j.titulo || j.label}
												</button>
											))}
										</div>
									)}
									<AgendaKpis
										filtro={filtroSlots}
										onFiltro={setFiltroSlots}
										stats={statsSlots}
									/>
									{loadingSlots ? (
										<div className={styles.loading}>
											<span className={styles.spinner} aria-hidden /> Cargando…
										</div>
									) : slotsFiltrados.length === 0 ? (
										<AgendaEmptyState
											icon='📋'
											title={
												emptyFiltroCopy(filtroSlots)?.title ||
												(diaMotivo === 'feriado'
													? diaMotivoLabel
														? `Feriado: ${diaMotivoLabel}`
														: 'Feriado nacional'
													: diaMotivo === 'a_demanda'
														? 'Agenda a demanda'
														: diaMotivo === 'sin_horario'
															? 'Sin horario configurado'
															: 'Sin turnos en la agenda')
											}
											description={
												emptyFiltroCopy(filtroSlots)?.description ||
												(diaMotivo === 'feriado'
													? 'Este día no está disponible para turnos.'
													: diaMotivo === 'a_demanda'
														? 'Este profesional atiende a demanda (sin slots). Agregá sobreturnos con la hora que necesites.'
														: diaMotivo === 'sin_horario'
															? 'Este día no tiene grilla de turnos. Podés agregar un sobreturno igualmente.'
															: 'No hay cupos para esta fecha con el filtro actual.')
											}
											action={
												puedeAgregarSobreturno
													? {
															label: '+ Agregar sobreturno',
															onClick: abrirSobreturnoDia,
														}
													: undefined
											}
										/>
									) : (
										<table className={`${styles.table} ${styles.tableEnter} ${styles.tableWide}`}>
											<AgendaTurnoTablaHead />
											<tbody>
												{slotsFiltrados.map((s) => {
													const key = `${s.hora}-${s.sector}-${s.idTurno ?? 'n'}`;
													const libre = esLibre(s);
													const cancelado = esCancelado(s);
													const puedeMenu =
														!fechaPasada || (!libre && !cancelado && Boolean(s.idTurno));
													return (
														<AgendaTurnoTablaRow
															key={key}
															row={s}
															libre={libre}
															cancelado={cancelado}
															trClassName={claseFilaAgenda(styles, s, {
																libre,
																cancelado,
																esSobreturno: s.esSobreturno,
															})}
															onTrClick={(e) => {
																if (puedeMenu) abrirMenuSlot(e, s);
															}}
															trStyle={{
																cursor: puedeMenu ? 'pointer' : 'default',
															}}
															badgeEstado={<BadgeEstadoSlot s={s} />}
														/>
													);
												})}
											</tbody>
										</table>
									)}
								</div>
							</div>
						</>
					)}

					{/* ───────── Vista ADMIN / ADMINISTRATIVO ───────── */}
					{!esMedico && (
						<>
							<div className={styles.filtersBar}>
								<CustomSelect
									label='Servicio'
									name='servicioAgenda'
									value={servicioSel}
									isLoading={loadingCatalogos}
									onChange={(v) => {
										setServicioSel(String(v || ''));
										setMatriculaSel(null);
									}}
									options={[
										{ value: '', label: 'Todos los servicios' },
										...catalogoServicios.map((s) => ({
											value: s.valor,
											label: s.descripcion || s.valor,
										})),
									]}
								/>
								<CustomSelect
									label='Especialidad'
									name='especialidadAgenda'
									value={especialidadSel === '' ? '' : especialidadSel}
									isLoading={loadingCatalogos}
									onChange={(v) => {
										const n = v === '' || v == null ? '' : Number(v);
										setEspecialidadSel(n);
										setMatriculaSel(null);
									}}
									options={[
										{ value: '', label: 'Todas las especialidades' },
										...catalogoEspecialidades.map((e) => ({
											value: e.valor,
											label: e.descripcion || String(e.valor),
										})),
									]}
								/>
								<CustomSelect
									label='Profesional'
									name='medicoAgenda'
									value={matriculaSel ?? ''}
									isLoading={loadingMedicos}
									onChange={(v) => {
										setRecursoSel(null);
										if (v === '' || v == null) setMatriculaSel(null);
										else setMatriculaSel(Number(v));
									}}
									options={opcionesMedicos}
								/>
								{recursosAgenda.length > 0 && (
									<CustomSelect
										label='Agenda sector / servicio'
										name='recursoAgenda'
										value={
											recursoSel
												? `${recursoSel.tipo}:${recursoSel.valor}`
												: ''
										}
										isLoading={false}
										onChange={(v) => {
											if (v === '' || v == null) {
												setRecursoSel(null);
												return;
											}
											const [tipo, ...rest] = String(v).split(':');
											const valor = rest.join(':');
											const found = recursosAgenda.find(
												(r) => r.tipo === tipo && r.valor === valor,
											);
											setMatriculaSel(null);
											setRecursoSel(
												found || {
													tipo,
													valor,
													nombre: `${tipo} ${valor}`,
												},
											);
										}}
										options={[
											{ value: '', label: '— Usar profesional —' },
											...recursosAgenda.map((r) => ({
												value: `${r.tipo}:${r.valor}`,
												label: r.nombre,
											})),
										]}
									/>
								)}
							</div>

							{(matriculaSel || recursoSel) && (
								<AgendaKpis
									filtro={filtroSlots}
									onFiltro={setFiltroSlots}
									stats={statsSlots}
								/>
							)}

							<div className={styles.agendaSection}>
								<div
									key={
										recursoSel
											? `R-${recursoSel.tipo}-${recursoSel.valor}-${fechaIso}-${filtroSlots}`
											: matriculaSel
												? `${matriculaSel}-${fechaIso}-${filtroSlots}-${jornadaSel}`
												: 'sin-profesional'
									}
									className={`${styles.tableWrap} ${!loadingSlots ? styles.tableWrapEnter : ''}`}
								>
									<header className={styles.tableHeader}>
										<div className={styles.tableHeaderTop}>
											<span>{tituloAgendaAdmin}</span>
											<div className={styles.tableHeaderActions}>
												{matriculaSel && slotsFiltrados.length > 0 && (
													<span className={styles.badge}>{slotsFiltrados.length}</span>
												)}
												{puedeAgregarSobreturno && matriculaSel ? (
													<button
														type='button'
														className={styles.headerActionBtn}
														onClick={abrirSobreturnoDia}
													>
														+ Agregar sobreturno
													</button>
												) : null}
											</div>
										</div>
										{jornadas.length > 1 && (
											<div className={styles.jornadaTabs} role='tablist'>
												{jornadas.map((j) => (
													<button
														key={j.index}
														type='button'
														role='tab'
														aria-selected={jornadaSel === j.index}
														className={`${styles.jornadaTab} ${
															jornadaSel === j.index ? styles.jornadaTabActive : ''
														}`}
														onClick={() => setJornadaSel(j.index)}
													>
														{j.titulo}
													</button>
												))}
											</div>
										)}
									</header>
									{!(matriculaSel || recursoSel) ? (
										<AgendaEmptyState
											icon="👨‍⚕️"
											title="Seleccioná un profesional"
											description="Elegí servicio, especialidad y profesional en los filtros de arriba para ver la agenda del día, asignar turnos y gestionar cupos."
										/>
									) : loadingSlots ? (
										<div className={styles.loading}>
											<span className={styles.spinner} aria-hidden /> Cargando…
										</div>
									) : slotsFiltrados.length === 0 ? (
										<AgendaEmptyState
											compact
											icon='📅'
											title={
												emptyFiltroCopy(filtroSlots)?.title ||
												(diaMotivo === 'feriado'
													? diaMotivoLabel
														? `Feriado: ${diaMotivoLabel}`
														: 'Feriado nacional'
													: diaMotivo === 'a_demanda'
														? 'Agenda a demanda'
														: diaMotivo === 'sin_horario'
															? 'Sin horario configurado'
															: 'Sin turnos en la agenda')
											}
											description={
												emptyFiltroCopy(filtroSlots)?.description ||
												(diaMotivo === 'feriado'
													? 'Este día no está disponible para turnos.'
													: diaMotivo === 'a_demanda'
														? 'Este profesional atiende a demanda (sin slots). Agregá sobreturnos con la hora que necesites.'
														: diaMotivo === 'sin_horario'
															? 'Este profesional no tiene grilla ese día. Podés agregar un sobreturno.'
															: 'Este profesional no tiene turnos generados para la fecha seleccionada.')
											}
											action={
												puedeAgregarSobreturno && matriculaSel
													? {
															label: '+ Agregar sobreturno',
															onClick: abrirSobreturnoDia,
														}
													: undefined
											}
										/>
									) : (
										<table className={`${styles.table} ${styles.tableEnter} ${styles.tableWide}`}>
											<AgendaTurnoTablaHead />
											<tbody>
												{slotsFiltrados.map((s) => {
													const key = `${s.hora}-${s.sector}-${s.idTurno ?? 'n'}`;
													const libre = esLibre(s);
													const cancelado = esCancelado(s);
													const puedeMenu =
														!fechaPasada || (!libre && !cancelado && Boolean(s.idTurno));
													return (
														<AgendaTurnoTablaRow
															key={key}
															row={s}
															libre={libre}
															cancelado={cancelado}
															trClassName={claseFilaAgenda(styles, s, {
																libre,
																cancelado,
																esSobreturno: s.esSobreturno,
															})}
															onTrClick={(e) => {
																if (puedeMenu) abrirMenuSlot(e, s);
															}}
															trStyle={{
																cursor: puedeMenu ? 'pointer' : 'default',
															}}
															badgeEstado={<BadgeEstadoSlot s={s} />}
														/>
													);
												})}
											</tbody>
										</table>
									)}
								</div>
							</div>
						</>
					)}
						</div>
					</div>
				</div>
			</div>

			<SlotTurnoMenu
				open={!!slotMenu}
				x={slotMenu?.x ?? 0}
				y={slotMenu?.y ?? 0}
				slot={slotMenu?.slot ?? null}
				puedeBorrar={puedeBorrarTurno}
				puedeRacEnfermeria={puedeRacEnfermeria}
				puedeMarcarLlegada={puedeMarcarLlegada}
				puedeAtender={puedeAtender}
				soloHistorial={fechaPasada}
				onClose={() => setSlotMenu(null)}
				onAction={handleAccionSlot}
			/>

			<ConfirmDialog
				open={!!confirmDialog}
				title={confirmDialog?.title ?? ''}
				message={confirmDialog?.message ?? ''}
				confirmLabel={confirmDialog?.confirmLabel ?? 'Confirmar'}
				tone={confirmDialog?.tone ?? 'default'}
				busy={confirmBusy}
				onCancel={() => {
					if (!confirmBusy) setConfirmDialog(null);
				}}
				onConfirm={async () => {
					if (!confirmDialog) return;
					setConfirmBusy(true);
					try {
						await confirmDialog.onConfirm();
					} finally {
						setConfirmBusy(false);
					}
				}}
			/>

			<AtencionTurnoModal
				open={!!cerrarSlot && !!matriculaMedicoActiva}
				matricula={matriculaMedicoActiva || 0}
				fechaTurno={fechaIso}
				turno={
					cerrarSlot
						? {
								idTurno: cerrarSlot.idTurno ?? 0,
								idPaciente: cerrarSlot.idPaciente,
								pacienteNombre: cerrarSlot.pacienteNombre,
								numeroDocumento: cerrarSlot.numeroDocumento,
								sector: cerrarSlot.sector,
								hora: cerrarSlot.hora,
								fecha: fechaIso,
								observaciones: cerrarSlot.observaciones,
								cobertura: cerrarSlot.cobertura,
								horaLlegada: cerrarSlot.horaLlegada,
								horaIngreso: cerrarSlot.horaIngreso,
								horaSalida: cerrarSlot.horaSalida,
								idClasificacionTriage: cerrarSlot.idClasificacionTriage,
								racControles: cerrarSlot.racControles,
								racMedicacion: cerrarSlot.racMedicacion,
							}
						: null
				}
				onClose={() => {
					setCerrarSlot(null);
					setCerrarModoEdicion(false);
					refrescarAgenda();
				}}
				onCerrado={() => {
					setCerrarSlot(null);
					setCerrarModoEdicion(false);
					refrescarAgenda();
				}}
				onRacChanged={(patch) => {
					if (cerrarSlot?.idTurno) patchSlot(cerrarSlot.idTurno, patch);
				}}
				modoEdicion={cerrarModoEdicion}
			/>

			<DetalleTurnoModal
				open={detalleTurnoId != null}
				idTurno={detalleTurnoId}
				onClose={() => setDetalleTurnoId(null)}
				onEditar={(id) => {
					const slot =
						todosSlots.find((s) => s.idTurno === id) ||
						cerrarSlot ||
						({
							idTurno: id,
							hora: '',
							sector: '',
							estado: 'ATENDIDO',
						} as AgendaSlot);
					setDetalleTurnoId(null);
					setCerrarModoEdicion(true);
					setCerrarSlot(slot);
				}}
			/>

			<AsignarTurnoModal
				open={!!modalSlot && !!matriculaMedicoActiva && !fechaPasada}
				modo={modalModo}
				matricula={matriculaMedicoActiva || 0}
				fecha={fechaIso}
				slot={modalSlot}
				profesional={profesionalAgenda}
				onClose={() => setModalSlot(null)}
				onAssigned={refrescarAgenda}
			/>

			<PdfPreviewDialog
				open={ticketPdfOpen}
				onClose={cerrarTicketPdf}
				title="Ticket de turno"
				busy={ticketPdf.busy}
				error={ticketPdf.error}
				url={ticketPdf.url}
				fileName={ticketPdf.fileName || 'ticket-turno.pdf'}
				zoomPercent={150}
			/>

			<PdfPreviewDialog
				open={planillaPdfOpen}
				onClose={cerrarPlanillaPdf}
				title="Planilla de turnos"
				busy={planillaPdf.busy}
				error={planillaPdf.error}
				url={planillaPdf.url}
				fileName={planillaPdf.fileName || 'planilla-turnos.pdf'}
				fitWidth
			/>
		</div>
	);
}

export default function AgendaPage() {
	return (
		<Suspense
			fallback={
				<div className={styles.page}>
					<div className={styles.loading}>Cargando agenda…</div>
				</div>
			}
		>
			<AgendaPageContent />
		</Suspense>
	);
}
