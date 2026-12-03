'use client';

import { useEffect, useState } from 'react';
import {
	admissionSearchService,
	type ExportVisitaData,
} from '@/app/services/admissionSearchService';
import { obtenerInfoEmpresa } from '@/app/services/empresaService';
import { getPatientById } from '@/app/services/patientService';
import { localidadService } from '@/app/services/localidadService';
import { getProvincia, getProvincias } from '@/app/services/provincia.service';
import { getEstadosCiviles } from '@/app/services/estadoCivilService';
import PdfPreviewDialog from '@/app/components/pdf/PdfPreviewDialog';
import {
	buildInformeVisitaPdf,
	INFORME_VISITA_TITULOS,
	type InformeVisitaKind,
} from '@/app/utils/pdfInformesVisita';

type Props = {
	isOpen: boolean;
	onClose: () => void;
	numeroVisita: number | null;
	kind: InformeVisitaKind | null;
};

/** Código corto (número o letra) ≠ nombre de provincia. */
function esCodigoProvincia(v: string): boolean {
	const t = String(v || '').trim();
	if (!t) return true;
	if (/^\d+$/.test(t)) return true;
	// LetraProvincia suele ser 1–3 chars (p. ej. "C", "COR", "BUE")
	if (/^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]{1,3}$/.test(t)) return true;
	return false;
}

function nombreDesdeProvincia(p: unknown): string {
	if (!p || typeof p !== 'object') return '';
	const r = p as Record<string, unknown>;
	return String(r.Descripcion ?? r.descripcion ?? '').trim();
}

/** Resuelve el nombre completo de provincia desde id numérico o letra. */
async function resolverNombreProvincia(raw: string): Promise<string> {
	const v = String(raw || '').trim();
	if (!v) return '';
	if (!esCodigoProvincia(v)) return v;

	const num = Number(v);
	if (Number.isFinite(num) && num > 0) {
		const prov = await getProvincia(num).catch(() => null);
		const nombre = nombreDesdeProvincia(prov);
		if (nombre) return nombre;
	}

	const lista = await getProvincias().catch(() => []);
	const up = v.toUpperCase();
	const match = (Array.isArray(lista) ? lista : []).find((p) => {
		const r = p as unknown as Record<string, unknown>;
		return (
			String(r.Valor ?? '') === v ||
			String(r.LetraProvincia ?? r.letraProvincia ?? '')
				.trim()
				.toUpperCase() === up
		);
	});
	return nombreDesdeProvincia(match) || '';
}

