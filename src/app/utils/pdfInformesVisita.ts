import jsPDF from 'jspdf';
import type { ExportVisitaData } from '../services/admissionSearchService';
import type { EmpresaInfo } from '../services/empresaService';
import { PdfBloques } from './pdfBloques';
import {
	cleanPdfValue,
	drawDocumentFooters,
	drawDocumentHeader,
	drawRunningHeaders,
	entregarPDF,
	PDF_COLORS,
	PDF_PAGE,
	type PDFHeaderOptions,
	type PDFHeaderPatient,
	previsualizarPDF,
} from './pdfHeader';
import { fechaCorta } from './pdfTablaDiaria';

export type InformeVisitaKind =
	| 'estadistico'
	| 'hospitalizacion'
	| 'consentimiento';

export const INFORME_VISITA_TITULOS: Record<InformeVisitaKind, string> = {
	estadistico: 'Informe estadístico',
	hospitalizacion: 'Informe de hospitalización',
	consentimiento: 'Consentimiento internación',
};

type Fila = Record<string, unknown>;

const txt = (row: Fila | null | undefined, ...keys: string[]) => {
	if (!row) return '';
	for (const k of keys) {
		const v = cleanPdfValue(row[k] as string | number | null | undefined);
		if (v && v !== '0') return v;
	}
	return '';
};

const joinEspacio = (...parts: Array<string | undefined | null>) =>
	parts.map((p) => String(p || '').trim()).filter(Boolean).join(' ');

function patientFromExport(data: ExportVisitaData): PDFHeaderPatient {
	const p = (data.paciente ?? {}) as Fila;
	const a = (data.admision ?? {}) as Fila;
	return {
		nombre:
			txt(p, 'ApellidoYNombre', 'ApellidoyNombre') ||
			txt(a, 'ApellidoYNombre', 'ApellidoyNombre'),
		numeroDocumento: txt(p, 'NumeroDocumento') || txt(a, 'NumeroDocumento'),
		tipoDocumento: txt(p, 'TipoDocumento') || 'DNI',
		sexo: txt(p, 'SexoDescripcion', 'Sexo') || txt(a, 'SexoDescripcion'),
		fechaNacimiento: txt(p, 'FechaNacimiento') || txt(a, 'FechaNacimiento'),
		edad: txt(p, 'Edad'),
		numeroVisita: data.numeroVisita,
		numeroHC: txt(p, 'NumeroHC') || txt(a, 'NumeroHC'),
		fechaIngreso: txt(a, 'FechaAdmision') || txt(p, 'FechaAdmision'),
		horaIngreso: txt(a, 'HoraAdmision') || txt(p, 'HoraAdmision'),
		ubicacion: [
			txt(a, 'SectorDescripcion', 'Sector') || txt(p, 'SectorDescripcion', 'Sector'),
			(txt(a, 'Habitacion') || txt(p, 'Habitacion')) &&
				`Cama ${txt(a, 'Habitacion') || txt(p, 'Habitacion')}`,
		]
			.filter(Boolean)
			.join(' · '),
		cobertura: txt(a, 'CoberturaOS') || txt(p, 'CoberturaOS', 'CoberturaDescripcion'),
		afiliado: txt(a, 'NumeroSSN') || txt(p, 'NumeroSSN', 'nAfiliado'),
	};
}

function parseFechaLocal(value: string | null | undefined): Date | null {
	const s = String(value || '').trim();
	if (!s) return null;
	const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
	if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
	const dmy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
	if (dmy) return new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
	const d = new Date(s);
	return Number.isNaN(d.getTime()) ? null : d;
}

