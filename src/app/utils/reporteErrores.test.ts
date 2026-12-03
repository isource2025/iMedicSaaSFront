import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { escucharErroresGlobales, reportarErrorCliente } from './reporteErrores';
import {
	_resetAvisoConexionParaTests,
	avisarErrorUi,
	registrarErrorApi,
} from '@/app/components/Asistente/erroresRecientes';

function enviados(fetchMock: ReturnType<typeof vi.fn>) {
	return fetchMock.mock.calls.flatMap(([, init]) => JSON.parse(String((init as RequestInit).body)).eventos);
}

describe('reporteErrores', () => {
	let fetchMock: ReturnType<typeof vi.fn>;
	let dejar: () => void;

	beforeEach(() => {
		vi.useFakeTimers();
		fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 202 }));
		vi.stubGlobal('fetch', fetchMock);
		localStorage.setItem('token', 't');
		window.history.pushState({}, '', '/dashboard/visita/458887');
		dejar = escucharErroresGlobales();
	});

	afterEach(() => {
		dejar();
		vi.runOnlyPendingTimers();
		vi.useRealTimers();
		vi.unstubAllGlobals();
		localStorage.clear();
	});

	it('manda el error con la pantalla sin el número de visita', () => {
		reportarErrorCliente({ tipo: 'js', mensaje: 'x is not a function (1)' });
		vi.advanceTimersByTime(2500);
		const [e] = enviados(fetchMock);
		expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/errores-cliente$/);
		expect(e).toMatchObject({ tipo: 'js', mensaje: 'x is not a function (1)', pantalla: '/dashboard/visita/:id' });
	});

	it('el mismo error repetido dentro del minuto viaja una sola vez', () => {
		for (let i = 0; i < 5; i++) reportarErrorCliente({ tipo: 'js', mensaje: 'repetido (2)' });
		vi.advanceTimersByTime(2500);
		expect(enviados(fetchMock)).toHaveLength(1);
	});

	it('sin sesión no manda nada', () => {
		localStorage.removeItem('token');
		reportarErrorCliente({ tipo: 'js', mensaje: 'sin sesión (3)' });
		vi.advanceTimersByTime(2500);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('un pedido sin respuesta llega como error de red; uno con status no', () => {
		registrarErrorApi({ metodo: 'post', url: 'https://api.x/api/evoluciones/12', mensaje: 'timeout of 15000ms exceeded' });
		registrarErrorApi({ metodo: 'post', url: 'https://api.x/api/evoluciones/12', status: 500, mensaje: 'boom' });
		vi.advanceTimersByTime(2500);
		const eventos = enviados(fetchMock);
		expect(eventos).toHaveLength(1);
		expect(eventos[0]).toMatchObject({ tipo: 'red', metodo: 'post', ruta: '/api/evoluciones/:id', status: 0 });
	});

	it('el stream de notificaciones cortado y la PC sin red no se reportan', () => {
		registrarErrorApi({ metodo: 'get', url: 'https://api.x/api/notificaciones/stream', mensaje: 'Sin respuesta (5)' });
		registrarErrorApi({ metodo: 'get', url: 'https://api.x/api/turnero/display/abc/events', mensaje: 'Sin respuesta (6)' });
		const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
		registrarErrorApi({ metodo: 'get', url: 'https://api.x/api/beds', mensaje: 'Network Error (7)' });
		online.mockRestore();
		vi.advanceTimersByTime(2500);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('las promesas rechazadas por axios no se duplican como error de JavaScript', () => {
		const ev = new Event('unhandledrejection') as PromiseRejectionEvent;
		Object.defineProperty(ev, 'reason', { value: { isAxiosError: true, message: 'Request failed (4)' } });
		window.dispatchEvent(ev);
		vi.advanceTimersByTime(2500);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('un error de UI (toast) llega como tipo ui', () => {
		avisarErrorUi('No se pudo armar el Excel del remito (8)');
		vi.advanceTimersByTime(2500);
		expect(enviados(fetchMock)).toEqual([
			expect.objectContaining({ tipo: 'ui', mensaje: 'No se pudo armar el Excel del remito (8)', pantalla: '/dashboard/visita/:id' }),
		]);
	});

	it('al segundo corte de red avisa conexión inestable una sola vez', () => {
		_resetAvisoConexionParaTests();
		const avisos: string[] = [];
		const onAviso = (ev: Event) => avisos.push(String((ev as CustomEvent).detail?.mensaje || ''));
		window.addEventListener('imedic:conexion-inestable', onAviso);
		registrarErrorApi({ metodo: 'get', url: 'https://api.x/api/beds', mensaje: 'Network Error (a)' });
		expect(avisos).toHaveLength(0);
		registrarErrorApi({ metodo: 'get', url: 'https://api.x/api/empresa', mensaje: 'Network Error (b)' });
		expect(avisos).toHaveLength(1);
		expect(avisos[0]).toMatch(/conexión a internet no es estable/i);
		registrarErrorApi({ metodo: 'get', url: 'https://api.x/api/beds', mensaje: 'Network Error (c)' });
		expect(avisos).toHaveLength(1);
		window.removeEventListener('imedic:conexion-inestable', onAviso);
	});
});
