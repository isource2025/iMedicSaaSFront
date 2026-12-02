'use client';

import { useCallback, useEffect, useState } from 'react';
import JitsiSala from '@/app/components/Teleconsulta/JitsiSala';
import { useTranscripcionAudio } from '@/app/hooks/useTranscripcionAudio';
import {
	teleconsultaService,
	type TeleconsultaPaciente,
} from '@/app/services/teleconsultaService';
import styles from '@/app/components/Teleconsulta/Teleconsulta.module.css';

export default function TeleconsultaPacientePage({ params }: { params: { token: string } }) {
	const token = params.token;
	const [tc, setTc] = useState<TeleconsultaPaciente | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [dentro, setDentro] = useState(false);
	const [salio, setSalio] = useState(false);

	const enviar = useCallback(
		(audio: Blob, duracionMs: number) =>
			teleconsultaService.enviarAudioPaciente(token, audio, duracionMs),
		[token],
	);
	const grabacion = useTranscripcionAudio(enviar);

	useEffect(() => {
		teleconsultaService
			.abrirPaciente(token)
			.then(setTc)
			.catch((e: Error) => setError(e.message));
	}, [token]);

	const salir = () => {
		grabacion.detener();
		setSalio(true);
	};

	if (error) {
		return (
			<div className={styles.paciente}>
				<div className={styles.consentimiento}>
					<h1>Teleconsulta</h1>
					<p>{error}</p>
				</div>
			</div>
		);
	}

	if (!tc) {
		return (
			<div className={styles.paciente}>
				<div className={styles.consentimiento}>
					<p>Cargando…</p>
				</div>
			</div>
		);
	}

	if (salio) {
		return (
			<div className={styles.paciente}>
				<div className={styles.consentimiento}>
					<h1>Saliste de la teleconsulta</h1>
					<p>Podés volver a entrar con el mismo enlace mientras la consulta siga abierta.</p>
					<button
						type='button'
						className={styles.botonPrimario}
						onClick={() => setSalio(false)}
					>
						Volver a entrar
					</button>
				</div>
			</div>
		);
	}

	if (!dentro) {
		return (
			<div className={styles.paciente}>
				<div className={styles.consentimiento}>
					<h1>Teleconsulta con {tc.profesionalNombre}</h1>
					<p>
						Vas a entrar a una videollamada. Necesitás permitir el uso de la cámara y el
						micrófono.
					</p>
					<p>
						La conversación se transcribe a texto para tu historia clínica. El audio y el video
						no se graban ni se guardan.
					</p>
					<button
						type='button'
						className={styles.botonPrimario}
						onClick={() => setDentro(true)}
					>
						Acepto, entrar a la consulta
					</button>
				</div>
			</div>
		);
	}

	return (
		<div className={styles.paciente}>
			<div className={styles.pacienteBarra}>
				<span>Teleconsulta con {tc.profesionalNombre}</span>
				<span className={styles.estado}>
					<span className={grabacion.activo ? styles.puntoActivo : styles.punto} />
					{grabacion.activo ? 'Transcribiendo' : 'Transcripción en pausa'}
				</span>
			</div>
			{grabacion.error && (
				<div className={styles.pacienteBarra}>
					<span className={styles.error}>{grabacion.error}</span>
				</div>
			)}
			<div className={styles.pacienteSala}>
				<JitsiSala sala={tc.sala} onUnido={grabacion.iniciar} onSalida={salir} />
			</div>
		</div>
	);
}
