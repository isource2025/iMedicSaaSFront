'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { agendaService, type AgendaSlot, type DiagnosticoCie10, type PracticaFacturacion, type TipoPedidoEstudio } from '@/app/services/agendaService';
import RacEnfermeriaModal from '@/app/components/Agenda/RacEnfermeriaModal';
import AgendaAdjuntosTab from '@/app/components/Agenda/AgendaAdjuntosTab';
import TipoPedidoEstudioPicker from '@/app/components/Agenda/TipoPedidoEstudioPicker';
import PracticaFacturacionPicker from '@/app/components/Agenda/PracticaFacturacionPicker';
import { TRIAGE_META } from '@/app/components/Agenda/AgendaTurnoTablaCeldas';
import HistorialPacienteDrawer from '@/app/components/Agenda/HistorialPacienteDrawer';
import CustomSelect from '@/app/components/Patients/AddPatient/LoadingSelect';
import AutoResizeTextarea from '@/app/components/UI/AutoResizeTextarea';
import { useModalLayer } from '@/app/hooks/useModalLayer';
import { usePermiso } from '@/app/hooks/usePermiso';
import { usePacienteHistorial } from '@/app/hooks/usePacienteHistorial';
import { useSectoresReceptor } from '@/app/hooks/useSectoresReceptor';
import { resolveReceptorPorTipo, sectorCoincideServicio } from '@/app/utils/resolveSectorReceptor';
import styles from './AtencionTurnoModal.module.css';

/** Prefijo (primeros 2 dígitos) del código de práctica, para filtrar servicio destino. */
function prefijoPractica(idPractica: number | string | null | undefined): string {
	const s = String(idPractica ?? '').replace(/\D/g, '');
	return s.slice(0, 2);
}

const URGENCIA_OPCIONES = [
	{ value: 'Normal', label: 'Normal' },
	{ value: 'Medio', label: 'Medio' },
	{ value: 'Urgente', label: 'Urgente' },
];

/** Paleta para diferenciar visualmente cada estudio/procedimiento cargado. */
const ITEM_COLORS = [
	'#0083a9',
	'#7c3aed',
	'#db2777',
	'#ea580c',
	'#16a34a',
	'#0891b2',
	'#ca8a04',
	'#4f46e5',
];

function colorPorIndice(i: number): string {
	return ITEM_COLORS[i % ITEM_COLORS.length];
}

function inicialesEstudio(desc: string): string {
	const palabras = String(desc || '')
		.trim()
		.split(/\s+/)
		.filter(Boolean);
	if (palabras.length === 0) return '?';
	if (palabras.length === 1) return palabras[0].slice(0, 2).toUpperCase();
	return (palabras[0][0] + palabras[1][0]).toUpperCase();
}

/** Extrae código CIE-10 de texto libre o "J00 — descripción". */
function codigoCieDesdeTexto(raw: string): string | null {
	const t = String(raw || '').trim();
	if (!t) return null;
	const m = t.match(/^([A-Za-z]\d{2}(?:\.\d{1,4})?|[A-Za-z]\d{2}\d{0,4})\b/);
	return m ? m[1].toUpperCase() : null;
}

function etiquetaDiagnostico(d: DiagnosticoCie10): string {
	return `${d.codigo} — ${d.descripcion}`;
}

function mismoDiagnostico(a: DiagnosticoCie10 | null, term: string): boolean {
	if (!a?.codigo) return false;
	const t = term.trim();
	return (
		t === a.codigo ||
		t === etiquetaDiagnostico(a) ||
		t.toUpperCase().startsWith(`${a.codigo.toUpperCase()} —`) ||
		t.toUpperCase().startsWith(`${a.codigo.toUpperCase()} -`)
	);
}

/** Elige el match exacto por código, o el único resultado si hay uno. */
function pickDiagnostico(
	rows: DiagnosticoCie10[],
	term: string,
): DiagnosticoCie10 | null {
	if (!rows.length) return null;
	const codigo = codigoCieDesdeTexto(term);
	if (codigo) {
		const exact = rows.find(
			(d) => String(d.codigo || '').trim().toUpperCase() === codigo,
		);
		if (exact) return exact;
	}
	if (rows.length === 1) return rows[0];
	return null;
}

interface TurnoAtencion {
	idTurno: number;
	idPaciente?: number | null;
	pacienteNombre?: string | null;
	numeroDocumento?: number | string | null;
	sector?: string | null;
	hora?: string | null;
	fecha?: string | null;
	observaciones?: string | null;
	cobertura?: string | null;
	horaLlegada?: string | null;
	horaIngreso?: string | null;
	horaSalida?: string | null;
	idClasificacionTriage?: number | null;
	racControles?: unknown;
	racMedicacion?: unknown;
}

interface Props {
	open: boolean;
	matricula: number;
	fechaTurno: string;
	turno: TurnoAtencion | null;
	onClose: () => void;
	onCerrado: () => void;
	/** Cambios RAC (triage, etc.) para reflejar en la grilla sin esperar al cierre. */
	onRacChanged?: (patch: { idClasificacionTriage?: number | null }) => void;
	/** Reabre atención finalizada para editar/agregar (solo quien cerró, 24 h). */
	modoEdicion?: boolean;
}

type WizardStep = 'rac' | 'hc' | 'estudios' | 'interconsultas' | 'procedimientos' | 'adjuntos';

interface ProcedimientoItem {
	key: string;
	practica: PracticaFacturacion;
}

interface PedidoEstudioItem {
	key: string;
	tipo: TipoPedidoEstudio;
	notas: string;
	estadoUrgencia: 'Normal' | 'Urgente' | 'Medio';
	idSectorReceptor: string;
}

interface PedidoInterconsultaItem {
	key: string;
	idSectorReceptor: string;
	motivo: string;
	estadoUrgencia: 'Normal' | 'Urgente' | 'Medio';
}

