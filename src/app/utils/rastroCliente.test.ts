import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { anotarPedido, iniciarRastro, nuevoRequestId, rastroActual } from './rastroCliente';

describe('rastroCliente', () => {
	let dejar: () => void;

	beforeEach(() => {
		window.history.pushState({}, '', '/dashboard/beds');
		dejar = iniciarRastro();
	});

	afterEach(() => {
		dejar();
		document.body.innerHTML = '';
	});

	it('anota cambios de pantalla con los números como :id', () => {
		window.history.pushState({}, '', '/dashboard/visita/493261');
		expect(rastroActual().at(-1)).toMatch(/pantalla \/dashboard\/visita\/:id$/);
	});

	it('de un botón guarda su etiqueta y de un link adónde lleva, no su texto', () => {
		document.body.innerHTML = `
			<button aria-label="Cambiar Cama"><svg></svg></button>
			<button>Guardar evolución</button>
			<a href="/dashboard/visita/493261">ROMERO ROBERTO ALEJANDRO</a>`;
		const [icono, texto] = Array.from(document.querySelectorAll('button'));
		icono.querySelector('svg')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
		texto.click();
		document.querySelector('a')!.addEventListener('click', (e) => e.preventDefault());
		document.querySelector('a')!.click();
		const r = rastroActual().slice(-3).join('\n');
		expect(r).toMatch(/clic «Cambiar Cama»/);
		expect(r).toMatch(/clic «Guardar evolución»/);
		expect(r).toMatch(/clic «link \/dashboard\/visita\/:id»/);
		expect(r).not.toMatch(/ROMERO/);
	});

	it('anota pedidos con status e id, sin números de visita ni DNI', () => {
		const id = nuevoRequestId();
		expect(id).toMatch(/^f-[\w]{6,}$/);
		anotarPedido('post', 'https://api.x/api/evoluciones/493261?dni=35001268', 500, id);
		const linea = rastroActual().at(-1)!;
		expect(linea).toContain('api POST /api/evoluciones/:id → 500');
		expect(linea).not.toMatch(/35001268|493261/);
	});
});
