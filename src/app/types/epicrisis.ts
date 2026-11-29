// Tipos para Epicrisis (tabla imHCEpicrisis)

export interface Epicrisis {
	idHCEpicrisis?: number;
	idVisita: number;
	nroHC?: number | string;
	fecha: string; // YYYY-MM-DD
	hora: string; // HH:mm
	idSector?: string;
	sectorDescripcion?: string;
	profesional?: number;
	profesionalNombreCompleto?: string;
	/** imPersonal.Valor del profesional resuelto (Profecional puede ser matrícula o Valor). */
	idPersonal?: number;
	matricula?: number;
	epicrisis: string;
	numeroDocumento?: string | number;
	diagnostico?: string;
	/** Descripción CIE del código (imDiagnosticos), si se encontró. */
	diagnosticoDescripcion?: string;
	diagnosticoText?: string;
	especialidad?: string;
}

export interface NuevaEpicrisisPayload {
	IdVisita: number;
	Fecha: string;
	Hora: string;
	IdSector: string;
	Epicrisis: string;
	NumeroDocumento: string | number;
	Profecional?: number;
	Diagnostico?: string;
	DiagnosticoText?: string;
	/** Si true, el backend agrega deslinde de responsabilidad por asistencia de IA */
	GeneradoConIA?: boolean;
}

export interface EpicrisisIaDraft {
	epicrisis: string;
	diagnostico?: string;
	diagnosticoText?: string;
	fuente: string;
	generadoConIA?: boolean;
	aviso?: string;
	modelo?: string;
	contextoChars?: number;
	disclaimer?: string;
}

/** Generación de epicrisis IA en segundo plano (ver epicrisisIaJobs.service del backend). */
export interface EpicrisisIaTrabajo {
	id: string;
	idVisita: number;
	estado: 'procesando' | 'listo' | 'error';
	progreso: number;
	etapa: string;
	detalle?: string | null;
	creado: string;
	actualizado: string;
	resultado?: EpicrisisIaDraft | null;
	error?: string | null;
}

export interface EpicrisisListResponse {
	success: boolean;
	data: Epicrisis[];
	mensaje?: string;
}

export interface EpicrisisResponse {
	success: boolean;
	data: Epicrisis;
	mensaje?: string;
}

export interface EpicrisisIaResponse {
	success: boolean;
	data: EpicrisisIaDraft;
	mensaje?: string;
}