/** Edad al ingreso: años / meses / días / horas / minutos. */
function edadAlIngresoDetalle(
	fechaNacimiento: string | null | undefined,
	fechaIngreso: string | null | undefined,
	horaIngreso: string | null | undefined,
): { años: string; meses: string; dias: string; horas: string; minutos: string; texto: string } {
	const nac = parseFechaLocal(fechaNacimiento);
	const ing = parseFechaLocal(fechaIngreso);
	const vacio = { años: '—', meses: '—', dias: '—', horas: '—', minutos: '—', texto: '—' };
	if (!nac || !ing) return vacio;

	const hm = String(horaIngreso || '').match(/(\d{1,2}):(\d{2})/);
	const horasIng = hm ? Number(hm[1]) : 0;
	const minsIng = hm ? Number(hm[2]) : 0;
	const ingreso = new Date(ing.getFullYear(), ing.getMonth(), ing.getDate(), horasIng, minsIng, 0);
	if (ingreso < nac) return vacio;

	let años = ingreso.getFullYear() - nac.getFullYear();
	let meses = ingreso.getMonth() - nac.getMonth();
	let dias = ingreso.getDate() - nac.getDate();
	if (dias < 0) {
		meses -= 1;
		const prev = new Date(ingreso.getFullYear(), ingreso.getMonth(), 0).getDate();
		dias += prev;
	}
	if (meses < 0) {
		años -= 1;
		meses += 12;
	}
	const horas = String(horasIng).padStart(2, '0');
	const minutos = String(minsIng).padStart(2, '0');
	return {
		años: String(años),
		meses: String(meses),
		dias: String(dias),
		horas,
		minutos,
		texto: `${años} años / ${meses} meses / ${dias} días / ${horas} h / ${minutos} min`,
	};
}

function drawCheckbox(doc: jsPDF, x: number, y: number, size = 3) {
	doc.setDrawColor(30);
	doc.setLineWidth(0.35);
	doc.rect(x, y - size + 0.4, size, size, 'S');
}

/** Opción Clarion: texto + código + cuadradito (como el formulario provincial). */
function drawOpcionConCasilla(
	doc: jsPDF,
	label: string,
	code: string,
	x: number,
	y: number,
): number {
	doc.setFont('helvetica', 'normal');
	doc.setFontSize(7.5);
	doc.setTextColor(...PDF_COLORS.ink);
	doc.text(label, x, y);
	const lw = doc.getTextWidth(label) + 1.5;
	doc.setFont('helvetica', 'bold');
	doc.setFontSize(7.5);
	doc.text(code, x + lw, y);
	const cw = doc.getTextWidth(code) + 1.2;
	drawCheckbox(doc, x + lw + cw, y);
	return lw + cw + 5;
}

function line(doc: jsPDF, x0: number, y: number, x1: number) {
	doc.setDrawColor(...PDF_COLORS.line);
	doc.setLineWidth(0.25);
	doc.line(x0, y, x1, y);
}

function campoLinea(
	doc: jsPDF,
	label: string,
	value: string,
	x: number,
	y: number,
	w: number,
) {
	doc.setFont('helvetica', 'bold');
	doc.setFontSize(7);
	doc.setTextColor(...PDF_COLORS.muted);
	doc.text(label.toUpperCase(), x, y);
	doc.setFont('helvetica', 'normal');
	doc.setFontSize(9);
	doc.setTextColor(...PDF_COLORS.ink);
	const lines = doc.splitTextToSize(value || '—', w) as string[];
	doc.text(lines.slice(0, 3), x, y + 4);
	return Math.max(10, 4 + lines.slice(0, 3).length * 4);
}

