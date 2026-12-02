'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
	BadgeCheck,
	Building2,
	Calendar,
	ChevronLeft,
	ChevronRight,
	Filter,
	Hammer,
	HeartPulse,
	IdCard,
	ClipboardList,
	KeyRound,
	PenLine,
	Receipt,
	RefreshCw,
	ShieldCheck,
	Stethoscope,
	TrendingUp,
	User,
} from 'lucide-react';
import {
	Bar,
	BarChart,
	CartesianGrid,
	Cell,
	Legend,
	Pie,
	PieChart,
	ResponsiveContainer,
	Tooltip as RechartsTooltip,
	XAxis,
	YAxis,
} from 'recharts';
import Loader from '@/app/components/Loader/Loader';
import { ExportExcelButton } from '@/app/components/ExportExcelButton';
import { authService } from '@/app/services/authService';
import { obtenerLogoEmpresa } from '@/app/services/empresaService';
import { armarLibroMiProduccion } from '@/app/utils/export/miProduccionExcel';

/** Avatar: foto de personal si existe; si no, ícono según el rol */
function RolAvatar({ fotoSrc }: { fotoSrc?: string | null }) {
	const rol = authService.getCurrentRol();
	const nombre = (rol?.nombre || '').toUpperCase();

	const configs: Record<string, { Icon: React.ElementType; bg: string; color: string; label: string }> = {
		ADMIN:          { Icon: ShieldCheck,  bg: '#eff6ff', color: '#2563eb', label: 'Administrador' },
		MEDICO:         { Icon: Stethoscope,  bg: '#ecfdf5', color: '#059669', label: 'Médico' },
		ENFERMERO:      { Icon: HeartPulse,   bg: '#fff1f2', color: '#e11d48', label: 'Enfermería' },
		ADMINISTRATIVO: { Icon: Hammer,       bg: '#fffbeb', color: '#d97706', label: 'Administrativo' },
		CARGA_HC:       { Icon: IdCard,         bg: '#f0fdf4', color: '#15803d', label: 'Carga de adjunto' },
		PANEL_DATOS:    { Icon: ClipboardList,  bg: '#f8fafc', color: '#475569', label: 'Panel de datos' },
	};
	const cfg = configs[nombre] ?? { Icon: User, bg: '#f1f5f9', color: '#64748b', label: rol?.nombre || 'Usuario' };

	if (fotoSrc) {
		return (
			<img
				src={fotoSrc}
				alt="Foto de perfil"
				title={cfg.label}
				className={styles.avatarImg}
			/>
		);
	}

	return (
		<div
			className={styles.rolAvatar}
			style={{ background: cfg.bg, border: `2px solid ${cfg.color}22` }}
			title={cfg.label}
		>
			<cfg.Icon size={44} color={cfg.color} strokeWidth={1.6} />
		</div>
	);
}
import {
	miPerfilService,
	type MiPerfilResponse,
	type ProduccionFila,
	type ProduccionMesResponse,
} from '@/app/services/miPerfilService';
import styles from './profile.module.css';
import { usePermiso } from '@/app/hooks/usePermiso';
import CambiarPasswordForm from './CambiarPasswordForm';

/** Quita el fondo blanco/gris claro de firmas BMP/JPEG y deja solo el trazo. */
function FirmaImg({ src }: { src: string }) {
	const [readySrc, setReadySrc] = useState<string | null>(null);
	const [empty, setEmpty] = useState(false);

	useEffect(() => {
		let cancelled = false;
		setReadySrc(null);
		setEmpty(false);

		const img = new Image();
		img.onload = () => {
			try {
				const canvas = document.createElement('canvas');
				const w = img.naturalWidth || img.width;
				const h = img.naturalHeight || img.height;
				if (!w || !h) {
					if (!cancelled) setEmpty(true);
					return;
				}
				canvas.width = w;
				canvas.height = h;
				const ctx = canvas.getContext('2d');
				if (!ctx) {
					if (!cancelled) setReadySrc(src);
					return;
				}
				ctx.drawImage(img, 0, 0);
				const imageData = ctx.getImageData(0, 0, w, h);
				const { data } = imageData;
				const threshold = 245;
				let ink = 0;
				for (let i = 0; i < data.length; i += 4) {
					if (data[i] >= threshold && data[i + 1] >= threshold && data[i + 2] >= threshold) {
						data[i + 3] = 0;
					} else if (data[i + 3] > 8) {
						ink += 1;
					}
				}
				if (ink < 40) {
					if (!cancelled) setEmpty(true);
					return;
				}
				ctx.putImageData(imageData, 0, 0);
				const out = canvas.toDataURL('image/png');
				if (!cancelled) setReadySrc(out);
			} catch {
				if (!cancelled) setReadySrc(src);
			}
		};
		img.onerror = () => {
			if (!cancelled) setEmpty(true);
		};
		img.src = src;

		return () => {
			cancelled = true;
		};
	}, [src]);

	if (empty) return <p className={styles.firmaEmpty}>Sin firma registrada</p>;
	if (!readySrc) return null;
	return <img src={readySrc} alt="Firma registrada" className={styles.firmaImg} />;
}

type TabId = 'resumen' | 'produccion' | 'seguridad';

const PIE_COLORS = ['#0891b2', '#0e7490', '#164e63', '#06b6d4', '#7c3aed', '#2563eb', '#059669', '#d97706', '#dc2626'];
const BAR_COLORS = ['#0891b2', '#06b6d4', '#22d3ee', '#67e8f9', '#0284c7', '#0ea5e9', '#38bdf8', '#7dd3fc'];

function defaultMonthRange() {
	const now = new Date();
	const yyyy = now.getFullYear();
	const mm = String(now.getMonth() + 1).padStart(2, '0');
	const dd = String(now.getDate()).padStart(2, '0');
	return { desde: `${yyyy}-${mm}-01`, hasta: `${yyyy}-${mm}-${dd}` };
}

