import { getResolvedApiBaseUrl } from './axios';
import { apiService } from './axios';
import type {
	BotConfigAdmin,
	BotConfigSavePayload,
	BotLogsResponse,
	BotWebchatAdmin,
	BotWebchatInfo,
	BotWebchatMensajeResult,
	BotWhatsappConfig,
	BotWhatsappSavePayload,
} from '../types/botIntegration';

interface ApiResp<T> {
	success: boolean;
	data: T;
	mensaje?: string;
}

function newSessionId(): string {
	if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
		return crypto.randomUUID().replace(/-/g, '');
	}
	return `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

export const botIntegrationService = {
	async getAdminConfig(): Promise<BotConfigAdmin> {
		const { data } = await apiService.get<ApiResp<BotConfigAdmin>>('/admin/bot/config');
		if (!data.success) throw new Error(data.mensaje || 'Error al cargar configuración del bot');
		return data.data;
	},

	async getLogs(limit = 50): Promise<BotLogsResponse> {
		const { data } = await apiService.get<ApiResp<BotLogsResponse>>('/admin/bot/logs', {
			params: { limit },
		});
		if (!data.success) throw new Error(data.mensaje || 'Error al cargar logs');
		return data.data;
	},

	async saveConfig(payload: BotConfigSavePayload): Promise<BotConfigAdmin> {
		const { data } = await apiService.patch<ApiResp<BotConfigAdmin>>('/admin/bot/config', payload);
		if (!data.success) throw new Error(data.mensaje || 'Error al guardar configuración');
		return data.data;
	},

	async getWhatsappConfig(): Promise<BotWhatsappConfig> {
		const { data } = await apiService.get<ApiResp<BotWhatsappConfig>>('/admin/bot/whatsapp');
		if (!data.success) throw new Error(data.mensaje || 'Error al cargar WhatsApp');
		return data.data;
	},

	async saveWhatsappConfig(payload: BotWhatsappSavePayload): Promise<BotWhatsappConfig> {
		const { data } = await apiService.patch<ApiResp<BotWhatsappConfig>>(
			'/admin/bot/whatsapp',
			payload,
		);
		if (!data.success) throw new Error(data.mensaje || 'Error al guardar WhatsApp');
		return data.data;
	},

	async getWebchatAdmin(): Promise<BotWebchatAdmin> {
		const { data } = await apiService.get<ApiResp<BotWebchatAdmin>>('/admin/bot/webchat');
		if (!data.success) throw new Error(data.mensaje || 'Error al cargar link público');
		return data.data;
	},

	async regenerarWebchat(): Promise<BotWebchatAdmin> {
		const { data } = await apiService.post<ApiResp<BotWebchatAdmin>>('/admin/bot/webchat/regenerar');
		if (!data.success) throw new Error(data.mensaje || 'Error al regenerar link');
		return data.data;
	},

	async setWebchatActivo(activo: boolean): Promise<BotWebchatAdmin> {
		const { data } = await apiService.patch<ApiResp<BotWebchatAdmin>>('/admin/bot/webchat', {
			activo,
		});
		if (!data.success) throw new Error(data.mensaje || 'Error al actualizar link');
		return data.data;
	},

	getWebchatPageUrl(token: string): string {
		if (typeof window !== 'undefined') {
			return `${window.location.origin}/bot/${token}`;
		}
		return `/bot/${token}`;
	},

	async fetchWebchatInfo(token: string): Promise<BotWebchatInfo> {
		const base = getResolvedApiBaseUrl();
		const res = await fetch(`${base}/public/bot/${encodeURIComponent(token)}`, {
			cache: 'no-store',
		});
		const json = (await res.json().catch(() => ({}))) as ApiResp<BotWebchatInfo> & {
			mensaje?: string;
		};
		if (!res.ok || !json.success) {
			throw new Error(json.mensaje || 'Link del bot no disponible');
		}
		return json.data;
	},

	async enviarWebchatMensaje(
		token: string,
		payload: { sessionId: string; mensaje: string },
	): Promise<BotWebchatMensajeResult> {
		const base = getResolvedApiBaseUrl();
		const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
		const timer =
			ctrl && typeof window !== 'undefined'
				? window.setTimeout(() => ctrl.abort(), 90_000)
				: null;
		try {
			const res = await fetch(`${base}/public/bot/${encodeURIComponent(token)}/mensajes`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(payload),
				signal: ctrl?.signal,
			});
			const json = (await res.json().catch(() => ({}))) as ApiResp<BotWebchatMensajeResult> & {
				mensaje?: string;
			};
			if (!res.ok || !json.success) {
				throw new Error(json.mensaje || 'No se pudo enviar el mensaje');
			}
			return json.data;
		} catch (e) {
			if (e instanceof Error && e.name === 'AbortError') {
				throw new Error('El asistente tardó demasiado. Probá de nuevo.');
			}
			throw e;
		} finally {
			if (timer != null) window.clearTimeout(timer);
		}
	},

	ensureWebchatSessionId(token: string): string {
		const key = `imedic-bot-webchat:${token}`;
		if (typeof window === 'undefined') return newSessionId();
		const existing = window.localStorage.getItem(key);
		if (existing && existing.length >= 8) return existing;
		const sid = newSessionId();
		window.localStorage.setItem(key, sid);
		return sid;
	},
};
