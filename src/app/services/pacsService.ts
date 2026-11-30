import { apiFetch } from '@/app/utils/authFetch';

export interface PacsEstudio {
  studyInstanceUid: string;
  studyDate: string;
  studyTime: string;
  studyDescription: string;
  accessionNumber: string;
  patientId: string;
  patientsName: string;
  seriesCount: number;
  instanceCount: number;
}

export interface PacsEstudiosVisita {
  numeroVisita: number;
  documento: string;
  desde: string | null;
  hasta: string | null;
  egresada: boolean;
  studies: PacsEstudio[];
}

export interface PacsSerie {
  seriesInstanceUid: string;
  seriesNumber: string;
  modality: string;
  seriesDescription: string;
  instanceCount: number;
}

export interface PacsArchivo {
  path: string;
  size: number;
}

async function readError(res: Response, fallback: string): Promise<Error & { code?: string }> {
  let message = fallback;
  let code: string | undefined;
  try {
    const body = await res.json();
    message = body?.error || body?.mensaje || fallback;
    code = body?.code;
  } catch {
    /* sin cuerpo JSON */
  }
  if (res.status === 403) message = 'No tenés permiso para ver estudios de imágenes.';
  const err = new Error(message) as Error & { code?: string };
  err.code = code;
  return err;
}

async function getJson<T>(path: string, fallback: string): Promise<T> {
  const res = await apiFetch(path);
  if (!res.ok) throw await readError(res, fallback);
  return res.json() as Promise<T>;
}

export function normalizarDni(dni: string | number | null | undefined): string {
  return String(dni ?? '').replace(/\D/g, '');
}

/** Cache in-flight/resultado para que el prefetch (count) y el panel compartan la misma carga. */
const VISITA_TTL_MS = 90_000;
const visitaCache = new Map<number, { at: number; promise: Promise<PacsEstudiosVisita> }>();

function listarEstudiosVisitaCached(numeroVisita: number): Promise<PacsEstudiosVisita> {
  const nv = Number(numeroVisita);
  const hit = visitaCache.get(nv);
  if (hit && Date.now() - hit.at < VISITA_TTL_MS) return hit.promise;
  const promise = getJson<PacsEstudiosVisita>(
    `/pacs/visitas/${encodeURIComponent(String(nv))}/estudios`,
    'No se pudieron obtener los estudios de la visita',
  )
    .then((data) => ({ ...data, studies: data.studies ?? [] }))
    .catch((err) => {
      visitaCache.delete(nv);
      throw err;
    });
  visitaCache.set(nv, { at: Date.now(), promise });
  return promise;
}

export const pacsService = {
  async listarEstudios(dni: string): Promise<PacsEstudio[]> {
    const id = normalizarDni(dni);
    const data = await getJson<{ studies?: PacsEstudio[] }>(
      `/pacs/pacientes/${encodeURIComponent(id)}/estudios`,
      'No se pudieron obtener los estudios del PACS',
    );
    return data.studies ?? [];
  },

  async listarEstudiosVisita(numeroVisita: number): Promise<PacsEstudiosVisita> {
    return listarEstudiosVisitaCached(numeroVisita);
  },

  /** Arranca la carga sin esperar; útil al abrir adjuntos / HC. */
  prefetchEstudiosVisita(numeroVisita: number | null | undefined): void {
    const nv = Number(numeroVisita);
    if (!Number.isFinite(nv) || nv <= 0) return;
    void listarEstudiosVisitaCached(nv).catch(() => undefined);
  },

  async listarSeries(studyUid: string): Promise<PacsSerie[]> {
    const data = await getJson<{ series?: PacsSerie[] }>(
      `/pacs/estudios/${encodeURIComponent(studyUid)}/series`,
      'No se pudieron obtener las series',
    );
    return data.series ?? [];
  },

  async listarArchivos(studyUid: string): Promise<PacsArchivo[]> {
    const data = await getJson<{ files?: PacsArchivo[] }>(
      `/pacs/estudios/${encodeURIComponent(studyUid)}/files`,
      'No se pudieron obtener las imágenes del estudio',
    );
    return data.files ?? [];
  },

  async descargarArchivo(studyUid: string, path: string, signal?: AbortSignal): Promise<ArrayBuffer> {
    const res = await apiFetch(
      `/pacs/estudios/${encodeURIComponent(studyUid)}/file?path=${encodeURIComponent(path)}`,
      { signal },
    );
    if (!res.ok) throw await readError(res, 'No se pudo descargar la imagen');
    return res.arrayBuffer();
  },
};