function apiErrorMessage(e: unknown, fallback: string): string {
	if (typeof e === 'object' && e !== null && 'response' in e) {
		const res = (e as { response?: { data?: { mensaje?: unknown } } }).response;
		const m = res?.data?.mensaje;
		if (typeof m === 'string' && m.trim()) return m.trim();
	}
	if (e instanceof Error && e.message) return e.message;
	return fallback;
}

function formatImporte(n: number) {
	if (Number.isNaN(n)) return '—';
	return n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Tooltip del gráfico de torta: nombre completo de la obra social de la porción */
function PieObraSocialTooltip(props: {
	active?: boolean;
	payload?: Array<{
		name?: string;
		value?: number;
		payload?: {
			name?: string;
			value?: number;
			noFacturable?: boolean;
			noFacturableCoberturas?: string[];
		};
	}>;
}) {
	const { active, payload } = props;
	if (!active || !payload?.length) return null;
	const item = payload[0];
	const nombre = item.payload?.name ?? item.name ?? '—';
	const valor = Number(item.payload?.value ?? item.value ?? 0);
	const coberturasNoFact = item.payload?.noFacturableCoberturas ?? [];
	const mostrarDetalleNoFact = !!item.payload?.noFacturable && coberturasNoFact.length > 0;
	return (
		<div className={styles.pieTooltip}>
			<div className={styles.pieTooltipKicker}>Obra social</div>
			<div className={styles.pieTooltipNombre}>{nombre}</div>
			<div className={styles.pieTooltipMonto}>
				Facturado: <strong>${formatImporte(valor)}</strong>
			</div>
			{mostrarDetalleNoFact && (
				<div className={styles.pieTooltipDetalle}>
					<div className={styles.pieTooltipDetalleTitle}>Incluye:</div>
					<ul className={styles.pieTooltipDetalleList}>
						{coberturasNoFact.slice(0, 6).map((cobertura) => (
							<li key={cobertura}>{cobertura}</li>
						))}
						{coberturasNoFact.length > 6 && (
							<li className={styles.pieTooltipDetalleMore}>
								+y {coberturasNoFact.length - 6} obra{coberturasNoFact.length - 6 > 1 ? 's' : ''} social
							</li>
						)}
					</ul>
				</div>
			)}
		</div>
	);
}

function normalizarCobertura(row: ProduccionFila) {
	const cobertura = String(row.cobertura || '').trim();
	return cobertura || '(Sin convenio)';
}

function tieneValorEconomico(row: ProduccionFila) {
	if (row.noFacturable) return false;
	return (
		Math.abs(Number(row.total) || 0) > 0 ||
		Math.abs(Number(row.importeUnitario) || 0) > 0 ||
		Math.abs(Number(row.porcentajeFacturado) || 0) > 0
	);
}

function formatLabel(key: string) {
	const spaced = key.replace(/([A-Z])/g, ' $1').trim();
	return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

const PROFILE_FIELDS = [
	'ApellidoNombre',
	'NumeroDocumento',
	'Telefono',
	'Domicilio',
	'Localidad',
	'Provincia',
	'Nacionalidad',
	'FechaNacimiento',
	'Sexo',
	'EstadoCivil',
	'MatriculaProvincial',
	'MatriculaNacional',
	'Especialidad',
	'Sector',
	'Servicio',
	'ValorFunciones',
	'IdEspecialidadME',
] as const;

const PROFILE_FIELD_LABELS: Partial<Record<(typeof PROFILE_FIELDS)[number], string>> = {
	Localidad: 'Localidad',
	Provincia: 'Provincia',
	Especialidad: 'Especialidad',
	Sector: 'Sector',
	Servicio: 'Servicio',
};

const PROFILE_FIELD_GROUPS = [
	{
		title: 'Datos personales',
		keys: [
			'ApellidoNombre',
			'NumeroDocumento',
			'Telefono',
			'Domicilio',
			'Localidad',
			'Provincia',
			'Nacionalidad',
			'FechaNacimiento',
			'Sexo',
			'EstadoCivil',
		],
	},
	{
		title: 'Datos profesionales',
		keys: [
			'MatriculaProvincial',
			'MatriculaNacional',
			'Especialidad',
			'Sector',
			'Servicio',
			'ValorFunciones',
			'IdEspecialidadME',
		],
	},
] as const;

export default function MiPerfilPage() {
	const def = defaultMonthRange();
	const { puede } = usePermiso();
	const puedeProduccion = puede('USUARIO.PRODUCCION.VER');
	const puedeExportarProduccion = puede('USUARIO.PRODUCCION.EXPORTAR');
	const [tab, setTab] = useState<TabId>('resumen');
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [perfil, setPerfil] = useState<MiPerfilResponse['data'] | null>(null);
	const [profileForm, setProfileForm] = useState<Record<string, string>>({});
	const [introPlayed, setIntroPlayed] = useState(false);
	const [avatarSrc, setAvatarSrc] = useState<string | null>(null);
	const [logoInstitucion, setLogoInstitucion] = useState<string | null>(null);

	const [fechaDesde, setFechaDesde] = useState(def.desde);
	const [fechaHasta, setFechaHasta] = useState(def.hasta);
	const [selectedCobertura, setSelectedCobertura] = useState<string>('');
	const [estadoValorizacion, setEstadoValorizacion] = useState<'todas' | 'valorizadas' | 'no-valorizadas'>(
		'todas',
	);
	const [estadoLiquidacion, setEstadoLiquidacion] = useState<'todas' | 'liquidadas' | 'sin-liquidar'>('todas');
	const [paginaActual, setPaginaActual] = useState(1);

	const [loadProd, setLoadProd] = useState(false);
	const [prod, setProd] = useState<ProduccionMesResponse['data'] | null>(null);
	const [prodErr, setProdErr] = useState<string | null>(null);

	const fetchPerfil = useCallback(async () => {
		setLoading(true);
		setError(null);
		try {
			const res = await miPerfilService.obtenerPerfil();
			if (!res.success) throw new Error('Respuesta inválida');
			setPerfil(res.data);
			const initialForm: Record<string, string> = {};
			const p = { ...(res.data.personal || {}) } as Record<string, unknown>;
			const r = res.data.resumenOperador;
			if (!p.ApellidoNombre && r) {
				p.ApellidoNombre =
					r.ApellidoNombrePersonal ||
					[r.Apellido, r.Nombres].filter(Boolean).join(', ');
			}
			for (const key of PROFILE_FIELDS) {
				initialForm[key] = p[key] == null || p[key] === '' ? '' : String(p[key]);
			}
			setProfileForm(initialForm);
		} catch (e: unknown) {
			const msg = e instanceof Error ? e.message : 'No se pudo cargar el perfil';
			setError(msg);
			setPerfil(null);
		} finally {
			setLoading(false);
		}
	}, []);

	const cargarProduccionConFiltros = useCallback(
		async (desde: string, hasta: string) => {
			setProdErr(null);
			setLoadProd(true);
			try {
				const prodRes = await miPerfilService.obtenerProduccionMes({ desde, hasta });
				if (!prodRes.success) throw new Error('Respuesta inválida (producción)');
				setProd(prodRes.data);
				setSelectedCobertura('');
				setEstadoValorizacion('todas');
				setEstadoLiquidacion('todas');
				setPaginaActual(1);
			} catch (e: unknown) {
				setProdErr(apiErrorMessage(e, 'No se pudo cargar la producción'));
				setProd(null);
			} finally {
				setLoadProd(false);
			}
		},
		[],
	);

	useEffect(() => {
		fetchPerfil();
	}, [fetchPerfil]);

	useEffect(() => {
		let cancelled = false;
		void obtenerLogoEmpresa()
			.then((url) => {
				if (!cancelled) setLogoInstitucion(url);
			})
			.catch(() => {
				if (!cancelled) setLogoInstitucion(null);
			});
		return () => {
			cancelled = true;
		};
	}, []);

	useEffect(() => {
		if (!perfil?.foto?.hasFoto) {
			setAvatarSrc(null);
			return;
		}
		let cancelled = false;
		void miPerfilService
			.obtenerFotoAvatar()
			.then((foto) => {
				if (cancelled) return;
				setAvatarSrc(foto.hasFoto && foto.dataUrl ? foto.dataUrl : null);
			})
			.catch(() => {
				if (!cancelled) setAvatarSrc(null);
			});
		return () => {
			cancelled = true;
		};
	}, [perfil?.foto?.hasFoto]);

	useEffect(() => {
		if (!perfil || introPlayed) return;
		const t = window.setTimeout(() => setIntroPlayed(true), 2000);
		return () => window.clearTimeout(t);
	}, [perfil, introPlayed]);

	useEffect(() => {
		if (tab !== 'produccion') return;
		void cargarProduccionConFiltros(fechaDesde, fechaHasta);
		// Solo al entrar a la pestaña: no depende de fechas ni convenios para permitir editar y aplicar después.
		// eslint-disable-next-line react-hooks/exhaustive-deps -- carga inicial al cambiar de pestaña
	}, [tab, cargarProduccionConFiltros]);

	const resumen = perfil?.resumenOperador;
	const nombrePerfil = profileForm.ApellidoNombre || resumen?.ApellidoNombrePersonal || 'Sin nombre';
	const profileRows = useMemo(
		() =>
			PROFILE_FIELDS.map((key) => ({
				key,
				label: PROFILE_FIELD_LABELS[key] || formatLabel(key),
				value: profileForm[key] ?? '',
			})),
		[profileForm],
	);

	const coberturaOptions = useMemo(() => {
		const values = new Set<string>();
		for (const row of prod?.registros || []) {
			const cobertura = normalizarCobertura(row);
			if (cobertura) values.add(cobertura);
		}
		return Array.from(values).sort((a, b) => a.localeCompare(b, 'es'));
	}, [prod?.registros]);

	const registrosFiltrados = useMemo(() => {
		const cob = (selectedCobertura || '').trim();
		return (prod?.registros || []).filter((r) => {
			if (cob && normalizarCobertura(r) !== cob) return false;
			if (estadoValorizacion === 'valorizadas' && !tieneValorEconomico(r)) return false;
			if (estadoValorizacion === 'no-valorizadas' && tieneValorEconomico(r)) return false;
			const liquidada = r.liquidado != null && !Number.isNaN(Number(r.liquidado));
			if (estadoLiquidacion === 'liquidadas' && !liquidada) return false;
			if (estadoLiquidacion === 'sin-liquidar' && liquidada) return false;
			return true;
		});
	}, [prod?.registros, selectedCobertura, estadoValorizacion, estadoLiquidacion]);

	const totalesFiltrados = useMemo(
		() =>
			registrosFiltrados.reduce(
				(acc, row) => ({
					lineas: acc.lineas + 1,
					total: acc.total + (Number(row.total) || 0),
					cantidad: acc.cantidad + (Number(row.cantidad) || 0),
				}),
				{ lineas: 0, total: 0, cantidad: 0 },
			),
		[registrosFiltrados],
	);

	/** Facturación por obra social. Suma por OS lo facturable y agrega
	 *  una categoría "No facturable" agregando el monto de todas las
	 *  prácticas marcadas como no facturable. */
	const chartPorOS = useMemo(() => {
		const map = new Map<string, number>();
		let noFact = 0;
		const noFactByOS = new Map<string, number>();
		for (const r of registrosFiltrados) {
			const monto = Number(r.total) || 0;
			if (r.noFacturable) {
				noFact += monto;
				const osNoFact = normalizarCobertura(r);
				noFactByOS.set(osNoFact, (noFactByOS.get(osNoFact) || 0) + monto);
				continue;
			}
			if (!tieneValorEconomico(r)) continue;
			const os = normalizarCobertura(r);
			map.set(os, (map.get(os) || 0) + monto);
		}
		const arr: Array<{
			name: string;
			value: number;
			noFacturable: boolean;
			noFacturableCoberturas?: string[];
		}> = Array.from(map.entries())
			.map(([name, value]) => ({ name, value: Math.round(value * 100) / 100, noFacturable: false }))
			.filter((x) => x.value > 0)
			.sort((a, b) => b.value - a.value)
			.slice(0, 9);
		if (noFact > 0) {
			const coberturasNoFact = Array.from(noFactByOS.entries())
				.sort((a, b) => b[1] - a[1])
				.map(([name]) => name);
			arr.push({
				name: 'No facturable',
				value: Math.round(noFact * 100) / 100,
				noFacturable: true,
				noFacturableCoberturas: coberturasNoFact,
			});
		}
		return arr;
	}, [registrosFiltrados]);

	/** Top 8 prácticas por importe. Las facturables se muestran con el
	 *  color regular y las no facturables en rojo. */
	const chartTopPracticas = useMemo(() => {
		const map = new Map<string, { total: number; count: number; desc: string; noFacturable: boolean }>();
		for (const r of registrosFiltrados) {
			const monto = Number(r.total) || 0;
			if (monto <= 0) continue;
			const isNoFact = !!r.noFacturable;
			const key = `${r.codigoPractica}|${isNoFact ? 'NF' : 'F'}`;
			const ex = map.get(key);
			if (ex) {
				ex.total += monto;
				ex.count += 1;
			} else {
				map.set(key, {
					total: monto,
					count: 1,
					desc: r.descripcionPractica || r.codigoPractica,
					noFacturable: isNoFact,
				});
			}
		}
		return Array.from(map.values())
			.filter((x) => x.total > 0)
			.sort((a, b) => b.total - a.total)
			.slice(0, 8)
			.map((x) => {
				const baseDesc = x.desc.length > 28 ? x.desc.slice(0, 26) + '…' : x.desc;
				return {
					name: x.noFacturable ? `${baseDesc} (no fact.)` : baseDesc,
					fullName: x.noFacturable ? `${x.desc} — No facturable` : x.desc,
					total: Math.round(x.total * 100) / 100,
					count: x.count,
					noFacturable: x.noFacturable,
				};
			});
	}, [registrosFiltrados]);

	/** KPIs mejorados */
	const kpiValorizadas = useMemo(() => registrosFiltrados.filter(tieneValorEconomico).length, [registrosFiltrados]);
	const kpiNoValorizadas = registrosFiltrados.length - kpiValorizadas;
	const kpiNoFacturables = useMemo(
		() => registrosFiltrados.filter((r) => r.noFacturable).length,
		[registrosFiltrados],
	);
	const importeNoFacturable = useMemo(
		() => registrosFiltrados.filter((r) => r.noFacturable).reduce((acc, r) => acc + (Number(r.total) || 0), 0),
		[registrosFiltrados],
	);
	const importeFacturable = useMemo(
		() =>
			registrosFiltrados
				.filter((r) => !r.noFacturable && tieneValorEconomico(r))
				.reduce((acc, r) => acc + (Number(r.total) || 0), 0),
		[registrosFiltrados],
	);
	const kpiPctFacturable =
		registrosFiltrados.length > 0 ? Math.round((kpiValorizadas / registrosFiltrados.length) * 100) : 0;
	const kpiPctNoFacturable =
		registrosFiltrados.length > 0 ? Math.round((kpiNoFacturables / registrosFiltrados.length) * 100) : 0;

	/** Posibles facturables: no marcadas como no facturables (incluye sin valorizar y con importe). */
	const kpiPosiblesFacturables = useMemo(
		() => registrosFiltrados.filter((r) => !r.noFacturable).length,
		[registrosFiltrados],
	);
	const kpiPctPosiblesFacturables =
		registrosFiltrados.length > 0 ? Math.round((kpiPosiblesFacturables / registrosFiltrados.length) * 100) : 0;
	const kpiPosiblesSinValorizar = useMemo(
		() => registrosFiltrados.filter((r) => !r.noFacturable && !tieneValorEconomico(r)).length,
		[registrosFiltrados],
	);
	const kpiPctPosiblesSinValorizar =
		registrosFiltrados.length > 0 ? Math.round((kpiPosiblesSinValorizar / registrosFiltrados.length) * 100) : 0;

	/** Prácticas con valor económico y facturables: % que aún no alcanzan 100% facturado (columna Porcentaje). */
	const practicasFacturablesValorizadas = useMemo(
		() => registrosFiltrados.filter((r) => !r.noFacturable && tieneValorEconomico(r)),
		[registrosFiltrados],
	);
	const practicasPendientesDeFacturacion = useMemo(
		() =>
			practicasFacturablesValorizadas.filter((r) => {
				const p = Number(r.porcentajeFacturado) || 0;
				return p < 99.999;
			}).length,
		[practicasFacturablesValorizadas],
	);
	const practicasFacturadasCompletas = useMemo(
		() =>
			practicasFacturablesValorizadas.filter((r) => (Number(r.porcentajeFacturado) || 0) >= 99.999).length,
		[practicasFacturablesValorizadas],
	);
	const importePendienteFacturacion = useMemo(
		() =>
			practicasFacturablesValorizadas
				.filter((r) => (Number(r.porcentajeFacturado) || 0) < 99.999)
				.reduce((acc, r) => acc + (Number(r.total) || 0), 0),
		[practicasFacturablesValorizadas],
	);
	const kpiPctPracticasFaltanFacturar =
		practicasFacturablesValorizadas.length > 0
			? Math.round((practicasPendientesDeFacturacion / practicasFacturablesValorizadas.length) * 100)
			: 0;
	const kpiTopOS = chartPorOS[0] ?? null;
	const kpiTopOSPct =
		totalesFiltrados.total > 0 && kpiTopOS
			? Math.round((kpiTopOS.value / totalesFiltrados.total) * 100)
			: 0;
	const kpiRendicionesUnicas = useMemo(
		() => new Set(registrosFiltrados.map((r) => r.nroRendicion).filter((n) => n != null && n > 0)).size,
		[registrosFiltrados],
	);

	const filasPorPagina = 50;
	const totalPaginas = Math.max(1, Math.ceil(registrosFiltrados.length / filasPorPagina));
	const registrosPaginados = useMemo(() => {
		const inicio = (paginaActual - 1) * filasPorPagina;
		return registrosFiltrados.slice(inicio, inicio + filasPorPagina);
	}, [paginaActual, registrosFiltrados]);

	useEffect(() => {
		setPaginaActual(1);
	}, [selectedCobertura, estadoValorizacion, estadoLiquidacion]);

	useEffect(() => {
		if (paginaActual > totalPaginas) setPaginaActual(totalPaginas);
	}, [paginaActual, totalPaginas]);

	return (
		<div className={styles.container}>

			{loading && (
				<div className={styles.loaderWrap}>
					<Loader />
				</div>
			)}
			{error && <p className={styles.err}>{error}</p>}

			{/* ── Banner + solapas + Mis Datos (mismo bannerprofile.jpg continuo) ── */}
			{!loading && perfil && (
				<section
					className={`${styles.profileBannerShell} ${
						tab === 'resumen' ? styles.profileBannerShellExpanded : ''
					}`}
				>
					{tab === 'resumen' && logoInstitucion ? (
						/* eslint-disable-next-line @next/next/no-img-element */
						<img
							src={logoInstitucion}
							alt=""
							aria-hidden
							className={styles.profileBannerLogo}
						/>
					) : null}
					<div className={styles.profileCover}>
						<div className={styles.profileTop}>
							<div className={`${styles.avatarBox} ${styles.introAvatar}`}>
								<RolAvatar fotoSrc={avatarSrc} />
							</div>
							<div className={styles.profileHeadText}>
								<h2 className={styles.nameLine}>{nombrePerfil}</h2>
							</div>
						</div>
					</div>

					<div className={`${styles.tabBar} ${styles.introTabBar}`}>
						<button
							type="button"
							className={`${styles.tabBtn} ${styles.introTabBtn} ${
								tab === 'resumen' ? styles.tabBtnActive : ''
							}`}
							onClick={() => setTab('resumen')}
						>
							<User size={15} strokeWidth={2.2} />
							Mis Datos
						</button>
						{puedeProduccion && (
							<button
								type="button"
								className={`${styles.tabBtn} ${styles.introTabBtn} ${
									tab === 'produccion' ? styles.tabBtnActive : ''
								}`}
								onClick={() => setTab('produccion')}
							>
								<Receipt size={15} strokeWidth={2.2} />
								Mi Producción
							</button>
						)}
						<button
							type="button"
							className={`${styles.tabBtn} ${styles.introTabBtn} ${
								tab === 'seguridad' ? styles.tabBtnActive : ''
							}`}
							onClick={() => setTab('seguridad')}
						>
							<KeyRound size={15} strokeWidth={2.2} />
							Seguridad
						</button>
					</div>

					{tab === 'resumen' && (
						<section
							key="tab-resumen"
							className={`${styles.profileDetails} ${
								introPlayed ? styles.detailsEnter : styles.introDetails
							}`}
						>
							{PROFILE_FIELD_GROUPS.map((group) => (
								<div className={styles.detailGroup} key={group.title}>
									<div className={styles.detailGroupHead}>
										<h3>{group.title}</h3>
									</div>
									<div className={styles.profileRows}>
										{profileRows
											.filter((row) => (group.keys as readonly string[]).includes(row.key))
											.map((row) => (
												<div className={styles.profileRow} key={row.key}>
													<div className={styles.profileRowLabel}>{row.label}</div>
													<div className={styles.profileRowValue}>{row.value || '—'}</div>
												</div>
											))}
									</div>
								</div>
							))}

							<div className={styles.firmaSection}>
								<div className={styles.detailGroupHead}>
									<h3>
										<PenLine size={16} aria-hidden /> Firma
									</h3>
								</div>
								{perfil.fotoPerfil?.hasFirma && perfil.fotoPerfil.dataUrl ? (
									<FirmaImg src={perfil.fotoPerfil.dataUrl} />
								) : (
									<p className={styles.firmaEmpty}>Sin firma registrada</p>
								)}
							</div>
						</section>
					)}
				</section>
			)}

			{/* ── Seguridad ── */}
			{!loading && tab === 'seguridad' && perfil && (
				<div className={`${styles.stack} ${styles.detailsEnter}`} key="tab-seguridad">
					<CambiarPasswordForm usuario={resumen?.NombreRed || ''} />
				</div>
			)}

			{/* ── Mi Producción ── */}
			{tab === 'produccion' && (
				<div className={`${styles.stack} ${styles.detailsEnter}`} key="tab-produccion">
					<section className={styles.productionShell}>
						{/* ── Barra de filtros horizontal ── */}
						<div className={styles.filtersBar}>
							<div className={styles.filtersBarLeft}>
								<div className={styles.filtersIcon}>
									<Filter size={16} />
								</div>
								<span className={styles.filtersPanelTitle}>Filtros</span>
							</div>

							<div className={styles.filterField}>
								<label className={styles.filterFieldLabel}>
									<Calendar size={11} strokeWidth={2.5} aria-hidden />
									Desde
								</label>
								<input
									type="date"
									className={styles.dateInput}
									value={fechaDesde}
									onChange={(ev) => setFechaDesde(ev.target.value)}
								/>
							</div>

							<div className={styles.filterField}>
								<label className={styles.filterFieldLabel}>
									<Calendar size={11} strokeWidth={2.5} aria-hidden />
									Hasta
								</label>
								<input
									type="date"
									className={styles.dateInput}
									value={fechaHasta}
									onChange={(ev) => setFechaHasta(ev.target.value)}
								/>
							</div>

							<div className={styles.filterField}>
								<label className={styles.filterFieldLabel}>
									<Building2 size={11} strokeWidth={2.5} aria-hidden />
									Cobertura
								</label>
								<select
									className={styles.dateInput}
									value={selectedCobertura}
									onChange={(e) => setSelectedCobertura(e.target.value)}
									disabled={!prod?.registros?.length}
								>
									<option value="">Todas</option>
									{coberturaOptions.map((c) => (
										<option key={c} value={c}>
											{c}
										</option>
									))}
								</select>
							</div>

							<div className={styles.filterField}>
								<label className={styles.filterFieldLabel}>
									<BadgeCheck size={11} strokeWidth={2.5} aria-hidden />
									Valorización
								</label>
								<select
									className={styles.dateInput}
									value={estadoValorizacion}
									onChange={(e) =>
										setEstadoValorizacion(
											e.target.value as 'todas' | 'valorizadas' | 'no-valorizadas',
										)
									}
								>
									<option value="todas">Todas</option>
									<option value="valorizadas">Valorizadas</option>
									<option value="no-valorizadas">No valorizadas</option>
								</select>
							</div>

							<div className={styles.filterField}>
								<label className={styles.filterFieldLabel}>
									<Receipt size={11} strokeWidth={2.5} aria-hidden />
									Liquidación
								</label>
								<select
									className={styles.dateInput}
									value={estadoLiquidacion}
									onChange={(e) =>
										setEstadoLiquidacion(
											e.target.value as 'todas' | 'liquidadas' | 'sin-liquidar',
										)
									}
								>
									<option value="todas">Todas</option>
									<option value="liquidadas">Liquidadas</option>
									<option value="sin-liquidar">Sin liquidar</option>
								</select>
							</div>

							<button
								type="button"
								className={`${styles.btnApply} ${styles.filterBarBtn}`}
								disabled={loadProd}
								onClick={() => void cargarProduccionConFiltros(fechaDesde, fechaHasta)}
							>
								<RefreshCw size={13} /> Aplicar
							</button>
							<button
								type="button"
								className={`${styles.btnGhost} ${styles.filterBarBtn}`}
								disabled={loadProd}
								onClick={() => {
									setSelectedCobertura('');
									setEstadoValorizacion('todas');
									setEstadoLiquidacion('todas');
									setPaginaActual(1);
								}}
							>
								Limpiar
							</button>
						</div>

						{/* ── Contenido principal ── */}
						<div className={styles.productionMain}>
							{loadProd && (
								<div className={styles.loaderWrap}>
									<Loader />
								</div>
							)}
							{prodErr && <p className={styles.err}>{prodErr}</p>}
							{prod && !loadProd && (
								<>
									<div className={styles.productionHeader}>
										<div>
											<span className={styles.sectionBadge}>
												<Receipt size={14} strokeWidth={2.5} aria-hidden />
												Producción del período
											</span>
											<h2>Prácticas unificadas</h2>
											<p>
												Del <strong>{prod.periodo.desdeCalendario}</strong> al{' '}
												<strong>{prod.periodo.hastaCalendario}</strong>
												{prod.mensaje ? ` · ${prod.mensaje}` : ''}
											</p>
										</div>
									</div>

									{/* ── KPIs mejorados ── */}
									<div className={styles.statsRow}>
										{/* Facturado (solo facturable) */}
										<div className={`${styles.statCard} ${styles.statCardPrimary}`}>
											<div className={styles.statIcon}><Receipt size={18} /></div>
											<div className={styles.statBody}>
												<div className={styles.statLabel}>Facturado</div>
												<div className={`${styles.statValue} ${styles.statValueLarge}`}>
													${formatImporte(importeFacturable)}
												</div>
												<div className={styles.statHintDanger}>
													{kpiNoFacturables > 0
														? `– $${formatImporte(importeNoFacturable)} no facturable`
														: 'Sin importes no facturables'}
												</div>
											</div>
										</div>

										{/* Porcentaje facturado */}
										<div className={styles.statCard}>
											<div className={styles.statIcon}><BadgeCheck size={18} /></div>
											<div className={styles.statBody}>
												<div className={styles.statLabel}>Porcentaje facturado</div>
												<div className={styles.statValue}>
													{kpiPctFacturable}
													<span className={styles.statUnit}>%</span>
												</div>
												<div className={styles.statProgressSplitTri}>
													<div
														className={styles.statProgressBarFact}
														style={{ width: `${kpiPctFacturable}%` }}
														title="Con importe o señal de facturación"
													/>
													<div
														className={styles.statProgressBarPosible}
														style={{ width: `${kpiPctPosiblesSinValorizar}%` }}
														title="Posibles facturables aún sin valorizar"
													/>
													<div
														className={styles.statProgressBarNoFact}
														style={{ width: `${kpiPctNoFacturable}%` }}
														title="No facturables"
													/>
												</div>
												<div className={styles.statHintRowTri}>
													<span className={styles.statHintFact}>
														{kpiPctFacturable}% valorizadas
													</span>
													<span className={styles.statHintPosible}>
														{kpiPctPosiblesSinValorizar}% pos. sin valorizar
													</span>
													<span className={styles.statHintDanger}>
														{kpiPctNoFacturable}% no fact.
													</span>
												</div>
												<div className={styles.statHintPosiblesFact}>
													<strong>{kpiPctPosiblesFacturables}%</strong> posibles facturables ({kpiPosiblesFacturables}{' '}
													de {registrosFiltrados.length}: {practicasFacturablesValorizadas.length} con importe,{' '}
													{kpiPosiblesSinValorizar} sin valorizar)
												</div>
											</div>
										</div>

										{/* OS principal */}
										<div className={styles.statCard}>
											<div className={styles.statIcon}><Building2 size={18} /></div>
											<div className={styles.statBody}>
												<div className={styles.statLabel}>OS principal</div>
												<div className={styles.statValueOs} title={kpiTopOS?.name ?? '—'}>
													{kpiTopOS?.name ?? '—'}
												</div>
												<div className={styles.statHint}>
													{kpiTopOS
														? `$${formatImporte(kpiTopOS.value)} · ${kpiTopOSPct}% del total`
														: 'Sin datos valorizados'}
												</div>
											</div>
										</div>

										{/* Rendiciones */}
										<div className={styles.statCard}>
											<div className={styles.statIcon}><TrendingUp size={18} /></div>
											<div className={styles.statBody}>
												<div className={styles.statLabel}>Rendiciones</div>
												<div className={styles.statValue}>{kpiRendicionesUnicas}</div>
												<div className={styles.statHint}>
													{totalesFiltrados.lineas} prest. · {totalesFiltrados.cantidad.toLocaleString('es-AR')} unidades
												</div>
											</div>
										</div>

										{/* Totalización por cantidades (sin porcentajes) */}
										<div className={`${styles.statCard} ${styles.statCardDanger}`}>
											<div className={styles.statIcon}><ClipboardList size={18} /></div>
											<div className={styles.statBody}>
												<div className={styles.statLabel}>Totalización del listado</div>
												<div className={styles.statTotalizadorSubtle}>
													{registrosFiltrados.length} práctica{registrosFiltrados.length !== 1 ? 's' : ''} en el listado
												</div>
												<div className={styles.statTotalizadorCounts}>
													<div className={styles.statTotalizadorCountCell}>
														<div className={styles.statTotalizadorCountLabel}>No facturables</div>
														<div className={styles.statTotalizadorCountValue}>{kpiNoFacturables}</div>
													</div>
													<div className={styles.statTotalizadorCountCell}>
														<div className={styles.statTotalizadorCountLabel}>Facturadas</div>
														<div className={styles.statTotalizadorCountValue}>{practicasFacturadasCompletas}</div>
													</div>
													<div className={styles.statTotalizadorCountCell}>
														<div className={styles.statTotalizadorCountLabel}>Facturables</div>
														<div className={styles.statTotalizadorCountValue}>
															{practicasFacturablesValorizadas.length}
														</div>
													</div>
												</div>
												<div className={styles.statTotalizadorDivider} />
												<div className={styles.statTotalizadorFootSingle}>
													<div className={styles.statTotalizadorSubLabel}>Importe excluido (no facturable)</div>
													<div className={`${styles.statValue} ${styles.statValueCompact}`}>
														${formatImporte(importeNoFacturable)}
													</div>
												</div>
											</div>
										</div>
									</div>

									{/* ── Gráficos ── */}
									{chartPorOS.length > 0 && (
										<div className={styles.chartsRow}>
											{/* Torta: facturación por OS */}
											<div className={styles.chartCard}>
												<div className={styles.chartCardHead}>
													<span className={styles.chartCardTitle}>Facturación por obra social</span>
													<span className={styles.chartCardSub}>
														Incluye porción <span className={styles.chartCardWarn}>roja = No facturable</span>
													</span>
												</div>
												<ResponsiveContainer width="100%" height={260}>
													<PieChart>
														<Pie
															data={chartPorOS}
															cx="50%"
															cy="50%"
															innerRadius="38%"
															outerRadius="65%"
															paddingAngle={2}
															dataKey="value"
														>
															{chartPorOS.map((entry, i) => (
																<Cell
																	key={i}
																	fill={entry.noFacturable ? '#ef4444' : PIE_COLORS[i % PIE_COLORS.length]}
																	stroke={entry.noFacturable ? '#b91c1c' : undefined}
																/>
															))}
														</Pie>
														<RechartsTooltip content={PieObraSocialTooltip} />
														<Legend
															iconType="circle"
															iconSize={8}
															formatter={(v: string) => (
																<span style={{ fontSize: 11, color: '#475569' }}>
																	{v.length > 22 ? v.slice(0, 20) + '…' : v}
																</span>
															)}
														/>
													</PieChart>
												</ResponsiveContainer>
											</div>

											{/* Barras horizontales: top prácticas */}
											<div className={styles.chartCard}>
												<div className={styles.chartCardHead}>
													<span className={styles.chartCardTitle}>Top prácticas facturadas</span>
													<span className={styles.chartCardSub}>
														Por importe total · barras <span className={styles.chartCardWarn}>rojas = No facturable</span>
													</span>
												</div>
												<ResponsiveContainer width="100%" height={260}>
													<BarChart
														data={chartTopPracticas}
														layout="vertical"
														margin={{ top: 4, right: 20, left: 8, bottom: 4 }}
													>
														<CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
														<XAxis
															type="number"
															tickFormatter={(v: number) => `$${v >= 1000 ? `${Math.round(v / 1000)}k` : v}`}
															tick={{ fontSize: 11, fill: '#94a3b8' }}
															axisLine={false}
															tickLine={false}
														/>
														<YAxis
															type="category"
															dataKey="name"
															width={110}
															tick={{ fontSize: 10, fill: '#475569' }}
															axisLine={false}
															tickLine={false}
														/>
														<RechartsTooltip
															cursor={{ fill: 'rgba(14,165,233,0.06)' }}
															formatter={(v: number, _n: string, p: { payload?: { fullName?: string; count?: number } }) => [
																`$${formatImporte(v)} (${p?.payload?.count ?? ''} prest.)`,
																p?.payload?.fullName ?? 'Importe',
															]}
															contentStyle={{ borderRadius: 10, border: '1px solid #e2e8f0', fontSize: 12 }}
														/>
														<Bar dataKey="total" radius={[0, 6, 6, 0]} maxBarSize={18}>
															{chartTopPracticas.map((entry, i) => (
																<Cell
																	key={i}
																	fill={entry.noFacturable ? '#ef4444' : BAR_COLORS[i % BAR_COLORS.length]}
																	stroke={entry.noFacturable ? '#b91c1c' : undefined}
																/>
															))}
														</Bar>
													</BarChart>
												</ResponsiveContainer>
											</div>
										</div>
									)}

									<div className={styles.tableHeaderRow}>
										<div>
											<h3 className={styles.tableSectionTitle}>Detalle de prácticas</h3>
											<p className={styles.tableSubtitle}>
												{registrosFiltrados.length} de {prod.totales.lineas} prácticas del período
											</p>
										</div>
										<div className={styles.tableHeaderActions}>
											<span className={styles.tableCount}>
												Mostrando {registrosPaginados.length} de {registrosFiltrados.length}
											</span>
											{puedeExportarProduccion ? (
												<ExportExcelButton
													disabled={loadProd || registrosFiltrados.length === 0}
													motivoDeshabilitado={
														registrosFiltrados.length === 0
															? 'No hay prácticas para exportar con los filtros actuales'
															: 'Esperá a que terminen de cargar los datos'
													}
													construir={() =>
														armarLibroMiProduccion({
															registros: registrosFiltrados,
															periodo: {
																inicio: prod.periodo.desdeCalendario,
																fin: prod.periodo.hastaCalendario,
															},
															filtros: {
																cobertura: selectedCobertura,
																valorizacion: estadoValorizacion,
																liquidacion: estadoLiquidacion,
															},
															matricula: prod.matricula,
															totales: prod.totales,
														})
													}
												/>
											) : null}
										</div>
									</div>
									{registrosFiltrados.length === 0 ? (
										<div className={styles.empty}>Sin movimientos en el período seleccionado.</div>
									) : (
										<>
											<div className={styles.tableWrap}>
												<table className={styles.table}>
													<thead>
														<tr>
															<th className={styles.colFecha}>Fecha</th>
															<th className={styles.colRendicion}>Rendición</th>
															<th className={styles.colPractica}>Práctica</th>
															<th className={styles.num}>Cant.</th>
															<th className={styles.colPaciente}>Paciente</th>
															<th className={styles.colCobertura}>Cobertura</th>
															<th className={styles.num}>% Fact.</th>
															<th className={styles.num}>Imp. unitario</th>
															<th className={styles.num}>Total</th>
															<th className={styles.num}>Liquidado</th>
														</tr>
													</thead>
													<tbody>
														{registrosPaginados.map((row: ProduccionFila, idx: number) => {
															const valor = tieneValorEconomico(row);
															const noFact = !!row.noFacturable;
															const rowClass = noFact
																? styles.rowNoFacturable
																: valor
																	? styles.rowValor
																	: styles.rowSinValor;
															return (
																<tr
																	key={`${row.id}-${row.idMatch || ''}-${row.codigoPractica}-${row.fecha || ''}-${row.dniPaciente || ''}-${idx}`}
																	className={rowClass}
																>
																	<td className={styles.colFecha}>
																		<div className={styles.fechaCell}>
																			<Calendar size={13} aria-hidden />
																			<span>{row.fecha || '—'}</span>
																		</div>
																	</td>
																	<td className={styles.colRendicion}>
																		{row.nroRendicion != null && row.nroRendicion > 0 ? (
																			<span className={styles.rendicionTag}>{row.nroRendicion}</span>
																		) : (
																			<span className={styles.rendicionTagEmpty}>Pendiente</span>
																		)}
																	</td>
																	<td className={styles.colPractica}>
																		<div className={styles.practicaCell}>
																			<span className={styles.practicaCodeWrap}>
																				<span className={styles.practicaCode}>{row.codigoPractica || '—'}</span>
																				{noFact && (<></>
																				)}
																			</span>
																			<span className={styles.practicaDesc} title={row.descripcionPractica || ''}>
																				{row.descripcionPractica || '—'}
																			</span>
																			{row.funcionDescripcion ? (
																				<span className={styles.practicaFunc} title={row.funcionDescripcion}>
																					Función: {row.funcionDescripcion}
																				</span>
																			) : null}
																		</div>
																	</td>
																	<td className={styles.num}>
																		<span className={styles.qtyPill}>{Number(row.cantidad)}</span>
																	</td>
																	<td className={styles.colPaciente}>
																		<div className={styles.pacienteCell}>
																			<span className={styles.pacienteNombre}>
																				{row.nombrePaciente || 'Sin nombre'}
																			</span>
																			{row.numeroVisita ? (
																				<span className={styles.pacienteMeta}>Visita {row.numeroVisita}</span>
																			) : null}
																			<span className={styles.pacienteDni}>
																				DNI {row.dniPaciente || '—'}
																			</span>
																		</div>
																	</td>
																	<td className={styles.colCobertura}>
																		<span className={styles.coberturaTag}>{normalizarCobertura(row)}</span>
																	</td>
																	<td className={styles.num}>
																		{Number(row.porcentajeFacturado)}
																		<span className={styles.percentMark}>%</span>
																	</td>
																	<td className={styles.num}>
																		{valor ? (
																			<span className={styles.amount}>${formatImporte(Number(row.importeUnitario))}</span>
																		) : (
																			<span className={styles.amountMuted}>—</span>
																		)}
																	</td>
																	<td className={styles.num}>
																		{valor ? (
																			<span className={styles.amountStrong}>${formatImporte(Number(row.total))}</span>
																		) : noFact ? (
																			<span className={styles.badgeNoFact}>No facturable</span>
																		) : (
																			<span className={styles.badgePending}>Sin valorizar</span>
																		)}
																	</td>
																	<td className={styles.num}>
																		{row.liquidado != null ? (
																			<span className={styles.amountStrong}>
																				${formatImporte(Number(row.liquidado))}
																			</span>
																		) : (
																			<span className={styles.badgePending}>Sin liquidar</span>
																		)}
																	</td>
																</tr>
															);
														})}
													</tbody>
												</table>
											</div>
											<div className={styles.pagination}>
												<button
													type="button"
													className={styles.pageButton}
													disabled={paginaActual <= 1}
													onClick={() => setPaginaActual((p) => Math.max(1, p - 1))}
												>
													<ChevronLeft size={15} /> Anterior
												</button>
												<span className={styles.pageInfo}>
													Página {paginaActual} de {totalPaginas}
												</span>
												<button
													type="button"
													className={styles.pageButton}
													disabled={paginaActual >= totalPaginas}
													onClick={() => setPaginaActual((p) => Math.min(totalPaginas, p + 1))}
												>
													Siguiente <ChevronRight size={15} />
												</button>
											</div>
										</>
									)}
								</>
							)}
						</div>
					</section>
				</div>
			)}
		</div>
	);
}
