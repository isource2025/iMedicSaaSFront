import { beforeEach, describe, expect, it, vi } from 'vitest';

const post = vi.fn();
const put = vi.fn();

vi.mock('./axios', () => ({
	apiService: { get: vi.fn(), post, put, delete: vi.fn(), patch: vi.fn() },
}));

describe('almacenStockService remitos', () => {
	beforeEach(() => {
		post.mockReset();
		put.mockReset();
		post.mockResolvedValue({ data: { success: true, data: { IdTransaccion: 1 } } });
		put.mockResolvedValue({ data: { success: true, data: { IdTransaccion: 1 } } });
	});

	it('crear y actualizar remito usan timeout largo de grabación', async () => {
		const { almacenStockService } = await import('./almacenStockService');
		const body = { TipoCbte: 'REM', IdDeposito: 1, items: [{ IdProducto: 1, Cantidad: 1 }] };

		await almacenStockService.crearRemito(body as never);
		await almacenStockService.actualizarRemito(9, body as never);
		await almacenStockService.anularRemito(9);

		for (const mock of [post, put]) {
			const cfg = mock.mock.calls[0]?.[2];
			expect(cfg?.timeout).toBe(120_000);
		}
		expect(post).toHaveBeenCalledTimes(2);
		expect(put).toHaveBeenCalledTimes(1);
	});
});