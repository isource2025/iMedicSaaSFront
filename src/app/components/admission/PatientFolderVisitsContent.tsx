'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
	admissionApiErrorMessage,
	admissionSearchService,
	loadVisitDetailProgressive,
} from '@/app/services/admissionSearchService';
import type { AdmissionSearchRow } from '@/app/services/admissionSearchService';
import AdmissionVisitDetailContent from './AdmissionVisitDetailContent';
import AdmissionVisitExportModal from './AdmissionVisitExportModal';
import type { VisitDetailPayload, VisitDetailTabId } from './AdmissionVisitDetailModal';
import {
	VisitClinicalBadges,
	clinicalBadgeToTab,
	type ClinicalBadgeKind,
} from './AdmissionSearchClinicalBadges';
import styles from './PatientFolderVisitsModal.module.css';

type MainTab = 'visitas' | 'turnos';

type TurnoActivoRow = Awaited<
	ReturnType<typeof admissionSearchService.getTurnosActivos>
>[number];

export interface PatientFolderVisitsContentProps {
	patient: AdmissionSearchRow;
	visits: AdmissionSearchRow[];
	/** Oculta la pestaña "Turnos activos" (ej. dentro del wizard de atención). */
	hideTurnosTab?: boolean;
	/** La lista no limita su alto: el contenedor padre es quien hace scroll. */
	fillHeight?: boolean;
	/** "Carga clínica" se abre en pestaña nueva (para no salir de la pantalla actual). */
	clinicalLinkNewTab?: boolean;
}

function badgeEstadoTurno(estado: string, esSobreturno?: boolean): string {
	if (estado === 'CANCELADO') return `${styles.turnoBadge} ${styles.turnoCancelado}`;
	if (estado === 'ATENDIDO') return `${styles.turnoBadge} ${styles.turnoAtendido}`;
	if (esSobreturno) return `${styles.turnoBadge} ${styles.turnoSt}`;
	return `${styles.turnoBadge} ${styles.turnoOcupado}`;
}

function formatFechaTurno(iso: string): string {
	const [y, m, d] = iso.split('-').map(Number);
	if (!y || !m || !d) return iso;
	return new Date(y, m - 1, d).toLocaleDateString('es-AR', {
		weekday: 'short',
		day: '2-digit',
		month: 'short',
		year: 'numeric',
	});
}

/**
 * Contenido de la "Carpeta" del paciente (visitas + badges clínicos + turnos activos).
 * Se usa dentro de `PatientFolderVisitsModal` y del panel lateral del wizard de atención.
 * Todo su estado es local: se reinicia al desmontarse.
 */