let itemKeySeq = 0;
function nextItemKey() {
	itemKeySeq += 1;
	return `item-${itemKeySeq}`;
}

const STEPS: { id: WizardStep; label: string; short: string }[] = [
	{ id: 'rac', label: 'RAC', short: 'RAC' },
	{ id: 'hc', label: 'Historia clínica', short: 'HC' },
	{ id: 'procedimientos', label: 'Procedimientos', short: 'Proc.' },
	{ id: 'estudios', label: 'Solicitud de Estudios', short: 'Estudios' },
	{ id: 'interconsultas', label: 'Interconsultas', short: 'Interc.' },
	{ id: 'adjuntos', label: 'Adjuntos', short: 'Adj.' },
];

export default function AtencionTurnoModal({
	open,
	matricula,
	fechaTurno,
	turno,
	onClose,
	onCerrado,
	onRacChanged,
	modoEdicion = false,
}: Props) {
	const mounted = useModalLayer(open);
	const [stepIndex, setStepIndex] = useState(0);
	const [loadingRac, setLoadingRac] = useState(false);
	const [loadingEdicion, setLoadingEdicion] = useState(false);
	const [resumenExistente, setResumenExistente] = useState<{
		procedimientos: number;
		estudios: number;
		venceEn: string | null;
	} | null>(null);
	const [racResumen, setRacResumen] = useState<{
		triage?: number | null;
		ultimoControl?: string | null;
	} | null>(null);

	const [motivo, setMotivo] = useState('');
	const [enfermedadActual, setEnfermedadActual] = useState('');
	const [diagTerm, setDiagTerm] = useState('');
	const [diagResults, setDiagResults] = useState<DiagnosticoCie10[]>([]);
	const [diagSel, setDiagSel] = useState<DiagnosticoCie10 | null>(null);
	const [diagLoading, setDiagLoading] = useState(false);

	const [procedimientos, setProcedimientos] = useState<ProcedimientoItem[]>([]);
	const [pedidosEstudios, setPedidosEstudios] = useState<PedidoEstudioItem[]>([]);
	const [estudioRepetido, setEstudioRepetido] = useState<string | null>(null);
	const [pedidosInterconsultas, setPedidosInterconsultas] = useState<PedidoInterconsultaItem[]>([]);
	const [icDestinoDraft, setIcDestinoDraft] = useState('');
	const [icMotivoDraft, setIcMotivoDraft] = useState('');
	const [icUrgenciaDraft, setIcUrgenciaDraft] = useState<'Normal' | 'Urgente' | 'Medio'>('Normal');
	const { servicios: serviciosDestino, loading: loadingServicios } = useSectoresReceptor({
		enabled: open,
		force: open,
	});

	const [visited, setVisited] = useState<Record<WizardStep, boolean>>({
		rac: false,
		hc: false,
		estudios: false,
		interconsultas: false,
		procedimientos: false,
		adjuntos: false,
	});

	const [uploadingAdj, setUploadingAdj] = useState(false);
	const [racEditing, setRacEditing] = useState(false);
	const [confirmNav, setConfirmNav] = useState<{
		action: () => void;
		message: string;
	} | null>(null);

	const [submitting, setSubmitting] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [validacionErrores, setValidacionErrores] = useState<
		{ step: WizardStep; label: string }[] | null
	>(null);
	/** Pasos ya abandonados con faltantes obligatorios → aviso en el wizard. */
	const [stepWarnings, setStepWarnings] = useState<Partial<Record<WizardStep, string[]>>>(
		{},
	);

	const { puede, loaded: permisosLoaded } = usePermiso();
	const puedeVerHistorial = permisosLoaded && puede('ADMISION.BUSQUEDA.VER');
	const [historialOpen, setHistorialOpen] = useState(false);
	const historial = usePacienteHistorial({
		enabled: open && Boolean(turno?.idTurno) && puedeVerHistorial,
		idPaciente: turno?.idPaciente,
		numeroDocumento: turno?.numeroDocumento,
		pacienteNombre: turno?.pacienteNombre,
	});

	const step = STEPS[stepIndex]?.id ?? 'rac';
	const isFirst = stepIndex === 0;
	const isLast = stepIndex === STEPS.length - 1;

	useEffect(() => {
		if (step !== 'rac') setRacEditing(false);
	}, [step]);
	const bodyRef = useRef<HTMLDivElement>(null);
	const motivoRef = useRef<HTMLTextAreaElement>(null);

	/** Posiciona el teclado en el primer campo de texto del paso. */
	useEffect(() => {
		if (!open || loadingEdicion || step === 'rac' || step === 'adjuntos') return;
		const focusFirst = () => {
			if (step === 'hc') {
				motivoRef.current?.focus({ preventScroll: true });
				return;
			}
			const root = bodyRef.current;
			if (!root) return;
			// Preferir textarea / input de texto al inicio del paso (pickers, motivo, etc.).
			const el = root.querySelector<HTMLElement>(
				'textarea:not([disabled]), input[type="text"]:not([disabled]), input:not([type]):not([disabled])',
			);
			el?.focus({ preventScroll: true });
		};
		const t = window.setTimeout(focusFirst, 80);
		return () => window.clearTimeout(t);
	}, [open, step, stepIndex, loadingEdicion]);

	const racSlot = useMemo((): AgendaSlot | null => {
		if (!turno?.idTurno) return null;
		return {
			hora: turno.hora || '',
			sector: turno.sector || '',
			estado: 'OCUPADO',
			idTurno: turno.idTurno,
			pacienteNombre: turno.pacienteNombre,
			numeroDocumento:
				turno.numeroDocumento != null ? Number(turno.numeroDocumento) : null,
			observaciones: turno.observaciones,
		};
	}, [turno]);

	useEffect(() => {
		if (!open || !turno?.idTurno) return;
		setStepIndex(0);
		setHistorialOpen(false);
		setMotivo('');
		setEnfermedadActual('');
		setDiagTerm('');
		setDiagResults([]);
		setDiagSel(null);
		setProcedimientos([]);
		setPedidosEstudios([]);
		setEstudioRepetido(null);
		setPedidosInterconsultas([]);
		setIcDestinoDraft('');
		setIcMotivoDraft('');
		setIcUrgenciaDraft('Normal');
		setError(null);
		setResumenExistente(null);
		setValidacionErrores(null);
		setStepWarnings({});
		setVisited({
			rac: false,
			hc: false,
			estudios: false,
			interconsultas: false,
			procedimientos: false,
			adjuntos: false,
		});
		setLoadingRac(true);
		agendaService
			.getRacTurno(turno.idTurno)
			.then((rac) => {
				setRacResumen({
					triage: rac?.turno?.idClasificacionTriage ?? null,
					ultimoControl: rac?.controles?.[0]
						? `${rac.controles[0].FechaControl ?? ''} ${rac.controles[0].HoraControl ?? ''}`.trim()
						: null,
				});
			})
			.catch(() => setRacResumen(null))
			.finally(() => setLoadingRac(false));

		if (!modoEdicion) return;
		let cancel = false;
		setLoadingEdicion(true);
		agendaService
			.getDetalleAtencionTurno(turno.idTurno)
			.then((det) => {
				if (cancel) return;
				const ed = det.edicionPostCierre;
				if (!ed?.puedeEditar) {
					setError(
						ed?.motivoBloqueo ||
							'Solo quien finalizó la atención puede editarla dentro de las 24 horas',
					);
					return;
				}
				if (det.hc) {
					setMotivo(det.hc.motivoConsulta || '');
					setEnfermedadActual(det.hc.enfermedadActual || '');
				}
				if (det.diagnostico?.codigo) {
					setDiagSel({
						codigo: det.diagnostico.codigo,
						descripcion: det.diagnostico.descripcion || '',
						valor: 0,
					});
					setDiagTerm(
						`${det.diagnostico.codigo}${
							det.diagnostico.descripcion ? ` — ${det.diagnostico.descripcion}` : ''
						}`,
					);
				}
				setResumenExistente({
					procedimientos: det.procedimientosRealizados?.length || 0,
					estudios: det.pedidosEstudios?.length || 0,
					venceEn: ed.venceEn,
				});
				setVisited({
					rac: true,
					hc: true,
					estudios: true,
					interconsultas: true,
					procedimientos: true,
					adjuntos: true,
				});
			})
			.catch((e: unknown) => {
				if (cancel) return;
				const err = e as { response?: { data?: { mensaje?: string } }; message?: string };
				setError(
					err?.response?.data?.mensaje ||
						err?.message ||
						'No se pudo cargar la atención para editar',
				);
			})
			.finally(() => {
				if (!cancel) setLoadingEdicion(false);
			});
		return () => {
			cancel = true;
		};
	}, [open, turno?.idTurno, modoEdicion]);

	useEffect(() => {
		if (!open) return;
		setVisited((v) => ({ ...v, [step]: true }));
	}, [open, step]);

	useEffect(() => {
		if (step !== 'adjuntos') setUploadingAdj(false);
	}, [step]);

	useEffect(() => {
		const t = diagTerm.trim();
		if (diagSel && mismoDiagnostico(diagSel, t)) {
			setDiagResults([]);
			setDiagLoading(false);
			return;
		}
		if (t.length < 2) {
			setDiagResults([]);
			return;
		}
		// Si el usuario pegó "J00 — …", buscar solo por el código CIE.
		const q = codigoCieDesdeTexto(t) || t;
		let cancel = false;
		setDiagLoading(true);
		const handle = setTimeout(async () => {
			try {
				const rows = await agendaService.buscarDiagnosticos(q, 25);
				if (cancel) return;
				setDiagResults(rows);
				const auto = pickDiagnostico(rows, t);
				// Auto-selecciona solo match exacto de código (evita elegir de más).
				if (auto && codigoCieDesdeTexto(t)) {
					const codigoTerm = codigoCieDesdeTexto(t)!;
					if (
						String(auto.codigo || '').trim().toUpperCase() === codigoTerm
					) {
						setDiagSel(auto);
						setDiagTerm(etiquetaDiagnostico(auto));
						setDiagResults([]);
					}
				}
			} catch {
				if (!cancel) setDiagResults([]);
			} finally {
				if (!cancel) setDiagLoading(false);
			}
		}, 280);
		return () => {
			cancel = true;
			clearTimeout(handle);
		};
	}, [diagTerm, diagSel]);

	// Auto-selecciona el servicio destino cuando la práctica tiene un único servicio posible
	useEffect(() => {
		if (loadingServicios || serviciosDestino.length === 0) return;
		setPedidosEstudios((prev) => {
			let changed = false;
			const next = prev.map((p) => {
				if (p.idSectorReceptor) return p;
				const auto = resolveReceptorPorTipo(p.tipo, serviciosDestino);
				if (auto) {
					changed = true;
					return { ...p, idSectorReceptor: auto };
				}
				return p;
			});
			return changed ? next : prev;
		});
	}, [pedidosEstudios, serviciosDestino, loadingServicios]);

	const pedidosEstudiosIncompletos = pedidosEstudios.some((p) => !p.idSectorReceptor.trim());
	const pedidosInterconsultasIncompletos = pedidosInterconsultas.some(
		(p) => !p.idSectorReceptor.trim() || !p.motivo.trim(),
	);

	const stepComplete = useMemo(() => {
		const hcOk =
			motivo.trim().length > 0 &&
			enfermedadActual.trim().length > 0 &&
			Boolean(diagSel);
		return {
			rac: visited.rac,
			hc: hcOk,
			estudios: visited.estudios && !pedidosEstudiosIncompletos,
			interconsultas: visited.interconsultas && !pedidosInterconsultasIncompletos,
			procedimientos: visited.procedimientos,
			adjuntos: visited.adjuntos,
		};
	}, [
		visited,
		motivo,
		enfermedadActual,
		diagSel,
		pedidosEstudiosIncompletos,
		pedidosInterconsultasIncompletos,
	]);

	const faltantesDePaso = useCallback(
		(id: WizardStep): string[] => {
			if (id === 'hc') {
				const f: string[] = [];
				if (!motivo.trim()) f.push('Falta motivo');
				if (!enfermedadActual.trim()) f.push('Falta enfermedad actual');
				if (!diagSel?.codigo?.trim()) f.push('Falta diagnóstico');
				return f;
			}
			if (id === 'estudios' && pedidosEstudiosIncompletos) {
				return ['Falta destino en estudios'];
			}
			if (id === 'interconsultas' && pedidosInterconsultasIncompletos) {
				return ['Falta destino o motivo'];
			}
			return [];
		},
		[
			motivo,
			enfermedadActual,
			diagSel,
			pedidosEstudiosIncompletos,
			pedidosInterconsultasIncompletos,
		],
	);

	useEffect(() => {
		setStepWarnings((prev) => {
			const keys = Object.keys(prev) as WizardStep[];
			if (keys.length === 0) return prev;
			let changed = false;
			const next = { ...prev };
			for (const id of keys) {
				const miss = faltantesDePaso(id);
				if (miss.length === 0) {
					delete next[id];
					changed = true;
				} else if (miss.join('|') !== (prev[id] || []).join('|')) {
					next[id] = miss;
					changed = true;
				}
			}
			return changed ? next : prev;
		});
	}, [faltantesDePaso]);

	const guardNav = useCallback(
		(action: () => void, message = 'Hay un archivo subiéndose. Si continúa, la carga se interrumpirá.') => {
			if (uploadingAdj && step === 'adjuntos') {
				setConfirmNav({ action, message });
				return;
			}
			action();
		},
		[uploadingAdj, step],
	);

	const goTo = (idx: number) => {
		if (idx < 0 || idx >= STEPS.length) return;
		const leaving = STEPS[stepIndex]?.id;
		if (leaving && idx !== stepIndex) {
			const miss = faltantesDePaso(leaving);
			setStepWarnings((prev) => {
				const next = { ...prev };
				if (miss.length > 0) next[leaving] = miss;
				else delete next[leaving];
				return next;
			});
		}
		setStepIndex(idx);
	};

	const goNext = () => {
		if (!isLast) goTo(stepIndex + 1);
	};

	const goPrev = () => {
		if (!isFirst) goTo(stepIndex - 1);
	};

	const handleClose = () => {
		guardNav(onClose, 'Hay un archivo subiéndose. Si cierra, la carga se interrumpirá.');
	};

	const handleNext = () => {
		guardNav(goNext);
	};

	const handlePrev = () => {
		guardNav(goPrev);
	};

	const handleStepClick = (idx: number) => {
		if (idx === stepIndex) return;
		guardNav(() => goTo(idx));
	};

	const cerrarTurno = async (diagOverride?: DiagnosticoCie10 | null) => {
		const diag = diagOverride ?? diagSel;
		if (!turno?.idTurno || !diag?.codigo?.trim()) return;
		setSubmitting(true);
		setError(null);
		const payload = {
			diagnostico: diag.codigo.trim(),
			hci: {
				motivoConsulta: motivo.trim(),
				enfermedadActual: enfermedadActual.trim(),
			},
			procedimientos: procedimientos.map((p) => ({
				idPractica: p.practica.idPractica,
				tipoPractica: p.practica.tipoPractica,
			})),
			pedidosEstudios: pedidosEstudios.map((p) => ({
				idTipoPedido: p.tipo.idTipoPedido,
				idPractica: p.tipo.idPractica,
				idSectorReceptor: p.idSectorReceptor.trim(),
				notas: p.notas.trim() || undefined,
				estadoUrgencia: p.estadoUrgencia,
			})),
			pedidosInterconsultas: pedidosInterconsultas.map((p) => ({
				idSectorReceptor: p.idSectorReceptor.trim(),
				motivo: p.motivo.trim(),
				estadoUrgencia: p.estadoUrgencia,
			})),
		};
		try {
			if (modoEdicion) {
				await agendaService.actualizarAtencionPostCierre(matricula, turno.idTurno, payload);
			} else {
				await agendaService.cerrarTurno(matricula, turno.idTurno, payload);
			}
			onCerrado();
			onClose();
		} catch (e: unknown) {
			const err = e as {
				response?: { data?: { mensaje?: string } };
				message?: string;
			};
			setError(
				err?.response?.data?.mensaje ||
					err?.message ||
					(modoEdicion ? 'Error al guardar la atención' : 'Error al finalizar la atención'),
			);
		} finally {
			setSubmitting(false);
		}
	};

	const resolverDiagnostico = async (): Promise<DiagnosticoCie10 | null> => {
		if (diagSel?.codigo?.trim()) return diagSel;
		const term = diagTerm.trim();
		if (term.length < 2) return null;
		const q = codigoCieDesdeTexto(term) || term;
		try {
			const rows = await agendaService.buscarDiagnosticos(q, 25);
			const pick = pickDiagnostico(rows, term);
			if (pick) {
				setDiagSel(pick);
				setDiagTerm(etiquetaDiagnostico(pick));
				setDiagResults([]);
				return pick;
			}
		} catch {
			/* validación reportará el faltante */
		}
		return null;
	};

	const validarCierre = (
		diag: DiagnosticoCie10 | null = diagSel,
	): { step: WizardStep; label: string }[] => {
		const errs: { step: WizardStep; label: string }[] = [];
		if (!motivo.trim()) errs.push({ step: 'hc', label: 'Motivo de consulta' });
		if (!enfermedadActual.trim())
			errs.push({ step: 'hc', label: 'Enfermedad actual' });
		if (!diag?.codigo?.trim())
			errs.push({ step: 'hc', label: 'Diagnóstico CIE-10' });
		if (pedidosEstudiosIncompletos)
			errs.push({
				step: 'estudios',
				label: 'Servicio destino en la solicitud de estudios',
			});
		if (pedidosInterconsultasIncompletos)
			errs.push({
				step: 'interconsultas',
				label: 'Servicio destino y motivo en interconsultas',
			});
		return errs;
	};

	const handleCerrar = () => {
		guardNav(() => {
			void (async () => {
				const diag = await resolverDiagnostico();
				const errs = validarCierre(diag);
				if (errs.length > 0) {
					setValidacionErrores(errs);
					const byStep: Partial<Record<WizardStep, string[]>> = {};
					for (const e of errs) {
						const short =
							e.label.length > 42 ? `${e.label.slice(0, 40)}…` : e.label;
						byStep[e.step] = [...(byStep[e.step] || []), short.startsWith('Falta') ? short : `Falta ${short.toLowerCase()}`];
					}
					setStepWarnings((prev) => ({ ...prev, ...byStep }));
					return;
				}
				await cerrarTurno(diag);
			})();
		});
	};

	const irAPasoError = (target: WizardStep) => {
		const idx = STEPS.findIndex((s) => s.id === target);
		setValidacionErrores(null);
		if (idx >= 0) guardNav(() => goTo(idx));
	};

	if (!open || !turno?.idTurno || !mounted) return null;

	const paciente = turno.pacienteNombre || 'Paciente';
	const progressPct = Math.round(((stepIndex + 1) / STEPS.length) * 100);
	const triageNivel =
		racResumen?.triage != null && racResumen.triage >= 1 && racResumen.triage <= 5
			? racResumen.triage
			: null;
	const triageMeta = triageNivel != null ? TRIAGE_META[triageNivel] : null;

	const modal = (
		<div className={styles.overlay}>
			<div
				className={styles.modal}
				role='dialog'
				aria-modal='true'
				onClick={(e) => e.stopPropagation()}
			>
				<header className={styles.header}>
					<div className={`${styles.headerCard} modal-title`}>
						<div className={styles.headerLeft}>
							<p className={styles.eyebrow}>Datos de la atención</p>
							{turno.numeroDocumento ? (
								<p className={styles.documentoNumero}>{turno.numeroDocumento}</p>
							) : null}
							<h2 className={styles.patientName}>{paciente}</h2>
							<div className={styles.infoRow} aria-label='Datos de la atención'>
								<div className={styles.infoBlock}>
									<span className={styles.infoLabel}>Turno</span>
									<div className={styles.infoValues}>
										<span className={styles.infoValue}>{fechaTurno}</span>
										<span className={styles.infoValue}>{turno.hora || '—'}</span>
									</div>
								</div>
								{turno.sector ? (
									<div className={styles.infoBlock}>
										<span className={styles.infoLabel}>Sector</span>
										<span className={styles.sectorBadge}>{turno.sector}</span>
									</div>
								) : null}
								<div className={styles.infoBlock}>
									<span className={styles.infoLabel}>Triage</span>
									{!loadingRac && racResumen ? (
										<span
											className={styles.metaTriage}
											style={
												triageMeta
													? {
															background: triageMeta.color,
															color: triageMeta.text,
														}
													: undefined
											}
										>
											{racResumen.triage ?? '—'}
										</span>
									) : (
										<span className={styles.infoValue}>—</span>
									)}
								</div>
								{turno.observaciones ? (
									<div className={styles.infoBlock}>
										<span className={styles.infoLabel}>Motivo agenda</span>
										<span className={styles.infoValue}>{turno.observaciones}</span>
									</div>
								) : null}
								{!loadingRac && racResumen?.ultimoControl ? (
									<div className={styles.infoBlock}>
										<span className={styles.infoLabel}>Último control</span>
										<span className={styles.infoValue}>
											{racResumen.ultimoControl}
										</span>
									</div>
								) : null}
							</div>
							{modoEdicion && resumenExistente?.venceEn ? (
								<p className={styles.obsLine}>
									Podés editar o agregar hasta{' '}
									{new Date(resumenExistente.venceEn).toLocaleString('es-AR')}
									{resumenExistente.procedimientos || resumenExistente.estudios
										? ` · Ya registrados: ${resumenExistente.procedimientos} proc., ${resumenExistente.estudios} estudios`
										: ''}
								</p>
							) : null}
						</div>
					</div>
					<button
						type='button'
						className={styles.closeBtn}
						onClick={handleClose}
						aria-label='Cerrar'
					>
						×
					</button>
				</header>

				<div className={styles.wizard}>
					<nav className={styles.stepper} aria-label='Pasos de atención'>
						{STEPS.map((s, idx) => {
							const done = stepComplete[s.id];
							const active = idx === stepIndex;
							const warnings = stepWarnings[s.id];
							const warn = Boolean(warnings?.length) && !done;
							const tip = warn ? warnings!.join(' · ') : '';
							return (
								<button
									key={s.id}
									type='button'
									className={`${styles.stepItem} ${active ? styles.stepActive : ''} ${done ? styles.stepDone : ''} ${warn ? styles.stepWarn : ''}`}
									onClick={() => handleStepClick(idx)}
									aria-current={active ? 'step' : undefined}
									aria-description={tip || undefined}
								>
									<span className={styles.stepCheck} aria-hidden>
										{done ? '✓' : idx + 1}
									</span>
									<span className={styles.stepLabel}>{s.label}</span>
									{tip ? (
										<span className={styles.stepTip} role='tooltip'>
											{tip}
										</span>
									) : null}
								</button>
							);
						})}
					</nav>
					<div className={styles.progressTrack} aria-hidden>
						<div
							className={styles.progressFill}
							style={{ width: `${progressPct}%` }}
						/>
					</div>
				</div>

				<div className={styles.body} ref={bodyRef}>
					{loadingEdicion ? (
						<p className={styles.empty}>Cargando atención…</p>
					) : null}
					{modoEdicion && !loadingEdicion ? (
						<p className={styles.sectionHint}>
							Los ítems nuevos que agregues se suman a lo ya facturado/pedido. La HC se
							actualiza al guardar.
						</p>
					) : null}
					{step === 'rac' && racSlot ? (
						<div className={styles.racEmbed}>
							<RacEnfermeriaModal
								embedded
								open
								slot={racSlot}
								fechaTurno={fechaTurno}
								onClose={() => {}}
								onChanged={(patch) => {
									onRacChanged?.(patch);
									if ('idClasificacionTriage' in patch) {
										setRacResumen((prev) => ({
											triage: patch.idClasificacionTriage ?? null,
											ultimoControl: prev?.ultimoControl ?? null,
										}));
									}
								}}
								onEditingChange={setRacEditing}
							/>
						</div>
					) : null}

					{step === 'hc' ? (
						<div className={styles.hcForm}>
							<div className={styles.field}>
								<label htmlFor='motivo-atencion'>
									Motivo de consulta <span className={styles.req}>*</span>
								</label>
								<AutoResizeTextarea
									id='motivo-atencion'
									ref={motivoRef}
									minHeight={72}
									value={motivo}
									onChange={(e) => setMotivo(e.target.value)}
									placeholder='Motivo de la consulta…'
								/>
							</div>
							<div className={styles.field}>
								<label htmlFor='ea-atencion'>
									Enfermedad actual <span className={styles.req}>*</span>
								</label>
								<AutoResizeTextarea
									id='ea-atencion'
									minHeight={96}
									value={enfermedadActual}
									onChange={(e) => setEnfermedadActual(e.target.value)}
									placeholder='Descripción de la enfermedad actual…'
								/>
							</div>
							<div className={styles.field}>
								<label htmlFor='diag-atencion'>
									Diagnóstico CIE-10 <span className={styles.req}>*</span>
								</label>
								<div className={styles.diagInputWrap}>
									<input
										id='diag-atencion'
										type='text'
										value={diagTerm}
										onChange={(e) => {
											const next = e.target.value;
											setDiagTerm(next);
											if (diagSel && !mismoDiagnostico(diagSel, next)) {
												setDiagSel(null);
											}
										}}
										onKeyDown={(e) => {
											if (e.key !== 'Enter') return;
											e.preventDefault();
											const pick =
												pickDiagnostico(diagResults, diagTerm) ||
												diagResults[0] ||
												null;
											if (!pick) return;
											setDiagSel(pick);
											setDiagTerm(etiquetaDiagnostico(pick));
											setDiagResults([]);
										}}
										placeholder='Buscar por código o descripción…'
										autoComplete='off'
									/>
									{diagLoading ? (
										<span
											className={styles.diagSpinner}
											aria-label='Buscando diagnósticos'
										/>
									) : null}
								</div>
								{diagSel ? (
									<p className={styles.diagSelected}>
										Seleccionado: <strong>{diagSel.codigo}</strong> —{' '}
										{diagSel.descripcion}
										<button
											type='button'
											className={styles.linkBtn}
											onClick={() => {
												setDiagSel(null);
												setDiagTerm('');
											}}
										>
											Cambiar
										</button>
									</p>
								) : null}
								{!diagSel && diagResults.length > 0 ? (
									<div className={styles.diagResults}>
										{diagResults.map((d) => (
											<button
												key={d.codigo}
												type='button'
												className={styles.diagRow}
												onClick={() => {
													setDiagSel(d);
													setDiagTerm(etiquetaDiagnostico(d));
													setDiagResults([]);
												}}
											>
												<span className={styles.diagCode}>{d.codigo}</span>
												<span>{d.descripcion}</span>
											</button>
										))}
									</div>
								) : null}
								{!diagSel &&
								diagTerm.trim().length >= 2 &&
								!diagLoading &&
								diagResults.length === 0 ? (
									<p className={styles.empty}>
										Sin resultados. Probá solo el código (ej. J00) y elegí una
										fila de la lista.
									</p>
								) : null}
							</div>
						</div>
					) : null}

					{step === 'estudios' ? (
						<div className={styles.hcForm}>
							<TipoPedidoEstudioPicker
								id='pedido-estudio-buscar'
								label='Agregar pedido de estudio'
								onSelect={(tipo) => {
									if (pedidosEstudios.some((p) => p.tipo.idPractica === tipo.idPractica)) {
										setEstudioRepetido(
											`${tipo.descripcion || tipo.idPractica} ya está en los pedidos: no se puede pedir la misma práctica dos veces.`,
										);
										return;
									}
									setEstudioRepetido(null);
									setPedidosEstudios((prev) => [
										...prev,
										{
											key: nextItemKey(),
											tipo,
											notas: '',
											estadoUrgencia: 'Normal',
											idSectorReceptor: '',
										},
									]);
								}}
							/>
							{estudioRepetido ? <p className={styles.error}>{estudioRepetido}</p> : null}
							{pedidosEstudios.length > 0 ? (
								<div className={styles.itemGrid}>
									{pedidosEstudios.map((p, idx) => {
										const pref = prefijoPractica(p.tipo.idPractica);
										const matches = serviciosDestino.filter(
											(s) =>
												sectorCoincideServicio({ descripcion: p.tipo.descripcion }, s) ||
												(pref ? s.prefijos.includes(pref) : false),
										);
										const serviciosBase = matches.length > 0 ? matches : serviciosDestino;
										const serviciosOpts = serviciosBase.map((s) => ({
											value: s.valor,
											label: `${s.descripcion} (${s.valor})`,
										}));
										const servicioUnico = matches.length === 1;
										const color = colorPorIndice(idx);
										return (
										<article
											key={p.key}
											className={styles.itemCard}
											style={{ borderTopColor: color }}
											data-asistente-grupo={`Estudio ${idx + 1}: ${p.tipo.descripcion}`}
										>
											<div className={styles.itemCardHeader}>
												<div className={styles.itemCardHead}>
													<span
														className={styles.itemAvatar}
														style={{ background: color }}
														aria-hidden
													>
														{inicialesEstudio(p.tipo.descripcion)}
													</span>
													<div>
														<p className={styles.itemCardTitle}>{p.tipo.descripcion}</p>
														<p className={styles.itemCardMeta}>
															Código {p.tipo.idPractica}
														</p>
													</div>
												</div>
												<button
													type='button'
													className={styles.linkBtn}
													onClick={() =>
														setPedidosEstudios((prev) =>
															prev.filter((x) => x.key !== p.key),
														)
													}
												>
													Quitar
												</button>
											</div>
											<div className={styles.itemCardBody}>
												<CustomSelect
													label='Servicio destino *'
													name={`servicio-${p.key}`}
													value={p.idSectorReceptor}
													isLoading={loadingServicios}
													disabled={servicioUnico}
													options={serviciosOpts}
													onChange={(v) =>
														setPedidosEstudios((prev) =>
															prev.map((x) =>
																x.key === p.key
																	? { ...x, idSectorReceptor: String(v) }
																	: x,
															),
														)
													}
												/>
												{servicioUnico ? (
													<p className={styles.itemHintSmall}>
														Servicio asignado automáticamente según el tipo de estudio.
													</p>
												) : null}
												<CustomSelect
													label='Urgencia'
													name={`urg-${p.key}`}
													value={p.estadoUrgencia}
													isLoading={false}
													options={URGENCIA_OPCIONES}
													onChange={(v) =>
														setPedidosEstudios((prev) =>
															prev.map((x) =>
																x.key === p.key
																	? {
																			...x,
																			estadoUrgencia:
																				v as PedidoEstudioItem['estadoUrgencia'],
																		}
																	: x,
															),
														)
													}
												/>
												<label htmlFor={`notas-${p.key}`}>
													Observaciones (opcional)
												</label>
												<AutoResizeTextarea
													id={`notas-${p.key}`}
													compact
													minHeight={48}
													value={p.notas}
													onChange={(e) =>
														setPedidosEstudios((prev) =>
															prev.map((x) =>
																x.key === p.key
																	? { ...x, notas: e.target.value }
																	: x,
															),
														)
													}
													placeholder='Indicaciones para el estudio…'
												/>
											</div>
										</article>
										);
									})}
								</div>
							) : (
								<p className={styles.empty}>
									Sin pedidos cargados. Este paso es opcional.
								</p>
							)}
							{pedidosEstudiosIncompletos ? (
								<p className={styles.error}>
									Seleccione el servicio destino de cada pedido de estudio.
								</p>
							) : null}
						</div>
					) : null}

					{step === 'interconsultas' ? (
						<div className={styles.hcForm}>
							<section className={styles.addPanel} aria-label='Nueva interconsulta'>
								<header className={styles.addPanelHeader}>
									<h3 className={styles.addPanelTitle}>Nueva interconsulta</h3>
									<button
										type='button'
										className={styles.btnAdd}
										disabled={!icDestinoDraft.trim() || !icMotivoDraft.trim()}
										onClick={() => {
											setPedidosInterconsultas((prev) => [
												...prev,
												{
													key: nextItemKey(),
													idSectorReceptor: icDestinoDraft.trim(),
													motivo: icMotivoDraft.trim(),
													estadoUrgencia: icUrgenciaDraft,
												},
											]);
											setIcMotivoDraft('');
											setIcDestinoDraft('');
											setIcUrgenciaDraft('Normal');
										}}
									>
										+ Agregar
									</button>
								</header>
								<div className={styles.addPanelGrid}>
									<CustomSelect
										label='Servicio destino'
										name='ic-destino'
										value={icDestinoDraft}
										isLoading={loadingServicios}
										options={serviciosDestino.map((s) => ({
											value: s.valor,
											label: `${s.descripcion} (${s.valor})`,
										}))}
										onChange={(v) => setIcDestinoDraft(String(v))}
										compact
									/>
									<CustomSelect
										label='Urgencia'
										name='ic-urg'
										value={icUrgenciaDraft}
										isLoading={false}
										options={URGENCIA_OPCIONES}
										onChange={(v) =>
											setIcUrgenciaDraft(
												v as PedidoInterconsultaItem['estadoUrgencia'],
											)
										}
										compact
									/>
								</div>
								{!loadingServicios && serviciosDestino.length === 0 ? (
									<p className={styles.itemHintSmall}>
										No hay servicios en el catálogo.
									</p>
								) : null}
								<div className={styles.field}>
									<label htmlFor='ic-motivo'>Motivo</label>
									<AutoResizeTextarea
										id='ic-motivo'
										minHeight={72}
										value={icMotivoDraft}
										onChange={(e) => setIcMotivoDraft(e.target.value)}
										placeholder='Motivo de la interconsulta…'
									/>
								</div>
							</section>
							{pedidosInterconsultas.length > 0 ? (
								<div className={styles.itemList}>
									{pedidosInterconsultas.map((p) => {
										const dest = serviciosDestino.find((s) => s.valor === p.idSectorReceptor);
										return (
											<article key={p.key} className={styles.itemCard}>
												<div className={styles.itemCardHeader}>
													<div>
														<p className={styles.itemCardTitle}>
															{dest?.descripcion || p.idSectorReceptor}
														</p>
														<p className={styles.itemCardMeta}>
															{p.estadoUrgencia} · {p.motivo.slice(0, 80)}
															{p.motivo.length > 80 ? '…' : ''}
														</p>
													</div>
													<button
														type='button'
														className={styles.linkBtn}
														onClick={() =>
															setPedidosInterconsultas((prev) =>
																prev.filter((x) => x.key !== p.key),
															)
														}
													>
														Quitar
													</button>
												</div>
											</article>
										);
									})}
								</div>
							) : (
								<p className={styles.empty}>
									Sin interconsultas. Este paso es opcional.
								</p>
							)}
						</div>
					) : null}

					{step === 'procedimientos' ? (
						<div className={styles.hcForm}>
							<PracticaFacturacionPicker
								id='procedimiento-buscar'
								label='Agregar procedimiento realizado'
								excluirIds={procedimientos.map((p) => p.practica.idPractica)}
								onSelect={(practica) =>
									setProcedimientos((prev) => [
										...prev,
										{ key: nextItemKey(), practica },
									])
								}
							/>
							{procedimientos.length > 0 ? (
								<div className={styles.itemList}>
									{procedimientos.map((p) => (
										<article key={p.key} className={styles.itemCard}>
											<div className={styles.itemCardHeader}>
												<div>
													<p className={styles.itemCardTitle}>{p.practica.descripcion}</p>
													<p className={styles.itemCardMeta}>
														Código {p.practica.idPractica}
													</p>
												</div>
												<button
													type='button'
													className={styles.linkBtn}
													onClick={() =>
														setProcedimientos((prev) =>
															prev.filter((x) => x.key !== p.key),
														)
													}
												>
													Quitar
												</button>
											</div>
										</article>
									))}
								</div>
							) : (
								<p className={styles.empty}>
									Sin procedimientos cargados. Este paso es opcional.
								</p>
							)}
						</div>
					) : null}

					{step === 'adjuntos' && turno.idTurno ? (
						<AgendaAdjuntosTab
							idTurno={turno.idTurno}
							onUploadingChange={setUploadingAdj}
						/>
					) : null}

					{error ? <div className={styles.error}>{error}</div> : null}
				</div>

				<footer className={styles.footer}>
					{racEditing ? (
						<p className={styles.footerHint}>
							Guardá o descartá el formulario abierto para continuar con la atención.
						</p>
					) : (
						<button type='button' className={styles.btnSecondary} onClick={handleClose}>
							Cancelar
						</button>
					)}
					<div className={styles.footerNav}>
						{!racEditing && !isFirst ? (
							<button
								type='button'
								className={styles.btnSecondary}
								onClick={handlePrev}
								disabled={loadingEdicion}
							>
								Anterior
							</button>
						) : null}
						{!racEditing && !isLast ? (
							<button
								type='button'
								className={styles.btnPrimary}
								onClick={handleNext}
								disabled={loadingEdicion}
							>
								Siguiente
							</button>
						) : null}
						{racEditing ? null : (
							<button
								type='button'
								className={styles.btnFinalizar}
								disabled={submitting || loadingEdicion}
								onClick={handleCerrar}
							>
								{submitting
									? modoEdicion
										? 'Guardando…'
										: 'Finalizando…'
									: modoEdicion
										? 'Guardar cambios'
										: 'Finalizar atención'}
							</button>
						)}
					</div>
				</footer>

				{puedeVerHistorial ? (
					<HistorialPacienteDrawer
						open={historialOpen}
						onOpenChange={setHistorialOpen}
						patient={historial.patient}
						visits={historial.visits}
						loading={historial.loading}
						error={historial.error}
						puedeBuscar={historial.puedeBuscar}
						onRetry={historial.reload}
					/>
				) : null}
			</div>

			{validacionErrores && validacionErrores.length > 0 ? (
				<div
					className={styles.confirmOverlay}
					onClick={() => setValidacionErrores(null)}
					role='presentation'
				>
					<div
						className={styles.confirmBox}
						role='alertdialog'
						aria-modal='true'
						onClick={(e) => e.stopPropagation()}
					>
						<h3 className={`${styles.confirmTitle} modal-title`}>Faltan datos obligatorios</h3>
						<p className={styles.confirmText}>
							No se puede finalizar la atención todavía. Completá lo siguiente:
						</p>
						<ul className={styles.validacionList}>
							{validacionErrores.map((v, i) => (
								<li key={`${v.step}-${i}`} className={styles.validacionItem}>
									<span>{v.label}</span>
									<button
										type='button'
										className={styles.validacionLink}
										onClick={() => irAPasoError(v.step)}
									>
										Ir a corregir →
									</button>
								</li>
							))}
						</ul>
						<div className={styles.confirmActions}>
							<button
								type='button'
								className={styles.btnSecondary}
								onClick={() => setValidacionErrores(null)}
							>
								Entendido
							</button>
							<button
								type='button'
								className={styles.btnFinalizar}
								disabled={submitting}
								onClick={() => {
									setValidacionErrores(null);
									handleCerrar();
								}}
							>
								{submitting
									? modoEdicion
										? 'Guardando…'
										: 'Finalizando…'
									: modoEdicion
										? 'Guardar cambios'
										: 'Finalizar atención'}
							</button>
						</div>
					</div>
				</div>
			) : null}

			{confirmNav ? (
				<div
					className={styles.confirmOverlay}
					onClick={() => setConfirmNav(null)}
					role='presentation'
				>
					<div
						className={styles.confirmBox}
						role='alertdialog'
						aria-modal='true'
						onClick={(e) => e.stopPropagation()}
					>
						<h3 className={`${styles.confirmTitle} modal-title`}>Carga en curso</h3>
						<p className={styles.confirmText}>{confirmNav.message}</p>
						<div className={styles.confirmActions}>
							<button
								type='button'
								className={styles.btnSecondary}
								onClick={() => setConfirmNav(null)}
							>
								Quedarme
							</button>
							<button
								type='button'
								className={styles.btnPrimary}
								onClick={() => {
									const act = confirmNav.action;
									setConfirmNav(null);
									setUploadingAdj(false);
									act();
								}}
							>
								Continuar igual
							</button>
						</div>
					</div>
				</div>
			) : null}
		</div>
	);

	return createPortal(modal, document.body);
}
