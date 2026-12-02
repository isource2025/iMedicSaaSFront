'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { botIntegrationService } from '@/app/services/botIntegrationService';
import type {
	BotConfigAdmin,
	BotFlujoPaso,
	BotWebchatAdmin,
	BotWhatsappConfig,
} from '@/app/types/botIntegration';
import styles from './BotConfigPanel.module.css';

type SeccionConfig =
	| 'general'
	| 'link'
	| 'whatsapp'
	| 'prompt'
	| 'mensajes'
	| 'reglas'
	| 'flujo';

const SECCIONES: { id: SeccionConfig; label: string; icon: string }[] = [
	{ id: 'general', label: 'General', icon: '🏥' },
	{ id: 'link', label: 'Link público', icon: '🔗' },
	{ id: 'whatsapp', label: 'WhatsApp Meta', icon: '📱' },
	{ id: 'prompt', label: 'Prompt IA', icon: '🧠' },
	{ id: 'mensajes', label: 'Mensajes', icon: '💬' },
	{ id: 'reglas', label: 'Reglas', icon: '⚙️' },
	{ id: 'flujo', label: 'Flujo paso a paso', icon: '📋' },
];

interface FormState {
	nombreInstitucion: string;
	promptSistema: string;
	mensajes: BotConfigAdmin['mensajes'];
	reglas: BotConfigAdmin['reglas'];
	flujo: BotFlujoPaso[];
}

function configToForm(cfg: BotConfigAdmin): FormState {
	return {
		nombreInstitucion: cfg.nombreInstitucion || '',
		promptSistema: cfg.promptSistema || '',
		mensajes: { ...cfg.mensajes },
		reglas: { ...cfg.reglas },
		flujo: (cfg.flujo || []).map((p) => ({ ...p })),
	};
}