export default function PatientFolderVisitsContent({
	patient,
	visits,
	hideTurnosTab = false,
	fillHeight = false,
	clinicalLinkNewTab = false,
}: PatientFolderVisitsContentProps) {
	const [mainTab, setMainTab] = useState<MainTab>('visitas');
	const [turnosActivos, setTurnosActivos] = useState<TurnoActivoRow[]>([]);
	const [loadingTurnos, setLoadingTurnos] = useState(false);
	const [turnosError, setTurnosError] = useState('');

	const [expandedBadge, setExpandedBadge] = useState<{
		numeroVisita: number;
		kind: ClinicalBadgeKind;
	} | null>(null);
	const [detailCache, setDetailCache] = useState<Record<number, VisitDetailPayload>>({});
	const [loadingDetail, setLoadingDetail] = useState<number | null>(null);
	const [detailError, setDetailError] = useState('');
	const [exportVisita, setExportVisita] = useState<number | null>(null);
	const [exportGeneral, setExportGeneral] = useState(false);

	useEffect(() => {
		if (!patient?.IdPaciente || mainTab !== 'turnos') return;
		let cancel = false;
		setLoadingTurnos(true);
		setTurnosError('');
		admissionSearchService
			.getTurnosActivos(patient.IdPaciente)
			.then((rows) => {
				if (!cancel) setTurnosActivos(rows);
			})
			.catch((e: unknown) => {
				if (!cancel) {
					setTurnosActivos([]);
					const err = e as { response?: { data?: { mensaje?: string } }; message?: string };
					setTurnosError(
						err?.response?.data?.mensaje || err?.message || 'No se pudieron cargar los turnos',
					);
				}
			})
			.finally(() => {
				if (!cancel) setLoadingTurnos(false);
			});
		return () => {
			cancel = true;
		};
	}, [patient?.IdPaciente, mainTab]);

	const ensureDetail = useCallback(async (numeroVisita: number) => {
		let found: VisitDetailPayload | undefined;
		setDetailCache((prev) => {
			found = prev[numeroVisita];
			return prev;
		});
		if (found) return found;

		setLoadingDetail(numeroVisita);
		setDetailError('');
		try {
			const data = (await loadVisitDetailProgressive(numeroVisita, (partial) => {
				setDetailCache((prev) => ({
					...prev,
					[numeroVisita]: partial as VisitDetailPayload,
				}));
				setLoadingDetail(null);
			})) as VisitDetailPayload;
			setDetailCache((prev) => ({ ...prev, [numeroVisita]: data }));
			return data;
		} catch (e: unknown) {
			setDetailError(admissionApiErrorMessage(e, 'No se pudo cargar el detalle'));
			return null;
		} finally {
			setLoadingDetail(null);
		}
	}, []);

	const handleBadgeClick = useCallback(
		(kind: ClinicalBadgeKind, numeroVisita: number) => {
			if (
				expandedBadge?.numeroVisita === numeroVisita &&
				expandedBadge.kind === kind
			) {
				setExpandedBadge(null);
				return;
			}
			setExpandedBadge({ numeroVisita, kind });
			setDetailError('');
			if (!detailCache[numeroVisita]) void ensureDetail(numeroVisita);
		},
		[expandedBadge, detailCache, ensureDetail],
	);

	const handleExportar = useCallback(
		async (numeroVisita: number) => {
			setDetailError('');
			const data = detailCache[numeroVisita] || (await ensureDetail(numeroVisita));
			if (!data) return;
			setExportVisita(numeroVisita);
		},
		[detailCache, ensureDetail],
	);

	const tipoAtencion = (v: AdmissionSearchRow) => {
		const s = String(v.TipoAtencion || '').trim();
		if (s) return s;
		const d = String(v.TipoPacienteDescripcion || v.EstadoAmbulatorioDescripcion || '').trim();
		return d || 'Sin clasificar';
	};

	const tipoClass = (v: AdmissionSearchRow) => {
		const t = tipoAtencion(v).toLowerCase();
		if (t.includes('ambul')) return styles.typeAmbulatorio;
		if (t.includes('intern')) return styles.typeInternado;
		return styles.typeUnknown;
	};

	const expandedSection: VisitDetailTabId | undefined = expandedBadge
		? clinicalBadgeToTab(expandedBadge.kind)
		: undefined;

	const activeTab: MainTab = hideTurnosTab ? 'visitas' : mainTab;

	const pickPersonal = (key: keyof AdmissionSearchRow) => {
		const rows = [patient, ...visits];
		for (const r of rows) {
			const v = String(r[key] ?? '').trim();
			if (v) return v;
		}
		return '';
	};
	const cobertura = pickPersonal('CoberturaOS');
	const localidad = pickPersonal('Localidad');
	const ssn = pickPersonal('NumeroSSN');
	const hc = pickPersonal('NumeroHC');
	const dni = pickPersonal('NumeroDocumento');
	const centro = pickPersonal('CentroSalud');
	const sexo = pickPersonal('SexoDescripcion');
	const nacimiento = pickPersonal('FechaNacimiento');
	const edad = (() => {
		if (!nacimiento) return '';
		const d = new Date(`${nacimiento}T00:00:00`);
		if (Number.isNaN(d.getTime())) return '';
		const now = new Date();
		let years = now.getFullYear() - d.getFullYear();
		const m = now.getMonth() - d.getMonth();
		if (m < 0 || (m === 0 && now.getDate() < d.getDate())) years -= 1;
		return years >= 0 && years < 130 ? String(years) : '';
	})();

	const nacLabel = (() => {
		if (!nacimiento) return '';
		const m = nacimiento.match(/^(\d{4})-(\d{2})-(\d{2})/);
		if (!m) return nacimiento;
		return `${m[3]}/${m[2]}/${m[1]}`;
	})();

	return (
		<>
			<article
				className={`${styles.patientCard}${fillHeight ? ` ${styles.patientCardBleed}` : ''}`}
				aria-label="Datos del paciente"
			>
				<div className={styles.patientCardTop}>
					<div className={styles.patientCardIdentity}>
						<p className={styles.patientCardEyebrow}>
							Historial del paciente
							{visits.length ? ` · ${visits.length} ${visits.length === 1 ? 'visita' : 'visitas'}` : ''}
						</p>
						{dni ? <p className={styles.patientCardDoc}>DNI {dni}</p> : null}
						<h3 className={styles.patientCardName}>
							{patient.ApellidoYNombre || 'Paciente'}
						</h3>
					</div>
					{activeTab === 'visitas' && visits.length > 0 ? (
						<button
							type="button"
							className={styles.exportGeneralBtn}
							onClick={() => setExportGeneral(true)}
						>
							Exportar carpeta…
						</button>
					) : null}
				</div>
				<div className={styles.patientCardGrid}>
					<div className={styles.patientCardFact}>
						<span className={styles.patientCardLbl}>HC</span>
						<span className={styles.patientCardVal}>{hc || '—'}</span>
					</div>
					{ssn ? (
						<div className={styles.patientCardFact}>
							<span className={styles.patientCardLbl}>SSN / Afiliado</span>
							<span className={styles.patientCardVal}>{ssn}</span>
						</div>
					) : null}
					{sexo ? (
						<div className={styles.patientCardFact}>
							<span className={styles.patientCardLbl}>Sexo</span>
							<span className={styles.patientCardVal}>{sexo}</span>
						</div>
					) : null}
					{nacLabel ? (
						<div className={styles.patientCardFact}>
							<span className={styles.patientCardLbl}>Nacimiento</span>
							<span className={styles.patientCardVal}>
								{nacLabel}
								{edad ? ` (${edad} años)` : ''}
							</span>
						</div>
					) : null}
					<div className={styles.patientCardFact}>
						<span className={styles.patientCardLbl}>Cobertura</span>
						<span className={styles.patientCardVal}>{cobertura || '—'}</span>
					</div>
					{localidad ? (
						<div className={styles.patientCardFact}>
							<span className={styles.patientCardLbl}>Localidad</span>
							<span className={styles.patientCardVal}>{localidad}</span>
						</div>
					) : null}
					{centro ? (
						<div className={styles.patientCardFact}>
							<span className={styles.patientCardLbl}>Centro</span>
							<span className={styles.patientCardVal}>{centro}</span>
						</div>
					) : null}
				</div>
			</article>

			{hideTurnosTab ? null : (
				<div className={styles.mainTabs} role="tablist" aria-label="Secciones de carpeta">
					<button
						type="button"
						role="tab"
						aria-selected={mainTab === 'visitas'}
						className={mainTab === 'visitas' ? styles.mainTabActive : styles.mainTab}
						onClick={() => setMainTab('visitas')}
					>
						Visitas
						<span className={styles.tabCount}>{visits.length}</span>
					</button>
					<button
						type="button"
						role="tab"
						aria-selected={mainTab === 'turnos'}
						className={mainTab === 'turnos' ? styles.mainTabActive : styles.mainTab}
						onClick={() => setMainTab('turnos')}
					>
						Turnos activos
					</button>
				</div>
			)}

			{activeTab === 'visitas' ? (
				<div
					className={`${styles.list} ${fillHeight ? styles.listFill : ''}`}
					role="tabpanel"
				>
					{visits.length === 0 ? (
						<p className={styles.emptyMsg}>Sin visitas registradas para este paciente.</p>
					) : (
						visits.map((visit) => {
							const nv = visit.NumeroVisita;
							const isExpandedHere = expandedBadge?.numeroVisita === nv;
							const cached = detailCache[nv];
							const loadingHere = loadingDetail === nv;

							return (
								<article key={nv} className={styles.visitCard}>
									<div className={styles.visitHead}>
										<span className={styles.visitTitle}>Visita #{nv}</span>
										<span className={styles.visitDate}>
											Ing. {visit.FechaAdmision || '—'} {visit.HoraAdmision || ''}
											{' · '}
											Egr.{' '}
											{visit.FechaEgreso
												? `${visit.FechaEgreso}${visit.HoraEgreso ? ` ${visit.HoraEgreso}` : ''}`
												: '—'}
										</span>
										<button
											type="button"
											className={styles.exportBtn}
											onClick={() => void handleExportar(nv)}
											disabled={loadingDetail === nv}
										>
											Exportar…
										</button>
										<Link
											href={`/dashboard/visita/${nv}`}
											className={styles.clinicalLink}
											{...(clinicalLinkNewTab
												? { target: '_blank', rel: 'noopener noreferrer' }
												: {})}
										>
											Carga clínica
										</Link>
									</div>
									<div className={styles.visitMetaRow}>
										<span className={`${styles.visitTypeBadge} ${tipoClass(visit)}`}>
											{tipoAtencion(visit)}
										</span>
									</div>
									{(visit.DiagnosticoDescripcion ||
										visit.Diagnostico ||
										visit.ServicioEgresoDescripcion ||
										(visit.DiasInternacion != null && Number(visit.DiasInternacion) > 0)) && (
										<div className={styles.visitPrincipalInfo}>
											{visit.DiagnosticoDescripcion || visit.Diagnostico ? (
												<p className={styles.visitDx}>
													<span className={styles.visitInfoLabel}>Diagnóstico</span>
													{visit.DiagnosticoDescripcion || visit.Diagnostico}
												</p>
											) : null}
											{visit.ServicioEgresoDescripcion &&
											String(visit.ServicioEgresoDescripcion).trim() !== '0' ? (
												<p className={styles.visitSvc}>
													<span className={styles.visitInfoLabel}>
														{tipoAtencion(visit) === 'Internado'
															? 'Servicio / sector'
															: 'Servicio al egreso'}
													</span>
													{visit.ServicioEgresoDescripcion}
												</p>
											) : null}
											{tipoAtencion(visit) === 'Internado' &&
											visit.DiasInternacion != null &&
											Number(visit.DiasInternacion) > 0 ? (
												<p className={styles.visitSvc}>
													<span className={styles.visitInfoLabel}>Días de internación</span>
													{Number(visit.DiasInternacion)}{' '}
													{Number(visit.DiasInternacion) === 1 ? 'día' : 'días'}
												</p>
											) : null}
										</div>
									)}
									<div className={styles.badgeReveal}>
										<VisitClinicalBadges
											row={visit}
											activeKind={isExpandedHere ? expandedBadge?.kind : undefined}
											onBadgeClick={handleBadgeClick}
											asTabs
											attached={isExpandedHere}
										/>
										{isExpandedHere && expandedSection && expandedSection !== 'resumen' ? (
											<div className={styles.inlinePanel}>
												{detailError && !loadingHere ? (
													<p className={styles.detailError}>{detailError}</p>
												) : null}
												<AdmissionVisitDetailContent
													numeroVisita={nv}
													loading={loadingHere}
													data={cached ?? null}
													singleSectionOnly={expandedSection}
													hideToolbar
													hideResumen
													hidePatientSnapshot
													onReloadData={() => {
														setDetailCache((prev) => {
															const next = { ...prev };
															delete next[nv];
															return next;
														});
														void ensureDetail(nv);
													}}
												/>
											</div>
										) : null}
									</div>
								</article>
							);
						})
					)}
				</div>
			) : (
				<div className={styles.turnosPanel} role="tabpanel">
					{loadingTurnos ? (
						<div className={styles.turnosLoading}>
							<span className={styles.spinner} aria-hidden />
						</div>
					) : turnosError ? (
						<p className={styles.detailError}>{turnosError}</p>
					) : turnosActivos.length === 0 ? (
						<p className={styles.emptyMsg}>
							No hay turnos activos (ocupados, desde hoy en adelante).
						</p>
					) : (
						<div className={styles.turnosList}>
							{turnosActivos.map((t) => (
								<div key={t.idTurno} className={styles.turnoCard}>
									<div className={styles.turnoHead}>
										<strong>{formatFechaTurno(t.fecha)}</strong>
										<span className={styles.turnoHora}>{t.hora ?? '—'}</span>
									</div>
									<p className={styles.turnoProf}>
										{t.profesionalNombre ||
											(t.profesional ? `Mat. ${t.profesional}` : '—')}
									</p>
									<div className={styles.turnoMeta}>
										<span>Sector {t.sector || '—'}</span>
										<span
											className={badgeEstadoTurno(t.estado, t.esSobreturno)}
										>
											{t.estado}
											{t.esSobreturno ? ' · ST' : ''}
										</span>
									</div>
									{t.observaciones ? (
										<p className={styles.turnoObs}>{t.observaciones}</p>
									) : null}
								</div>
							))}
						</div>
					)}
				</div>
			)}

			{exportVisita != null ? (
				<AdmissionVisitExportModal
					isOpen
					onClose={() => setExportVisita(null)}
					numeroVisita={exportVisita}
					evolucionesMedicas={detailCache[exportVisita]?.evolucionesMedicas}
				/>
			) : null}
			{exportGeneral ? (
				<AdmissionVisitExportModal
					isOpen
					onClose={() => setExportGeneral(false)}
					idPaciente={patient.IdPaciente}
				/>
			) : null}
		</>
	);
}
