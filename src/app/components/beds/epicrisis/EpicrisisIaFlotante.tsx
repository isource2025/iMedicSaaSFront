'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname, useRouter } from 'next/navigation';
import { CheckCircle2, RotateCcw, Sparkles, X, XCircle } from 'lucide-react';
import { useToast } from '@/app/components/UI/ToastProvider';
import {
	descartarEpicrisisIa,
	iniciarEpicrisisIa,
	solicitarAbrirEpicrisisIa,
	useModalesEpicrisisIaAbiertos,
	useTrabajosEpicrisisIa,
	type TrabajoEpicrisisIa,
} from './epicrisisIaStore';
import styles from './EpicrisisIaFlotante.module.css';

function duracion(ms: number) {
	const s = Math.max(0, Math.round(ms / 1000));
	return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
}

/**
 * Progreso de las epicrisis IA en segundo plano, visible en todo el dashboard (con o sin el modal
 * abierto). Al terminar queda un aviso que lleva a la ficha con el borrador cargado.
 */
export default function EpicrisisIaFlotante() {
	const trabajos = useTrabajosEpicrisisIa();
	const modalesAbiertos = useModalesEpicrisisIaAbiertos();
	const router = useRouter();
	const pathname = usePathname();
	const toast = useToast();
	const [montado, setMontado] = useState(false);
	const [ahora, setAhora] = useState(() => Date.now());

	useEffect(() => setMontado(true), []);

	const hayEnCurso = trabajos.some((t) => t.estado === 'procesando');
	useEffect(() => {
		if (!hayEnCurso) return;
		const id = window.setInterval(() => setAhora(Date.now()), 1000);
		return () => window.clearInterval(id);
	}, [hayEnCurso]);

	const abrir = (t: TrabajoEpicrisisIa) => {
		solicitarAbrirEpicrisisIa(t.idVisita);
		if (pathname !== t.ruta) router.push(`${t.ruta}?seccion=epicrisis`);
	};

	// Con el modal de esa visita abierto, el resultado se carga directo en el cuadro de texto.
	const visibles = trabajos.filter(
		(t) => t.estado === 'procesando' || !modalesAbiertos.includes(t.idVisita),
	);
	if (!montado || !visibles.length) return null;

	return createPortal(
		<div className={styles.host} aria-live="polite">
			{visibles.map((t) => {
				const nombre = t.paciente || `Visita ${t.idVisita}`;
				if (t.estado === 'listo') {
					return (
						<div key={t.idVisita} className={`${styles.card} ${styles.cardListo}`}>
							<button type="button" className={styles.cuerpoBoton} onClick={() => abrir(t)}>
								<CheckCircle2 size={20} className={styles.iconoListo} aria-hidden />
								<span className={styles.textos}>
									<strong className={styles.titulo}>Epicrisis IA lista</strong>
									<span className={styles.paciente}>{nombre}</span>
									<span className={styles.etapa}>Tocá para abrirla con el borrador cargado</span>
								</span>
							</button>
							<button
								type="button"
								className={styles.cerrar}
								aria-label="Descartar"
								onClick={() => descartarEpicrisisIa(t.idVisita)}
							>
								<X size={16} />
							</button>
						</div>
					);
				}
				if (t.estado === 'error') {
					return (
						<div key={t.idVisita} className={`${styles.card} ${styles.cardError}`}>
							<div className={styles.cuerpo}>
								<XCircle size={20} className={styles.iconoError} aria-hidden />
								<span className={styles.textos}>
									<strong className={styles.titulo}>No se pudo generar la epicrisis</strong>
									<span className={styles.paciente}>{nombre}</span>
									<span className={styles.etapa}>{t.error || 'Error desconocido'}</span>
									<button
										type="button"
										className={styles.reintentar}
										onClick={() =>
											void iniciarEpicrisisIa({ idVisita: t.idVisita, paciente: t.paciente, ruta: t.ruta }).catch(
												(e) => toast.error(e instanceof Error ? e.message : 'No se pudo reintentar'),
											)
										}
									>
										<RotateCcw size={13} /> Reintentar
									</button>
								</span>
							</div>
							<button
								type="button"
								className={styles.cerrar}
								aria-label="Cerrar"
								onClick={() => descartarEpicrisisIa(t.idVisita)}
							>
								<X size={16} />
							</button>
						</div>
					);
				}
				const progreso = Math.max(2, Math.min(99, Math.round(t.progreso)));
				return (
					<div key={t.idVisita} className={styles.card} role="status">
						<div className={styles.cuerpo}>
							<span className={styles.iconoIa} aria-hidden>
								<Sparkles size={16} />
							</span>
							<span className={styles.textos}>
								<span className={styles.filaTitulo}>
									<strong className={styles.titulo}>Generando epicrisis IA</strong>
									<span className={styles.porcentaje}>{progreso}%</span>
								</span>
								<span className={styles.paciente}>{nombre}</span>
								<span className={styles.barra}>
									<span style={{ width: `${progreso}%` }} />
								</span>
								<span className={styles.etapa}>
									{t.etapa}
									{t.detalle ? ` · ${t.detalle}` : ''} · {duracion(ahora - t.inicio)}
								</span>
							</span>
						</div>
					</div>
				);
			})}
		</div>,
		document.body,
	);
}
