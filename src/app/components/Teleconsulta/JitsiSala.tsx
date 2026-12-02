'use client';

import { useEffect, useRef, useState } from 'react';
import type { JitsiSalaConfig } from '@/app/services/teleconsultaService';
import styles from './Teleconsulta.module.css';

interface JitsiExternalApi {
	addListener(evento: string, fn: (...args: unknown[]) => void): void;
	executeCommand(comando: string, ...args: unknown[]): void;
	dispose(): void;
}

type JitsiCtor = new (domain: string, opciones: Record<string, unknown>) => JitsiExternalApi;

declare global {
	interface Window {
		JitsiMeetExternalAPI?: JitsiCtor;
	}
}

const scriptsCargados = new Map<string, Promise<void>>();

function cargarScript(src: string): Promise<void> {
	const previo = scriptsCargados.get(src);
	if (previo) return previo;
	const p = new Promise<void>((resolve, reject) => {
		const s = document.createElement('script');
		s.src = src;
		s.async = true;
		s.onload = () => resolve();
		s.onerror = () => {
			scriptsCargados.delete(src);
			reject(new Error(`No se pudo cargar ${src}`));
		};
		document.head.appendChild(s);
	});
	scriptsCargados.set(src, p);
	return p;
}

interface Props {
	sala: JitsiSalaConfig;
	onUnido?: () => void;
	onSalida?: () => void;
}

export default function JitsiSala({ sala, onUnido, onSalida }: Props) {
	const contenedorRef = useRef<HTMLDivElement>(null);
	const [error, setError] = useState<string | null>(null);
	const onUnidoRef = useRef(onUnido);
	const onSalidaRef = useRef(onSalida);
	onUnidoRef.current = onUnido;
	onSalidaRef.current = onSalida;

	useEffect(() => {
		let api: JitsiExternalApi | null = null;
		let cancelado = false;
		cargarScript(sala.scriptUrl)
			.then(() => {
				if (cancelado || !contenedorRef.current) return;
				const Ctor = window.JitsiMeetExternalAPI;
				if (!Ctor) throw new Error('Jitsi no expuso JitsiMeetExternalAPI');
				api = new Ctor(sala.domain, {
					roomName: sala.roomName,
					...(sala.jwt ? { jwt: sala.jwt } : {}),
					parentNode: contenedorRef.current,
					width: '100%',
					height: '100%',
					lang: 'es',
					userInfo: { displayName: sala.displayName },
					configOverwrite: {
						defaultLanguage: 'es',
						disableDeepLinking: true,
						// La transcripción arranca en videoConferenceJoined: con la pantalla previa de
						// Jitsi, quien no toca «Unirse» queda afuera y no se transcribe nada.
						prejoinConfig: { enabled: false },
						prejoinPageEnabled: false,
						startWithAudioMuted: false,
						startWithVideoMuted: false,
						fileRecordingsEnabled: false,
						liveStreamingEnabled: false,
						transcription: { enabled: false },
					},
					interfaceConfigOverwrite: { SHOW_JITSI_WATERMARK: false, MOBILE_APP_PROMO: false },
				});
				api.addListener('videoConferenceJoined', () => onUnidoRef.current?.());
				api.addListener('videoConferenceLeft', () => onSalidaRef.current?.());
				api.addListener('readyToClose', () => onSalidaRef.current?.());
			})
			.catch((e: unknown) => setError((e as Error).message));
		return () => {
			cancelado = true;
			api?.dispose();
		};
	}, [sala.scriptUrl, sala.domain, sala.roomName, sala.jwt, sala.displayName]);

	if (error) {
		return <div className={styles.errorSala}>No se pudo iniciar la videollamada: {error}</div>;
	}
	return <div ref={contenedorRef} className={styles.sala} />;
}
