import { apiService, getResolvedApiBaseUrl } from './axios';

interface ApiResp<T> {
	success: boolean;
	data: T;
	mensaje?: string;
}

/** Lo que necesita `new JitsiMeetExternalAPI(domain, { roomName, jwt })`. */
export interface JitsiSalaConfig {
	modo: 'publico' | 'jaas' | 'autohospedado';
	domain: string;
	scriptUrl: string;
	roomName: string;
	jwt: string | null;
	displayName: string;
}

export interface TeleconsultaProfesional {
	idTeleconsulta: number;
	idTurno: number;
	estado: string;
	pacienteNombre: string;
	profesionalNombre: string;
	sala: JitsiSalaConfig;
	tokenPaciente: string;
}

export interface TeleconsultaPaciente {
	idTeleconsulta: number;
	estado: string;
	profesionalNombre: string;
	sala: JitsiSalaConfig;
}

export interface SegmentoTranscripcion {
	id: number;
	rol: 'PROFESIONAL' | 'PACIENTE';
	texto: string;
	inicio: string;
	duracionMs: number | null;
}

export interface TranscripcionTeleconsulta {
	idTeleconsulta: number;
	idTurno: number;
	estado: string;
	pacienteNombre: string;
	profesionalNombre: string;
	fechaInicio: string | null;
	fechaFin: string | null;
	segmentos: SegmentoTranscripcion[];
}

export interface ResultadoSegmento {
	guardado: boolean;
	texto: string;
}

function formAudio(audio: Blob, duracionMs: number): FormData {
	const ext = audio.type.includes('mp4') ? 'mp4' : audio.type.includes('ogg') ? 'ogg' : 'webm';
	const fd = new FormData();
	fd.append('duracionMs', String(Math.round(duracionMs)));
	fd.append('audio', audio, `segmento.${ext}`);
	return fd;
}

async function leerError(res: Response, porDefecto: string): Promise<Error> {
	const body = await res.json().catch(() => ({}));
	return new Error(body?.mensaje || porDefecto);
}

export const teleconsultaService = {
	async abrirPorTurno(idTurno: number): Promise<TeleconsultaProfesional> {
		const r = await apiService.post<ApiResp<TeleconsultaProfesional>>(
			`/teleconsultas/turno/${idTurno}`,
			{},
		);
		return r.data.data;
	},

	async enviarAudioProfesional(
		idTeleconsulta: number,
		audio: Blob,
		duracionMs: number,
	): Promise<ResultadoSegmento> {
		const r = await apiService.post<ApiResp<ResultadoSegmento>>(
			`/teleconsultas/${idTeleconsulta}/audio`,
			formAudio(audio, duracionMs),
			{ headers: { 'Content-Type': 'multipart/form-data' }, timeout: 60000 },
		);
		return r.data.data;
	},

	async transcripcion(idTeleconsulta: number): Promise<TranscripcionTeleconsulta> {
		const r = await apiService.get<ApiResp<TranscripcionTeleconsulta>>(
			`/teleconsultas/${idTeleconsulta}/transcripcion`,
		);
		return r.data.data;
	},

	async finalizar(idTeleconsulta: number): Promise<TranscripcionTeleconsulta> {
		const r = await apiService.post<ApiResp<TranscripcionTeleconsulta>>(
			`/teleconsultas/${idTeleconsulta}/finalizar`,
			{},
		);
		return r.data.data;
	},

	/** Sin sesión: el paciente entra solo con el token del enlace. */
	async abrirPaciente(token: string): Promise<TeleconsultaPaciente> {
		const res = await fetch(
			`${getResolvedApiBaseUrl()}/teleconsulta-publica/${encodeURIComponent(token)}`,
			{ cache: 'no-store' },
		);
		if (!res.ok) throw await leerError(res, 'No se pudo abrir la teleconsulta');
		return ((await res.json()) as ApiResp<TeleconsultaPaciente>).data;
	},

	async enviarAudioPaciente(
		token: string,
		audio: Blob,
		duracionMs: number,
	): Promise<ResultadoSegmento> {
		const res = await fetch(
			`${getResolvedApiBaseUrl()}/teleconsulta-publica/${encodeURIComponent(token)}/audio`,
			{ method: 'POST', body: formAudio(audio, duracionMs) },
		);
		if (!res.ok) throw await leerError(res, 'No se pudo enviar el audio');
		return ((await res.json()) as ApiResp<ResultadoSegmento>).data;
	},

	linkPaciente(token: string): string {
		const origen = typeof window !== 'undefined' ? window.location.origin : '';
		return `${origen}/tele/${token}`;
	},
};
