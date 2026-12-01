import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const llamadas = vi.hoisted(() => ({ unread: 0, sinCama: 0, bandeja: 0 }));

vi.mock('@/app/services/notificacionesService', () => ({
	default: {
		getUnreadCount: async () => (llamadas.unread++, 0),
		listar: async () => ({ data: [] }),
	},
	notificacionesService: {
		getUnreadCount: async () => (llamadas.unread++, 0),
		listar: async () => ({ data: [] }),
	},
}));
vi.mock('@/app/services/visitaMovimientoService', () => ({
	default: { contarInternadosSinCama: async () => (llamadas.sinCama++, 0) },
	visitaMovimientoService: { contarInternadosSinCama: async () => (llamadas.sinCama++, 0) },
}));
vi.mock('@/app/services/estudiosService', () => ({
	default: { contarLibres: async () => (llamadas.bandeja++, { total: 0 }) },
}));
vi.mock('@/app/utils/authFetch', () => ({
	apiFetch: async () => new Response('', { status: 204 }),
	withAuthHeaders: (i: RequestInit) => i,
}));

import { ensureNotificacionesStarted, resetNotificacionesStore } from './notificacionesStore';

function sesion(payload: Record<string, unknown>) {
	localStorage.setItem('token', `x.${btoa(JSON.stringify(payload))}.y`);
	localStorage.setItem('user', JSON.stringify({ valorPersonal: 77 }));
}

const esperar = () => new Promise((ok) => setTimeout(ok, 30));

describe('notificacionesStore', () => {
	beforeEach(() => {
		llamadas.unread = llamadas.sinCama = llamadas.bandeja = 0;
	});
	afterEach(() => {
		resetNotificacionesStore();
		localStorage.clear();
	});

	it('sin empresa activa (super admin) no consulta contadores', async () => {
		sesion({ usuario: { id: 77 } });
		ensureNotificacionesStarted();
		await esperar();
		expect(llamadas).toEqual({ unread: 0, sinCama: 0, bandeja: 0 });
	});

	it('con empresa activa arranca y consulta', async () => {
		sesion({ usuario: { id: 77 }, idEmpresa: 1 });
		ensureNotificacionesStarted();
		await esperar();
		expect(llamadas.unread + llamadas.sinCama + llamadas.bandeja).toBeGreaterThan(0);
	});
});