/** La export de admisión no trae filiación; se completa con la ficha del paciente. */
async function enriquecerPaciente(data: ExportVisitaData): Promise<ExportVisitaData> {
	const base = (data.paciente ?? {}) as Record<string, unknown>;
	const adm = (data.admision ?? {}) as Record<string, unknown>;
	const idPac = Number(base.IdPaciente ?? adm.IdPaciente ?? 0);
	if (!Number.isFinite(idPac) || idPac <= 0) return data;

	try {
		const ficha = await getPatientById(idPac);
		const extra: Record<string, unknown> = {
			...base,
			ApellidoYNombre:
				ficha.ApellidoyNombre || base.ApellidoYNombre || adm.ApellidoYNombre,
			ApellidoyNombre: ficha.ApellidoyNombre,
			NumeroDocumento: ficha.NumeroDocumento ?? base.NumeroDocumento,
			TipoDocumento: ficha.TipoDocumento || base.TipoDocumento || 'DNI',
			FechaNacimiento: ficha.FechaNacimiento || base.FechaNacimiento,
			Domicilio: ficha.Domicilio || base.Domicilio,
			Sexo: ficha.Sexo || base.Sexo,
			SexoDescripcion: base.SexoDescripcion || ficha.Sexo,
			NumeroHC: ficha.NumeroHC || base.NumeroHC,
			NumeroSSN: ficha.nAfiliado || base.NumeroSSN,
			nAfiliado: ficha.nAfiliado,
			Nacionalidad: ficha.Nacionalidad || base.Nacionalidad,
			EstadoCivil: ficha.EstadoCivil || base.EstadoCivil,
			TelefonoParticular: ficha.TelefonoParticular,
			TelefonoNegocio: ficha.TelefonoNegocio ?? ficha.TelefonoCelular,
			NivelEstudios: ficha.NivelEstudios,
			NivelDeEstudios: ficha.NivelEstudios,
			SituacionLaboral: ficha.SituacionLaboral,
			Ocupacion: ficha.Ocupacion,
			ValorLocalidad: ficha.ValorLocalidad,
			Provincia: ficha.Provincia,
			CoberturaDescripcion: ficha.CoberturaDescripcion,
		};

		const valorLoc = String(ficha.ValorLocalidad ?? '').trim();
		let valorProvRaw = String(ficha.Provincia || '').trim();
		if (valorLoc && valorLoc !== '0') {
			const loc = await localidadService.getLocalidadByValor(valorLoc).catch(() => null);
			if (loc?.NombreLocalidad) {
				extra.LocalidadDescripcion = loc.NombreLocalidad;
				extra.NombreLocalidad = loc.NombreLocalidad;
			}
			if (loc?.ValorProvincia) valorProvRaw = String(loc.ValorProvincia).trim();
		}

		const nombreProv = await resolverNombreProvincia(valorProvRaw);
		if (nombreProv) {
			extra.ProvinciaDescripcion = nombreProv;
			extra.ProvinciaNombre = nombreProv;
		}

		const codigoCivil = String(extra.EstadoCivil || '').trim();
		if (codigoCivil) {
			if (codigoCivil.length > 2) {
				extra.EstadoCivilDescripcion = codigoCivil;
			} else {
				const lista = await getEstadosCiviles().catch(() => []);
				const up = codigoCivil.toUpperCase();
				const match = (Array.isArray(lista) ? lista : []).find(
					(ec) => String(ec.Valor ?? '').trim().toUpperCase() === up,
				);
				if (match?.Descripcion) extra.EstadoCivilDescripcion = String(match.Descripcion).trim();
			}
		}

		return { ...data, paciente: extra };
	} catch {
		return data;
	}
}

export default function AdmissionVisitaInformePdfModal({
	isOpen,
	onClose,
	numeroVisita,
	kind,
}: Props) {
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState('');
	const [previewUrl, setPreviewUrl] = useState<string | null>(null);
	const [fileName, setFileName] = useState('informe.pdf');

	useEffect(() => {
		if (!isOpen || !numeroVisita || !kind) {
			setPreviewUrl((prev) => {
				if (prev) URL.revokeObjectURL(prev);
				return null;
			});
			setError('');
			setBusy(false);
			return;
		}

		let cancel = false;
		let objectUrl: string | null = null;

		const run = async () => {
			setBusy(true);
			setError('');
			setPreviewUrl((prev) => {
				if (prev) URL.revokeObjectURL(prev);
				return null;
			});
			try {
				const [raw, empresaInfo] = await Promise.all([
					admissionSearchService.exportSelectivo(numeroVisita, {
						sections: ['admision', 'movimientos'],
						exportAll: true,
					}),
					obtenerInfoEmpresa().catch(() => null),
				]);
				if (cancel) return;
				const data = await enriquecerPaciente(raw);
				if (cancel) return;
				const built = await buildInformeVisitaPdf({
					kind,
					data,
					empresaInfo,
				});
				if (cancel) return;
				objectUrl = URL.createObjectURL(built.blob);
				setFileName(built.fileName);
				setPreviewUrl(objectUrl);
			} catch (e: unknown) {
				if (!cancel) {
					setError(e instanceof Error ? e.message : 'No se pudo generar el PDF');
				}
			} finally {
				if (!cancel) setBusy(false);
			}
		};

		void run();

		return () => {
			cancel = true;
			if (objectUrl) URL.revokeObjectURL(objectUrl);
		};
	}, [isOpen, numeroVisita, kind]);

	const titulo = kind ? INFORME_VISITA_TITULOS[kind] : 'Informe';

	return (
		<PdfPreviewDialog
			open={isOpen}
			onClose={onClose}
			title={`${titulo}${numeroVisita ? ` · Visita ${numeroVisita}` : ''}`}
			busy={busy}
			error={error}
			url={previewUrl}
			fileName={fileName}
		/>
	);
}
