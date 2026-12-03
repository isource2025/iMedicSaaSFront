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
import { nacionalidadCodigoADescripcion } from './nacionalidadCodigo';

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

/** Códigos Clarion / imEstadoCivil → texto legible (fallback si no vino la descripción). */
const ESTADO_CIVIL_POR_CODIGO: Record<string, string> = {
	S: 'Soltero/a',
	C: 'Casado/a',
	D: 'Divorciado/a',
	V: 'Viudo/a',
	U: 'Unión convivencial',
	P: 'Separado/a',
	O: 'Otro',
	'1': 'Soltero/a',
	'2': 'Casado/a',
	'3': 'Viudo/a',
	'4': 'Divorciado/a',
	'5': 'Separado/a',
	'6': 'Unión convivencial',
};

function estadoCivilTexto(row: Fila | null | undefined): string {
	const desc = txt(row, 'EstadoCivilDescripcion', 'PacienteEstadoCivil');
	if (desc && desc.length > 2) return desc;
	const raw = txt(row, 'EstadoCivil', 'PacienteEstadoCivilCodigo', 'EstadoCivilDescripcion');
	if (!raw) return '—';
	if (raw.length > 2) return raw;
	return ESTADO_CIVIL_POR_CODIGO[raw.toUpperCase()] || ESTADO_CIVIL_POR_CODIGO[raw] || raw;
}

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
		numeroInternacion: txt(a, 'NumeroInternacion', 'NroInternacion', 'NUMEROINTERNACION'),
		clasePaciente:
			txt(a, 'ClasePacienteDescripcion', 'ClasePaciente') ||
			txt(p, 'ClasePacienteDescripcion', 'ClasePaciente'),
		fechaEgreso: txt(a, 'FechaEgreso') || txt(p, 'FechaEgreso'),
		horaEgreso: txt(a, 'HoraEgreso') || txt(p, 'HoraEgreso'),
		// Sin egreso: dejar vacío (no "Internado" / "En curso").
		egresoTexto: undefined,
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

function drawCheckbox(doc: jsPDF, x: number, y: number, size = 3, marked = false) {
	doc.setDrawColor(0);
	doc.setLineWidth(0.35);
	doc.rect(x, y - size + 0.4, size, size, 'S');
	if (marked) {
		doc.setFont('helvetica', 'bold');
		doc.setFontSize(size * 2.2);
		doc.setTextColor(0);
		doc.text('X', x + size * 0.18, y - 0.15);
	}
}

/** Opción Clarion: texto + código + cuadradito (como el formulario provincial). */
function drawOpcionConCasilla(
	doc: jsPDF,
	label: string,
	code: string,
	x: number,
	y: number,
	marked = false,
	fontSize = 5.5,
): number {
	doc.setFont('helvetica', 'normal');
	doc.setFontSize(fontSize);
	doc.setTextColor(0);
	doc.text(label, x, y);
	const lw = doc.getTextWidth(label) + 1;
	doc.setFont('helvetica', 'bold');
	doc.text(code, x + lw, y);
	const cw = doc.getTextWidth(code) + 0.8;
	const cb = Math.max(2.4, fontSize * 0.45);
	drawCheckbox(doc, x + lw + cw, y, cb, marked);
	return lw + cw + cb + 1.5;
}

/** Opción con guía de puntos: etiqueta …… código □ (causa externa). */
function drawOpcionConGuion(
	doc: jsPDF,
	label: string,
	code: string,
	x: number,
	y: number,
	rightX: number,
	marked = false,
	fontSize = 6,
) {
	const cb = 2.8;
	const codeW = 4;
	const boxX = rightX - cb;
	const codeX = boxX - codeW - 1.2;

	doc.setFont('helvetica', 'normal');
	doc.setFontSize(fontSize);
	doc.setTextColor(0);
	doc.text(label, x, y);

	const labelW = doc.getTextWidth(label);
	const dotsStart = x + labelW + 1.2;
	const dotsEnd = codeX - 1.5;
	if (dotsEnd > dotsStart + 2) {
		doc.setFont('helvetica', 'normal');
		doc.setFontSize(fontSize * 0.85);
		let dx = dotsStart;
		while (dx < dotsEnd) {
			doc.text('.', dx, y);
			dx += 1.35;
		}
	}

	doc.setFont('helvetica', 'bold');
	doc.setFontSize(fontSize);
	doc.text(code, codeX, y);
	drawCheckbox(doc, boxX, y, cb, marked);
}

/** Código + casilla alineados (tabla instrucción). */
function drawCodigoCasilla(
	doc: jsPDF,
	code: string,
	x: number,
	y: number,
	marked = false,
	fontSize = 5.5,
) {
	doc.setFont('helvetica', 'bold');
	doc.setFontSize(fontSize);
	doc.setTextColor(0);
	doc.text(code, x, y);
	drawCheckbox(doc, x + doc.getTextWidth(code) + 0.8, y, 2.6, marked);
}

/** Caja sombreada de valor (formulario escáner MS). */
function drawValorBox(
	doc: jsPDF,
	x: number,
	y: number,
	w: number,
	h: number,
	valor: string,
	fontSize = 8,
	align: 'left' | 'right' = 'left',
) {
	doc.setFillColor(220, 220, 220);
	doc.setDrawColor(0);
	doc.setLineWidth(0.25);
	doc.rect(x, y, w, h, 'FD');
	doc.setFont('helvetica', 'bold');
	doc.setFontSize(fontSize);
	doc.setTextColor(0);
	const t = String(valor || '').trim();
	if (t) {
		const lineH = fontSize * 0.38;
		const lines = doc.splitTextToSize(t, w - 1.6) as string[];
		const shown = lines.slice(0, Math.max(1, Math.floor((h - 0.8) / lineH)));
		const blockH = shown.length * lineH;
		// Baseline centrada verticalmente en la caja (evita pegarse al borde superior)
		const ty = y + (h - blockH) / 2 + fontSize * 0.32;
		if (align === 'right') {
			doc.text(shown, x + w - 0.8, ty, { align: 'right', lineHeightFactor: 1.15 });
		} else {
			doc.text(shown, x + 0.8, ty, { lineHeightFactor: 1.15 });
		}
	}
}

/** Evita mostrar código/letra de provincia en lugar del nombre. */
function nombreProvinciaPdf(...candidatos: Array<string | undefined | null>): string {
	for (const c of candidatos) {
		const t = String(c || '').trim();
		if (!t) continue;
		if (/^\d+$/.test(t)) continue;
		if (/^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]{1,3}$/.test(t)) continue;
		return t;
	}
	return '';
}

function drawLabel(doc: jsPDF, text: string, x: number, y: number, size = 5.5, bold = true) {
	doc.setFont('helvetica', bold ? 'bold' : 'normal');
	doc.setFontSize(size);
	doc.setTextColor(0);
	doc.text(text, x, y);
}

function drawCellBorder(doc: jsPDF, x: number, y: number, w: number, h: number) {
	doc.setDrawColor(0);
	doc.setLineWidth(0.3);
	doc.rect(x, y, w, h, 'S');
}

