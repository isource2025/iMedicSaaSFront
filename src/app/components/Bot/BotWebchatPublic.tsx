'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { botIntegrationService } from '@/app/services/botIntegrationService';
import styles from './BotWebchatPublic.module.css';

type Msg = { id: string; role: 'user' | 'bot'; text: string };

export default function BotWebchatPublic({ token }: { token: string }) {
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [institucion, setInstitucion] = useState('iMedic');
	const [mensajes, setMensajes] = useState<Msg[]>([]);
	const [draft, setDraft] = useState('');
	const [sending, setSending] = useState(false);
	const [sessionId, setSessionId] = useState('');
	const listRef = useRef<HTMLDivElement>(null);
	const inputRef = useRef<HTMLTextAreaElement>(null);

	useEffect(() => {
		let cancelled = false;
		(async () => {
			setLoading(true);
			setError(null);
			try {
				const info = await botIntegrationService.fetchWebchatInfo(token);
				if (cancelled) return;
				setInstitucion(info.nombreInstitucion || 'iMedic');
				setSessionId(botIntegrationService.ensureWebchatSessionId(token));
				setMensajes([
					{
						id: 'welcome',
						role: 'bot',
						text:
							info.mensajeBienvenida ||
							'Hola, soy el asistente de turnos. Escribime para empezar.',
					},
				]);
				if (!info.gptHabilitado) {
					setError('El asistente no está disponible en este momento.');
				}
			} catch (e) {
				if (!cancelled) {
					setError(e instanceof Error ? e.message : 'No se pudo abrir el chat');
				}
			} finally {
				if (!cancelled) setLoading(false);
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [token]);

	useEffect(() => {
		const el = listRef.current;
		if (!el) return;
		el.scrollTop = el.scrollHeight;
	}, [mensajes, sending]);

	const enviar = async (e?: FormEvent) => {
		e?.preventDefault();
		const texto = draft.trim();
		if (!texto || sending || !sessionId) return;

		setDraft('');
		setError(null);
		setSending(true);
		setMensajes((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', text: texto }]);

		try {
			const r = await botIntegrationService.enviarWebchatMensaje(token, {
				sessionId,
				mensaje: texto,
			});
			if (r.respuesta) {
				setMensajes((prev) => [
					...prev,
					{ id: `b-${Date.now()}`, role: 'bot', text: r.respuesta as string },
				]);
			} else {
				setError(r.motivo || 'El asistente no pudo responder. Probá de nuevo.');
			}
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Error al enviar');
		} finally {
			setSending(false);
			inputRef.current?.focus();
		}
	};

	if (loading) {
		return (
			<div className={styles.page}>
				<div className={styles.stateBox}>
					<h1 className={styles.stateTitle}>iMedic</h1>
					<p className={styles.stateText}>Abriendo el asistente de turnos…</p>
				</div>
			</div>
		);
	}

	if (error && mensajes.length === 0) {
		return (
			<div className={styles.page}>
				<div className={styles.stateBox}>
					<h1 className={styles.stateTitle}>iMedic</h1>
					<p className={styles.stateText}>{error}</p>
				</div>
			</div>
		);
	}

	return (
		<div className={styles.page}>
			<header className={styles.header}>
				<p className={styles.brand}>iMedic</p>
				<p className={styles.subtitle}>
					Asistente de turnos de {institucion}. Escribí acá — no hace falta activar números de
					WhatsApp.
				</p>
			</header>

			<div className={styles.chat} ref={listRef} role="log" aria-live="polite">
				{mensajes.map((m) => (
					<div
						key={m.id}
						className={`${styles.bubbleRow} ${
							m.role === 'user' ? styles.bubbleRowUser : styles.bubbleRowBot
						}`}
					>
						<div
							className={`${styles.bubble} ${
								m.role === 'user' ? styles.bubbleUser : styles.bubbleBot
							}`}
						>
							{m.text}
						</div>
					</div>
				))}
				{sending && (
					<div className={styles.bubbleRowBot}>
						<div className={styles.typing} aria-label="Escribiendo">
							<span />
							<span />
							<span />
						</div>
					</div>
				)}
			</div>

			<div className={styles.composer}>
				{error && <p className={styles.error}>{error}</p>}
				<form className={styles.form} onSubmit={enviar}>
					<textarea
						ref={inputRef}
						className={styles.input}
						value={draft}
						rows={2}
						placeholder="Escribí tu mensaje…"
						disabled={sending}
						onChange={(e) => setDraft(e.target.value)}
						onKeyDown={(e) => {
							if (e.key === 'Enter' && !e.shiftKey) {
								e.preventDefault();
								void enviar();
							}
						}}
					/>
					<button className={styles.send} type="submit" disabled={sending || !draft.trim()}>
						Enviar
					</button>
				</form>
			</div>
		</div>
	);
}
