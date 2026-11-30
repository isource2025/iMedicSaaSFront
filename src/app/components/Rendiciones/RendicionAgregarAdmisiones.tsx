'use client';

import { Fragment, useMemo, useState, type ChangeEvent } from 'react';
import { AlertTriangle, ArrowLeft, CalendarRange, Check, Search } from 'lucide-react';
import ConfirmDialog from '@/app/components/Agenda/ConfirmDialog';
import { useToast } from '@/app/components/UI/ToastProvider';
import { rendicionesService } from '@/app/services/rendicionesService';
import { mensajeDeError } from '@/app/utils/apiError';
import type {
	AdmisionAgregable,
	BusquedaAdmisionesAgregar,
	FiltrosAdmisionesAgregar,
	LineaDesglose,
	TipoAgregable,
} from '@/app/types/rendiciones';
import { fmtFecha, fmtMoneda, fmtNumero } from '@/app/components/Facturacion/formato';
import s from '@/app/components/admission/visitDetail/VisitDetail.module.css';
import c from '@/app/components/Facturacion/Facturacion.module.css';
import a from './RendicionAgregar.module.css';

const RUBRO: Record<TipoAgregable, string> = { H: 'HON', G: 'GAS', M: 'MED' };
const FILTROS_TIPO: { id: 'todos' | TipoAgregable; label: string }[] = [
	{ id: 'todos', label: 'Todos' },
	{ id: 'H', label: 'Honorarios' },
	{ id: 'G', label: 'Gastos' },
	{ id: 'M', label: 'Medicamentos' },
];
const MAX_PORCENTAJE = 999.99;

const FILTROS_VACIOS: FiltrosAdmisionesAgregar = {
	visita: '',
	paciente: '',
	documento: '',
	legajoArt: '',
	nombre: '',
	ingresoDesde: '',
	ingresoHasta: '',
	egresoDesde: '',
	egresoHasta: '',
};

interface Props {
	id: number;
	cobertura: string;
	/** ISO del primer día del período de la rendición. */
	periodo: string | null;
	/** Se grabaron líneas: la rendición tiene que recargarse. */
	onAgregado: () => void;
}

function rangoDelMes(periodo: string | null): [string, string] | null {
	const m = /^(\d{4})-(\d{2})/.exec(periodo || '');
	if (!m) return null;
	const ultimo = new Date(Date.UTC(Number(m[1]), Number(m[2]), 0)).getUTCDate();
	return [`${m[1]}-${m[2]}-01`, `${m[1]}-${m[2]}-${String(ultimo).padStart(2, '0')}`];
}

const documento = (v: AdmisionAgregable) => {
	const d = v.paciente.documento;
	if (!d) return '—';
	return `${d.tipo && d.tipo !== 'DNI' ? `${d.tipo} ` : ''}${d.numero}`;
};

function descripcion(l: LineaDesglose): string {
	if (l.tipo.valor === 'H' && l.profesional) {
		const fn = (l.funcion?.descripcion || '').slice(0, 3).toUpperCase();
		const prof = `${l.profesional.matricula}-${l.profesional.nombre || 'Sin nombre'}`;
		return `${l.practica.descripcion || 'Sin descripción'} · ${fn ? `${fn}: ` : ''}${prof}`;
	}
	return l.practica.descripcion || 'Sin descripción en catálogo';
}

const importe = (l: LineaDesglose, pct: number) => ((l.valorUnitario ?? 0) * l.cantidad * pct) / 100;

function Casilla({ marcada, parcial, disabled, onChange, label }: {
	marcada: boolean;
	parcial?: boolean;
	disabled?: boolean;
	onChange: (v: boolean) => void;
	label: string;
}) {
	return (
		<input
			type='checkbox'
			checked={marcada}
			disabled={disabled}
			aria-label={label}
			ref={(el) => {
				if (el) el.indeterminate = Boolean(parcial) && !marcada;
			}}
			onChange={(e) => onChange(e.target.checked)}
			onClick={(e) => e.stopPropagation()}
		/>
	);
}