/** Casillas digitables en peines (códigos CIE / días). */
function drawDigitBoxes(doc: jsPDF, x: number, y: number, n: number, size = 4.2, valor = '') {
	const v = String(valor || '').replace(/\s/g, '');
	for (let i = 0; i < n; i++) {
		const bx = x + i * size;
		doc.setFillColor(220, 220, 220);
		doc.setDrawColor(0);
		doc.setLineWidth(0.25);
		doc.rect(bx, y, size, size, 'FD');
		const ch = v[i];
		if (ch) {
			doc.setFont('helvetica', 'bold');
			doc.setFontSize(8);
			doc.setTextColor(0);
			doc.text(ch, bx + size * 0.28, y + size * 0.72);
		}
	}
}

function marcaTipoEgreso(desc: string): number | null {
	const t = desc
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '');
	if (!t || t === '—') return null;
	if (/alta/.test(t)) return 1;
	if (/traslad/.test(t)) return 2;
	if (/defunc|fallec|muerte|obito|óbito/.test(t) || /obito/.test(t)) return 3;
	if (/retiro|voluntar|fuga|abandono/.test(t)) return 4;
	return 5;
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

/**
 * Formulario provincial MS Corrientes — una sola hoja A4 (escáner).
 * Grilla compacta: mismos campos/casillas, sin header SaaS.
 */