/** Formulario provincial (MS Corrientes): ítems 1–30 con casillas dibujadas. */
async function generarInformeEstadistico(
	data: ExportVisitaData,
	empresaInfo?: EmpresaInfo | null,
) {
	const doc = new jsPDF(PDF_PAGE);
	const a = (data.admision ?? {}) as Fila;
	const p = (data.paciente ?? {}) as Fila;
	const patient = patientFromExport(data);
	const headerOpts: PDFHeaderOptions = {
		title: 'Informe estadístico de hospitalización',
		empresaInfo,
		patient: null,
		emittedAt: new Date(),
	};
	const r = new PdfBloques(doc);
	r.y = await drawDocumentHeader(doc, headerOpts);

	const establecimiento =
		cleanPdfValue(empresaInfo?.razonSocial || empresaInfo?.descripcion) || '—';
	const nombre = String(patient.nombre || '—');
	const docTipo = String(patient.tipoDocumento || 'DNI');
	const docNro = String(patient.numeroDocumento || '—');
	const fnacRaw = String(patient.fechaNacimiento || txt(p, 'FechaNacimiento') || '');
	const fnac = fechaCorta(fnacRaw) || '—';
	const fIngresoIso = txt(a, 'FechaAdmision') || String(patient.fechaIngreso || '');
	const hIngreso = txt(a, 'HoraAdmision') || String(patient.horaIngreso || '');
	const edadIng = edadAlIngresoDetalle(fnacRaw, fIngresoIso, hIngreso);
	const sexo = String(patient.sexo || '—');
	const domicilio = txt(p, 'Domicilio', 'DomicilioCompleto') || '—';
	const localidad =
		txt(p, 'LocalidadDescripcion', 'NombreLocalidad', 'Localidad') || '—';
	const depto =
		txt(p, 'DepartamentoDescripcion', 'Departamento', 'Partido') || localidad;
	const provincia = txt(p, 'ProvinciaDescripcion', 'ProvinciaNombre', 'Provincia') || '—';
	const pais = txt(p, 'Nacionalidad', 'Pais') || 'ARGENTINA';
	const cobertura = String(patient.cobertura || txt(a, 'CoberturaOS') || '—');
	const ocupacion = txt(p, 'OcupacionDescripcion', 'Ocupacion') || '—';
	const fIngreso = joinEspacio(fechaCorta(fIngresoIso), hIngreso) || '—';
	const fEgreso = txt(a, 'FechaEgreso')
		? joinEspacio(fechaCorta(txt(a, 'FechaEgreso')), txt(a, 'HoraEgreso'))
		: '—';
	const dias = txt(a, 'DiasEstadia', 'DiasInternacion') || '—';
	const tipoEgreso = txt(a, 'DisposicionEgresoDescripcion', 'DisposicionEgreso') || '—';
	const dxCod = txt(a, 'DiagnosticoEgreso') || txt(a, 'Diagnostico') || '—';
	const dxDesc =
		txt(a, 'DiagnosticoEgresoDescripcion') || txt(a, 'DiagnosticoDescripcion') || '—';

	r.capitulo('Ministerio de Salud Pública — Gobierno de la Provincia de Corrientes');
	r.parrafo('Dirección Estadística de Salud · 25 de Mayo 1299 — Corrientes');

	r.campos([
		{ label: 'Nº hist. clínica', valor: docNro },
		{ label: 'Nº de informe', valor: String(data.numeroVisita) },
	]);

	r.subtitulo('2 · Identificación del establecimiento');
	r.campos([
		{ label: 'Establecimiento', valor: establecimiento },
		{ label: 'Código del establecimiento', valor: '—' },
		{ label: 'Departamento', valor: depto !== '—' ? depto : provincia },
		{ label: 'Región sanitaria', valor: '—' },
		{ label: 'Dep. administrativo', valor: '—' },
	]);

	r.subtitulo('3–8 · Identificación del paciente');
	r.campos([
		{ label: '3 · Fecha de nacimiento', valor: fnac },
		{ label: '4 · Edad al ingreso', valor: edadIng.texto },
		{ label: '5 · Apellido y nombre', valor: nombre },
		{ label: 'Tipo y Nº de documento', valor: joinEspacio(docTipo, docNro) },
		{
			label: '6 · Tipo y Nº de documento de la madre (para menores de 1 año)',
			valor: '—',
		},
		{ label: '7 · Residencia habitual — domicilio', valor: domicilio },
		{ label: 'Localidad', valor: localidad },
		{ label: 'Departamento / partido', valor: depto },
		{ label: 'Provincia', valor: provincia },
		{ label: 'País', valor: pais },
		{ label: '8 · Sexo', valor: sexo },
	]);

	// 9 — cobertura + casillas como el formulario Clarion
	r.subtitulo('9 · Pertenece o está asociado a');
	r.campos([{ label: 'Cobertura', valor: cobertura }]);
	r.ensure(10);
	{
		let x = r.x0;
		const y = r.y;
		const opts = [
			{ label: 'Obra Social', code: '1' },
			{ label: 'Plan de Salud Privado o Mutual', code: '2' },
			{ label: 'Plan o Seguro Público', code: '3' },
			{ label: 'Más de Uno', code: '4' },
			{ label: 'Ninguno', code: '5' },
		];
		for (const o of opts) {
			const w = drawOpcionConCasilla(doc, o.label, o.code, x, y);
			x += w + 2;
			if (x > r.x1 - 28) {
				x = r.x0;
				r.y += 6;
			}
		}
		r.y = y + 8;
	}

	// 10 — nivel de instrucción
	r.subtitulo(
		'10 · Nivel de instrucción (último nivel de instrucción alcanzado, marcar una sola casilla)',
	);
	r.parrafo('(Para menores de 14 años consignar el nivel de instrucción del padre o de la madre)');
	r.ensure(8);
	drawOpcionConCasilla(doc, '* Nunca asistió', '01', r.x0, r.y);
	r.y += 6;
	r.parrafo('* Sistema educativo no reformado');
	r.ensure(8);
	{
		let x = r.x0 + 2;
		x += drawOpcionConCasilla(doc, 'Primario incompleto', '02', x, r.y) + 3;
		x += drawOpcionConCasilla(doc, 'Primario completo', '03', x, r.y) + 3;
		r.y += 5.5;
		x = r.x0 + 2;
		x += drawOpcionConCasilla(doc, 'Secundario incompleto', '04', x, r.y) + 3;
		drawOpcionConCasilla(doc, 'Secundario completo', '05', x, r.y);
		r.y += 6;
	}
	r.parrafo('* Sistema educativo reformado');
	r.ensure(8);
	{
		let x = r.x0 + 2;
		x += drawOpcionConCasilla(doc, 'Ciclos EGB (1º y 2º) incompleto', '11', x, r.y) + 2;
		drawOpcionConCasilla(doc, 'completo', '12', x, r.y);
		r.y += 5.5;
		x = r.x0 + 2;
		x += drawOpcionConCasilla(doc, 'Ciclo EGB 3º incompleto', '13', x, r.y) + 2;
		drawOpcionConCasilla(doc, 'completo', '14', x, r.y);
		r.y += 5.5;
		x = r.x0 + 2;
		x += drawOpcionConCasilla(doc, 'Polimodal incompleto', '15', x, r.y) + 2;
		drawOpcionConCasilla(doc, 'completo', '16', x, r.y);
		r.y += 6;
	}
	r.ensure(8);
	{
		let x = r.x0;
		x += drawOpcionConCasilla(doc, '* Superior o Universitario (Incompleto)', '06', x, r.y) + 4;
		drawOpcionConCasilla(doc, '* Completo', '07', x, r.y);
		r.y += 8;
	}

	// 11 — situación laboral
	r.subtitulo(
		'11 · Situación laboral (Para menores de 14 años consignar la situación laboral del padre o de la madre)',
	);
	r.ensure(8);
	drawOpcionConCasilla(doc, 'Trabaja o está de licencia', '1', r.x0, r.y);
	r.y += 5.5;
	doc.setFont('helvetica', 'normal');
	doc.setFontSize(7.5);
	doc.text('No trabaja', r.x0, r.y);
	r.y += 5;
	drawOpcionConCasilla(doc, 'Busca trabajo', '2', r.x0 + 6, r.y);
	r.y += 5;
	drawOpcionConCasilla(doc, 'No busca trabajo', '3', r.x0 + 6, r.y);
	r.y += 8;

	r.subtitulo(
		'12 OCUPACION HABITUAL ( Para menores de 14 años consignar ocupacion habitual del padre o de la madre)',
	);
	r.campos([{ label: 'Ocupación', valor: ocupacion }]);

	r.subtitulo('13–16 · Fechas de internación y egreso');
	r.campos([
		{ label: '13 · Fecha de ingreso', valor: fIngreso },
		{ label: '14 · Fecha de egreso', valor: fEgreso },
		{ label: '15 · Total días de estadía', valor: dias },
		{ label: '16 · Tipo de egreso', valor: tipoEgreso },
	]);

	r.subtitulo(
		'DIAGNOSTICO PRINCIPAL AL EGRESO (Causante primaria de la necesidad de tratamiento o investigacion)',
	);
	r.campos([
		{ label: '17 · Descripción', valor: dxDesc },
		{ label: 'Código', valor: dxCod },
	]);

	r.subtitulo('18 · Otros diagnósticos');
	r.campos([{ label: 'Otros diagnósticos', valor: '—' }]);

	// 19 — NO / SI con casillas
	r.subtitulo('19 · PROCEDIMIENTOS QUIRURGICOS Y OBSTETRICOS');
	r.ensure(8);
	{
		let x = r.x0;
		doc.setFont('helvetica', 'normal');
		doc.setFontSize(8);
		doc.setTextColor(...PDF_COLORS.ink);
		doc.text('NO', x, r.y);
		x += doc.getTextWidth('NO') + 1.5;
		drawCheckbox(doc, x, r.y);
		x += 6;
		doc.text('SI', x, r.y);
		x += doc.getTextWidth('SI') + 1.5;
		drawCheckbox(doc, x, r.y);
		x += 6;
		doc.setTextColor(...PDF_COLORS.muted);
		doc.text('(Especificar el o los Procedimientos)', x, r.y);
		r.y += 7;
	}
	r.campos([{ label: 'Procedimientos', valor: '—' }]);

	r.subtitulo(
		'20–21 · Otras circunstancias que prolongan la internación (Caso Social o Judicial)',
	);
	r.campos([
		{ label: '20 · Circunstancias', valor: '—' },
		{ label: '21 · Días de estadía por otras circunstancias', valor: '—' },
	]);

	// 22 — causa externa
	r.subtitulo(
		'22 · CAUSA EXTERNA DEL TRAUMATISMO, ENVENENAMIENTO Y OTROS EFECTOS ADVERSOS',
	);
	r.parrafo('1. Producido por');
	r.ensure(22);
	{
		const col = [
			{ label: 'Accidente', code: '1' },
			{ label: 'Lesión autoinfligida', code: '2' },
			{ label: 'Agresión', code: '3' },
			{ label: 'Se ignora', code: '4' },
		];
		for (const o of col) {
			drawOpcionConCasilla(doc, o.label, o.code, r.x0 + 2, r.y);
			r.y += 5;
		}
	}
	r.parrafo('2. Lugar donde ocurrió');
	r.ensure(22);
	{
		const col = [
			{ label: 'Domicilio particular', code: '1' },
			{ label: 'Vía pública', code: '2' },
			{ label: 'Lugar de trabajo', code: '3' },
			{ label: 'Otro', code: '4' },
		];
		for (const o of col) {
			drawOpcionConCasilla(doc, o.label, o.code, r.x0 + 2, r.y);
			r.y += 5;
		}
	}
	r.parrafo(
		'3. Cómo se produjo: Describir las circunstancias o situación en que aconteció el hecho, por ejemplo: caída de un andamio, herido por arma de fuego, intoxicación por agroquímicos, psicotropicos, etc.',
	);
	r.ensure(8);
	{
		for (let i = 0; i < 5; i++) {
			drawCheckbox(doc, r.x0 + i * 6, r.y, 4);
		}
		r.y += 8;
	}

	r.subtitulo('DATOS DEL EVENTO OBSTETRICO (Incluido los del producto de la gestacion)');
	r.campos([
		{ label: '23 · Fecha de terminación del embarazo (día / mes / año)', valor: '— / — / —' },
		{ label: '24 · Edad gestacional (semanas)', valor: '—' },
		{
			label:
				'25 · Total de nacimientos (vaginales o por cesarea) vivos o muertos, anteriores al presente',
			valor: '—',
		},
	]);

	// 26–30 tabla obstétrica
	r.ensure(55);
	const tableTop = r.y;
	const x0 = r.x0;
	const x1 = r.x1;
	const mid = x0 + 32;
	doc.setDrawColor(...PDF_COLORS.line);
	doc.setLineWidth(0.3);
	doc.rect(x0, tableTop, x1 - x0, 48, 'S');
	doc.line(mid, tableTop, mid, tableTop + 48);

	doc.setFont('helvetica', 'bold');
	doc.setFontSize(7);
	doc.text('26 TIPO DE PARTO', x0 + 2, tableTop + 5);
	drawOpcionConCasilla(doc, 'Simple', '1', x0 + 2, tableTop + 12);
	drawOpcionConCasilla(doc, 'Multiple', '2', x0 + 2, tableTop + 18);

	doc.setFont('helvetica', 'bold');
	doc.setFontSize(6.5);
	doc.text(
		'CADA RENGLON CORRESPONDE A UN PRODUCTO DEL EVENTO OBSTETRICO ACTUAL',
		mid + 2,
		tableTop + 4,
		{ maxWidth: x1 - mid - 4 },
	);

	const cols = [
		{ title: '27 PESO AL\nNACER EN\nGRAMOS', w: 22 },
		{ title: '28 COND AL NACER\nNac.Vivo 1  Def.Fetal* 2', w: 28 },
		{ title: '29 TERMINACION\nVaginal 1  Cesarea 2', w: 26 },
		{ title: '30 SEXO\nM 1  F 2  Ind 3', w: 28 },
	];
	let cx = mid + 2;
	const headerY = tableTop + 12;
	doc.setFont('helvetica', 'bold');
	doc.setFontSize(5.8);
	for (const c of cols) {
		const lines = doc.splitTextToSize(c.title, c.w - 1) as string[];
		doc.text(lines, cx, headerY);
		cx += c.w;
	}
	doc.line(mid, tableTop + 22, x1, tableTop + 22);
	for (let row = 1; row <= 5; row++) {
		const ry = tableTop + 22 + row * 5;
		doc.setFont('helvetica', 'normal');
		doc.setFontSize(7);
		doc.text(String(row), mid + 2, ry - 1.2);
		doc.line(mid, ry, x1, ry);
		// casillas vacías por fila en columnas 28-30
		let bx = mid + 24;
		drawCheckbox(doc, bx, ry - 1.5, 2.4);
		bx += 8;
		drawCheckbox(doc, bx, ry - 1.5, 2.4);
		bx += 12;
		drawCheckbox(doc, bx, ry - 1.5, 2.4);
		bx += 8;
		drawCheckbox(doc, bx, ry - 1.5, 2.4);
		bx += 12;
		drawCheckbox(doc, bx, ry - 1.5, 2.4);
		bx += 6;
		drawCheckbox(doc, bx, ry - 1.5, 2.4);
		bx += 6;
		drawCheckbox(doc, bx, ry - 1.5, 2.4);
	}
	r.y = tableTop + 50;
	doc.setFont('helvetica', 'normal');
	doc.setFontSize(7);
	doc.setTextColor(...PDF_COLORS.muted);
	doc.text('* Incluye abortos', r.x0, r.y);
	r.y += 8;

	// Firma primero, luego secreto estadístico
	r.ensure(28);
	line(doc, r.x0, r.y, r.x0 + 70);
	doc.setFont('helvetica', 'normal');
	doc.setFontSize(8);
	doc.setTextColor(...PDF_COLORS.muted);
	doc.text('Firma del médico interviniente', r.x0, r.y + 4);
	line(doc, r.x0 + 100, r.y, r.x1);
	doc.text('Aclaración', r.x0 + 100, r.y + 4);
	r.y += 12;
	doc.setFontSize(7.5);
	doc.text(
		'Información protegida por ley 17622/68 Decreto 3110/70 — SECRETO ESTADÍSTICO',
		r.x0,
		r.y,
	);

	drawRunningHeaders(doc, headerOpts);
	drawDocumentFooters(doc, headerOpts);
	entregarPDF(doc, `InformeEstadistico_${data.numeroVisita}.pdf`);
}

