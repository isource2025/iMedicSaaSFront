import styles from './AgendaTurnoTablaCeldas.module.css';

export const TRIAGE_META: Record<
	number,
	{ color: string; label: string; text: string; titulo: string }
> = {
	1: { color: '#FF0000', label: '1', text: '#fff', titulo: 'EMERGENCIA' },
	2: { color: '#FFBF00', label: '2', text: '#1e293b', titulo: 'MUY URGENTE' },
	3: { color: '#FFFF00', label: '3', text: '#1e293b', titulo: 'URGENCIA MENOR' },
	4: { color: '#00B050', label: '4', text: '#fff', titulo: 'ESTÁNDAR' },
	5: { color: '#00B0F0', label: '5', text: '#fff', titulo: 'NO URGENTE' },
};

export type FilaTurnoAgenda = {
	hora?: string | null;
	estado: string;
	esSobreturno?: boolean;
	idPaciente?: number | null;
	pacienteNombre?: string | null;
	numeroDocumento?: number | null;
	observaciones?: string | null;
	motivoCancelacion?: string | null;
	canceladoPor?: string | null;
	origenCancelacion?: string | null;
	sector: string;
	idClasificacionTriage?: number | null;
	horaAtencion?: string | null;
	horaLlegada?: string | null;
	horaIngreso?: string | null;
	horaSalida?: string | null;
	edad?: number | null;
	cobertura?: string | null;
	sexo?: string | null;
	fechaNacimiento?: string | null;
	racControles?: number;
	racMedicacion?: number;
	numeroVisita?: number;
};

function fmtSexo(s: string | null | undefined): string {
	if (!s) return '—';
	const v = s.trim().toUpperCase();
	if (v === 'M') return 'Masculino';
	if (v === 'F') return 'Femenino';
	return s.trim();
}

function fmtFechaNac(iso: string | null | undefined): string {
	if (!iso) return '—';
	const [y, m, d] = iso.slice(0, 10).split('-');
	if (!y || !m || !d) return iso;
	return `${d}/${m}/${y}`;
}

export function CeldaTriage({
	nivel,
	compact,
}: {
	nivel: number | null | undefined;
	/** Card compacta (nº + título) para tablas densas; sin compact = círculo con número (agenda). */
	compact?: boolean;
}) {
	if (nivel == null || nivel < 1 || nivel > 5) {
		return <span className={styles.triageEmpty}>—</span>;
	}
	const meta = TRIAGE_META[nivel];
	if (!compact) {
		return (
			<span
				className={styles.triageCircle}
				style={{ background: meta.color, color: meta.text }}
				title={`Triage ${nivel}: ${meta.titulo}`}
			>
				{meta.label}
			</span>
		);
	}
	return (
		<span
			className={`${styles.triageCard} ${styles.triageCardCompact}`}
			style={{ background: meta.color, color: meta.text }}
			title={`Triage ${nivel}: ${meta.titulo}`}
		>
			<span className={styles.triageCardNum}>{meta.label}</span>
			<span className={styles.triageCardTitle}>{meta.titulo}</span>
		</span>
	);
}

export function CeldaHoras({
	horaTurno,
	horaLlegada,
	horaIngreso,
	horaSalida,
	conPaciente,
	cancelado,
}: {
	horaTurno: string | null | undefined;
	horaLlegada?: string | null;
	horaIngreso?: string | null;
	horaSalida?: string | null;
	conPaciente?: boolean;
	cancelado?: boolean;
}) {
	return (
		<div className={styles.horasCol}>
			<div className={styles.horasLine}>
				<span className={styles.horasLbl}>Turno</span>
				<span>{horaTurno || '—'}</span>
			</div>
			<div className={styles.horasLine}>
				<span className={styles.horasLbl}>Llegada</span>
				<span className={conPaciente && !horaLlegada ? styles.noAtendido : undefined}>
					{conPaciente ? horaLlegada || '—' : '—'}
				</span>
			</div>
			<div className={styles.horasLine}>
				<span className={styles.horasLbl}>Ingreso</span>
				<span>{conPaciente ? horaIngreso || '—' : '—'}</span>
			</div>
			<div className={styles.horasLine}>
				<span className={styles.horasLbl}>Cierre</span>
				<span
					className={
						conPaciente && !cancelado && !horaSalida ? styles.noAtendido : undefined
					}
				>
					{cancelado ? '—' : conPaciente ? horaSalida || 'Pendiente' : '—'}
				</span>
			</div>
		</div>
	);
}

export function CeldaPaciente({
	libre,
	cancelado,
	idPaciente,
	pacienteNombre,
	numeroDocumento,
	numeroVisita,
}: {
	libre?: boolean;
	cancelado?: boolean;
	idPaciente?: number | null;
	pacienteNombre?: string | null;
	numeroDocumento?: number | null;
	numeroVisita?: number | null;
}) {
	if (libre && !cancelado) {
		return <span className={styles.muted}>—</span>;
	}
	return (
		<div className={styles.pacienteCol}>
			<span className={styles.pacienteNombre}>
				{pacienteNombre || (idPaciente ? `Paciente #${idPaciente}` : '—')}
			</span>
			<span className={styles.pacienteMeta}>
				{numeroDocumento ? `DNI ${numeroDocumento}` : null}
				{numeroDocumento && numeroVisita != null && numeroVisita > 0 ? ' · ' : null}
				{numeroVisita != null && numeroVisita > 0 ? (
					<span className={styles.pacienteVisitaInline}>Visita #{numeroVisita}</span>
				) : null}
				{!numeroDocumento && !(numeroVisita != null && numeroVisita > 0) ? '—' : null}
			</span>
		</div>
	);
}

export function CeldaSexoNac({
	sexo,
	fechaNacimiento,
	edad,
}: {
	sexo?: string | null;
	fechaNacimiento?: string | null;
	edad?: number | null;
}) {
	return (
		<div className={styles.sexoCol}>
			<span>{fmtSexo(sexo)}</span>
			<span className={styles.sexoSub}>
				{fmtFechaNac(fechaNacimiento)}
				{edad != null ? ` · ${edad} años` : ''}
			</span>
		</div>
	);
}

export function CeldaRacPills({
	nivel,
	controles,
	medicacion,
}: {
	nivel?: number | null;
	controles?: number;
	medicacion?: number;
}) {
	const c = controles ?? 0;
	const m = medicacion ?? 0;
	const tieneTriage = nivel != null && nivel >= 1 && nivel <= 5;
	if (!tieneTriage && c === 0 && m === 0) {
		return <span className={styles.muted}>—</span>;
	}
	return (
		<div className={styles.racPills}>
			{tieneTriage && nivel != null && TRIAGE_META[nivel] ? (
				<span
					className={styles.racPill}
					style={{
						background: TRIAGE_META[nivel].color,
						color: TRIAGE_META[nivel].text,
					}}
					title={`Triage ${nivel}: ${TRIAGE_META[nivel].titulo}`}
				>
					{nivel} {TRIAGE_META[nivel].titulo}
				</span>
			) : null}
			{c > 0 ? (
				<span className={`${styles.racPill} ${styles.racPillControl}`}>
					Control{c > 1 ? ` ×${c}` : ''}
				</span>
			) : null}
			{m > 0 ? (
				<span className={`${styles.racPill} ${styles.racPillMed}`}>
					Med{m > 1 ? ` ×${m}` : ''}
				</span>
			) : null}
		</div>
	);
}

export function filaTienePaciente(row: FilaTurnoAgenda, libre: boolean, cancelado: boolean) {
	return !libre || cancelado;
}
