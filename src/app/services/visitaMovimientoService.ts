import apiService from './axios';

interface ApiResponse {
  success: boolean;
  data: any;
  message?: string;
  mensaje?: string;
}

interface VisitaMovimiento {
  idVisitaMovimiento?: number;
  numeroVisita: string | number;
  fechaEgreso?: string;
  horaEgreso?: string;
  disposicionEgreso?: number;
  diagnostico?: string;
  FechaAdmision?: number;
  HoraAdmision?: number;
  bedId?: string;
  ValorHabitacionCama?: string;
  ValorSector?: string;
  EstadoAmbulatorio?: string | number;
}

export interface InternadoSinCama {
  numeroVisita: number;
  idPaciente: number;
  apellidoYNombre: string;
  numeroDocumento: string;
  numeroHC?: string;
  sexo?: string;
  fechaAdmision?: string;
  horaAdmision?: string;
  valorSector?: string;
  diagnostico?: string;
  diagnosticoDescripcion?: string;
}

export type EstadoRevertirEgreso = {
  pacienteNombre: string;
  cama?: string;
  sector?: string;
  sectorDescripcion?: string;
  etiquetaUbicacion: string;
  camaEstado: string;
  puedeRevertir: boolean;
  mensaje: string;
  conflictos: { codigo: string; mensaje: string }[];
  avisos: { codigo: string; mensaje: string }[];
};

const BASE_URL = process.env.NEXT_PUBLIC_API_URL || '';