/** Ficha de hospitalización: paciente, cobertura, diagnóstico y movimientos de cama. */
async function generarInformeHospitalizacion(
	data: ExportVisitaData,
	empresaInfo?: EmpresaInfo | null,
) {
	const doc = new jsPDF(PDF_PAGE);
	const a = (data.admision ?? {}) as Fila;
	const p = (data.paciente ?? {}) as Fila;
	const patient = patientFromExport(data);
	const headerOpts: PDFHeaderOptions = {
		title: 'Informe de hospitalización',
		empresaInfo,
		patient,
		emittedAt: new Date(),
	};
	const r = new PdfBloques(doc);
	r.y = await drawDocumentHeader(doc, headerOpts);

	r.meta([
		{ label: 'Nº de visita', value: String(data.numeroVisita) },
		{ label: 'Nº internación', value: txt(a, 'NumeroInternacion') || '—' },
		{ label: 'Cobertura', value: String(patient.cobertura || '—') },
	]);

	r.subtitulo('Información del paciente');
	r.campos([
		{ label: 'Apellido y nombres', valor: String(patient.nombre || '—') },
		{
			label: 'Documento',
			valor: joinEspacio(String(patient.tipoDocumento || 'DNI'), String(patient.numeroDocumento || '')),
		},
		{ label: 'Fecha de nacimiento', valor: fechaCorta(String(patient.fechaNacimiento || '')) || '—' },
		{ label: 'Edad', valor: patient.edad != null && patient.edad !== '' ? `${patient.edad} años` : '—' },
		{ label: 'Sexo', valor: String(patient.sexo || '—') },
		{ label: 'Estado civil', valor: txt(p, 'EstadoCivilDescripcion', 'EstadoCivil') || '—' },
		{ label: 'Domicilio', valor: txt(p, 'Domicilio', 'DomicilioCompleto') || '—' },
		{
			label: 'Localidad / provincia',
			valor:
				joinEspacio(
					txt(p, 'LocalidadDescripcion', 'Localidad'),
					txt(p, 'ProvinciaDescripcion', 'Provincia'),
				) || '—',
		},
		{
			label: 'Teléfono',
			valor:
				joinEspacio(txt(p, 'TelefonoParticular', 'Telefono'), txt(p, 'TelefonoNegocio', 'TelefonoCelular')) ||
				'—',
		},
		{ label: 'Historia clínica Nº', valor: String(patient.numeroHC || '—') },
		{ label: 'Número afiliado', valor: String(patient.afiliado || '—') },
	]);

	r.subtitulo('Médicos y cobertura');
	r.campos([
		{
			label: 'Médico responsable',
			valor: txt(a, 'DoctorAsistiendoNombre', 'DoctorAdmisorNombre') || '—',
		},
		{ label: 'Médico de cabecera', valor: txt(a, 'DoctorCabeceraNombre') || '—' },
		{ label: 'Convenio / plan', valor: txt(a, 'ContratoDescripcion', 'Contrato') || '—' },
		{ label: 'Razón social cobertura', valor: txt(a, 'CoberturaOS') || '—' },
	]);

	r.subtitulo('Diagnóstico del paciente');
	r.campos([
		{
			label: 'Código / descripción',
			valor:
				joinEspacio(txt(a, 'Diagnostico'), txt(a, 'DiagnosticoDescripcion')) || '—',
		},
		{
			label: 'Diagnóstico de egreso',
			valor:
				joinEspacio(txt(a, 'DiagnosticoEgreso'), txt(a, 'DiagnosticoEgresoDescripcion')) ||
				'—',
		},
		{
			label: 'Ingreso',
			valor: joinEspacio(fechaCorta(txt(a, 'FechaAdmision')), txt(a, 'HoraAdmision')),
		},
		{
			label: 'Egreso',
			valor: txt(a, 'FechaEgreso')
				? joinEspacio(fechaCorta(txt(a, 'FechaEgreso')), txt(a, 'HoraEgreso'))
				: 'Internado',
		},
		{
			label: 'Tipo de egreso',
			valor: txt(a, 'DisposicionEgresoDescripcion') || '—',
		},
		{ label: 'Ubicación', valor: String(patient.ubicacion || '—') },
	]);

	const movimientos = Array.isArray(data.movimientos) ? data.movimientos : [];
	r.subtitulo('Movimientos de camas');
	if (!movimientos.length) {
		r.parrafo('Sin movimientos de cama registrados.');
	} else {
		for (const m of movimientos.slice(0, 20) as Fila[]) {
			const sector = txt(m, 'SectorDescripcion', 'Sector', 'ValorSector');
			const cama = txt(m, 'Habitacion', 'Cama', 'ValorHabitacionCama');
			const ingreso = joinEspacio(
				fechaCorta(txt(m, 'FechaAdmisionISO', 'FechaAdmision', 'FechaIngresoISO', 'FechaIngreso')),
				txt(m, 'HoraAdmisionISO', 'HoraAdmision'),
			);
			const egreso = joinEspacio(
				fechaCorta(txt(m, 'FechaEgresoISO', 'FechaEgreso')),
				txt(m, 'HoraEgresoISO', 'HoraEgreso'),
			);
			r.campos([
				{
					label: 'Sector / cama',
					valor: joinEspacio(sector, cama && `Cama ${cama}`) || '—',
				},
				{ label: 'Ingreso', valor: ingreso || '—' },
				{ label: 'Egreso', valor: egreso || 'En curso' },
			]);
		}
	}

	drawRunningHeaders(doc, headerOpts);
	drawDocumentFooters(doc, headerOpts);
	entregarPDF(doc, `InformeHospitalizacion_${data.numeroVisita}.pdf`);
}