export default function BotConfigPanel() {
	const [seccion, setSeccion] = useState<SeccionConfig>('general');
	const [wizardPaso, setWizardPaso] = useState(0);
	const [form, setForm] = useState<FormState | null>(null);
	const [meta, setMeta] = useState<{
		apiConfigurada: boolean;
		configDbDisponible: boolean;
		profesionalesCount: number;
	} | null>(null);
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [okMsg, setOkMsg] = useState<string | null>(null);
	const [whatsapp, setWhatsapp] = useState<BotWhatsappConfig | null>(null);
	const [whatsappForm, setWhatsappForm] = useState({
		phoneNumberId: '',
		wabaId: '',
		accessToken: '',
	});
	const [savingWhatsapp, setSavingWhatsapp] = useState(false);
	const [webchat, setWebchat] = useState<BotWebchatAdmin | null>(null);
	const [savingWebchat, setSavingWebchat] = useState(false);

	const webchatUrl = useMemo(() => {
		if (!webchat?.publicToken) return '';
		return botIntegrationService.getWebchatPageUrl(webchat.publicToken);
	}, [webchat?.publicToken]);

	const cargar = useCallback(async () => {
		setLoading(true);
		setError(null);
		try {
			const [cfg, wa, link] = await Promise.all([
				botIntegrationService.getAdminConfig(),
				botIntegrationService.getWhatsappConfig(),
				botIntegrationService.getWebchatAdmin().catch(() => null),
			]);
			setForm(configToForm(cfg));
			setWhatsapp(wa);
			setWebchat(link);
			setWhatsappForm({
				phoneNumberId: wa.phoneNumberId || '',
				wabaId: wa.wabaId || '',
				accessToken: '',
			});
			setMeta({
				apiConfigurada: cfg.apiConfigurada,
				configDbDisponible: cfg.configDbDisponible,
				profesionalesCount: cfg.profesionalesCount,
			});
		} catch (e) {
			setError(e instanceof Error ? e.message : 'Error al cargar');
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		cargar();
	}, [cargar]);

	const guardar = async () => {
		if (!form) return;
		setSaving(true);
		setError(null);
		setOkMsg(null);
		try {
			const cfg = await botIntegrationService.saveConfig({
				nombreInstitucion: form.nombreInstitucion,
				promptSistema: form.promptSistema,
				mensajes: form.mensajes,
				reglas: form.reglas,
				flujo: form.flujo,
			});
			setForm(configToForm(cfg));
			setMeta({
				apiConfigurada: cfg.apiConfigurada,
				configDbDisponible: cfg.configDbDisponible,
				profesionalesCount: cfg.profesionalesCount,
			});
			setOkMsg('Configuración guardada correctamente.');
		} catch (e) {
			setError(e instanceof Error ? e.message : 'Error al guardar');
		} finally {
			setSaving(false);
		}
	};

	const guardarWhatsapp = async () => {
		setSavingWhatsapp(true);
		setError(null);
		setOkMsg(null);
		try {
			const payload: {
				phoneNumberId?: string;
				wabaId?: string;
				accessToken?: string;
			} = {
				phoneNumberId: whatsappForm.phoneNumberId.trim(),
				wabaId: whatsappForm.wabaId.trim(),
			};
			if (whatsappForm.accessToken.trim()) {
				payload.accessToken = whatsappForm.accessToken.trim();
			}
			const wa = await botIntegrationService.saveWhatsappConfig(payload);
			setWhatsapp(wa);
			setWhatsappForm((prev) => ({
				...prev,
				phoneNumberId: wa.phoneNumberId || prev.phoneNumberId,
				wabaId: wa.wabaId || prev.wabaId,
				accessToken: '',
			}));
			setOkMsg('Configuración WhatsApp guardada para esta empresa.');
		} catch (e) {
			setError(e instanceof Error ? e.message : 'Error al guardar WhatsApp');
		} finally {
			setSavingWhatsapp(false);
		}
	};

	const copiarLink = async () => {
		if (!webchatUrl) return;
		try {
			await navigator.clipboard.writeText(webchatUrl);
			setOkMsg('Link copiado al portapapeles.');
		} catch {
			setError('No se pudo copiar el link');
		}
	};

	const regenerarLink = async () => {
		if (
			!window.confirm(
				'¿Regenerar el link? El anterior dejará de funcionar para quien lo tenga.',
			)
		) {
			return;
		}
		setSavingWebchat(true);
		setError(null);
		setOkMsg(null);
		try {
			const data = await botIntegrationService.regenerarWebchat();
			setWebchat(data);
			setOkMsg('Link público regenerado.');
		} catch (e) {
			setError(e instanceof Error ? e.message : 'Error al regenerar link');
		} finally {
			setSavingWebchat(false);
		}
	};

	const toggleLinkActivo = async () => {
		if (!webchat) return;
		setSavingWebchat(true);
		setError(null);
		setOkMsg(null);
		try {
			const data = await botIntegrationService.setWebchatActivo(!webchat.activo);
			setWebchat(data);
			setOkMsg(data.activo ? 'Link público activado.' : 'Link público desactivado.');
		} catch (e) {
			setError(e instanceof Error ? e.message : 'Error al actualizar link');
		} finally {
			setSavingWebchat(false);
		}
	};

	const updateFlujoPaso = (index: number, patch: Partial<BotFlujoPaso>) => {
		if (!form) return;
		const flujo = form.flujo.map((p, i) => (i === index ? { ...p, ...patch } : p));
		setForm({ ...form, flujo });
	};

	const renumerarFlujo = (pasos: BotFlujoPaso[]) =>
		pasos.map((p, i) => ({ ...p, paso: i + 1 }));

	const agregarFlujoPaso = () => {
		if (!form) return;
		const n = form.flujo.length + 1;
		const nuevo: BotFlujoPaso = {
			paso: n,
			id: `PASO_${n}`,
			titulo: `Paso ${n}`,
			mensajeUsuario: '',
			descripcion: '',
			activo: true,
		};
		const flujo = renumerarFlujo([...form.flujo, nuevo]);
		setForm({ ...form, flujo });
		setWizardPaso(flujo.length - 1);
	};

	const eliminarFlujoPaso = (index: number) => {
		if (!form || form.flujo.length <= 1) return;
		const flujo = renumerarFlujo(form.flujo.filter((_, i) => i !== index));
		setForm({ ...form, flujo });
		setWizardPaso(Math.min(wizardPaso, Math.max(0, flujo.length - 1)));
	};

	if (loading || !form) {
		return <div className={styles.loading}>Cargando configuración…</div>;
	}

	const pasoFlujo = form.flujo[wizardPaso];
	const pasosActivos = form.flujo.filter((p) => p.activo).length;

	return (
		<div className={styles.panel}>
			<aside className={styles.nav}>
				<p className={styles.navTitle}>Secciones</p>
				{SECCIONES.map((s) => (
					<button
						key={s.id}
						type="button"
						className={`${styles.navBtn} ${seccion === s.id ? styles.navBtnActive : ''}`}
						onClick={() => setSeccion(s.id)}
					>
						<span aria-hidden>{s.icon}</span> {s.label}
					</button>
				))}
				<div className={styles.navFooter}>
					<button
						type="button"
						className={styles.btnSave}
						disabled={saving}
						onClick={guardar}
					>
						{saving ? 'Guardando…' : 'Guardar cambios'}
					</button>
				</div>
			</aside>

			<div className={styles.content}>
				{error && <div className={styles.error}>{error}</div>}
				{okMsg && <div className={styles.ok}>{okMsg}</div>}

				{seccion === 'general' && (
					<section className={styles.section}>
						<h2>Institución y estado</h2>
						<p className={styles.hint}>
							Configuración del asistente de turnos por WhatsApp para tu hospital.
						</p>
						<label className={styles.field}>
							Nombre de la institución
							<input
								value={form.nombreInstitucion}
								onChange={(e) =>
									setForm({ ...form, nombreInstitucion: e.target.value })
								}
								placeholder="Hospital iMedic"
							/>
						</label>
						<div className={styles.statusGrid}>
							<div className={styles.statusCard}>
								<span className={styles.statusLabel}>Profesionales con agenda</span>
								<strong>{meta?.profesionalesCount ?? 0}</strong>
							</div>
							<div className={styles.statusCard}>
								<span className={styles.statusLabel}>Integración activa</span>
								<strong className={meta?.apiConfigurada ? styles.okText : styles.warnText}>
									{meta?.apiConfigurada ? 'Conectada' : 'Pendiente'}
								</strong>
							</div>
							<div className={styles.statusCard}>
								<span className={styles.statusLabel}>Guardado en BD</span>
								<strong className={meta?.configDbDisponible ? styles.okText : styles.warnText}>
									{meta?.configDbDisponible ? 'Disponible' : 'Solo entorno'}
								</strong>
							</div>
							<div className={styles.statusCard}>
								<span className={styles.statusLabel}>Pasos del flujo activos</span>
								<strong>{pasosActivos}</strong>
							</div>
						</div>
					</section>
				)}

				{seccion === 'link' && (
					<section className={styles.section}>
						<h2>Link público del asistente</h2>
						<p className={styles.hint}>
							Compartí este link para que cualquiera pruebe el bot en el navegador, sin agregar
							ni activar números de prueba en Meta WhatsApp.
						</p>

						<div className={styles.statusGrid}>
							<div className={styles.statusCard}>
								<span className={styles.statusLabel}>Estado del link</span>
								<strong className={webchat?.activo ? styles.okText : styles.warnText}>
									{webchat?.activo ? 'Activo' : 'Desactivado'}
								</strong>
							</div>
							<div className={styles.statusCard}>
								<span className={styles.statusLabel}>Institución</span>
								<strong>{webchat?.nombreInstitucion || form?.nombreInstitucion || '—'}</strong>
							</div>
						</div>

						{!webchat ? (
							<p className={styles.hint}>
								No se pudo cargar el link (¿backend desactualizado?). Redeploy del API con el
								canal webchat y volvé a abrir esta pestaña.
							</p>
						) : (
							<>
								<label className={styles.field}>
									URL pública
									<input className={styles.urlInput} readOnly value={webchatUrl} />
								</label>
								<div className={styles.linkActions}>
									<button
										type="button"
										className={styles.btnSave}
										disabled={!webchatUrl || savingWebchat}
										onClick={copiarLink}
									>
										Copiar link
									</button>
									<a
										className={styles.btnSecondary}
										href={webchatUrl}
										target="_blank"
										rel="noreferrer"
									>
										Abrir
									</a>
									<button
										type="button"
										className={styles.btnSecondary}
										disabled={savingWebchat}
										onClick={toggleLinkActivo}
									>
										{webchat.activo ? 'Desactivar' : 'Activar'}
									</button>
									<button
										type="button"
										className={styles.btnSecondary}
										disabled={savingWebchat}
										onClick={regenerarLink}
									>
										{savingWebchat ? 'Guardando…' : 'Regenerar'}
									</button>
								</div>
								<p className={styles.varsHint}>
									El chat usa la misma IA y reglas que WhatsApp, pero no envía mensajes a
									Meta. Ideal para demos y pruebas internas.
								</p>
							</>
						)}
					</section>
				)}

				{seccion === 'whatsapp' && (
					<section className={styles.section}>
						<h2>WhatsApp Meta — esta empresa</h2>
						<p className={styles.hint}>
							Cada hospital tiene su propio número de WhatsApp. Los valores globales de la app
							(Meta App ID, verify token, app secret) se configuran en el servidor; acá guardás
							el Phone Number ID, WABA y token de acceso de tu institución.
						</p>

						<div className={styles.statusGrid}>
							<div className={styles.statusCard}>
								<span className={styles.statusLabel}>Estado conexión</span>
								<strong className={whatsapp?.configurado ? styles.okText : styles.warnText}>
									{whatsapp?.configurado ? 'Listo para enviar/recibir' : 'Incompleto'}
								</strong>
							</div>
							<div className={styles.statusCard}>
								<span className={styles.statusLabel}>Verify token (servidor)</span>
								<strong className={whatsapp?.verifyTokenConfigured ? styles.okText : styles.warnText}>
									{whatsapp?.verifyTokenConfigured ? 'Configurado' : 'Falta en Railway'}
								</strong>
							</div>
							<div className={styles.statusCard}>
								<span className={styles.statusLabel}>Meta App ID</span>
								<strong>{whatsapp?.metaAppId || '—'}</strong>
							</div>
							<div className={styles.statusCard}>
								<span className={styles.statusLabel}>Origen datos</span>
								<strong>{whatsapp?.source || '—'}</strong>
							</div>
						</div>

						<label className={styles.field}>
							Phone Number ID (Meta)
							<input
								value={whatsappForm.phoneNumberId}
								onChange={(e) =>
									setWhatsappForm({ ...whatsappForm, phoneNumberId: e.target.value })
								}
								placeholder="1130114823509506"
							/>
						</label>
						<label className={styles.field}>
							WABA ID (WhatsApp Business Account)
							<input
								value={whatsappForm.wabaId}
								onChange={(e) =>
									setWhatsappForm({ ...whatsappForm, wabaId: e.target.value })
								}
								placeholder="1502785418183183"
							/>
						</label>
						<label className={styles.field}>
							Access Token
							{whatsapp?.accessTokenMasked && (
								<span className={styles.hint}>
									{' '}
									Actual: {whatsapp.accessTokenMasked} — dejá vacío para mantenerlo
								</span>
							)}
							<input
								type="password"
								autoComplete="off"
								value={whatsappForm.accessToken}
								onChange={(e) =>
									setWhatsappForm({ ...whatsappForm, accessToken: e.target.value })
								}
								placeholder="Token permanente de Meta (solo si querés cambiarlo)"
							/>
						</label>

						<p className={styles.varsHint}>
							Webhook único para todas las empresas:{' '}
							<code>/api/webhook/whatsapp</code>. Meta identifica la empresa por{' '}
							<code>phone_number_id</code> en cada mensaje entrante.
						</p>

						<button
							type="button"
							className={styles.btnSave}
							disabled={savingWhatsapp}
							onClick={guardarWhatsapp}
						>
							{savingWhatsapp ? 'Guardando…' : 'Guardar WhatsApp'}
						</button>
					</section>
				)}

				{seccion === 'prompt' && (
					<section className={styles.section}>
						<h2>Prompt del asistente (IA)</h2>
						<p className={styles.hint}>
							Instrucciones base para el modelo de lenguaje. Definí tono, límites y
							comportamiento general del bot.
						</p>
						<label className={styles.field}>
							Prompt de sistema
							<textarea
								rows={12}
								value={form.promptSistema}
								onChange={(e) =>
									setForm({ ...form, promptSistema: e.target.value })
								}
								placeholder="Sos un asistente amable de turnos médicos…"
							/>
						</label>
					</section>
				)}

				{seccion === 'mensajes' && (
					<section className={styles.section}>
						<h2>Mensajes clave</h2>
						<p className={styles.hint}>
							Textos que el bot envía en momentos importantes de la conversación.
						</p>
						<label className={styles.field}>
							Bienvenida
							<textarea
								rows={3}
								value={form.mensajes.bienvenida}
								onChange={(e) =>
									setForm({
										...form,
										mensajes: { ...form.mensajes, bienvenida: e.target.value },
									})
								}
							/>
						</label>
						<label className={styles.field}>
							Pedir DNI
							<textarea
								rows={2}
								value={form.mensajes.pedirDni}
								onChange={(e) =>
									setForm({
										...form,
										mensajes: { ...form.mensajes, pedirDni: e.target.value },
									})
								}
							/>
						</label>
						<label className={styles.field}>
							Confirmación de turno
							<textarea
								rows={3}
								value={form.mensajes.confirmacion}
								onChange={(e) =>
									setForm({
										...form,
										mensajes: { ...form.mensajes, confirmacion: e.target.value },
									})
								}
							/>
						</label>
						<label className={styles.field}>
							Tras agradecimiento (turno ya confirmado)
							<textarea
								rows={2}
								value={form.mensajes.agradecimiento || ''}
								onChange={(e) =>
									setForm({
										...form,
										mensajes: { ...form.mensajes, agradecimiento: e.target.value },
									})
								}
							/>
						</label>
						<p className={styles.varsHint}>
							Variables en confirmación: <code>{'{fecha}'}</code>, <code>{'{hora}'}</code>,{' '}
							<code>{'{medico}'}</code>. En flujo → Especialidad: <code>{'{nombre}'}</code>{' '}
							(contacto WhatsApp).
						</p>
					</section>
				)}

				{seccion === 'reglas' && (
					<section className={styles.section}>
						<h2>Reglas de negocio</h2>

						<h3 className={styles.subheading}>Turnos sugeridos por WhatsApp</h3>
						<p className={styles.hint}>
							Al elegir especialidad, el bot propone un solo turno (el libre más cercano). La
							anticipación mínima evita ofrecer horarios demasiado próximos para que el paciente
							pueda confirmar y asistir.
						</p>
						<div className={styles.toggles}>
							<label className={styles.toggle}>
								<input
									type="checkbox"
									checked={form.reglas.sugerirPrimerTurnoDisponible ?? true}
									onChange={(e) =>
										setForm({
											...form,
											reglas: {
												...form.reglas,
												sugerirPrimerTurnoDisponible: e.target.checked,
											},
										})
									}
								/>
								Sugerir turno libre más cercano (un médico + horario, sin listar profesionales)
							</label>
						</div>
						<div className={styles.rulesGrid}>
							<label className={styles.field}>
								Anticipación mínima para reservar (horas)
								<input
									type="number"
									min={0}
									max={72}
									step={1}
									value={form.reglas.anticipacionMinHoras}
									onChange={(e) =>
										setForm({
											...form,
											reglas: {
												...form.reglas,
												anticipacionMinHoras: Math.max(0, Number(e.target.value) || 0),
											},
										})
									}
								/>
								<span className={styles.fieldHint}>
									Solo se ofrecen turnos con al menos esta cantidad de horas de margen desde
									ahora (ej. 2 = no sugerir un slot dentro de las próximas 2 h).
								</span>
							</label>
							<label className={styles.field}>
								Máx. días de antelación
								<input
									type="number"
									min={1}
									value={form.reglas.diasMaxAntelacion}
									onChange={(e) =>
										setForm({
											...form,
											reglas: {
												...form.reglas,
												diasMaxAntelacion: Number(e.target.value),
											},
										})
									}
								/>
							</label>
						</div>

						<h3 className={styles.subheading}>Búsqueda de disponibilidad</h3>
						<p className={styles.hint}>
							Controla cuánto tarda y cuánto consulta el bot al buscar turnos libres en la agenda
							(cuando el paciente elige especialidad o pide otro horario).
						</p>
						<div className={styles.rulesGrid}>
							<label className={styles.field}>
								Días a explorar (sin preferencia de día)
								<input
									type="number"
									min={1}
									max={120}
									value={form.reglas.busquedaMaxDias ?? 21}
									onChange={(e) =>
										setForm({
											...form,
											reglas: {
												...form.reglas,
												busquedaMaxDias: Math.max(1, Number(e.target.value) || 21),
											},
										})
									}
								/>
								<span className={styles.fieldHint}>
									Si el paciente pide un día concreto, se usa el máximo de antelación general.
								</span>
							</label>
							<label className={styles.field}>
								Máx. profesionales por especialidad
								<input
									type="number"
									min={1}
									max={30}
									value={form.reglas.busquedaMaxProfesionales ?? 12}
									onChange={(e) =>
										setForm({
											...form,
											reglas: {
												...form.reglas,
												busquedaMaxProfesionales: Math.max(1, Number(e.target.value) || 12),
											},
										})
									}
								/>
							</label>
							<label className={styles.field}>
								Consultas en paralelo
								<input
									type="number"
									min={1}
									max={8}
									value={form.reglas.busquedaConcurrencia ?? 4}
									onChange={(e) =>
										setForm({
											...form,
											reglas: {
												...form.reglas,
												busquedaConcurrencia: Math.max(1, Number(e.target.value) || 4),
											},
										})
									}
								/>
								<span className={styles.fieldHint}>
									Más paralelismo = más rápido, pero más carga en SQL Server.
								</span>
							</label>
							<label className={styles.field}>
								Tiempo máximo de búsqueda (ms)
								<input
									type="number"
									min={3000}
									max={60000}
									step={1000}
									value={form.reglas.busquedaTimeoutMs ?? 12000}
									onChange={(e) =>
										setForm({
											...form,
											reglas: {
												...form.reglas,
												busquedaTimeoutMs: Math.max(3000, Number(e.target.value) || 12000),
											},
										})
									}
								/>
								<span className={styles.fieldHint}>
									12000 = 12 segundos. Si se agota, el bot responde que no pudo completar la
									búsqueda.
								</span>
							</label>
						</div>

						<h3 className={styles.subheading}>Límites y validaciones</h3>
						<div className={styles.rulesGrid}>
							<label className={styles.field}>
								Máx. turnos por paciente / día
								<input
									type="number"
									min={1}
									value={form.reglas.maxTurnosPorPacienteDia}
									onChange={(e) =>
										setForm({
											...form,
											reglas: {
												...form.reglas,
												maxTurnosPorPacienteDia: Number(e.target.value),
											},
										})
									}
								/>
							</label>
						</div>
						<div className={styles.toggles}>
							<label className={styles.toggle}>
								<input
									type="checkbox"
									checked={form.reglas.preguntarCobertura ?? false}
									onChange={(e) => {
										const checked = e.target.checked;
										const flujo = form.flujo.map((p) =>
											p.id === 'ELEGIR_COBERTURA' ? { ...p, activo: checked } : p,
										);
										setForm({
											...form,
											flujo,
											reglas: {
												...form.reglas,
												preguntarCobertura: checked,
											},
										});
									}}
								/>
								Preguntar obra social / cobertura (guarda NumeroCuenta en imPacientes). Activá también el paso *Obra social* en Flujo paso a paso.
							</label>
							<label className={styles.toggle}>
								<input
									type="checkbox"
									checked={form.reglas.requiereRenaper}
									onChange={(e) =>
										setForm({
											...form,
											reglas: { ...form.reglas, requiereRenaper: e.target.checked },
										})
									}
								/>
								Validar identidad con RENAPER
							</label>
							<label className={styles.toggle}>
								<input
									type="checkbox"
									checked={form.reglas.crearPacienteAutomatico}
									onChange={(e) =>
										setForm({
											...form,
											reglas: {
												...form.reglas,
												crearPacienteAutomatico: e.target.checked,
											},
										})
									}
								/>
								Alta automática de paciente si no existe
							</label>
							<label className={styles.toggle}>
								<input
									type="checkbox"
									checked={form.reglas.permiteSobreturno}
									onChange={(e) =>
										setForm({
											...form,
											reglas: { ...form.reglas, permiteSobreturno: e.target.checked },
										})
									}
								/>
								Permitir sobreturnos
							</label>
						</div>
					</section>
				)}

				{seccion === 'flujo' && (
					<section className={styles.section}>
						<h2>Wizard — flujo paso a paso</h2>
						<p className={styles.hint}>
							Definí el recorrido del paciente. Activá/desactivá pasos (especialidad,
							profesional, etc.), editá mensajes o agregá/eliminá etapas. Usá{' '}
							<code>{'{nombre}'}</code> en el mensaje del paso Especialidad. El paso{' '}
							<em>Turno confirmado</em> (TURNO_COMPLETADO) define la respuesta a
							agradecimientos tras reservar.
						</p>

						<div className={styles.wizardToolbar}>
							<button type="button" className={styles.btnSecondary} onClick={agregarFlujoPaso}>
								+ Agregar paso
							</button>
							<button
								type="button"
								className={styles.btnSecondary}
								disabled={form.flujo.length <= 1}
								onClick={() => eliminarFlujoPaso(wizardPaso)}
							>
								Eliminar paso actual
							</button>
						</div>

						<div className={styles.wizardSteps}>
							{form.flujo.map((p, i) => (
								<button
									key={p.id}
									type="button"
									className={`${styles.wizardStepBtn} ${wizardPaso === i ? styles.wizardStepActive : ''} ${!p.activo ? styles.wizardStepOff : ''}`}
									onClick={() => setWizardPaso(i)}
								>
									<span className={styles.wizardNum}>{p.paso}</span>
									<span>{p.titulo}</span>
								</button>
							))}
						</div>

						{pasoFlujo && (
							<div className={styles.wizardCard}>
								<div className={styles.wizardCardHead}>
									<h3>
										Paso {pasoFlujo.paso}: {pasoFlujo.titulo}
									</h3>
									<label className={styles.toggleInline}>
										<input
											type="checkbox"
											checked={pasoFlujo.activo}
											onChange={(e) =>
												updateFlujoPaso(wizardPaso, { activo: e.target.checked })
											}
										/>
										Paso activo
									</label>
								</div>
								<label className={styles.field}>
									ID interno (no cambiar si ya está en uso)
									<input
										value={pasoFlujo.id}
										onChange={(e) =>
											updateFlujoPaso(wizardPaso, {
												id: e.target.value.replace(/\s/g, '_').toUpperCase(),
											})
										}
									/>
								</label>
								<label className={styles.field}>
									Título del paso
									<input
										value={pasoFlujo.titulo}
										onChange={(e) =>
											updateFlujoPaso(wizardPaso, { titulo: e.target.value })
										}
									/>
								</label>
								<label className={styles.field}>
									Mensaje al paciente en este paso
									<textarea
										rows={3}
										value={pasoFlujo.mensajeUsuario}
										onChange={(e) =>
											updateFlujoPaso(wizardPaso, { mensajeUsuario: e.target.value })
										}
									/>
								</label>
								<label className={styles.field}>
									Descripción interna (solo referencia)
									<input
										value={pasoFlujo.descripcion || ''}
										onChange={(e) =>
											updateFlujoPaso(wizardPaso, { descripcion: e.target.value })
										}
									/>
								</label>
								<div className={styles.wizardNav}>
									<button
										type="button"
										className={styles.btnSecondary}
										disabled={wizardPaso <= 0}
										onClick={() => setWizardPaso((n) => n - 1)}
									>
										← Anterior
									</button>
									<button
										type="button"
										className={styles.btnSecondary}
										disabled={wizardPaso >= form.flujo.length - 1}
										onClick={() => setWizardPaso((n) => n + 1)}
									>
										Siguiente →
									</button>
								</div>
							</div>
						)}

						<div className={styles.previewFlow}>
							<h4>Vista previa del recorrido</h4>
							<ol>
								{form.flujo.map((p) => (
									<li key={p.id} className={!p.activo ? styles.previewOff : ''}>
										<strong>{p.titulo}</strong>
										{p.activo ? '' : ' (inactivo)'}
										<span>{p.mensajeUsuario}</span>
									</li>
								))}
							</ol>
						</div>
					</section>
				)}
			</div>
		</div>
	);
}