export default function RendicionAgregarAdmisiones({ id, cobertura, periodo, onAgregado }: Props) {
	const toast = useToast();
	const [paso, setPaso] = useState<'buscar' | 'desglose'>('buscar');

	// ── Paso 1: búsqueda ──
	const [filtros, setFiltros] = useState<FiltrosAdmisionesAgregar>(() => {
		const mes = rangoDelMes(periodo);
		return mes ? { ...FILTROS_VACIOS, ingresoDesde: mes[0], ingresoHasta: mes[1] } : FILTROS_VACIOS;
	});
	const [busqueda, setBusqueda] = useState<BusquedaAdmisionesAgregar | null>(null);
	const [buscando, setBuscando] = useState(false);
	const [errorBusqueda, setErrorBusqueda] = useState<string | null>(null);
	const [elegidas, setElegidas] = useState<Set<number>>(new Set());

	// ── Paso 2: desglose ──
	const [lineas, setLineas] = useState<LineaDesglose[]>([]);
	const [visitasDesglose, setVisitasDesglose] = useState<number[]>([]);
	const [cargandoDesglose, setCargandoDesglose] = useState(false);
	const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
	const [porcentajes, setPorcentajes] = useState<Record<string, string>>({});
	const [filtroTipo, setFiltroTipo] = useState<'todos' | TipoAgregable>('todos');
	const [pctDefault, setPctDefault] = useState('100');
	const [confirmar, setConfirmar] = useState(false);
	const [grabando, setGrabando] = useState(false);

	const set = (k: keyof FiltrosAdmisionesAgregar) => (e: ChangeEvent<HTMLInputElement>) =>
		setFiltros((f) => ({ ...f, [k]: e.target.value }));

	const buscar = async (f = filtros) => {
		setBuscando(true);
		setErrorBusqueda(null);
		try {
			const r = await rendicionesService.buscarAdmisiones(id, f);
			setBusqueda(r);
			setElegidas(new Set(r.filas.map((v) => v.numeroVisita)));
		} catch (e) {
			setErrorBusqueda(mensajeDeError(e, 'No se pudieron buscar las admisiones'));
		} finally {
			setBuscando(false);
		}
	};

	const filasBusqueda = busqueda?.filas ?? [];
	const todasElegidas = filasBusqueda.length > 0 && filasBusqueda.every((v) => elegidas.has(v.numeroVisita));
	const alternarAdmision = (n: number, v: boolean) =>
		setElegidas((prev) => {
			const sig = new Set(prev);
			if (v) sig.add(n);
			else sig.delete(n);
			return sig;
		});

	const verDesglose = async () => {
		const visitas = filasBusqueda.filter((v) => elegidas.has(v.numeroVisita)).map((v) => v.numeroVisita);
		if (!visitas.length) return;
		setCargandoDesglose(true);
		try {
			const d = await rendicionesService.desgloseAgregar(id, visitas);
			setLineas(d.lineas);
			setVisitasDesglose(visitas);
			setMarcadas(new Set(d.lineas.filter((l) => !l.error).map((l) => l.clave)));
			setPorcentajes({});
			setFiltroTipo('todos');
			setPaso('desglose');
		} catch (e) {
			toast.error(mensajeDeError(e, 'No se pudieron valorizar las admisiones'));
		} finally {
			setCargandoDesglose(false);
		}
	};

	// ── Derivados del desglose ──
	const pctDe = (l: LineaDesglose) => {
		const v = porcentajes[l.clave];
		if (v === undefined) return 100;
		const n = Number(v.replace(',', '.'));
		return Number.isFinite(n) ? n : NaN;
	};
	const pctValido = (p: number) => Number.isFinite(p) && p > 0 && p <= MAX_PORCENTAJE;

	const validas = useMemo(() => lineas.filter((l) => !l.error), [lineas]);
	const conError = useMemo(() => lineas.filter((l) => l.error), [lineas]);
	const visibles = useMemo(
		() => (filtroTipo === 'todos' ? validas : validas.filter((l) => l.tipo.valor === filtroTipo)),
		[validas, filtroTipo],
	);
	const grupos = useMemo(() => {
		const m = new Map<number, LineaDesglose[]>();
		for (const l of visibles) {
			const g = m.get(l.numeroVisita);
			if (g) g.push(l);
			else m.set(l.numeroVisita, [l]);
		}
		return Array.from(m.entries());
	}, [visibles]);
	const gruposError = useMemo(() => {
		const m = new Map<string, LineaDesglose[]>();
		for (const l of conError) {
			const k = l.error || '';
			const g = m.get(k);
			if (g) g.push(l);
			else m.set(k, [l]);
		}
		return Array.from(m.entries());
	}, [conError]);

	const conteoTipo = useMemo(() => {
		const r = { todos: 0, H: 0, G: 0, M: 0 };
		for (const l of validas) {
			r.todos += 1;
			r[l.tipo.valor] += 1;
		}
		return r;
	}, [validas]);

	const resumen = useMemo(() => {
		const r = { todos: { n: 0, importe: 0 }, H: { n: 0, importe: 0 }, G: { n: 0, importe: 0 }, M: { n: 0, importe: 0 } };
		for (const l of validas) {
			if (!marcadas.has(l.clave)) continue;
			const imp = pctValido(pctDe(l)) ? importe(l, pctDe(l)) : 0;
			r[l.tipo.valor].n += 1;
			r[l.tipo.valor].importe += imp;
			r.todos.n += 1;
			r.todos.importe += imp;
		}
		return r;
		// eslint-disable-next-line react-hooks/exhaustive-deps -- pctDe depende de `porcentajes`
	}, [validas, marcadas, porcentajes]);

	const pctInvalidos = validas.filter((l) => marcadas.has(l.clave) && !pctValido(pctDe(l))).length;

	const marcar = (claves: string[], v: boolean) =>
		setMarcadas((prev) => {
			const sig = new Set(prev);
			for (const k of claves) {
				if (v) sig.add(k);
				else sig.delete(k);
			}
			return sig;
		});

	const aplicarPctDefault = () => {
		const p = Number(pctDefault.replace(',', '.'));
		if (!pctValido(p)) {
			toast.warning(`El porcentaje tiene que ser mayor a 0 y hasta ${MAX_PORCENTAJE}.`);
			return;
		}
		setPorcentajes((prev) => {
			const sig = { ...prev };
			for (const l of visibles) sig[l.clave] = String(p);
			return sig;
		});
	};

	const grabar = async () => {
		const elegidasLineas = validas
			.filter((l) => marcadas.has(l.clave))
			.map((l) => ({ tipo: l.tipo.valor, idOrigen: l.idOrigen, porcentaje: pctDe(l) }));
		setGrabando(true);
		try {
			const r = await rendicionesService.confirmarAgregar(id, visitasDesglose, elegidasLineas);
			setConfirmar(false);
			toast.success(`Se agregaron ${fmtNumero(r.grabadas)} prestaciones a la rendición.`);
			if (r.omitidas > 0) {
				toast.warning(
					`${fmtNumero(r.omitidas)} prestaciones no se grabaron: ya estaban facturadas o cambió su valorización. Volvé a buscar.`,
				);
			}
			onAgregado();
			setPaso('buscar');
			setLineas([]);
			await buscar();
		} catch (e) {
			setConfirmar(false);
			toast.error(mensajeDeError(e, 'No se pudieron agregar las admisiones'));
		} finally {
			setGrabando(false);
		}
	};

	const Pasos = (
		<div className={a.pasos} aria-label='Pasos'>
			<span className={`${a.paso} ${paso === 'buscar' ? a.pasoOn : ''}`}>
				<span className={a.pasoNro}>1</span> Buscar y elegir admisiones
			</span>
			<span aria-hidden>›</span>
			<span className={`${a.paso} ${paso === 'desglose' ? a.pasoOn : ''}`}>
				<span className={a.pasoNro}>2</span> Desglose y valorización
			</span>
		</div>
	);

	// ─────────────────────────────── Paso 1 ───────────────────────────────
	if (paso === 'buscar') {
		const mes = rangoDelMes(periodo);
		const nElegidas = filasBusqueda.filter((v) => elegidas.has(v.numeroVisita)).length;
		return (
			<div className={a.panel}>
				<div className={a.cabecera}>
					{Pasos}
					<form
						className={a.filtros}
						onSubmit={(e) => {
							e.preventDefault();
							buscar();
						}}
					>
						<label className={c.campo}>
							<span className={c.campoLabel}>N° de admisión</span>
							<input className={c.input} inputMode='numeric' value={filtros.visita} onChange={set('visita')} />
						</label>
						<label className={c.campo}>
							<span className={c.campoLabel}>ID paciente</span>
							<input className={c.input} inputMode='numeric' value={filtros.paciente} onChange={set('paciente')} />
						</label>
						<label className={c.campo}>
							<span className={c.campoLabel}>N° documento</span>
							<input className={c.input} inputMode='numeric' value={filtros.documento} onChange={set('documento')} />
						</label>
						<label className={c.campo}>
							<span className={c.campoLabel}>N° legajo ART</span>
							<input className={c.input} value={filtros.legajoArt} onChange={set('legajoArt')} />
						</label>
						<label className={c.campo} style={{ gridColumn: 'span 2' }}>
							<span className={c.campoLabel}>Nombre del paciente</span>
							<input className={c.input} value={filtros.nombre} onChange={set('nombre')} placeholder='Apellido y/o nombre' />
						</label>
						<div className={c.campo}>
							<span className={c.campoLabel}>Fecha de ingreso</span>
							<div className={a.rango}>
								<input type='date' className={c.input} value={filtros.ingresoDesde} onChange={set('ingresoDesde')} aria-label='Ingreso desde' />
								<input type='date' className={c.input} value={filtros.ingresoHasta} onChange={set('ingresoHasta')} aria-label='Ingreso hasta' />
							</div>
						</div>
						<div className={c.campo}>
							<span className={c.campoLabel}>Fecha de egreso</span>
							<div className={a.rango}>
								<input type='date' className={c.input} value={filtros.egresoDesde} onChange={set('egresoDesde')} aria-label='Egreso desde' />
								<input type='date' className={c.input} value={filtros.egresoHasta} onChange={set('egresoHasta')} aria-label='Egreso hasta' />
							</div>
						</div>
						<div className={a.filtrosAcciones}>
							<span className={a.cobertura}>
								Cobertura: <strong>{cobertura}</strong>
							</span>
							<div className={c.accionesDerecha}>
								{mes ? (
									<button
										type='button'
										className={c.btnGhost}
										onClick={() => {
											const f = { ...FILTROS_VACIOS, ingresoDesde: mes[0], ingresoHasta: mes[1] };
											setFiltros(f);
											buscar(f);
										}}
									>
										<CalendarRange size={15} aria-hidden />
										Todo el mes de la rendición
									</button>
								) : null}
								<button type='button' className={c.btnGhost} onClick={() => setFiltros(FILTROS_VACIOS)}>
									Limpiar
								</button>
								<button type='submit' className={c.btnPrimary} disabled={buscando}>
									<Search size={15} aria-hidden />
									{buscando ? 'Buscando…' : 'Buscar'}
								</button>
							</div>
						</div>
					</form>
					{errorBusqueda ? <p className={c.error}>{errorBusqueda}</p> : null}
					{busqueda?.recortado ? (
						<p className={c.warning}>
							Se muestran las primeras {fmtNumero(busqueda.max)} admisiones. Acotá los filtros para ver el resto.
						</p>
					) : null}
				</div>

				{!busqueda ? (
					<p className={s.empty}>Elegí los filtros y buscá. Por ejemplo, todo el mes de la rendición para esta cobertura.</p>
				) : filasBusqueda.length === 0 ? (
					<p className={s.empty}>No hay admisiones con prestaciones sin facturar para estos filtros.</p>
				) : (
					<>
						<div className={`${c.grillaWrap} ${a.grillaFlex}`} style={{ opacity: buscando ? 0.6 : 1 }}>
							<table className={c.grilla}>
								<thead>
									<tr>
										<th className={a.colCheck}>
											<Casilla
												marcada={todasElegidas}
												parcial={nElegidas > 0}
												label='Marcar todas las admisiones'
												onChange={(v) => setElegidas(v ? new Set(filasBusqueda.map((f) => f.numeroVisita)) : new Set())}
											/>
										</th>
										<th title='Clase de paciente'>Cl.</th>
										<th className={c.num}>N° Adm.</th>
										<th>Paciente</th>
										<th className={c.num}>Documento</th>
										<th>Ingreso</th>
										<th>Egreso</th>
										<th className={c.num}>Honorarios</th>
										<th className={c.num}>Gastos</th>
										<th className={c.num}>Medicamentos</th>
									</tr>
								</thead>
								<tbody>
									{filasBusqueda.map((v) => {
										const on = elegidas.has(v.numeroVisita);
										return (
											<tr
												key={v.numeroVisita}
												className={`${c.filaClickable} ${on ? '' : a.filaDesmarcada}`}
												onClick={() => alternarAdmision(v.numeroVisita, !on)}
											>
												<td className={a.colCheck}>
													<Casilla
														marcada={on}
														label={`Admisión ${v.numeroVisita}`}
														onChange={(x) => alternarAdmision(v.numeroVisita, x)}
													/>
												</td>
												<td title={v.clase?.descripcion}>{v.clase?.valor || '—'}</td>
												<td className={c.num}>{v.numeroVisita}</td>
												<td>{v.paciente.nombre || <span className={c.subtexto}>Sin paciente</span>}</td>
												<td className={c.num}>{documento(v)}</td>
												<td>{fmtFecha(v.ingreso) || '—'}</td>
												<td>{fmtFecha(v.egreso) || '—'}</td>
												{(['honorarios', 'gastos', 'medicamentos'] as const).map((k) => (
													<td key={k} className={`${c.num} ${v.pendientes[k] ? '' : c.numMuted}`}>
														{fmtNumero(v.pendientes[k])}
													</td>
												))}
											</tr>
										);
									})}
								</tbody>
							</table>
						</div>
						<div className={a.footerBar}>
							<span className={a.totalFooter}>
								<span>
									<strong>{fmtNumero(nElegidas)}</strong> de {fmtNumero(filasBusqueda.length)} admisiones marcadas
								</span>
							</span>
							<button type='button' className={c.btnPrimary} onClick={verDesglose} disabled={!nElegidas || cargandoDesglose}>
								{cargandoDesglose ? 'Valorizando…' : 'Aceptar y ver desglose'}
							</button>
						</div>
					</>
				)}
			</div>
		);
	}

	// ─────────────────────────────── Paso 2 ───────────────────────────────
	const visiblesMarcadas = visibles.filter((l) => marcadas.has(l.clave)).length;
	const paciente = (n: number) => lineas.find((l) => l.numeroVisita === n)?.paciente;

	return (
		<div className={a.panel}>
			<div className={a.cabecera}>
				{Pasos}
				<div className={a.filtrosTipo} role='group' aria-label='Filtrar por tipo'>
					{FILTROS_TIPO.map((f) => (
						<button
							key={f.id}
							type='button'
							className={`${a.filtroTipo} ${filtroTipo === f.id ? a.filtroTipoOn : ''}`}
							onClick={() => setFiltroTipo(f.id)}
							aria-pressed={filtroTipo === f.id}
						>
							<span className={a.filtroTipoLabel}>{f.label}</span>
							<span className={a.filtroTipoMeta}>
								{fmtNumero(conteoTipo[f.id])} · {fmtMoneda(resumen[f.id].importe)} marcados
							</span>
						</button>
					))}
				</div>
				<div className={c.accionesGrilla} style={{ marginBottom: 0 }}>
					<button type='button' className={c.btnGhost} onClick={() => marcar(visibles.map((l) => l.clave), true)}>
						<Check size={15} aria-hidden />
						Todos
					</button>
					<button type='button' className={c.btnGhost} onClick={() => marcar(visibles.map((l) => l.clave), false)}>
						Ninguno
					</button>
					<span className={c.subtexto}>
						{fmtNumero(visiblesMarcadas)} de {fmtNumero(visibles.length)}{' '}
						{filtroTipo === 'todos' ? 'prestaciones' : FILTROS_TIPO.find((f) => f.id === filtroTipo)?.label.toLowerCase()} marcadas
					</span>
					<div className={c.accionesDerecha}>
						<label className={a.pctDefault}>
							% por defecto
							<input
								className={a.inputPct}
								inputMode='decimal'
								value={pctDefault}
								onChange={(e) => setPctDefault(e.target.value)}
							/>
						</label>
						<button type='button' className={c.btnGhost} onClick={aplicarPctDefault} disabled={!visibles.length}>
							Aplicar a {filtroTipo === 'todos' ? 'todas' : 'las filtradas'}
						</button>
					</div>
				</div>
			</div>

			<div className={a.cuerpo}>
				{visibles.length === 0 ? (
					<p className={s.empty}>
						{validas.length ? 'No hay prestaciones de este tipo.' : 'Ninguna prestación pendiente se pudo valorizar.'}
					</p>
				) : (
					<div className={`${c.grillaWrap} ${a.grillaLibre}`}>
						<table className={c.grilla}>
							<thead>
								<tr>
									<th className={a.colCheck} />
									<th>Rubro</th>
									<th>Mód.</th>
									<th className={c.num}>Código</th>
									<th>Descripción</th>
									<th>Fecha</th>
									<th className={c.num}>Cant.</th>
									<th className={c.num}>Valorizado</th>
									<th className={c.num}>% a facturar</th>
									<th className={c.num}>Importe</th>
									<th>Autorización</th>
								</tr>
							</thead>
							<tbody>
								{grupos.map(([nro, ls]) => {
									const n = ls.filter((l) => marcadas.has(l.clave)).length;
									return (
										<Fragment key={nro}>
											<tr className={a.filaGrupo}>
												<td className={a.colCheck}>
													<Casilla
														marcada={n === ls.length}
														parcial={n > 0}
														label={`Marcar admisión ${nro}`}
														onChange={(v) => marcar(ls.map((l) => l.clave), v)}
													/>
												</td>
												<td colSpan={10}>
													Admisión {nro}
													{paciente(nro) ? ` · ${paciente(nro)}` : ''}
													<span className={c.subtexto}> · {fmtNumero(n)} de {fmtNumero(ls.length)} marcadas</span>
												</td>
											</tr>
											{ls.map((l) => {
												const on = marcadas.has(l.clave);
												const pct = pctDe(l);
												const valido = pctValido(pct);
												return (
													<tr key={l.clave} className={on ? undefined : a.filaDesmarcada}>
														<td className={a.colCheck}>
															<Casilla marcada={on} label={`Facturar ${descripcion(l)}`} onChange={(v) => marcar([l.clave], v)} />
														</td>
														<td title={l.tipo.descripcion}>{RUBRO[l.tipo.valor]}</td>
														<td title={l.modulo.descripcion}>{l.modulo.valor}</td>
														<td className={c.num}>{l.practica.codigo}</td>
														<td title={descripcion(l)}>{descripcion(l)}</td>
														<td>{fmtFecha(l.fecha) || '—'}</td>
														<td className={c.num}>{fmtNumero(l.cantidad)}</td>
														<td className={`${c.num} ${l.valorUnitario ? '' : c.numMuted}`}>{fmtMoneda(l.valorUnitario)}</td>
														<td className={c.num}>
															<input
																className={a.inputPct}
																inputMode='decimal'
																value={porcentajes[l.clave] ?? '100'}
																disabled={!on}
																aria-invalid={on && !valido}
																style={on && !valido ? { borderColor: '#dc2626' } : undefined}
																aria-label={`Porcentaje a facturar de ${descripcion(l)}`}
																onChange={(e) => setPorcentajes((p) => ({ ...p, [l.clave]: e.target.value }))}
															/>
														</td>
														<td className={c.num}>
															<strong>{on && valido ? fmtMoneda(importe(l, pct)) : '—'}</strong>
														</td>
														<td>{l.autorizacion?.descripcion || '—'}</td>
													</tr>
												);
											})}
										</Fragment>
									);
								})}
							</tbody>
						</table>
					</div>
				)}

				{conError.length ? (
					<div className={a.revision}>
						<h4 className={a.revisionTitulo}>
							<AlertTriangle size={16} aria-hidden />
							Para revisar · {fmtNumero(conError.length)} prestaciones sin valorizar
						</h4>
						<p className={c.subtexto} style={{ marginBottom: '0.5rem' }}>
							No se pueden facturar hasta corregir el convenio o el catálogo. Quedan pendientes para una próxima rendición.
						</p>
						<div className={c.grillaWrap} style={{ maxHeight: '12rem' }}>
							<table className={c.grilla}>
								<thead>
									<tr>
										<th>Rubro</th>
										<th className={c.num}>N° Adm.</th>
										<th>Paciente</th>
										<th className={c.num}>Código</th>
										<th>Descripción</th>
										<th>Fecha</th>
									</tr>
								</thead>
								<tbody>
									{gruposError.map(([mensaje, ls]) => (
										<Fragment key={mensaje}>
											<tr className={a.grupoError}>
												<td colSpan={6}>
													{mensaje} · {fmtNumero(ls.length)}
												</td>
											</tr>
											{ls.map((l) => (
												<tr key={l.clave} className={a.filaError}>
													<td title={l.tipo.descripcion}>{RUBRO[l.tipo.valor]}</td>
													<td className={c.num}>{l.numeroVisita}</td>
													<td>{l.paciente || '—'}</td>
													<td className={c.num}>{l.practica.codigo}</td>
													<td>{descripcion(l)}</td>
													<td>{fmtFecha(l.fecha) || '—'}</td>
												</tr>
											))}
										</Fragment>
									))}
								</tbody>
							</table>
						</div>
					</div>
				) : null}
			</div>

			<div className={a.footerBar}>
				<span className={a.totalFooter}>
					<span>
						A facturar: <strong>{fmtMoneda(resumen.todos.importe)}</strong> ({fmtNumero(resumen.todos.n)} prestaciones)
					</span>
					<span>Lo que no marques queda pendiente para otra rendición.</span>
				</span>
				{pctInvalidos ? (
					<span className={c.pendientes}>{fmtNumero(pctInvalidos)} con % inválido</span>
				) : null}
				<button type='button' className={c.btnGhost} onClick={() => setPaso('buscar')} disabled={grabando}>
					<ArrowLeft size={15} aria-hidden />
					Volver
				</button>
				<button
					type='button'
					className={c.btnPrimary}
					onClick={() => setConfirmar(true)}
					disabled={!resumen.todos.n || pctInvalidos > 0 || grabando}
				>
					<Check size={15} aria-hidden />
					Aceptar
				</button>
			</div>

			<ConfirmDialog
				open={confirmar}
				title='Agregar a la rendición'
				message={`Se van a grabar ${fmtNumero(resumen.todos.n)} prestaciones por ${fmtMoneda(resumen.todos.importe)} en la rendición #${id}. Quedan valorizadas y no vuelven a aparecer en otra búsqueda, salvo que las quites desde Gestionar pacientes.`}
				confirmLabel='Grabar'
				busy={grabando}
				onCancel={() => setConfirmar(false)}
				onConfirm={grabar}
			/>
		</div>
	);
}