const ARTICULOS_CONSENTIMIENTO = [
	'1. - Por la presente consiento la internación del paciente en la institución, con el fin de efectuar el Estudio/Tratamiento/Intervención (tachar lo que no corresponda), conocida como la indicada por el médico requirente.',
	'2. - Entiendo y por ello autorizo que, en el caso de ser necesario, el seguimiento clínico o quirúrgico de mi dolencia sea realizado por profesionales designados a tales efectos.',
	'3. - Se me ha explicado la naturaleza y objetivo de lo que se me propone, incluyendo los riesgos significativos y alternativas disponibles de acuerdo a la dolencia que me aqueja.',
	'4. - También autorizo por la presente la realización de todo procedimiento, tratamiento o intervención quirúrgica o alternativa que resulten recomendables para el estudio y/o tratamiento de mi afección y/o alteraciones adicionales que se detecten durante la presente internación; incluyendo la prueba diagnóstica para la detección del H.I.V. A su vez, se me ha asegurado la firme confidencialidad de los resultados, como así también el debido asesoramiento, en el caso de que se confirme que el resultado del análisis sea positivo.',
	'5. - Dejo constancia que NO se me ha prometido resultado o garantía de ninguna índole con respecto al éxito del procedimiento a realizar, y reconozco que la medicina es una ciencia biológica; y como tal sujeta a provocar diferentes reacciones en distintos pacientes ante idénticos estudios, tratamiento o medicación.',
];

