'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useToast } from '@/app/components/UI/ToastProvider';
import { useAppContext } from '@/app/contexts/AppContext';
import { authService } from '@/app/services/authService';
import {
	agendaService,
	type ControlFrecuenteTurno,
	type MedicacionTurno,
	type RacTurnoData,
} from '@/app/services/agendaService';
import { indicacionesService } from '@/app/services/indicacionesService';
import type { AgendaSlot } from '@/app/services/agendaService';
import { formatIMC } from '@/app/utils/antropometria';
import { calcularPresionMedia, presionMediaComoTexto } from '@/app/utils/presionArterial';
import { fechaCalendarioArgentina, horaWallArgentina } from '@/app/utils/dateUtils';
import styles from './RacEnfermeriaModal.module.css';

interface TriageNivel {
	id: number;
	color: string;
	colorInner: string;
	colorTexto: string;
	tiempo: string;
	titulo: string;
	descripcion: string;
}

const TRIAGE_NIVELES: TriageNivel[] = [
	{
		id: 1,
		color: '#FF0000',
		colorInner: '#CC0000',
		colorTexto: '#fff',
		tiempo: 'Inmediato',
		titulo: 'EMERGENCIA',
		descripcion: 'Atención inmediata · Riesgo vital',
	},
	{
		id: 2,
		color: '#FFBF00',
		colorInner: '#E0A800',
		colorTexto: '#1e293b',
		tiempo: 'Hasta 10 min',
		titulo: 'MUY URGENTE',
		descripcion: 'Riesgo de deterioro grave',
	},
	{
		id: 3,
		color: '#FFFF00',
		colorInner: '#E0E000',
		colorTexto: '#1e293b',
		tiempo: '1 a 3 horas',
		titulo: 'URGENCIA MENOR',
		descripcion: 'Poco grave · Descarta riesgo de muerte',
	},
	{
		id: 4,
		color: '#00B050',
		colorInner: '#009040',
		colorTexto: '#fff',
		tiempo: 'Hasta 4 horas',
		titulo: 'ESTÁNDAR',
		descripcion: 'No urgente',
	},
	{
		id: 5,
		color: '#00B0F0',
		colorInner: '#0090C8',
		colorTexto: '#fff',
		tiempo: 'Hasta 24 horas',
		titulo: 'NO URGENTE',
		descripcion: 'Consulta diferible',
	},
];

function nowDate(): string {
	return fechaCalendarioArgentina();
}

function nowTime(): string {
	return horaWallArgentina(false);
}

function fmtFecha(iso: string | null | undefined): string {
	if (!iso) return '—';
	const p = iso.split('-');
	if (p.length !== 3) return iso;
	return `${p[2]}/${p[1]}/${p[0]}`;
}

function fmtHora(h: string | null | undefined): string {
	if (!h) return '—';
	return h.slice(0, 5);
}

function num(v: number | null | undefined): string {
	if (v == null || v === 0) return '—';
	return String(v);
}

function dec(v: number | null | undefined, digits = 1): string {
	if (v == null || v === 0) return '—';
	return Number(v).toFixed(digits);
}

interface Props {
	open: boolean;
	slot: AgendaSlot | null;
	fechaTurno: string;
	embedded?: boolean;
	onClose: () => void;
	/** Aviso al padre cuando se persiste un cambio (triage, etc.). */
	onChanged?: (patch: { idClasificacionTriage?: number | null }) => void;
	/** True mientras hay un formulario de control/medicación abierto (para no competir con el footer del wizard). */
	onEditingChange?: (editing: boolean) => void;
}

const CONTROL_INICIAL = {
	fechaControl: nowDate(),
	horaControl: nowTime(),
	pulso: '' as number | '',
	presionMax: '' as number | '',
	presionMin: '' as number | '',
	presionMedia: '' as number | '',
	frecuenciaRespiratoria: '' as number | '',
	temperaturaAxilar: '' as number | '',
	temperaturaRectal: '' as number | '',
	glucemia: '' as number | '',
	saturacion: '' as number | '',
	peso: '' as number | '',
	talla: '' as number | '',
	observaciones: '',
};

