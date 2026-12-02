'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/** Cada segmento es un archivo completo (con cabecera), así Whisper lo acepta suelto. */
const SEGMENTO_MS = 20_000;
const MUESTREO_MS = 200;
/** Por debajo de esto de voz en un segmento no se envía: Groq cobra mínimo 10 s por pedido. */
const VOZ_MINIMA_MS = 1_200;
const UMBRAL_RMS = 0.02;
const BITRATE_AUDIO = 32_000;

const TIPOS_PREFERIDOS = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'];

function tipoSoportado(): string | undefined {
	if (typeof MediaRecorder === 'undefined') return undefined;
	return TIPOS_PREFERIDOS.find((t) => MediaRecorder.isTypeSupported(t));
}

export type EnviarSegmento = (audio: Blob, duracionMs: number) => Promise<{ guardado: boolean }>;

export interface EstadoTranscripcion {
	activo: boolean;
	enviados: number;
	silenciosos: number;
	error: string | null;
}

/**
 * Graba solo el micrófono local (cada participante transcribe su propia voz) y
 * manda segmentos al back. El audio no se guarda en ningún lado.
 */
export function useTranscripcionAudio(enviar: EnviarSegmento) {
	const [estado, setEstado] = useState<EstadoTranscripcion>({
		activo: false,
		enviados: 0,
		silenciosos: 0,
		error: null,
	});
	const enviarRef = useRef(enviar);
	enviarRef.current = enviar;

	const streamRef = useRef<MediaStream | null>(null);
	const ctxRef = useRef<AudioContext | null>(null);
	const recorderRef = useRef<MediaRecorder | null>(null);
	const timersRef = useRef<number[]>([]);
	const activoRef = useRef(false);
	const colaRef = useRef<Promise<unknown>>(Promise.resolve());

	const limpiarTimers = () => {
		timersRef.current.forEach((t) => window.clearInterval(t));
		timersRef.current = [];
	};

	const grabarSegmento = useCallback((stream: MediaStream, analyser: AnalyserNode | null) => {
		if (!activoRef.current) return;
		const mimeType = tipoSoportado();
		const recorder = new MediaRecorder(stream, {
			...(mimeType ? { mimeType } : {}),
			audioBitsPerSecond: BITRATE_AUDIO,
		});
		recorderRef.current = recorder;
		const partes: Blob[] = [];
		const inicio = performance.now();
		// Sin analizador no hay detección de silencio: se envía todo.
		let vozMs = analyser ? 0 : VOZ_MINIMA_MS;
		const muestras = new Float32Array(analyser?.fftSize ?? 0);

		const muestreo = window.setInterval(() => {
			if (!analyser) return;
			analyser.getFloatTimeDomainData(muestras);
			let suma = 0;
			for (let i = 0; i < muestras.length; i++) suma += muestras[i] * muestras[i];
			if (Math.sqrt(suma / muestras.length) > UMBRAL_RMS) vozMs += MUESTREO_MS;
		}, MUESTREO_MS);
		const corte = window.setTimeout(() => {
			if (recorder.state !== 'inactive') recorder.stop();
		}, SEGMENTO_MS);
		timersRef.current.push(muestreo, corte);

		recorder.ondataavailable = (e) => {
			if (e.data.size > 0) partes.push(e.data);
		};
		recorder.onstop = () => {
			window.clearInterval(muestreo);
			window.clearTimeout(corte);
			const duracionMs = performance.now() - inicio;
			const audio = new Blob(partes, { type: recorder.mimeType || mimeType || 'audio/webm' });
			if (vozMs < VOZ_MINIMA_MS || audio.size === 0) {
				setEstado((s) => ({ ...s, silenciosos: s.silenciosos + 1 }));
			} else {
				colaRef.current = colaRef.current.then(() =>
					enviarRef
						.current(audio, duracionMs)
						.then(() => setEstado((s) => ({ ...s, enviados: s.enviados + 1, error: null })))
						.catch((err: unknown) => {
							const msg =
								(err as { response?: { data?: { mensaje?: string } } })?.response?.data
									?.mensaje ||
								(err as Error)?.message ||
								'No se pudo transcribir un segmento';
							setEstado((s) => ({ ...s, error: msg }));
						}),
				);
			}
			grabarSegmento(stream, analyser);
		};
		recorder.start();
	}, []);

	const detener = useCallback(() => {
		activoRef.current = false;
		limpiarTimers();
		const rec = recorderRef.current;
		if (rec && rec.state !== 'inactive') rec.stop();
		recorderRef.current = null;
		streamRef.current?.getTracks().forEach((t) => t.stop());
		streamRef.current = null;
		ctxRef.current?.close().catch(() => undefined);
		ctxRef.current = null;
		setEstado((s) => ({ ...s, activo: false }));
	}, []);

	const iniciar = useCallback(async () => {
		if (activoRef.current) return;
		if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
			setEstado((s) => ({ ...s, error: 'Este navegador no permite transcribir la consulta' }));
			return;
		}
		try {
			const stream = await navigator.mediaDevices.getUserMedia({
				audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
			});
			const ctx = new AudioContext();
			const analyser = ctx.createAnalyser();
			analyser.fftSize = 2048;
			ctx.createMediaStreamSource(stream).connect(analyser);
			// Un AudioContext suspendido (autoplay, iOS) lee ceros y todo parecería silencio.
			// resume() queda pendiente para siempre si el navegador exige un gesto.
			await Promise.race([
				ctx.resume().catch(() => undefined),
				new Promise((r) => window.setTimeout(r, 500)),
			]);
			streamRef.current = stream;
			ctxRef.current = ctx;
			activoRef.current = true;
			setEstado((s) => ({ ...s, activo: true, error: null }));
			grabarSegmento(stream, ctx.state === 'running' ? analyser : null);
		} catch (err: unknown) {
			setEstado((s) => ({
				...s,
				activo: false,
				error: `Sin acceso al micrófono para transcribir: ${(err as Error)?.message || err}`,
			}));
		}
	}, [grabarSegmento]);

	useEffect(() => detener, [detener]);

	return { ...estado, iniciar, detener };
}