/** Consentimiento de internación (cláusulas legales + datos del paciente/médico). */
async function generarConsentimientoInternacion(
	data: ExportVisitaData,
	empresaInfo?: EmpresaInfo | null,
) {
	const doc = new jsPDF(PDF_PAGE);
	const a = (data.admision ?? {}) as Fila;
	const p = (data.paciente ?? {}) as Fila;
	const patient = patientFromExport(data);
	const institucion =
		cleanPdfValue(empresaInfo?.razonSocial || empresaInfo?.descripcion) || 'la institución';
	const medico =
		txt(a, 'DoctorAdmisorNombre', 'DoctorAsistiendoNombre') || '…………………………';
	const headerOpts: PDFHeaderOptions = {
		title: 'Consentimiento de internación',
		empresaInfo,
		patient,
		emittedAt: new Date(),
	};
	const r = new PdfBloques(doc);
	r.y = await drawDocumentHeader(doc, headerOpts);

	r.meta([
		{
			label: 'Referencia legal',
			value: 'Art. 19 Ley Nº 17.132 · Art. 13 Ley Nº 24.193',
		},
	]);

	const intro = `Por la presente consiento la internación de ${patient.nombre || '……………………'} (Doc. ${joinEspacio(String(patient.tipoDocumento || 'DNI'), String(patient.numeroDocumento || '—'))}), domicilio ${txt(p, 'Domicilio') || '……………………'}, en ${institucion}, que fuera requerido por el Dr. ${medico}.`;
	r.parrafo(intro);
	r.y += 2;

	for (const art of ARTICULOS_CONSENTIMIENTO) {
		r.parrafo(art);
	}

	r.y += 6;
	r.ensure(55);
	const y0 = r.y;
	campoLinea(doc, 'Firma del paciente', '', r.x0, y0, 80);
	line(doc, r.x0, y0 + 14, r.x0 + 80);
	doc.setFont('helvetica', 'normal');
	doc.setFontSize(8);
	doc.setTextColor(...PDF_COLORS.muted);
	doc.text('Aclaración / Documento', r.x0, y0 + 18);

	campoLinea(doc, 'No estando el paciente en condición de firmar', '', r.x0 + 100, y0, 80);
	line(doc, r.x0 + 100, y0 + 14, r.x1);
	doc.text('Parentesco / Documento / Firma', r.x0 + 100, y0 + 18);
	r.y = y0 + 28;

	drawRunningHeaders(doc, headerOpts);
	drawDocumentFooters(doc, headerOpts);
	entregarPDF(doc, `ConsentimientoInternacion_${data.numeroVisita}.pdf`);
}

export async function buildInformeVisitaPdf(args: {
	kind: InformeVisitaKind;
	data: ExportVisitaData;
	empresaInfo?: EmpresaInfo | null;
}): Promise<{ blob: Blob; fileName: string }> {
	const run =
		args.kind === 'estadistico'
			? () => generarInformeEstadistico(args.data, args.empresaInfo)
			: args.kind === 'hospitalizacion'
				? () => generarInformeHospitalizacion(args.data, args.empresaInfo)
				: () => generarConsentimientoInternacion(args.data, args.empresaInfo);

	const result = await previsualizarPDF(run);
	if (!result) throw new Error('No se pudo generar el PDF');
	return result;
}
