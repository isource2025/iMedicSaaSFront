import axios from 'axios';
import { getEnvApiBaseUrl, normalizeApiRequestPath } from '@/app/config/apiBaseUrl';
import {
	clearClientAuth,
	isPublicAuthPath,
	isSessionIdleOpen,
	notifySessionIdle,
} from '@/app/utils/sessionIdle';
import { detalleDeError, mensajeDeError } from '@/app/utils/apiError';
import { registrarErrorApi } from '@/app/components/Asistente/erroresRecientes';
import { repararStringsDeepUi } from '@/app/utils/repararTextoUi';
import { pantallaActual } from '@/app/utils/pantallaActual';
import { anotarPedido, nuevoRequestId } from '@/app/utils/rastroCliente';

const envApiBase = getEnvApiBaseUrl();

/**
 * En el navegador, si la app se abre por IP/LAN (p. ej. http://192.168.x.x:3000) y la env
 * apunta a localhost, reemplaza el host para que el móvil hable con la API en la misma PC.
 */
export function getResolvedApiBaseUrl(): string {
	if (typeof window === 'undefined') return envApiBase;
	const hostname = window.location.hostname;
	if (hostname === 'localhost' || hostname === '127.0.0.1') return envApiBase;
	try {
		const u = new URL(envApiBase);
		if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') {
			u.hostname = hostname;
			return u.href.replace(/\/$/, '');
		}
	} catch {
		/* URL inválida en env */
	}
	return envApiBase;
}

// Create an axios instance with custom configuration
const axiosInstance = axios.create({
	baseURL: envApiBase,
	timeout: 15000,
	withCredentials: true,
	headers: {
		'Content-Type': 'application/json',
	},
});

// Log base URL una sola vez para depuración
// (Evita múltiples logs en hot reload si Next.js)
if (typeof window !== 'undefined') {
	if (!(window as any).__API_BASE_LOGGED__) {
		// eslint-disable-next-line no-console
		console.log('[api] BaseURL =>', getResolvedApiBaseUrl());
		(window as any).__API_BASE_LOGGED__ = true;
	}
} else {
	// eslint-disable-next-line no-console
	console.log('[api] BaseURL (SSR) =>', envApiBase);
}

// Request interceptor for API calls
axiosInstance.interceptors.request.use(
	(config: any) => {
		config.baseURL = getResolvedApiBaseUrl();
		if (config.url) {
			config.url = normalizeApiRequestPath(config.url);
		}

		const token = localStorage.getItem('token');

		// If token exists, add it to the headers
		if (token && config.headers) {
			config.headers.Authorization = `Bearer ${token}`;
		}
		// Solo hacia la API propia: un header extra rompería el CORS de otros hosts.
		if (config.headers && !/^https?:\/\//i.test(String(config.url || ''))) {
			config.headers['X-iMedic-Pantalla'] = pantallaActual();
			config.headers['X-Request-Id'] = nuevoRequestId();
		}

		return config;
	},
	(error: any) => {
		return Promise.reject(error);
	},
);

// Response interceptor
axiosInstance.interceptors.response.use(
	(response: any) => {
		anotarPedido(response?.config?.method, response?.config?.url, response?.status, response?.config?.headers?.['X-Request-Id']);
		const rt = String(response?.config?.responseType || '');
		if (rt === 'blob' || rt === 'arraybuffer' || rt === 'stream') {
			return response;
		}
		if (response?.data instanceof Blob || response?.data instanceof ArrayBuffer) {
			return response;
		}
		if (response?.data != null) {
			response.data = repararStringsDeepUi(response.data);
		}
		return response;
	},
	(error: any) => {
		// Handle different error scenarios
		const { response } = error;
		const canceladoAntes =
			error?.name === 'CanceledError' || error?.name === 'AbortError' || String(error?.code || '') === 'ERR_CANCELED';
		const reqUrl = String(error?.config?.url || '');
		const timeoutAxios = String(error?.code || '') === 'ECONNABORTED';
		const badgeSinCama = reqUrl.includes('/internados-sin-cama/conteo');
		const omitirReporte = canceladoAntes || (timeoutAxios && badgeSinCama);
		if (!omitirReporte) {
			anotarPedido(error?.config?.method, error?.config?.url, response?.status, error?.config?.headers?.['X-Request-Id']);
			registrarErrorApi({
				metodo: error?.config?.method,
				url: error?.config?.url,
				status: response?.status,
				mensaje: mensajeDeError(error, ''),
			});
		}

		if (response) {
			if (response.status === 401) {
				const reqUrl = String(response.config?.url || '');
				const isLoginish =
					reqUrl.includes('/auth/login') ||
					reqUrl.includes('/auth/logout') ||
					reqUrl.includes('/auth/refresh') ||
					reqUrl.includes('/analytics/events') ||
					reqUrl.includes('/empresa') ||
					reqUrl.includes('/health');
				if (!isLoginish) {
					const mensaje = String(response.data?.mensaje || '').toLowerCase();
					const idle = mensaje.includes('inactividad');
					if (idle) {
						notifySessionIdle();
					} else if (!isSessionIdleOpen() && !isPublicAuthPath()) {
						clearClientAuth();
						window.location.href = '/';
					}
				}
			}

			// Handle forbidden errors
			if (response.status === 403) {
				console.error('Permiso denegado:', detalleDeError(error));
			}

			// Handle server errors
			if (response.status >= 500) {
				console.error('Error del servidor:', detalleDeError(error));
			}
		} else {
			const code = String(error?.code || '');
			const canceled =
				error?.name === 'CanceledError' ||
				error?.name === 'AbortError' ||
				code === 'ERR_CANCELED' ||
				code === 'ECONNABORTED';
			if (!canceled) {
				console.error('Network error. Please check your connection.');
			}
		}

		return Promise.reject(error);
	},
);

// Helper functions for common API calls
export const apiService = {
	get: <T>(url: string, config?: any): Promise<{ data: T }> =>
		axiosInstance.get<T>(url, config) as Promise<{ data: T }>,

	post: <T>(url: string, data?: any, config?: any): Promise<{ data: T }> =>
		axiosInstance.post<T>(url, data, config) as Promise<{ data: T }>,

	put: <T>(url: string, data?: any, config?: any): Promise<{ data: T }> =>
		axiosInstance.put<T>(url, data, config) as Promise<{ data: T }>,

	delete: <T>(url: string, config?: any): Promise<{ data: T }> =>
		axiosInstance.delete<T>(url, config) as Promise<{ data: T }>,

	patch: <T>(url: string, data?: any, config?: any): Promise<{ data: T }> =>
		axiosInstance.patch<T>(url, data, config) as Promise<{ data: T }>,
};

export default axiosInstance;
