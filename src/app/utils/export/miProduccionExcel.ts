import type { ProduccionFila } from '@/app/services/miPerfilService';
import type { ColumnaExcel, LibroExcel } from './libroExcel';

export type FiltrosMiProduccionExcel = {
	cobertura: string;
	valorizacion: string;
	liquidacion: string;
};

function etiquetaValorizacion(v: string): string {
	if (v === 'valorizadas') return 'Solo valorizadas';
	if (v === 'no-valorizadas') return 'Solo no valorizadas';
	return 'Todas';
}

function etiquetaLiquidacion(v: string): string {
	if (v === 'liquidadas') return 'Solo liquidadas';
	if (v === 'sin-liquidar') return 'Solo sin liquidar';
	return 'Todas';
}

const COLUMNAS: ColumnaExcel<ProduccionFila>[] = [
	{ etiqueta: 'Fecha', valor: (f) => f.fecha, tipo: 'fecha' },
	{
		etiqueta: 'Rendición',
		valor: (f) => (f.nroRendicion != null && f.nroRendicion > 0 ? f.nroRendicion : 'Pendiente'),
	},
	{ etiqueta: 'Código', valor: (f) => f.codigoPractica },
	{ etiqueta: 'Práctica', valor: (f) => f.descripcionPractica || f.codigoPractica },
	{ etiqueta: 'Función', valor: (f) => f.funcionDescripcion || '' },
	{ etiqueta: 'Cantidad', valor: (f) => f.cantidad, tipo: 'decimal' },
	{ etiqueta: 'Paciente', valor: (f) => f.nombrePaciente },
	{ etiqueta: 'DNI', valor: (f) => f.dniPaciente },
	{ etiqueta: 'Visita', valor: (f) => f.numeroVisita || '' },
	{ etiqueta: 'Cobertura', valor: (f) => f.cobertura },
	{ etiqueta: '% Facturado', valor: (f) => f.porcentajeFacturado, tipo: 'porcentaje' },
	{ etiqueta: 'Imp. unitario', valor: (f) => f.importeUnitario, tipo: 'moneda' },
	{ etiqueta: 'Total', valor: (f) => f.total, tipo: 'moneda' },
	{
		etiqueta: 'Liquidado',
		valor: (f) => (f.liquidado == null ? null : f.liquidado),
		tipo: 'moneda',
	},
	{
		etiqueta: 'Valorizada',
		valor: (f) => (f.valorizada ? 'Sí' : 'No'),
	},
	{
		etiqueta: 'No facturable',
		valor: (f) => (f.noFacturable ? 'Sí' : 'No'),
	},
];

/**
 * Libro Excel con el detalle filtrado de Mi Producción (lo que se ve en pantalla).
 */
export function armarLibroMiProduccion(args: {
	registros: ProduccionFila[];
	periodo: { inicio: string; fin: string };
	filtros: FiltrosMiProduccionExcel;
	matricula?: number | null;
	totales: { lineas: number; total: number; cantidad: number };
}): LibroExcel {
	const { registros, periodo, filtros, matricula, totales } = args;
	const totalFiltrado = registros.reduce((acc, r) => acc + (Number(r.total) || 0), 0);
	const cantFiltrada = registros.reduce((acc, r) => acc + (Number(r.cantidad) || 0), 0);

	return {
		titulo: 'Mi Producción',
		archivo: 'mi_produccion',
		periodo,
		detalles: [
			['Matrícula', matricula ?? '—'],
			['Prácticas listadas', registros.length],
			['Prácticas del período (sin filtro UI)', totales.lineas],
			['Cantidad filtrada', Math.round(cantFiltrada * 10000) / 10000],
			['Total filtrado', Math.round(totalFiltrado * 100) / 100],
			['Cobertura', filtros.cobertura || 'Todas'],
			['Valorización', etiquetaValorizacion(filtros.valorizacion)],
			['Liquidación', etiquetaLiquidacion(filtros.liquidacion)],
		],
		notas: [
			'El detalle refleja los filtros aplicados en pantalla.',
			'Las descripciones se completan desde imPracticasXConvenios cuando la vista no trae nombre.',
		],
		hojas: [
			{
				nombre: 'Detalle',
				filas: registros,
				columnas: COLUMNAS,
			},
		],
	};
}