const visitaMovimientoService = {
  getUltimoMovimiento: async (numeroVisita: string | number): Promise<VisitaMovimiento | null> => {
    try {
      const response = await apiService.get<ApiResponse>(`${BASE_URL}/patients/visitas/${numeroVisita}/movimientos/ultimo`);
      
      if (!response.data || !response.data.success) {
        return null;
      }
      
      return response.data.data;
    } catch (error: any) {
      // 404 = visita sin movimientos aún (p.ej. internado sin cama)
      if (error?.response?.status === 404) {
        return null;
      }
      console.error('Error al obtener último movimiento de visita:', error);
      return null;
    }
  },
  
  actualizarUltimoMovimiento: async (numeroVisita: string | number, datosEgreso: {
    fechaEgreso: string;
    horaEgreso: string;
    disposicionEgreso?: number | null;
    diagnostico?: string | null;
    bedId?: string | null;
  }): Promise<any> => {
    try {
      const url = `${BASE_URL}/patients/visitas/${numeroVisita}/movimientos/ultimo`;
      const response = await apiService.put<ApiResponse>(url, datosEgreso);
      
      if (!response.data || !response.data.success) {
        throw new Error(response.data?.message || response.data?.mensaje || 'Error al actualizar el movimiento con datos de egreso');
      }
      
      return response.data;
    } catch (error: any) {
      console.error('Error al actualizar movimiento con datos de egreso:', error);
      throw error;
    }
  },

  revertirEgreso: async (
    numeroVisita: string | number,
  ): Promise<{ success: boolean; mensaje?: string; message?: string; data?: any }> => {
    const url = `${BASE_URL}/patients/visitas/${numeroVisita}/revertir-egreso`;
    const response = await apiService.post<ApiResponse>(url, {});
    if (!response.data?.success) {
      throw new Error(
        response.data?.mensaje || response.data?.message || 'Error al revertir el egreso',
      );
    }
    return response.data;
  },

  getEstadoRevertirEgreso: async (
    numeroVisita: string | number,
  ): Promise<EstadoRevertirEgreso> => {
    const url = `${BASE_URL}/patients/visitas/${numeroVisita}/revertir-egreso`;
    const response = await apiService.get<{ success: boolean; data: EstadoRevertirEgreso; mensaje?: string }>(url);
    if (!response.data?.success || !response.data.data) {
      throw new Error(response.data?.mensaje || 'No se pudo revisar el egreso');
    }
    return response.data.data;
  },
  
  moverPacienteACamaVacia: async (numeroVisita: string | number, datosCambio: {
    FechaAdmision: number;
    HoraAdmision: number;
    FechaEgreso: number;
    HoraEgreso: number;
    EstadoAmbulatorio: string;
    Diagnostico?: string;
    bedId: string;
    ValorSector: string;
    Operador?: string;
    FechaCarga: number;
    HoraCarga: number;
  }): Promise<any> => {
    try {
      const url = `${BASE_URL}/patients/visitas/${numeroVisita}/mover-cama`;
      const response = await apiService.put<ApiResponse>(url, datosCambio);
      
      if (!response.data || !response.data.success) {
        throw new Error(response.data?.message || response.data?.mensaje || 'Error al mover al paciente a la nueva cama');
      }
      
      return response.data;
    } catch (error: any) {
      console.error('Error al mover paciente a nueva cama:', error);
      throw error;
    }
  },

  /**
   * Internados vigentes (sin egreso) que aún no tienen cama en imHabitacionCamas
   */
  getInternadosSinCama: async (termino = ''): Promise<InternadoSinCama[]> => {
    try {
      const q = termino.trim()
        ? `?termino=${encodeURIComponent(termino.trim())}`
        : '';
      const response = await apiService.get<ApiResponse>(
        `${BASE_URL}/patients/visitas/internados-sin-cama${q}`,
      );
      if (!response.data?.success) {
        throw new Error(response.data?.mensaje || 'Error al buscar internados sin cama');
      }
      return response.data.data || [];
    } catch (error: any) {
      console.error('Error al buscar internados sin cama:', error);
      throw error;
    }
  },

  /** Conteo de internados vigentes sin habitación/cama (campanita). */
  contarInternadosSinCama: async (): Promise<number> => {
    const response = await apiService.get<{ success?: boolean; count?: number; mensaje?: string }>(
      `${BASE_URL}/patients/visitas/internados-sin-cama/conteo`,
      { timeout: 45000 },
    );
    if (!response.data?.success) {
      throw new Error(response.data?.mensaje || 'Error al contar internados sin cama');
    }
    const n = Number(response.data.count ?? 0);
    return Number.isFinite(n) ? n : 0;
  },

  /**
   * Primera asignación de cama a un internado sin ubicación
   */
  asignarPacienteACama: async (
    numeroVisita: string | number,
    datos: {
      FechaAdmision: number;
      HoraAdmision: number;
      /** Código de imClasePaciente (ej. I = INTERNADO) */
      ClasePaciente: string;
      /** Opcional: se conserva el de la visita si no se envía */
      EstadoAmbulatorio?: string;
      Diagnostico?: string;
      bedId: string;
      ValorSector: string;
      Operador?: string;
      FechaCarga: number;
      HoraCarga: number;
    },
  ): Promise<any> => {
    try {
      const url = `${BASE_URL}/patients/visitas/${numeroVisita}/asignar-cama`;
      const response = await apiService.post<ApiResponse>(url, datos);
      if (!response.data?.success) {
        throw new Error(response.data?.mensaje || 'Error al asignar la cama');
      }
      return response.data;
    } catch (error: any) {
      console.error('Error al asignar cama:', error);
      throw error;
    }
  },

  getMovimientosVisita: async (numeroVisita: string | number): Promise<any[]> => {
    try {
      const response = await apiService.get<ApiResponse>(
        `${BASE_URL}/visita-movimientos/visita/${numeroVisita}`,
      );
      if (!response.data?.success) {
        return [];
      }
      const data = response.data.data;
      if (Array.isArray(data)) return data;
      return data ? [data] : [];
    } catch (error: any) {
      console.error('Error al obtener movimientos de visita:', error);
      throw error;
    }
  },

  intercambiarCamas: async (
    numeroVisita1: string | number,
    numeroVisita2: string | number,
    datos: Record<string, unknown>,
  ): Promise<any> => {
    const response = await apiService.post<ApiResponse>(
      `${BASE_URL}/visita-movimientos/intercambiar/${numeroVisita1}/${numeroVisita2}`,
      datos,
    );
    if (!response.data?.success) {
      throw new Error(response.data?.message || response.data?.mensaje || 'Error al intercambiar camas');
    }
    return response.data;
  },
};

export default visitaMovimientoService;