async function generarInformeEstadistico(
	data: ExportVisitaData,
	empresaInfo?: EmpresaInfo | null,
) {
	const doc = new jsPDF(PDF_PAGE);
	const pageW = doc.internal.pageSize.getWidth();
	const pageH = doc.internal.pageSize.getHeight();
	const m = 6;
	const x0 = m;
	const x1 = pageW - m;
	const W = x1 - x0;
	/**
	 * Factor vertical para llenar una sola hoja A4.
	 * Base ≈ 13 (encabezado) + 203.5 (bloques) + 4.5 (título obst.) + 38 (26-30) + 18 (firmas) = 277;
	 * con pageH≈297 queda holgura → S ≈ 1.10 rellena sin pasar de página.
	 */
	const S = 1.1;
	/** Tipografía de títulos de punto (igual que «2 IDENTIFICACION DEL ESTABLECIMIENTO»). */
	const PT = 5.5;
	/** Etiquetas internas / subtítulos (legibles, sin tocar tamaños de celda). */
	const PS = 4.5;
	/** Texto de opciones / contenido de campo. */
	const PC = 5.8;

	const a = (data.admision ?? {}) as Fila;
	const p = (data.paciente ?? {}) as Fila;
	const patient = patientFromExport(data);

	const nombre = String(patient.nombre || '').trim().toUpperCase();
	const docTipo = String(patient.tipoDocumento || 'DNI').trim().toUpperCase();
	const docNro = String(patient.numeroDocumento || '').trim();
	const fnacRaw = String(patient.fechaNacimiento || txt(p, 'FechaNacimiento') || '');
	const fnac = fechaCorta(fnacRaw) || '';
	const fIngresoIso = txt(a, 'FechaAdmision') || String(patient.fechaIngreso || '');
	const hIngreso = txt(a, 'HoraAdmision') || String(patient.horaIngreso || '');
	const edadIng = edadAlIngresoDetalle(fnacRaw, fIngresoIso, hIngreso);
	const sexo = String(patient.sexo || '').trim().toUpperCase();
	const domicilio = txt(p, 'Domicilio', 'DomicilioCompleto');
	const localidad =
		txt(p, 'LocalidadDescripcion', 'NombreLocalidad', 'Localidad') || '';
	const depto =
		txt(p, 'DepartamentoDescripcion', 'Departamento', 'Partido') || localidad;
	const provincia = nombreProvinciaPdf(
		txt(p, 'ProvinciaDescripcion'),
		txt(p, 'ProvinciaNombre'),
		txt(p, 'Provincia'),
	);
	const pais = nacionalidadCodigoADescripcion(txt(p, 'Nacionalidad', 'Pais') || 'AR');
	const cobertura = String(patient.cobertura || txt(a, 'CoberturaOS') || '').trim();
	const ocupacion = txt(p, 'OcupacionDescripcion', 'Ocupacion');
	const fIngreso = fechaCorta(fIngresoIso) || '';
	const hIngShow = hIngreso ? String(hIngreso).slice(0, 8) : '';
	const fEgreso = fechaCorta(txt(a, 'FechaEgreso')) || '';
	const dias = txt(a, 'DiasEstadia', 'DiasInternacion') || '';
	const tipoEgresoDesc = txt(a, 'DisposicionEgresoDescripcion', 'DisposicionEgreso') || '';
	const tipoEgresoMarca = marcaTipoEgreso(tipoEgresoDesc);
	const dxCod = (txt(a, 'DiagnosticoEgreso') || txt(a, 'Diagnostico') || '').replace(/\s/g, '');
	const dxDesc =
		txt(a, 'DiagnosticoEgresoDescripcion') || txt(a, 'DiagnosticoDescripcion') || '';
	const nivelEstudios = txt(p, 'NivelDeEstudios', 'NivelEstudios');
	const situacionLaboral = txt(p, 'SituacionLaboral');
	const deptoEstab = depto || provincia || '';
	const nroHcShow = String(patient.numeroHC || docNro || '').trim();
	const nroInfShow = String(data.numeroVisita || '').trim();

	let y = 5;

	// Encabezado oficial (2 filas, como el formulario MS)
	const hHead1 = 12;
	const hHead2 = 11;
	const wDir = W * 0.34;
	const wHc = W * 0.33;
	const wInf = W - wDir - wHc;

	// Fila 1: ministerio | título
	drawCellBorder(doc, x0, y, W * 0.48, hHead1);
	drawLabel(doc, 'Ministerio de Salud Publica', x0 + 2, y + 4.5, 8.5, true);
	drawLabel(doc, 'Gobierno de la Provincia de Corrientes', x0 + 2, y + 9, 7.5, false);
	drawCellBorder(doc, x0 + W * 0.48, y, W * 0.52, hHead1);
	doc.setFont('helvetica', 'bold');
	doc.setFontSize(9.5);
	doc.setTextColor(0);
	doc.text('INFORME ESTADISTICO', x1 - 2, y + 4.5, { align: 'right' });
	doc.text('DE HOSPITALIZACION', x1 - 2, y + 8.8, { align: 'right' });
	y += hHead1;

	// Fila 2: dirección | HC | 1 Nº informe
	drawCellBorder(doc, x0, y, wDir, hHead2);
	drawLabel(doc, 'DIRECCION ESTADISTICA DE SALUD', x0 + 1.5, y + 3.8, 6, true);
	drawLabel(doc, '25 de Mayo 1299 - Corrientes', x0 + 1.5, y + 8, 6, false);

	drawCellBorder(doc, x0 + wDir, y, wHc, hHead2);
	drawLabel(doc, 'Nº HIST. CLINICA', x0 + wDir + 1.5, y + 3.5, PT);
	drawValorBox(doc, x0 + wDir + 30, y + 1.8, wHc - 32.5, hHead2 - 3.4, nroHcShow, 9, 'right');

	drawCellBorder(doc, x0 + wDir + wHc, y, wInf, hHead2);
	doc.setFont('helvetica', 'bold');
	doc.setFontSize(6);
	doc.setTextColor(0);
	doc.text('1', x0 + wDir + wHc + 1.5, y + 3);
	drawLabel(doc, 'Nº DE INFORME', x0 + wDir + wHc + 1.5, y + 6, PT);
	drawValorBox(
		doc,
		x0 + wDir + wHc + 28,
		y + 1.8,
		wInf - 30.5,
		hHead2 - 3.4,
		nroInfShow,
		9,
		'right',
	);
	y += hHead2;

	// 2 Establecimiento — título + código a la derecha; debajo 3 columnas
	const h2 = 13.5;
	const h2Head = 5.5;
	drawCellBorder(doc, x0, y, W, h2);
	drawLabel(doc, '2 IDENTIFICACION DEL ESTABLECIMIENTO', x0 + 1.2, y + 3.5, PT);
	{
		doc.setFont('helvetica', 'normal');
		doc.setFontSize(PT);
		const codLbl = 'CODIGO DEL ESTABLECIMIENTO';
		const codBoxW = 28;
		const codBoxH = 3.6;
		const codBoxX = x1 - 2 - codBoxW;
		const codLblW = doc.getTextWidth(codLbl);
		drawLabel(doc, codLbl, codBoxX - 1.8 - codLblW, y + 3.5, PT, false);
		drawValorBox(doc, codBoxX, y + 1.3, codBoxW, codBoxH, '', 7);
	}
	doc.setDrawColor(0);
	doc.setLineWidth(0.3);
	doc.line(x0, y + h2Head, x1, y + h2Head);
	const col2 = W / 3;
	doc.line(x0 + col2, y + h2Head, x0 + col2, y + h2);
	doc.line(x0 + col2 * 2, y + h2Head, x0 + col2 * 2, y + h2);
	{
		const r2 = y + h2Head;
		const boxH = 3.8;
		const boxY = r2 + 3.2;
		drawLabel(doc, 'DEPARTAMENTO', x0 + 1.5, r2 + 2.6, PT);
		drawValorBox(doc, x0 + 1.5, boxY, col2 - 3, boxH, deptoEstab.toUpperCase(), 7);

		drawLabel(doc, 'REGION SANITARIA', x0 + col2 + 1.5, r2 + 2.6, PT);
		drawValorBox(doc, x0 + col2 * 2 - 15.5, boxY, 13.5, boxH, '', 7);

		drawLabel(doc, 'DEP. ADMI.', x0 + col2 * 2 + 1.5, r2 + 2.6, PT);
		drawValorBox(doc, x1 - 15.5, boxY, 13.5, boxH, '', 7);
	}
	y += h2;

	// Nombre + doc
	const hNom = 8.5 * S;
	drawCellBorder(doc, x0, y, W * 0.58, hNom);
	drawLabel(doc, 'APELLIDO Y NOMBRE DEL PACIENTE', x0 + 1, y + 2, PT);
	drawValorBox(doc, x0 + 1, y + 3.5, W * 0.58 - 2, hNom - 4.8, nombre, 8);
	drawCellBorder(doc, x0 + W * 0.58, y, W * 0.42, hNom);
	drawLabel(doc, '5 - TIPO Y Nº DE DOC.', x0 + W * 0.58 + 1, y + 2, PT);
	drawValorBox(doc, x0 + W * 0.58 + 1, y + 3.5, 14, hNom - 4.8, docTipo, 7);
	drawValorBox(doc, x0 + W * 0.58 + 16, y + 3.5, W * 0.42 - 18, hNom - 4.8, docNro, 8);
	y += hNom;

	// 3 / 4 / 6
	const hEdad = 13 * S;
	drawCellBorder(doc, x0, y, 36, hEdad);
	drawLabel(doc, '3 - FECHA DE NACIMIENTO', x0 + 1, y + 2.2, PT);
	drawValorBox(doc, x0 + 1, y + 5.5, 33, hEdad - 7, fnac, 8);

	drawCellBorder(doc, x0 + 36, y, 92, hEdad);
	drawLabel(doc, '4 - EDAD AL INGRESO', x0 + 37, y + 2.2, PT);
	[
		{ l: 'Años', v: edadIng.años === '—' ? '' : edadIng.años },
		{ l: 'Meses', v: edadIng.meses === '—' ? '' : edadIng.meses },
		{ l: 'Dias', v: edadIng.dias === '—' ? '' : edadIng.dias },
		{ l: 'Horas', v: '' },
		{ l: 'Minutos', v: '' },
	].forEach((c, i) => {
		const cx = x0 + 38 + i * 17.5;
		drawLabel(doc, c.l, cx, y + 5.2, 5.5, false);
		drawValorBox(doc, cx, y + 6.2, 15, hEdad - 8.2, c.v, 8);
	});

	drawCellBorder(doc, x0 + 128, y, W - 128, hEdad);
	drawLabel(doc, '6 - TIPO Y Nº DOC. DE LA MADRE', x0 + 129, y + 2.2, PT);
	doc.setFont('helvetica', 'bold');
	doc.setFontSize(PT);
	const t6w = doc.getTextWidth('6 - TIPO Y Nº DOC. DE LA MADRE');
	drawLabel(doc, '(para menores de 1 año)', x0 + 129 + t6w + 1.5, y + 2.2, PT, false);
	drawValorBox(doc, x0 + 129, y + 5.5, 14, hEdad - 7.5, '', 7);
	drawValorBox(doc, x0 + 144, y + 5.5, W - 146, hEdad - 7.5, '', 7);
	y += hEdad;

	// 7 + 8
	const hRes = 16.5 * S;
	const wRes = W * 0.78;
	drawCellBorder(doc, x0, y, wRes, hRes);
	drawLabel(doc, '7 - RESIDENCIA HABITUAL', x0 + 1, y + 2.2, PT);
	drawLabel(doc, 'LOCALIDAD', x0 + 1, y + 5.2, 5.2, false);
	drawValorBox(doc, x0 + 22, y + 3.8, 46, 3.8, localidad.toUpperCase(), 6.5);
	drawLabel(doc, 'DEPARTAMENTO/PARTIDO', x0 + 70, y + 5.2, 5.2, false);
	drawValorBox(doc, x0 + 112, y + 3.8, wRes - 114, 3.8, depto.toUpperCase(), 6.5);
	drawLabel(doc, 'PROVINCIA', x0 + 1, y + 9.8, 5.2, false);
	drawValorBox(doc, x0 + 22, y + 8.4, 46, 3.8, provincia.toUpperCase(), 6.5);
	drawLabel(doc, 'PAIS', x0 + 70, y + 9.8, 5.2, false);
	drawValorBox(doc, x0 + 82, y + 8.4, 28, 3.8, pais, 6.5);
	// DOMICILIO — tipografía igual a PROVINCIA; con aire respecto a la fila de arriba
	const domBoxY = y + 13.2;
	drawLabel(doc, 'DOMICILIO', x0 + 1, domBoxY + 2.6, 5.2, false);
	drawValorBox(doc, x0 + 22, domBoxY, wRes - 24, 3.4, domicilio.toUpperCase(), 6);
	drawCellBorder(doc, x0 + wRes, y, W - wRes, hRes);
	drawLabel(doc, '8 - SEXO', x0 + wRes + 1, y + 2.2, PT);
	drawValorBox(doc, x0 + wRes + 1, y + 5, W - wRes - 2, hRes - 7, sexo, 8);
	y += hRes;

	// 9
	const h9 = 11 * S;
	drawCellBorder(doc, x0, y, W, h9);
	drawLabel(doc, '9 - PERTENECE O ESTA ASOCIADO A', x0 + 1, y + 2.4, PT);
	drawValorBox(doc, x0 + 55, y + 0.9, 50, 3.6, cobertura.toUpperCase(), 6.5);
	{
		let ox = x0 + 1;
		const opts = [
			{ label: 'Obra Social', code: '1' },
			{ label: 'Plan de Salud Privado o Mutual', code: '2' },
			{ label: 'Plan o Seguro Publico', code: '3' },
			{ label: 'Mas de Uno', code: '4' },
			{ label: 'Ninguno', code: '5' },
		];
		for (const o of opts) ox += drawOpcionConCasilla(doc, o.label, o.code, ox, y + h9 - 3.2, false, PC) + 1.2;
	}
	y += h9;

	// 10 + 11 (compacto para dejar aire a 27–30 / firmas)
	const h1011 = 28 * S;
	const w10 = W * 0.7;
	const w11 = W - w10;
	drawCellBorder(doc, x0, y, w10, h1011);
	drawLabel(doc, '10 NIVEL DE INSTRUCCION', x0 + 1.2, y + 2.2, PT);
	doc.setFont('helvetica', 'bold');
	doc.setFontSize(PT);
	const t10w = doc.getTextWidth('10 NIVEL DE INSTRUCCION');
	{
		doc.setFont('helvetica', 'normal');
		doc.setFontSize(PT);
		doc.setTextColor(0);
		const leyendas10 =
			'(ultimo nivel de instruccion alcanzado, marcar una sola casilla) (Para menores de 14 años consignar el nivel de instruccion del padre o de la madre)';
		const leyLines = doc.splitTextToSize(leyendas10, w10 - t10w - 4) as string[];
		doc.text(leyLines.slice(0, 2), x0 + 1.2 + t10w + 1.5, y + 2.2, { lineHeightFactor: 1.15 });
	}

	{
		const never = /nunca|sin instruc/i.test(nivelEstudios);
		const mid10 = x0 + w10 * 0.48;
		const colL = x0 + 2.5;
		const colR = mid10 + 2.5;
		// Filas compartidas 10/11 — mismas baselines para todos los cuadrados
		const neverY = y + 7.2;
		const headY = y + 10;
		const subHeadY = y + 12.8;
		const row1 = y + 16.2;
		const row2 = y + 19.8;
		const row3 = y + 23.4;
		const botY = y + h1011 - 3.2;
		const gapCodigo = 16;
		const casX = 36;

		drawOpcionConCasilla(doc, '* NUNCA ASISTIO', '01', colL, neverY, never, PC);

		// Barra entre NO REFORMADO | REFORMADO
		doc.setDrawColor(0);
		doc.setLineWidth(0.35);
		doc.line(mid10, headY - 1.2, mid10, botY - 1.5);

		drawLabel(doc, '* SISTEMA EDUCATIVO NO REFORMADO', colL, headY, PT, true);
		drawLabel(doc, 'Incompleto', colL + casX, subHeadY, PC, false);
		drawLabel(doc, 'Completo', colL + casX + gapCodigo, subHeadY, PC, false);
		drawLabel(doc, 'Primario', colL, row1, PC, false);
		drawCodigoCasilla(doc, '02', colL + casX, row1, false, PC);
		drawCodigoCasilla(doc, '03', colL + casX + gapCodigo, row1, false, PC);
		drawLabel(doc, 'Secundario', colL, row2, PC, false);
		drawCodigoCasilla(doc, '04', colL + casX, row2, false, PC);
		drawCodigoCasilla(doc, '05', colL + casX + gapCodigo, row2, false, PC);

		drawLabel(doc, '* SISTEMA EDUCATIVO REFORMADO', colR, headY, PT, true);
		drawLabel(doc, 'Incompleto', colR + casX + 2, subHeadY, PC, false);
		drawLabel(doc, 'Completo', colR + casX + 2 + gapCodigo, subHeadY, PC, false);
		drawLabel(doc, 'Ciclos EGB (1º Y 2º)', colR, row1, PC, false);
		drawCodigoCasilla(doc, '11', colR + casX + 2, row1, false, PC);
		drawCodigoCasilla(doc, '12', colR + casX + 2 + gapCodigo, row1, false, PC);
		drawLabel(doc, 'Ciclo EGB 3º', colR, row2, PC, false);
		drawCodigoCasilla(doc, '13', colR + casX + 2, row2, false, PC);
		drawCodigoCasilla(doc, '14', colR + casX + 2 + gapCodigo, row2, false, PC);
		drawLabel(doc, 'Polimodal', colR, row3, PC, false);
		drawCodigoCasilla(doc, '15', colR + casX + 2, row3, false, PC);
		drawCodigoCasilla(doc, '16', colR + casX + 2 + gapCodigo, row3, false, PC);

		drawOpcionConCasilla(doc, '* Superior o Universitario (Incompleto)', '06', colL, botY, false, PC);
		drawOpcionConCasilla(doc, '* Completo', '07', x0 + 86, botY, false, PC);

		drawCellBorder(doc, x0 + w10, y, w11, h1011);
		drawLabel(doc, '11 SITUACION LABORAL', x0 + w10 + 1.2, y + 2.2, PT);
		{
			doc.setFont('helvetica', 'normal');
			doc.setFontSize(PT);
			doc.setTextColor(0);
			const full = doc.splitTextToSize(
				'(Para menores de 14 años consignar la situacion laboral del padre o de la madre)',
				w11 - 3,
			) as string[];
			doc.text(full.slice(0, 3), x0 + w10 + 1.2, y + 4.8, { lineHeightFactor: 1.12 });
		}
		{
			const sx = x0 + w10 + 2.5;
			const lab = situacionLaboral.toLowerCase();
			// Bajo la leyenda de menores (no en neverY: colisionaba)
			const trabajaY = headY;
			drawOpcionConCasilla(doc, 'Trabaja o esta de licencia', '1', sx, trabajaY, /trabaj|licencia/i.test(lab), PC);

			drawLabel(doc, 'No Trabaja', sx, row1 + 0.2, PC, false);
			doc.setDrawColor(0);
			doc.setLineWidth(0.35);
			const bx = sx + 24;
			doc.line(sx + 20, row1, bx, row1);
			doc.line(bx, row1 - 0.2, bx, row2 + 0.2);
			doc.line(bx, row1 - 0.2, bx + 2.5, row1 - 0.2);
			doc.line(bx, row2 + 0.2, bx + 2.5, row2 + 0.2);
			drawOpcionConCasilla(doc, 'Busca Trabajo', '2', bx + 3.5, row1, /busca/i.test(lab) && !/no busca/i.test(lab), PC);
			drawOpcionConCasilla(doc, 'No Busca Trabajo', '3', bx + 3.5, row2, /no busca|inactivo|jubil|ama|estudiante/i.test(lab), PC);
		}
	}
	y += h1011;

	// 12
	const h12 = 8 * S;
	drawCellBorder(doc, x0, y, W, h12);
	drawLabel(doc, '12 OCUPACION HABITUAL', x0 + 1.2, y + 2.4, PT);
	doc.setFont('helvetica', 'bold');
	doc.setFontSize(PT);
	const t12w = doc.getTextWidth('12 OCUPACION HABITUAL');
	drawLabel(
		doc,
		'(Para menores de 14 años consignar ocupacion habitual del padre o de la madre)',
		x0 + 1.2 + t12w + 2.5,
		y + 2.4,
		PT,
		false,
	);
	drawValorBox(doc, x0 + 1.2, y + 4, W - 2.4, h12 - 5.2, ocupacion.toUpperCase(), 7);
	y += h12;

	// 13-16
	const h1316 = 17 * S;
	drawCellBorder(doc, x0, y, 34, h1316);
	drawLabel(doc, '13 - FECHA DE INGRESO', x0 + 1, y + 2.2, PT);
	drawValorBox(doc, x0 + 1, y + 5, 31, 4.5, fIngreso, 7);
	drawValorBox(doc, x0 + 1, y + 10.2, 31, 4.5, hIngShow, 7);
	drawCellBorder(doc, x0 + 34, y, 30, h1316);
	drawLabel(doc, '14 - FECHA DE EGRESO', x0 + 35, y + 2.2, PT);
	drawValorBox(doc, x0 + 35, y + 6.5, 27, 6, fEgreso, 7.5);
	drawCellBorder(doc, x0 + 64, y, 26, h1316);
	drawLabel(doc, '15 - TOTAL DIAS ESTADA', x0 + 65, y + 2.2, PT);
	drawValorBox(doc, x0 + 65, y + 6.5, 23, 6, dias, 9);
	drawCellBorder(doc, x0 + 90, y, W - 90, h1316);
	drawLabel(doc, '16 TIPO DE EGRESO', x0 + 91.5, y + 2.4, PT);
	{
		const leftX = x0 + 92;
		const rightX = x0 + 90 + (W - 90) * 0.52;
		const boxR = x0 + W - 4;
		const rowH16 = (h1316 - 5) / 3;
		const y0 = y + 5.5;
		const cb = 2.8;

		const opcionEgreso = (
			labelLines: string[],
			ox: number,
			oy: number,
			rightEdge: number,
			marked: boolean,
		) => {
			doc.setFont('helvetica', 'normal');
			doc.setFontSize(PC);
			doc.setTextColor(0);
			labelLines.forEach((ln, i) => doc.text(ln, ox, oy + i * 3.4));
			drawCheckbox(doc, rightEdge - cb, oy, cb, marked);
		};

		opcionEgreso(['Alta Medica'], leftX, y0, rightX - 4, tipoEgresoMarca === 1);
		opcionEgreso(['Traslado a Otro :', 'Establecimiento'], leftX, y0 + rowH16, rightX - 4, tipoEgresoMarca === 2);
		opcionEgreso(['Defuncion :'], rightX, y0, boxR, tipoEgresoMarca === 3);
		opcionEgreso(['Retiro Voluntario :'], rightX, y0 + rowH16, boxR, tipoEgresoMarca === 4);
		opcionEgreso(['Otro'], rightX, y0 + rowH16 * 2, boxR, tipoEgresoMarca === 5);
	}
	y += h1316;

	// 17
	const h17 = 13 * S;
	drawCellBorder(doc, x0, y, W - 30, h17);
	drawLabel(doc, '17 - DIAGNOSTICO PRINCIPAL AL EGRESO', x0 + 1, y + 2.4, PT);
	doc.setFont('helvetica', 'bold');
	doc.setFontSize(PT);
	const t17w = doc.getTextWidth('17 - DIAGNOSTICO PRINCIPAL AL EGRESO');
	drawLabel(
		doc,
		'(Causante primaria de la necesidad de tratamiento o investigacion)',
		x0 + 1 + t17w + 2,
		y + 2.4,
		PT,
		false,
	);
	drawValorBox(doc, x0 + 1, y + 4.5, W - 32, h17 - 5.8, dxDesc.toUpperCase(), 7);
	drawCellBorder(doc, x0 + W - 30, y, 30, h17);
	drawLabel(doc, 'CODIGOS', x0 + W - 29, y + 2.2, PT);
	drawDigitBoxes(doc, x0 + W - 28.5, y + 5.5, 5, 4.8, dxCod);
	y += h17;

	// 18
	const h18 = 9.5 * S;
	drawCellBorder(doc, x0, y, W - 30, h18);
	drawLabel(doc, '18 - OTROS DIAGNOSTICOS', x0 + 1, y + 2.2, PT);
	drawValorBox(doc, x0 + 1, y + 3.8, W - 32, h18 - 5, '', 7);
	drawCellBorder(doc, x0 + W - 30, y, 30, h18);
	drawLabel(doc, 'CODIGOS', x0 + W - 29, y + 2.2, PT);
	drawDigitBoxes(doc, x0 + W - 28.5, y + 4.2, 5, 4.8, '');
	y += h18;

	// 19 — título + NO/SI + leyenda en una sola línea (checkbox usa baseline)
	const h19 = 8.5 * S;
	drawCellBorder(doc, x0, y, W, h19);
	const y19 = y + 3.4;
	drawLabel(doc, '19 PROCEDIMIENTOS QUIRURGICOS Y OBSTETRICOS', x0 + 1, y19, PT);
	doc.setFont('helvetica', 'bold');
	doc.setFontSize(PT);
	let x19 = x0 + 1 + doc.getTextWidth('19 PROCEDIMIENTOS QUIRURGICOS Y OBSTETRICOS') + 3;
	drawLabel(doc, 'NO', x19, y19, PT, false);
	doc.setFont('helvetica', 'normal');
	doc.setFontSize(PT);
	x19 += doc.getTextWidth('NO') + 1.2;
	drawCheckbox(doc, x19, y19, 2.6);
	x19 += 4;
	drawLabel(doc, 'SI', x19, y19, PT, false);
	doc.setFont('helvetica', 'normal');
	doc.setFontSize(PT);
	x19 += doc.getTextWidth('SI') + 1.2;
	drawCheckbox(doc, x19, y19, 2.6);
	x19 += 4.2;
	drawLabel(doc, '(Especificar el o los Procedimientos)', x19, y19, PT, false);
	drawValorBox(doc, x0 + 2, y + 5, W - 4, h19 - 6, '', 6.5);
	y += h19;

	// 20 + 21
	const h2021 = 10 * S;
	const w21 = 42;
	drawCellBorder(doc, x0, y, W - w21, h2021);
	drawLabel(doc, '20 OTRAS CIRCUNSTANCIAS QUE PROLONGAN LA INTERNACION', x0 + 1.2, y + 2.4, PT);
	doc.setFont('helvetica', 'bold');
	doc.setFontSize(PT);
	const t20w = doc.getTextWidth('20 OTRAS CIRCUNSTANCIAS QUE PROLONGAN LA INTERNACION');
	drawLabel(
		doc,
		'(Caso Social o Judicial)',
		x0 + 1.2 + t20w + 2,
		y + 2.4,
		PT,
		false,
	);
	drawValorBox(doc, x0 + 1.2, y + 5.2, W - w21 - 2.4, h2021 - 6.5, '', 6.5);
	drawCellBorder(doc, x0 + W - w21, y, w21, h2021);
	{
		doc.setFont('helvetica', 'bold');
		doc.setFontSize(PT);
		doc.setTextColor(0);
		const lines21 = doc.splitTextToSize('21 DIAS DE ESTADIA POR OTRAS CIRCUNSTANCIAS', w21 - 2.5) as string[];
		doc.text(lines21.slice(0, 3), x0 + W - w21 + 1.2, y + 2.8, { lineHeightFactor: 1.15 });
		const digY = y + 2.8 + lines21.slice(0, 3).length * 3.2 + 1;
		drawDigitBoxes(doc, x0 + W - w21 + 2, Math.min(digY, y + h2021 - 5.5), 5, 4.2, '');
	}
	y += h2021;

	// 22 — tipografía con guiones (imagen oficial); col. 3 sin caja gris
	const h22 = 24 * S;
	drawCellBorder(doc, x0, y, W, h22);
	drawLabel(doc, '22 CAUSA EXTERNA DEL TRAUMATISMO, ENVENENAMIENTO Y OTROS EFECTOS ADVERSOS', x0 + 1.2, y + 2.4, PT);
	const colW = W / 3;
	doc.setDrawColor(0);
	doc.setLineWidth(0.25);
	doc.line(x0 + colW, y + 4.2, x0 + colW, y + h22);
	doc.line(x0 + colW * 2, y + 4.2, x0 + colW * 2, y + h22);
	const optStep = (h22 - 12) / 4;
	const right1 = x0 + colW - 3;
	const right2 = x0 + colW * 2 - 3;

	drawLabel(doc, '1. Producido por', x0 + 2.5, y + 6.2, PT);
	[
		{ label: 'Accidente', code: '1' },
		{ label: 'Lesion Autoinfligida', code: '2' },
		{ label: 'Agresion', code: '3' },
		{ label: 'Se Ignora', code: '4' },
	].forEach((o, i) =>
		drawOpcionConGuion(doc, o.label, o.code, x0 + 3, y + 10 + i * optStep, right1, false, PC),
	);

	drawLabel(doc, '2. Lugar donde Ocurrio', x0 + colW + 2.5, y + 6.2, PT);
	[
		{ label: 'Domicilio Particular', code: '1' },
		{ label: 'Via Publica', code: '2' },
		{ label: 'Lugar de Trabajo', code: '3' },
		{ label: 'Otro', code: '4' },
	].forEach((o, i) =>
		drawOpcionConGuion(doc, o.label, o.code, x0 + colW + 3, y + 10 + i * optStep, right2, false, PC),
	);

	drawLabel(doc, '3. Como se Produjo', x0 + colW * 2 + 2.5, y + 6.2, PT);
	{
		doc.setFont('helvetica', 'normal');
		doc.setFontSize(PT);
		doc.setTextColor(0);
		const comoTxt = doc.splitTextToSize(
			'Describir las circunstancias o situacion en que acontecio el hecho, por ejemplo: caida de un andamio, herido por arma de fuego, intoxicacion por agroquimicos, psicotropicos, etc.',
			colW - 4.5,
		) as string[];
		doc.text(comoTxt.slice(0, 7), x0 + colW * 2 + 2, y + 9.2, { lineHeightFactor: 1.2 });
	}
	drawDigitBoxes(doc, x0 + colW * 2 + 2, y + h22 - 5.2, 5, 4.2, '');
	y += h22;

	// Obstétrico — layout oficial MS (campos 23–30)
	drawLabel(doc, 'DATOS DEL EVENTO OBSTETRICO', x0, y + 2.8, PT, true);
	doc.setFont('helvetica', 'normal');
	doc.setFontSize(PT);
	doc.setTextColor(0);
	const obstTituloW = (() => {
		doc.setFont('helvetica', 'bold');
		doc.setFontSize(PT);
		return doc.getTextWidth('DATOS DEL EVENTO OBSTETRICO');
	})();
	drawLabel(
		doc,
		'(Incluido los del producto de la gestacion)',
		x0 + obstTituloW + 2.5,
		y + 2.8,
		PT,
		false,
	);
	y += 4.5;

	const h2325 = 14.5;
	const w23 = 78;
	const w24 = 40;
	const w25 = W - w23 - w24;
	const box = 3.8;
	const rowY = y + 7.2;
	const labelBase = rowY + box - 0.5;

	// 23 — Dia / Mes / Año alineados, sin cruzar el borde
	drawCellBorder(doc, x0, y, w23, h2325);
	drawLabel(doc, '23 FECHA TERMINACION DEL EMBARAZO', x0 + 1.2, y + 2.8, PT);
	{
		let cx = x0 + 2;
		drawLabel(doc, 'Dia', cx, labelBase, PT, false);
		doc.setFont('helvetica', 'normal');
		doc.setFontSize(PT);
		cx += doc.getTextWidth('Dia') + 1.2;
		drawDigitBoxes(doc, cx, rowY, 2, box, '');
		cx += 2 * box + 2.2;
		drawLabel(doc, 'Mes', cx, labelBase, PT, false);
		doc.setFont('helvetica', 'normal');
		doc.setFontSize(PT);
		cx += doc.getTextWidth('Mes') + 1.2;
		drawDigitBoxes(doc, cx, rowY, 2, box, '');
		cx += 2 * box + 2.2;
		drawLabel(doc, 'Año', cx, labelBase, PT, false);
		doc.setFont('helvetica', 'normal');
		doc.setFontSize(PT);
		cx += doc.getTextWidth('Año') + 1.2;
		drawDigitBoxes(doc, cx, rowY, 4, box, '');
	}

	// 24 — casillas + Semanas alineadas con la fila de 23
	drawCellBorder(doc, x0 + w23, y, w24, h2325);
	drawLabel(doc, '24 EDAD GESTACIONAL', x0 + w23 + 1.2, y + 2.8, PT);
	{
		const gx = x0 + w23 + 3;
		drawDigitBoxes(doc, gx, rowY, 2, box, '');
		drawLabel(doc, 'Semanas', gx + 2 * box + 2, labelBase, PT, false);
	}

	// 25 PARIDAD — casillas a la izquierda, texto a la derecha / debajo con tipografía legible
	drawCellBorder(doc, x0 + w23 + w24, y, w25, h2325);
	drawLabel(doc, '25 PARIDAD', x0 + w23 + w24 + 1.2, y + 2.8, PT);
	drawDigitBoxes(doc, x0 + w23 + w24 + 2, rowY, 2, box, '');
	{
		doc.setFont('helvetica', 'normal');
		doc.setFontSize(PT);
		doc.setTextColor(0);
		const parX = x0 + w23 + w24 + 2 + 2 * box + 2.5;
		const parW = w25 - (parX - (x0 + w23 + w24)) - 2;
		const parTxt = doc.splitTextToSize(
			'Total de nacimientos (vaginales o por cesarea) vivos o muertos, anteriores al presente',
			Math.max(parW, 28),
		) as string[];
		doc.text(parTxt.slice(0, 3), parX, rowY + 2.2, { lineHeightFactor: 1.2 });
	}
	y += h2325;

	// 26–30 — grilla completa 27–30 + firmas al pie (altura fija legible)
	const firmY = pageH - 16;
	const gapAntesFirmas = 10;
	const mid = x0 + 32;
	const tableW = x1 - mid;
	const footerNoteH = 3.6;
	const captionH = 4;
	const headH = 9;
	const rowsN = 5;
	const rowH = 4.2;
	const gridH = rowsN * rowH;
	const h2630 = captionH + headH + gridH + footerNoteH;

	const c27 = tableW * 0.24;
	const c28 = tableW * 0.26;
	const c29 = tableW * 0.23;
	const c30 = tableW - c27 - c28 - c29;
	const colXs = [mid, mid + c27, mid + c27 + c28, mid + c27 + c28 + c29, x1];
	const half28 = c28 / 2;
	const half29 = c29 / 2;
	const t30 = c30 / 3;
	const headTop = y + captionH;
	const gridTop = headTop + headH;
	const gridBottom = gridTop + gridH;
	const subSz = PT;

	drawCellBorder(doc, x0, y, mid - x0, h2630);
	drawCellBorder(doc, mid, y, tableW, h2630);

	drawLabel(doc, '26 TIPO DE PARTO', x0 + 1.5, y + 3.5, PT);
	drawOpcionConCasilla(doc, 'Simple', '1', x0 + 3, y + h2630 * 0.42, false, PC);
	drawOpcionConCasilla(doc, 'Multiple', '2', x0 + 3, y + h2630 * 0.68, false, PC);

	// Leyenda dentro del encuadre 27–30
	doc.setFont('helvetica', 'bold');
	doc.setFontSize(PS);
	doc.setTextColor(0);
	const renglonTxt = doc.splitTextToSize(
		'CADA RENGLON CORRESPONDE A UN PRODUCTO DEL EVENTO OBSTETRICO ACTUAL',
		tableW - 3,
	) as string[];
	doc.text(renglonTxt.slice(0, 1), mid + 1.2, y + 2.9);

	doc.setDrawColor(0);
	doc.setLineWidth(0.25);
	doc.line(mid, headTop, x1, headTop);

	// 27 — un solo título
	doc.setFont('helvetica', 'bold');
	doc.setFontSize(PT);
	doc.setTextColor(0);
	const pesoLines = doc.splitTextToSize('27 PESO AL NACER EN GRAMOS', c27 - 2.2) as string[];
	doc.text(pesoLines.slice(0, 3), colXs[0] + 1.1, headTop + 3.2, { lineHeightFactor: 1.15 });

	doc.setFont('helvetica', 'bold');
	doc.setFontSize(PT);
	doc.text('28 COND AL NACER', colXs[1] + 1, headTop + 3);
	doc.setFont('helvetica', 'normal');
	doc.setFontSize(subSz);
	doc.text('Nac. Vivo 1', colXs[1] + 1.1, headTop + 7.2);
	doc.text('Def. Fetal* 2', colXs[1] + half28 + 0.5, headTop + 7.2);

	doc.setFont('helvetica', 'bold');
	doc.setFontSize(PT);
	doc.text('29 TERMINACION', colXs[2] + 1, headTop + 3);
	doc.setFont('helvetica', 'normal');
	doc.setFontSize(subSz);
	doc.text('Vaginal 1', colXs[2] + 1.1, headTop + 7.2);
	doc.text('Cesarea 2', colXs[2] + half29 + 0.5, headTop + 7.2);

	doc.setFont('helvetica', 'bold');
	doc.setFontSize(PT);
	doc.text('30 SEXO', colXs[3] + 1, headTop + 3);
	doc.setFont('helvetica', 'normal');
	doc.setFontSize(subSz);
	doc.text('Masc. 1', colXs[3] + 0.5, headTop + 7.2);
	doc.text('Fem. 2', colXs[3] + t30 + 0.3, headTop + 7.2);
	doc.text('Indet. 3', colXs[3] + 2 * t30 + 0.2, headTop + 7.2);

	doc.setDrawColor(0);
	doc.setLineWidth(0.25);
	doc.line(mid, gridTop, x1, gridTop);
	doc.line(mid, gridBottom, x1, gridBottom);
	for (let i = 1; i < 4; i++) doc.line(colXs[i], headTop, colXs[i], gridBottom);
	doc.setLineWidth(0.15);
	doc.line(colXs[1] + half28, headTop + 4.8, colXs[1] + half28, gridBottom);
	doc.line(colXs[2] + half29, headTop + 4.8, colXs[2] + half29, gridBottom);
	doc.line(colXs[3] + t30, headTop + 4.8, colXs[3] + t30, gridBottom);
	doc.line(colXs[3] + 2 * t30, headTop + 4.8, colXs[3] + 2 * t30, gridBottom);

	for (let row = 1; row <= rowsN; row++) {
		const ry = gridTop + row * rowH;
		doc.setDrawColor(0);
		doc.setLineWidth(0.2);
		doc.line(mid, ry, x1, ry);
		doc.setFont('helvetica', 'bold');
		doc.setFontSize(6.5);
		doc.setTextColor(0);
		doc.text(String(row), mid + 1.2, ry - Math.max(1.1, rowH * 0.28));
	}

	// Nota de Def. Fetal* — dentro del encuadre, bajo la grilla (col. 27)
	drawLabel(doc, '* Incluye abortos', mid + 1.2, gridBottom + 2.5, PT, false);
	y += h2630;

	// Firmas debajo de la grilla completa
	const firmLineY = Math.min(Math.max(y + gapAntesFirmas, firmY), pageH - 12);
	doc.setDrawColor(0);
	doc.setLineWidth(0.3);
	doc.line(x0, firmLineY, x0 + 70, firmLineY);
	drawLabel(doc, 'Firma del Medico Interviniente', x0, firmLineY + 3.2, PT, false);
	doc.line(x0 + 100, firmLineY, x1, firmLineY);
	drawLabel(doc, 'Aclaracion', x0 + 100, firmLineY + 3.2, PT, false);
	drawLabel(
		doc,
		'Informacion protegida por ley 17622/68 Decreto 3110/70 - SECRETO ESTADISTICO',
		x0,
		pageH - 5,
		PS,
		false,
	);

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
	// Si no hay HC en ficha, usar documento (como antes en la franja meta).
	if (!patient.numeroHC && patient.numeroDocumento) {
		patient.numeroHC = patient.numeroDocumento;
	}
	const headerOpts: PDFHeaderOptions = {
		title: 'Informe de hospitalización',
		empresaInfo,
		patient,
		emittedAt: new Date(),
		patientSectionTitle: 'Datos del beneficiario',
		patientCamposExtra: { internacion: true, numeroHC: true, egreso: true, clasePaciente: true },
	};
	const r = new PdfBloques(doc);
	r.y = await drawDocumentHeader(doc, headerOpts);

	const fnacRaw = String(patient.fechaNacimiento || txt(p, 'FechaNacimiento') || '');
	const fIngresoIso = txt(a, 'FechaAdmision') || String(patient.fechaIngreso || '');
	const hIngreso = txt(a, 'HoraAdmision') || String(patient.horaIngreso || '');
	const edadIng = edadAlIngresoDetalle(fnacRaw, fIngresoIso, hIngreso);
	const fmtEdadCorta = (d: { años: string; meses: string }) =>
		d.años !== '—'
			? `${d.años} años${d.meses !== '0' && d.meses !== '—' ? ` ${d.meses} m` : ''}`
			: '';
	const edadAlIngresoTexto = fmtEdadCorta(edadIng) || '—';
	// Edad actual: siempre desde fecha de nacimiento → hoy (no usar Edad de BD: suele ser al ingreso)
	const hoy = new Date();
	const hoyIso = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;
	const ahoraHm = `${String(hoy.getHours()).padStart(2, '0')}:${String(hoy.getMinutes()).padStart(2, '0')}`;
	const edadActualDet = edadAlIngresoDetalle(fnacRaw, hoyIso, ahoraHm);
	const edadActualTexto = fmtEdadCorta(edadActualDet) || '—';

	const nombreResponsable = txt(a, 'DoctorAsistiendoNombre', 'DoctorAdmisorNombre');
	const matResponsable = txt(a, 'DoctorAsistiendoNombre')
		? txt(a, 'DoctorAsistiendoMatricula')
		: txt(a, 'DoctorAdmisorMatricula');
	const matCabecera = txt(a, 'DoctorCabeceraMatricula');

	const coberturaNombre =
		txt(a, 'CoberturaOS') || txt(p, 'CoberturaOS', 'CoberturaDescripcion') || String(patient.cobertura || '');
	const coberturaCodigo = txt(a, 'Cliente');
	const coberturaTexto = joinEspacio(coberturaCodigo, coberturaNombre) || '—';
	const nroAfiliado = txt(a, 'NumeroSSN') || String(patient.afiliado || '');
	const convenioCodigo = txt(a, 'Contrato');
	const convenioNombre = txt(a, 'ContratoDescripcion');
	const convenioTexto = joinEspacio(convenioCodigo, convenioNombre) || '—';
	const vigenciaDesde = fechaCorta(txt(a, 'ConvenioVigenciaDesde'));
	const vigenciaHasta = fechaCorta(txt(a, 'ConvenioVigenciaHasta'));
	const fechaVigencia =
		vigenciaDesde && vigenciaHasta
			? `${vigenciaDesde} a ${vigenciaHasta}`
			: vigenciaDesde || vigenciaHasta || '—';
	const hoyMid = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()).getTime();
	const desdeTs = parseFechaLocal(txt(a, 'ConvenioVigenciaDesde'))?.getTime() ?? null;
	const hastaTs = parseFechaLocal(txt(a, 'ConvenioVigenciaHasta'))?.getTime() ?? null;
	const convenioVigenteFlag =
		desdeTs != null && hoyMid >= desdeTs && (hastaTs == null || hoyMid <= hastaTs);
	const proveeRaw = txt(a, 'CoberturaProveeMedicamentos').toUpperCase();
	const proveeMedicamentos = ['S', 'SI', '1', 'Y', 'X', 'TRUE'].includes(proveeRaw);

	// Bloque mayor: datos filiatorios + cobertura (misma sección del informe).
	r.capitulo('Informe del paciente');
	r.campos([
		{ label: 'Apellido y nombres', valor: String(patient.nombre || '—') },
		{
			label: 'Documento',
			valor: joinEspacio(String(patient.tipoDocumento || 'DNI'), String(patient.numeroDocumento || '')),
		},
		{ label: 'Fecha de nacimiento', valor: fechaCorta(fnacRaw) || '—' },
		{ label: 'Edad actual', valor: edadActualTexto },
		{ label: 'Sexo', valor: String(patient.sexo || '—') },
		{ label: 'Estado civil', valor: estadoCivilTexto(p) },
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
	]);

	r.subtitulo('Cobertura');
	r.campos([{ label: 'Número afiliado', valor: nroAfiliado || '—' }]);
	r.y -= 3;
	r.campos([
		{ label: 'Razón social', valor: coberturaTexto },
		{ label: 'Convenio', valor: convenioTexto },
		{ label: 'Domicilio legal', valor: txt(a, 'CoberturaDomicilio') || '—' },
		{ label: 'Fecha de vigencia', valor: fechaVigencia },
		{ label: 'Teléfono', valor: txt(a, 'CoberturaTelefono') || '—' },
		{ label: 'Provincia', valor: txt(a, 'CoberturaProvincia') || '—' },
		{ label: 'e-mail', valor: txt(a, 'CoberturaEmail') || '—' },
	]);
	r.y -= 3;
	r.ensure(6);
	const yFlags = r.y;
	doc.setFont('helvetica', 'normal');
	doc.setFontSize(8.8);
	doc.setTextColor(...PDF_COLORS.muted);
	doc.text('Convenio vigente:', r.x0, yFlags);
	drawCheckbox(doc, r.x0 + doc.getTextWidth('Convenio vigente:') + 2, yFlags, 3.2, convenioVigenteFlag);
	const xProvee = r.x0 + r.width / 2;
	doc.setTextColor(...PDF_COLORS.muted);
	doc.text('Provee medicamentos:', xProvee, yFlags);
	drawCheckbox(doc, xProvee + doc.getTextWidth('Provee medicamentos:') + 2, yFlags, 3.2, proveeMedicamentos);
	r.y += 7;

	r.subtitulo('Médicos');
	r.campos([
		{ label: 'Médico responsable', valor: nombreResponsable || '—' },
		{ label: 'Nro. de matrícula', valor: matResponsable || '—' },
		{ label: 'Médico de cabecera', valor: txt(a, 'DoctorCabeceraNombre') || '—' },
		{ label: 'Nro. de matrícula', valor: matCabecera || '—' },
	]);

	const clasePacienteTexto =
		txt(a, 'ClasePacienteDescripcion', 'ClasePaciente') ||
		txt(p, 'ClasePacienteDescripcion', 'ClasePaciente') ||
		'—';
	const egresoDiagnostico = txt(a, 'FechaEgreso')
		? joinEspacio(fechaCorta(txt(a, 'FechaEgreso')), txt(a, 'HoraEgreso'))
		: '';
	const tipoEgresoTexto = txt(a, 'FechaEgreso')
		? txt(a, 'DisposicionEgresoDescripcion') || '—'
		: '';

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
	]);
	r.y -= 3;
	r.campos([
		{
			label: 'Ingreso',
			valor: joinEspacio(fechaCorta(txt(a, 'FechaAdmision')), txt(a, 'HoraAdmision')) || '—',
		},
		{ label: 'Clase de paciente', valor: clasePacienteTexto },
	]);
	r.y -= 3;
	r.campos([{ label: 'Edad al ingreso', valor: edadAlIngresoTexto }]);
	r.y -= 3;
	r.campos([
		{ label: 'Egreso', valor: egresoDiagnostico },
		{ label: 'Tipo de egreso', valor: tipoEgresoTexto },
	]);
	r.y -= 3;
	r.campos([{ label: 'Ubicación', valor: String(patient.ubicacion || '—') }]);

	const movimientos = Array.isArray(data.movimientos) ? [...data.movimientos] : [];
	const tsMovimiento = (m: Fila) => {
		const f = parseFechaLocal(
			txt(m, 'FechaAdmisionISO', 'FechaAdmision', 'FechaIngresoISO', 'FechaIngreso'),
		);
		if (!f) return Number.POSITIVE_INFINITY;
		const hm = String(txt(m, 'HoraAdmisionISO', 'HoraAdmision') || '').match(/(\d{1,2}):(\d{2})/);
		const h = hm ? Number(hm[1]) : 0;
		const min = hm ? Number(hm[2]) : 0;
		return new Date(f.getFullYear(), f.getMonth(), f.getDate(), h, min, 0).getTime();
	};
	// Clarion/API vienen DESC; el informe muestra el historial desde el primer ingreso.
	movimientos.sort((a, b) => tsMovimiento(a as Fila) - tsMovimiento(b as Fila));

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
			// Sector solo; debajo Ingreso | Egreso (sin el aire extra de un segundo bloque).
			r.campos([
				{
					label: 'Sector / cama',
					valor: joinEspacio(sector, cama && `Cama ${cama}`) || '—',
				},
			]);
			r.y -= 3;
			r.campos([
				{ label: 'Ingreso', valor: ingreso || '—' },
				{ label: 'Egreso', valor: egreso },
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