const MED_INICIAL = {
	fechaControl: nowDate(),
	horaControl: nowTime(),
	cantidad: 1,
	tipoUnidad: '',
	observaciones: '',
};

export default function RacEnfermeriaModal({
	open,
	slot,
	fechaTurno,
	embedded = false,
	onClose,
	onChanged,
	onEditingChange,
}: Props) {
	const { sectorSeleccionado } = useAppContext();
	const { success: toastSuccess } = useToast();
	const user = authService.getCurrentUser() as {
		codigoOperador?: number | string;
		idCodOperador?: number | string;
	} | null;

	const operadorId = useMemo(() => {
		const fromUser = Number(user?.codigoOperador ?? user?.idCodOperador);
		if (Number.isFinite(fromUser) && fromUser > 0) return fromUser;
		const fromSector = Number(sectorSeleccionado?.idPersonal);
		if (Number.isFinite(fromSector) && fromSector > 0) return fromSector;
		return 0;
	}, [user, sectorSeleccionado]);

	const [rac, setRac] = useState<RacTurnoData | null>(null);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);

	const [showControlForm, setShowControlForm] = useState(false);
	const [controlForm, setControlForm] = useState(CONTROL_INICIAL);
	const controlFormRef = useRef<HTMLDivElement | null>(null);
	const controlFechaRef = useRef<HTMLInputElement | null>(null);

	const [showMedForm, setShowMedForm] = useState(false);
	const medFormRef = useRef<HTMLDivElement | null>(null);
	const medSearchRef = useRef<HTMLInputElement | null>(null);
	const [medTerm, setMedTerm] = useState('');
	const [vademecum, setVademecum] = useState<
		{ Valor: number; Nombre: string; Descripcion?: string }[]
	>([]);
	const [unidades, setUnidades] = useState<{ Valor: string; Descripcion: string }[]>([]);
	const [medSel, setMedSel] = useState<{ troquel: number; nombre: string } | null>(null);
	const [medForm, setMedForm] = useState(MED_INICIAL);

	const [triageSel, setTriageSel] = useState<number | null>(null);

	const TRIAGE_ORDEN = useMemo(() => [...TRIAGE_NIVELES].slice().reverse(), []);
	const triageGuardado = triageSel
		? TRIAGE_NIVELES.find((n) => n.id === triageSel)
		: null;

	const idTurno = slot?.idTurno ?? null;

	const cargar = useCallback(async () => {
		if (!idTurno) return;
		setLoading(true);
		setError(null);
		try {
			const data = await agendaService.getRacTurno(idTurno);
			setRac(data);
			const nivel = data.turno.idClasificacionTriage;
			setTriageSel(
				nivel != null && nivel >= 1 && nivel <= 5 ? nivel : null,
			);
		} catch (e: unknown) {
			const err = e as { response?: { data?: { mensaje?: string } }; message?: string };
			setError(err?.response?.data?.mensaje || err?.message || 'Error al cargar RAC');
		} finally {
			setLoading(false);
		}
	}, [idTurno]);

	useEffect(() => {
		if (!open || !idTurno) {
			setRac(null);
		setShowControlForm(false);
		setShowMedForm(false);
		setMedSel(null);
		setMedTerm('');
		setControlForm(CONTROL_INICIAL);
		setMedForm(MED_INICIAL);
		setError(null);
		return;
	}
	cargar();
		indicacionesService.getFormularioDatos().then((d) => {
			if (!d) return;
			setVademecum(
				(d.vademecum || []).map(
					(v: { Valor: number; Nombre: string; Descripcion?: string }) => ({
						Valor: Number(v.Valor),
						Nombre: v.Nombre,
						Descripcion: v.Descripcion,
					}),
				),
			);
			setUnidades(
				(d.unidadesMedida || []).map(
					(u: { Valor: number; Descripcion: string }) => ({
						Valor: String(u.Valor),
						Descripcion: u.Descripcion,
					}),
				),
			);
		});
	}, [open, idTurno, cargar, embedded]);

	const medFiltrados = useMemo(() => {
		const t = medTerm.trim().toLowerCase();
		if (t.length < 2) return [];
		return vademecum
			.filter(
				(v) =>
					v.Nombre?.toLowerCase().includes(t) ||
					v.Descripcion?.toLowerCase().includes(t),
			)
			.slice(0, 25);
	}, [medTerm, vademecum]);

	const flash = (msg: string) => {
		toastSuccess(msg, { duration: 2800 });
	};

	useEffect(() => {
		onEditingChange?.(showControlForm || showMedForm);
		return () => onEditingChange?.(false);
	}, [showControlForm, showMedForm, onEditingChange]);

	useEffect(() => {
		if (!showControlForm) return;
		const node = controlFormRef.current;
		const t = window.setTimeout(() => {
			node?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
			controlFechaRef.current?.focus();
		}, 40);
		return () => window.clearTimeout(t);
	}, [showControlForm]);

	useEffect(() => {
		if (!showMedForm) return;
		const node = medFormRef.current;
		const t = window.setTimeout(() => {
			node?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
			medSearchRef.current?.focus();
		}, 40);
		return () => window.clearTimeout(t);
	}, [showMedForm]);

	const abrirControlForm = () => {
		setShowControlForm(true);
		setControlForm({
			...CONTROL_INICIAL,
			fechaControl: nowDate(),
			horaControl: nowTime(),
		});
	};

	const cerrarControlForm = () => {
		setShowControlForm(false);
		setControlForm(CONTROL_INICIAL);
	};

	const abrirMedForm = () => {
		setShowMedForm(true);
		setMedForm((p) => ({
			...MED_INICIAL,
			fechaControl: nowDate(),
			horaControl: nowTime(),
			tipoUnidad: p.tipoUnidad || unidades[0]?.Valor || '',
		}));
		setMedSel(null);
		setMedTerm('');
	};

	const cerrarMedForm = () => {
		setShowMedForm(false);
		setMedSel(null);
		setMedTerm('');
		setMedForm(MED_INICIAL);
	};

	const guardarControl = async (e?: React.FormEvent) => {
		e?.preventDefault();
		if (!idTurno || saving) return;
		setSaving(true);
		setError(null);
		try {
			const toNum = (v: number | '') => (v === '' ? undefined : Number(v));
			await agendaService.crearControlRac(idTurno, {
				fechaControl: controlForm.fechaControl,
				horaControl: controlForm.horaControl,
				operadorCarga: operadorId,
				pulso: toNum(controlForm.pulso),
				presionMax: toNum(controlForm.presionMax),
				presionMin: toNum(controlForm.presionMin),
				presionMedia: calcularPresionMedia(controlForm.presionMax, controlForm.presionMin) ?? undefined,
				frecuenciaRespiratoria: toNum(controlForm.frecuenciaRespiratoria),
				temperaturaAxilar: toNum(controlForm.temperaturaAxilar),
				temperaturaRectal: toNum(controlForm.temperaturaRectal),
				glucemia: toNum(controlForm.glucemia),
				saturacion: toNum(controlForm.saturacion),
				peso: toNum(controlForm.peso),
				talla: toNum(controlForm.talla),
				observaciones: controlForm.observaciones || undefined,
				idSector: slot?.sector,
			});
			setControlForm({ ...CONTROL_INICIAL, fechaControl: nowDate(), horaControl: nowTime() });
			setShowControlForm(false);
			await cargar();
			flash('Control guardado');
		} catch (err: unknown) {
			const e2 = err as { response?: { data?: { mensaje?: string } }; message?: string };
			setError(e2?.response?.data?.mensaje || e2?.message || 'Error al guardar control');
		} finally {
			setSaving(false);
		}
	};

	const guardarMedicacion = async (e?: React.FormEvent) => {
		e?.preventDefault();
		if (!idTurno || !medSel || saving) return;
		setSaving(true);
		setError(null);
		try {
			await agendaService.crearMedicacionRac(idTurno, {
				troquel: medSel.troquel,
				cantidad: medForm.cantidad,
				cantidadIndicada: medForm.cantidad,
				tipoUnidad: medForm.tipoUnidad,
				fechaControl: medForm.fechaControl,
				horaControl: medForm.horaControl,
				operadorCarga: operadorId,
				profesional: operadorId,
				observaciones: medForm.observaciones || undefined,
				idSector: slot?.sector,
			});
			setMedSel(null);
			setMedTerm('');
			setMedForm({
				...MED_INICIAL,
				fechaControl: nowDate(),
				horaControl: nowTime(),
				tipoUnidad: unidades[0]?.Valor || '',
			});
			setShowMedForm(false);
			await cargar();
			flash('Medicación registrada');
		} catch (err: unknown) {
			const e2 = err as { response?: { data?: { mensaje?: string } }; message?: string };
			setError(
				e2?.response?.data?.mensaje || e2?.message || 'Error al registrar medicación',
			);
		} finally {
			setSaving(false);
		}
	};

	const guardarTriage = async (nivel: number | null) => {
		if (!idTurno) return;
		setSaving(true);
		setError(null);
		try {
			const data = await agendaService.actualizarTriageRac(idTurno, {
				idClasificacionTriage: nivel,
			});
			setRac(data);
			const next =
				data.turno.idClasificacionTriage != null &&
				data.turno.idClasificacionTriage >= 1 &&
				data.turno.idClasificacionTriage <= 5
					? data.turno.idClasificacionTriage
					: null;
			setTriageSel(next);
			onChanged?.({ idClasificacionTriage: next });
			flash(nivel == null ? 'Triage quitado' : 'Triage guardado');
		} catch (err: unknown) {
			const e2 = err as { response?: { data?: { mensaje?: string } }; message?: string };
			setError(e2?.response?.data?.mensaje || e2?.message || 'Error al guardar triage');
		} finally {
			setSaving(false);
		}
	};

	const elegirTriage = (id: number) => {
		if (triageSel === id) {
			void guardarTriage(null);
		} else {
			void guardarTriage(id);
		}
	};

	const eliminarControl = async (c: ControlFrecuenteTurno) => {
		if (!idTurno || !confirm('¿Eliminar este control?')) return;
		try {
			await agendaService.eliminarControlRac(idTurno, c.Valor);
			await cargar();
		} catch {
			alert('No se pudo eliminar el control');
		}
	};

	const eliminarMed = async (m: MedicacionTurno) => {
		if (!idTurno || !confirm('¿Eliminar este registro de medicación?')) return;
		try {
			await agendaService.eliminarMedicacionRac(idTurno, m.IDCtrlMedica);
			await cargar();
		} catch {
			alert('No se pudo eliminar la medicación');
		}
	};

	if (!open || !slot?.idTurno) return null;

	const paciente =
		slot.pacienteNombre ||
		rac?.turno.pacienteNombre ||
		`Paciente #${slot.idPaciente || '—'}`;

	const setCF = <K extends keyof typeof CONTROL_INICIAL>(
		k: K,
		v: (typeof CONTROL_INICIAL)[K],
	) => setControlForm((p) => ({ ...p, [k]: v }));

	const numChange =
		(k: keyof typeof CONTROL_INICIAL) =>
		(e: React.ChangeEvent<HTMLInputElement>) => {
			const v = e.target.value;
			setCF(k, (v === '' ? '' : Number(v)) as never);
		};

	const modalBody = (
		<div
			className={embedded ? styles.modalEmbedded : styles.modal}
			role={embedded ? undefined : 'dialog'}
			aria-modal={embedded ? undefined : 'true'}
			aria-label={embedded ? undefined : 'RAC de enfermería'}
			onClick={embedded ? undefined : (e) => e.stopPropagation()}
		>
			{!embedded && (
				<header className={styles.header}>
					<div className={`${styles.headerInfo} modal-title`}>
						<div className={styles.headerIcon} aria-hidden>
							🩺
						</div>
						<div>
							<h2>RAC de enfermería</h2>
							<p>
								<strong>{paciente}</strong>
								{slot.numeroDocumento ? ` · DNI ${slot.numeroDocumento}` : ''}
								{` · ${fmtFecha(fechaTurno)} · ${slot.hora}`}
								{slot.sector ? ` · Sector ${slot.sector}` : ''}
							</p>
						</div>
					</div>
					<button
						type='button'
						className={styles.closeBtn}
						onClick={onClose}
						aria-label='Cerrar'
					>
						×
					</button>
				</header>
			)}

			{error && (
				<div className={styles.alerts}>
						<div className={styles.error}>{error}</div>
					</div>
				)}

				<div className={`${styles.body} ${embedded ? styles.bodyEmbedded : ''}`}>
					{loading ? (
						<div className={styles.loading}>Cargando…</div>
					) : (
						<div className={styles.grid}>
							<div className={styles.left}>
								<section className={styles.triagePanel}>
									<header className={styles.triageHeader}>
										<h3>Triage Manchester</h3>
										{triageSel && triageGuardado ? (
											<span
												className={styles.triageBadge}
												style={{ background: triageGuardado.color }}
											>
												Nivel {triageSel}
											</span>
										) : null}
									</header>

									<div className={styles.triageCompact}>
										<p className={styles.triageHintCompact}>
											{triageSel
												? `Nivel ${triageSel} guardado · volvé a hacer clic para quitar`
												: 'Elegí el nivel de urgencia'}
										</p>

										<div
											className={styles.triageCards}
											role='group'
											aria-label='Nivel de triage'
										>
											{TRIAGE_ORDEN.map((n) => (
												<button
													key={n.id}
													type='button'
													className={`${styles.triageCard} ${triageSel === n.id ? styles.triageCardActive : ''}`}
													style={
														{
															'--card-color': n.color,
															'--card-inner': n.colorInner,
															'--card-text': n.colorTexto,
														} as React.CSSProperties
													}
													onClick={() => elegirTriage(n.id)}
													disabled={saving}
													aria-pressed={triageSel === n.id}
													aria-label={`Nivel ${n.id}: ${n.titulo}. ${n.descripcion}`}
												>
													<span className={styles.triageCardTop}>
														<span className={styles.triageCardNum}>{n.id}</span>
														<span className={styles.triageCardTitle}>
															{n.titulo}
														</span>
													</span>
													<span className={styles.triageCardDesc}>
														{n.descripcion}
													</span>
													<span className={styles.triageCardTime}>
														{n.tiempo}
													</span>
												</button>
											))}
										</div>
									</div>
								</section>

								{/* Controles */}
								<section className={styles.panel}>
									<header className={styles.panelHeader}>
										<div className={styles.panelTitleBlock}>
											<div className={styles.panelTitleRow}>
												<h3>Controles de enfermería</h3>
												<span className={styles.badge}>
													{rac?.controles.length ?? 0}
												</span>
											</div>
											<p className={styles.panelHint}>
												Registrá signos vitales cuando haga falta. Podés dejarlo vacío.
											</p>
										</div>
										{!showControlForm ? (
											<div className={styles.panelActions}>
												<button
													type='button'
													className={styles.btnAddHeader}
													disabled={saving}
													onClick={abrirControlForm}
												>
													+ Agregar
												</button>
											</div>
										) : null}
									</header>

									{showControlForm ? (
										<div
											className={styles.form}
											key='form-control'
											ref={controlFormRef}
										>
											<p className={styles.formLead}>
												Completá solo lo que midas. El resto puede quedar vacío.
											</p>

											<div className={styles.formRow}>
												<div className={styles.field}>
													<label htmlFor='rac-ctrl-fecha'>Fecha</label>
													<input
														id='rac-ctrl-fecha'
														ref={controlFechaRef}
														type='date'
														className={styles.input}
														value={controlForm.fechaControl}
														onChange={(e) =>
															setCF('fechaControl', e.target.value)
														}
													/>
												</div>
												<div className={styles.field}>
													<label htmlFor='rac-ctrl-hora'>Hora</label>
													<input
														id='rac-ctrl-hora'
														type='time'
														className={styles.input}
														value={controlForm.horaControl}
														onChange={(e) =>
															setCF('horaControl', e.target.value)
														}
													/>
												</div>
												<div className={styles.field}>
													<label htmlFor='rac-ctrl-fc'>F.C. (lat/min)</label>
													<input
														id='rac-ctrl-fc'
														type='number'
														className={styles.input}
														value={controlForm.pulso}
														onChange={numChange('pulso')}
													/>
												</div>
												<div className={styles.field}>
													<label htmlFor='rac-ctrl-fr'>F.R. (rpm)</label>
													<input
														id='rac-ctrl-fr'
														type='number'
														className={styles.input}
														value={controlForm.frecuenciaRespiratoria}
														onChange={numChange('frecuenciaRespiratoria')}
													/>
												</div>
												<div className={styles.field}>
													<label htmlFor='rac-ctrl-sat'>Sat. O₂ (%)</label>
													<input
														id='rac-ctrl-sat'
														type='number'
														className={styles.input}
														value={controlForm.saturacion}
														onChange={numChange('saturacion')}
													/>
												</div>
											</div>

											<div className={styles.formRow}>
												<div className={styles.field}>
													<label>TA máx.</label>
													<input
														type='number'
														className={styles.input}
														value={controlForm.presionMax}
														onChange={numChange('presionMax')}
													/>
												</div>
												<div className={styles.field}>
													<label>TA mín.</label>
													<input
														type='number'
														className={styles.input}
														value={controlForm.presionMin}
														onChange={numChange('presionMin')}
													/>
												</div>
												<div className={styles.field}>
													<label>TA media</label>
													<input
														type='text'
														className={styles.input}
														aria-label='Presión media'
														value={presionMediaComoTexto(
															controlForm.presionMax,
															controlForm.presionMin,
														)}
														readOnly
														tabIndex={-1}
														placeholder='Auto'
														title='Se calcula automáticamente: (Máx + 2 × Mín) / 3'
													/>
												</div>
												<div className={styles.field}>
													<label>Temp. axilar (°C)</label>
													<input
														type='number'
														step='0.1'
														className={styles.input}
														value={controlForm.temperaturaAxilar}
														onChange={numChange('temperaturaAxilar')}
													/>
												</div>
												<div className={styles.field}>
													<label>Temp. rectal (°C)</label>
													<input
														type='number'
														step='0.1'
														className={styles.input}
														value={controlForm.temperaturaRectal}
														onChange={numChange('temperaturaRectal')}
													/>
												</div>
											</div>

											<div className={styles.formRow}>
												<div className={styles.field}>
													<label>Glucemia (mg/dL)</label>
													<input
														type='number'
														className={styles.input}
														value={controlForm.glucemia}
														onChange={numChange('glucemia')}
													/>
												</div>
												<div className={styles.field}>
													<label>Peso (kg)</label>
													<input
														type='number'
														step='0.1'
														className={styles.input}
														value={controlForm.peso}
														onChange={numChange('peso')}
													/>
												</div>
												<div className={styles.field}>
													<label>Talla (cm)</label>
													<input
														type='number'
														className={styles.input}
														value={controlForm.talla}
														onChange={numChange('talla')}
													/>
												</div>
												<div className={styles.field}>
													<label>IMC</label>
													<input
														type='text'
														className={styles.input}
														value={formatIMC(
															controlForm.peso,
															controlForm.talla,
														)}
														readOnly
														tabIndex={-1}
													/>
												</div>
											</div>

											<div className={styles.field}>
												<label>Observaciones</label>
												<textarea
													className={styles.textarea}
													rows={2}
													value={controlForm.observaciones}
													onChange={(e) =>
														setCF('observaciones', e.target.value)
													}
												/>
											</div>

											<div className={styles.formActions}>
												<button
													type='button'
													className={styles.btnGhost}
													onClick={cerrarControlForm}
													disabled={saving}
												>
													Descartar
												</button>
												<button
													type='button'
													className={styles.btnConfirm}
													disabled={saving}
													onClick={() => void guardarControl()}
												>
													{saving ? 'Guardando…' : 'Guardar'}
												</button>
											</div>
										</div>
									) : null}

									<div className={styles.tableScroll}>
										{(rac?.controles.length ?? 0) === 0 && !showControlForm ? (
											<div className={styles.emptyBlock}>
												<p className={styles.emptyTitle}>Sin controles aún</p>
												<p className={styles.empty}>
													Tocá <strong>Agregar</strong> para cargar el primero.
												</p>
											</div>
										) : (rac?.controles.length ?? 0) === 0 ? null : (
											<table className={styles.table}>
												<thead>
													<tr>
														<th rowSpan={2}>Fecha</th>
														<th rowSpan={2}>Hora</th>
														<th rowSpan={2}>F.C.</th>
														<th colSpan={3}>Presión arterial</th>
														<th rowSpan={2}>F.R.</th>
														<th colSpan={2}>Temperatura</th>
														<th rowSpan={2}>Glucemia</th>
														<th rowSpan={2}>Sat</th>
														<th rowSpan={2}>Peso</th>
														<th rowSpan={2}>Talla</th>
														<th rowSpan={2}>IMC</th>
														<th rowSpan={2}></th>
													</tr>
													<tr>
														<th>Máx</th>
														<th>Mín</th>
														<th>Media</th>
														<th>Axilar</th>
														<th>Rectal</th>
													</tr>
												</thead>
												<tbody>
													{rac?.controles.map((c) => (
														<tr key={c.Valor}>
															<td>{fmtFecha(c.FechaControl)}</td>
															<td>{fmtHora(c.HoraControl)}</td>
															<td>{num(c.Pulso)}</td>
															<td>{num(c.Maximo)}</td>
															<td>{num(c.Minimo)}</td>
															<td>{num(c.PAMedia)}</td>
															<td>{num(c.FrecuenciaRespiratoria)}</td>
															<td>{dec(c.Axilar)}</td>
															<td>{dec(c.Rectal)}</td>
															<td>{c.Hgt && c.Hgt !== '0' ? c.Hgt : '—'}</td>
															<td>
																{c.Saturometria
																	? `${c.Saturometria}%`
																	: '—'}
															</td>
															<td>{dec(c.Peso)}</td>
															<td>{num(c.Talla)}</td>
															<td>{formatIMC(c.Peso, c.Talla, c.IMC)}</td>
															<td className={styles.cellAccion}>
																<button
																	type='button'
																	className={styles.btnIcon}
																	title='Borrar'
																	onClick={() => eliminarControl(c)}
																>
																	🗑
																</button>
															</td>
														</tr>
													))}
												</tbody>
											</table>
										)}
									</div>
								</section>

								{/* Medicación aplicada */}
								<section className={styles.panel}>
									<header className={styles.panelHeader}>
										<div className={styles.panelTitleBlock}>
											<div className={styles.panelTitleRow}>
												<h3>Medicamentos aplicados</h3>
												<span className={styles.badge}>
													{rac?.medicacion.length ?? 0}
												</span>
											</div>
											<p className={styles.panelHint}>
												Solo si aplicaste medicación en este momento.
											</p>
										</div>
										{!showMedForm ? (
											<div className={styles.panelActions}>
												<button
													type='button'
													className={styles.btnAddHeader}
													disabled={saving}
													onClick={abrirMedForm}
												>
													+ Agregar
												</button>
											</div>
										) : null}
									</header>

									{showMedForm ? (
										<div className={styles.form} key='form-med' ref={medFormRef}>
											<p className={styles.formLead}>
												Buscá el fármaco y confirmá la dosis.
											</p>

											<div className={styles.medSearch}>
												<label htmlFor='rac-med-buscar'>Medicamento</label>
												<input
													id='rac-med-buscar'
													ref={medSearchRef}
													className={styles.input}
													placeholder='Escribí al menos 2 letras…'
													value={medSel ? medSel.nombre : medTerm}
													onChange={(e) => {
														setMedSel(null);
														setMedTerm(e.target.value);
													}}
												/>
												{!medSel && medFiltrados.length > 0 ? (
													<div className={styles.medResults}>
														{medFiltrados.map((v) => (
															<button
																key={v.Valor}
																type='button'
																className={styles.medResultItem}
																onClick={() => {
																	setMedSel({
																		troquel: v.Valor,
																		nombre: v.Nombre,
																	});
																	setMedTerm(v.Nombre);
																}}
															>
																<strong>{v.Nombre}</strong>
																{v.Descripcion ? (
																	<span>{v.Descripcion}</span>
																) : null}
															</button>
														))}
													</div>
												) : null}
											</div>

											<div className={styles.formRow}>
												<div className={styles.field}>
													<label htmlFor='rac-med-fecha'>Fecha</label>
													<input
														id='rac-med-fecha'
														type='date'
														className={styles.input}
														value={medForm.fechaControl}
														onChange={(e) =>
															setMedForm((p) => ({
																...p,
																fechaControl: e.target.value,
															}))
														}
													/>
												</div>
												<div className={styles.field}>
													<label htmlFor='rac-med-hora'>Hora</label>
													<input
														id='rac-med-hora'
														type='time'
														className={styles.input}
														value={medForm.horaControl}
														onChange={(e) =>
															setMedForm((p) => ({
																...p,
																horaControl: e.target.value,
															}))
														}
													/>
												</div>
												<div className={styles.field}>
													<label htmlFor='rac-med-cant'>Cantidad</label>
													<input
														id='rac-med-cant'
														type='number'
														step='0.01'
														min={0}
														className={styles.input}
														value={medForm.cantidad}
														onChange={(e) =>
															setMedForm((p) => ({
																...p,
																cantidad: Number(e.target.value),
															}))
														}
													/>
												</div>
												<div className={styles.field}>
													<label htmlFor='rac-med-unidad'>Unidad</label>
													<select
														id='rac-med-unidad'
														className={styles.select}
														value={medForm.tipoUnidad}
														onChange={(e) =>
															setMedForm((p) => ({
																...p,
																tipoUnidad: e.target.value,
															}))
														}
													>
														<option value=''>—</option>
														{unidades.map((u) => (
															<option key={u.Valor} value={u.Valor}>
																{u.Descripcion || u.Valor}
															</option>
														))}
													</select>
												</div>
											</div>

											<div className={styles.field}>
												<label>Observaciones</label>
												<textarea
													className={styles.textarea}
													rows={2}
													value={medForm.observaciones}
													onChange={(e) =>
														setMedForm((p) => ({
															...p,
															observaciones: e.target.value,
														}))
													}
												/>
											</div>

											<div className={styles.formActions}>
												<button
													type='button'
													className={styles.btnGhost}
													onClick={cerrarMedForm}
													disabled={saving}
												>
													Descartar
												</button>
												<button
													type='button'
													className={styles.btnConfirm}
													disabled={saving || !medSel}
													onClick={() => void guardarMedicacion()}
												>
													{saving ? 'Guardando…' : 'Guardar'}
												</button>
											</div>
										</div>
									) : null}

									<div className={styles.tableScroll}>
										{(rac?.medicacion.length ?? 0) === 0 && !showMedForm ? (
											<div className={styles.emptyBlock}>
												<p className={styles.emptyTitle}>Sin medicación aún</p>
												<p className={styles.empty}>
													Tocá <strong>Agregar</strong> solo si aplicaste un fármaco.
												</p>
											</div>
										) : (rac?.medicacion.length ?? 0) === 0 ? null : (
											<table className={styles.table}>
												<thead>
													<tr>
														<th>Fecha</th>
														<th>Hora</th>
														<th>Cantidad</th>
														<th>Unidad</th>
														<th>Troquel</th>
														<th>Medicamento</th>
														<th></th>
													</tr>
												</thead>
												<tbody>
													{rac?.medicacion.map((m) => (
														<tr key={m.IDCtrlMedica}>
															<td>{fmtFecha(m.FechaControl)}</td>
															<td>{fmtHora(m.HoraControl)}</td>
															<td>{m.Cantidad}</td>
															<td>{m.TipoUnidad || '—'}</td>
															<td>{m.Troquel || '—'}</td>
															<td className={styles.medName}>
																{m.NombreMedicamento ||
																	m.DescripcionMedicamento ||
																	'—'}
															</td>
															<td className={styles.cellAccion}>
																<button
																	type='button'
																	className={styles.btnIcon}
																	title='Borrar'
																	onClick={() => eliminarMed(m)}
																>
																	🗑
																</button>
															</td>
														</tr>
													))}
												</tbody>
											</table>
										)}
									</div>
								</section>
							</div>
						</div>
					)}
				</div>

				{!embedded && (
					<footer className={styles.footer}>
						<button type='button' className={styles.btnSecondary} onClick={onClose}>
							Cerrar
						</button>
					</footer>
				)}
		</div>
	);

	if (embedded) {
		return modalBody;
	}

	return (
		<div className={styles.overlay} onClick={onClose}>
			{modalBody}
		</div>
	);
}
