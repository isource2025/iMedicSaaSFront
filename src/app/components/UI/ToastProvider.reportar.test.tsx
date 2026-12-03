import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { ToastProvider, useToast } from './ToastProvider';
import { registrarErrorApi } from '@/app/components/Asistente/erroresRecientes';

const avisar = vi.hoisted(() => vi.fn());

vi.mock('@/app/components/Asistente/erroresRecientes', async () => {
	const real = await vi.importActual<typeof import('@/app/components/Asistente/erroresRecientes')>(
		'@/app/components/Asistente/erroresRecientes',
	);
	return {
		...real,
		avisarErrorUi: (...args: unknown[]) => avisar(...args),
	};
});

function BotonError({ mensaje }: { mensaje: string }) {
	const toast = useToast();
	return (
		<button type="button" onClick={() => toast.error(mensaje)}>
			errar
		</button>
	);
}

describe('ToastProvider → bugbot', () => {
	beforeEach(() => {
		avisar.mockClear();
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('un toast.error de fallo de UI avisa al detector', async () => {
		render(
			<ToastProvider>
				<BotonError mensaje="No se pudo generar el PDF del remito" />
			</ToastProvider>,
		);
		await act(async () => {
			screen.getByRole('button', { name: 'errar' }).click();
		});
		expect(avisar).toHaveBeenCalledWith('No se pudo generar el PDF del remito');
	});

	it('no avisa validación ni un toast que sigue a un error de API', async () => {
		render(
			<ToastProvider>
				<BotonError mensaje="Completá el campo motivo" />
			</ToastProvider>,
		);
		await act(async () => {
			screen.getByRole('button', { name: 'errar' }).click();
		});
		expect(avisar).not.toHaveBeenCalled();

		registrarErrorApi({ metodo: 'post', url: '/api/remitos/1', status: 500, mensaje: 'boom' });
		render(
			<ToastProvider>
				<BotonError mensaje="No se pudo anular el remito" />
			</ToastProvider>,
		);
		await act(async () => {
			screen.getAllByRole('button', { name: 'errar' }).at(-1)!.click();
		});
		expect(avisar).not.toHaveBeenCalled();
	});
});
