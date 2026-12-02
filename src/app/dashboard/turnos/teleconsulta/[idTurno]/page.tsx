'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import JitsiSala from '@/app/components/Teleconsulta/JitsiSala';
import TranscripcionLista from '@/app/components/Teleconsulta/TranscripcionLista';
import { useTranscripcionAudio } from '@/app/hooks/useTranscripcionAudio';
import {
	teleconsultaService,
	type TeleconsultaProfesional,
	type TranscripcionTeleconsulta,
} from '@/app/services/teleconsultaService';
import styles from '@/app/components/Teleconsulta/Teleconsulta.module.css';

const REFRESCO_MS = 8_000;

function mensajeError(e: unknown, porDefecto: string): string {
	const err = e as { response?: { data?: { mensaje?: string } }; message?: string };
	return err?.response?.data?.mensaje || err?.message || porDefecto;
}

function textoPlano(t: TranscripcionTeleconsulta): string {
	return t.segmentos
		.map((s) => `${s.rol === 'PACIENTE' ? 'Paciente' : 'Profesional'}: ${s.texto}`)
		.join('\n');
}

export default function TeleconsultaProfesionalPage({ params }: { params: { idTurno: string } }) {
	const idTurno = Number(params.idTurno);
	const [tc, setTc] = useState<TeleconsultaProfesional | null>(null);
	const [transcripcion, setTranscripcion] = useState<TranscripcionTeleconsulta | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [finalizando, setFinalizando] = useState(false);
	const [copiado, setCopiado] = useState<string | null>(null);

	const enviar = useCallback(
		(audio: Blob, duracionMs: number) => {
			if (!tc) return Promise.resolve({ guardado: false });
			return teleconsultaService.enviarAudioProfesional(tc.idTeleconsulta, audio, duracionMs);
		},
		[tc],
	);
	const grabacion = useTranscripcionAudio(enviar);
	const finalizada = transcripcion?.estado === 'FINALIZADA';

	useEffect(() => {
		if (!Number.isFinite(idTurno) || idTurno <= 0) {
			setError('Turno inválido');
			return;
		}
		teleconsultaService
			.abrirPorTurno(idTurno)
			.then(setTc)
			.catch((e) => setError(mensajeError(e, 'No se pudo abrir la teleconsulta')));
	}, [idTurno]);

	useEffect(() => {
		if (!tc || finalizada) return;
		let vivo = true;
		const cargar = () =>
			teleconsultaService
				.transcripcion(tc.idTeleconsulta)
				.then((t) => vivo && setTranscripcion(t))
				.catch(() => undefined);
		cargar();
		const id = window.setInterval(cargar, REFRESCO_MS);
		return () => {
			vivo = false;
			window.clearInterval(id);
		};
	}, [tc, finalizada]);

	const link = useMemo(
		() => (tc ? teleconsultaService.linkPaciente(tc.tokenPaciente) : ''),
		[tc],
	);

	const copiar = async (texto: string, que: string) => {
		try {
			await navigator.clipboard.writeText(texto);
			setCopiado(que);
			window.setTimeout(() => setCopiado(null), 2500);
		} catch {
			setError('No se pudo copiar; seleccioná el texto y copialo a mano');
		}
	};

	const finalizar = async () => {
		if (!tc) return;
		setFinalizando(true);
		grabacion.detener();
		try {
			setTranscripcion(await teleconsultaService.finalizar(tc.idTeleconsulta));
		} catch (e) {
			setError(mensajeError(e, 'No se pudo finalizar la teleconsulta'));
		} finally {
			setFinalizando(false);
		}
	};

	if (error && !tc) {
		return (
			<div className={styles.pagina}>
				<h1 className={styles.titulo}>Teleconsulta</h1>
				<p className={styles.error}>{error}</p>
			</div>
		);
	}
	if (!tc) {
		return (
			<div className={styles.pagina}>
				<p className={styles.vacio}>Preparando la sala…</p>
			</div>
		);
	}

	const mensajeWhatsApp = encodeURIComponent(
		`Hola, este es el enlace para tu teleconsulta con ${tc.profesionalNombre}: ${link}`,
	);

	return (
		<div className={styles.pagina}>
			<div className={styles.encabezado}>
				<div>
					<h1 className={styles.titulo}>Teleconsulta · {tc.pacienteNombre}</h1>
					<p className={styles.subtitulo}>
						{tc.profesionalNombre} · Turno #{tc.idTurno}
						{tc.sala.modo === 'publico'
							? ' · Servidor de prueba meet.jit.si (corta a los 5 minutos)'
							: ''}
					</p>
				</div>
				<div className={styles.acciones}>
					<span className={styles.estado}>
						<span className={grabacion.activo ? styles.puntoActivo : styles.punto} />
						{grabacion.activo
							? `Transcribiendo · ${grabacion.enviados} segmentos${
									grabacion.silenciosos ? ` · ${grabacion.silenciosos} en silencio` : ''
								}`
							: finalizada
								? 'Finalizada'
								: 'Transcripción en pausa'}
					</span>
					{!finalizada && !grabacion.activo && (
						<button type='button' className={styles.boton} onClick={grabacion.iniciar}>
							Reanudar transcripción
						</button>
					)}
					{!finalizada && (
						<button
							type='button'
							className={styles.botonPeligro}
							onClick={finalizar}
							disabled={finalizando}
						>
							{finalizando ? 'Finalizando…' : 'Finalizar teleconsulta'}
						</button>
					)}
				</div>
			</div>

			{(error || grabacion.error) && (
				<p className={styles.error}>{error || grabacion.error}</p>
			)}

			<div className={styles.cuerpo}>
				{finalizada ? (
					<div className={styles.tarjeta}>
						<span className={styles.etiqueta}>Teleconsulta finalizada</span>
						<p className={styles.vacio}>
							La videollamada terminó. La transcripción queda guardada en el turno; el
							audio no se guardó.
						</p>
					</div>
				) : (
					<JitsiSala
						sala={tc.sala}
						onUnido={grabacion.iniciar}
						onSalida={grabacion.detener}
					/>
				)}

				<div className={styles.panel}>
					{!finalizada && (
						<div className={styles.tarjeta}>
							<span className={styles.etiqueta}>Enlace para el paciente</span>
							<input className={styles.link} readOnly value={link} onFocus={(e) => e.target.select()} />
							<div className={styles.acciones}>
								<button
									type='button'
									className={styles.botonPrimario}
									onClick={() => copiar(link, 'link')}
								>
									{copiado === 'link' ? 'Copiado' : 'Copiar enlace'}
								</button>
								<a
									className={styles.boton}
									href={`https://wa.me/?text=${mensajeWhatsApp}`}
									target='_blank'
									rel='noreferrer'
								>
									Enviar por WhatsApp
								</a>
							</div>
							<span className={styles.aviso}>
								El paciente entra desde el celular o la PC, sin usuario ni contraseña.
							</span>
						</div>
					)}

					<div className={styles.tarjetaTranscripcion}>
						<span className={styles.etiqueta}>Transcripción</span>
						<TranscripcionLista segmentos={transcripcion?.segmentos ?? []} />
						{transcripcion && transcripcion.segmentos.length > 0 && (
							<button
								type='button'
								className={styles.boton}
								onClick={() => copiar(textoPlano(transcripcion), 'texto')}
							>
								{copiado === 'texto' ? 'Copiada' : 'Copiar transcripción'}
							</button>
						)}
						<span className={styles.aviso}>
							Solo se guarda el texto. Cada participante transcribe su propio micrófono; con
							auriculares sale más limpia.
						</span>
					</div>
				</div>
			</div>
		</div>
	);
}
