'use client';

import { useEffect, useRef } from 'react';
import type { SegmentoTranscripcion } from '@/app/services/teleconsultaService';
import styles from './Teleconsulta.module.css';

function hora(iso: string): string {
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return '';
	return d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
}

export default function TranscripcionLista({ segmentos }: { segmentos: SegmentoTranscripcion[] }) {
	const finRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		finRef.current?.scrollIntoView({ block: 'end' });
	}, [segmentos.length]);

	if (!segmentos.length) {
		return (
			<div className={styles.segmentos}>
				<span className={styles.vacio}>
					El texto aparece acá unos segundos después de que cada uno habla.
				</span>
			</div>
		);
	}

	return (
		<div className={styles.segmentos}>
			{segmentos.map((s) => (
				<div key={s.id} className={styles.segmento}>
					<span className={s.rol === 'PACIENTE' ? styles.rolPaciente : styles.rolProfesional}>
						{hora(s.inicio)} {s.rol === 'PACIENTE' ? 'Paciente' : 'Profesional'}
					</span>
					{s.texto}
				</div>
			))}
			<div ref={finRef} />
		</div>
	);
}
