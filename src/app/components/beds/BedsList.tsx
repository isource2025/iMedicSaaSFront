'use client';
import { useBedsManagement } from '../../hooks/useBedsManagement';
import { useState, useEffect, useRef } from 'react';
import NursingReportModal from '../nursing/NursingReportModal';
import LabResultsModal from './laboratorios/LabResultsModal';
import ModalEgresoPaciente from '../modals/ModalEgresoPaciente';
import ModalCambiarCama from '../modals/ModalCambiarCama';
import ModalAsignarCama from '../modals/ModalAsignarCama';
import ModalCambiarEstadoCama from '../modals/ModalCambiarEstadoCama';
import { usePermiso } from '../../hooks/usePermiso';
import AdjuntosModal from './adjuntos/AdjuntosModal';
import BedCard from './BedCard';
import BedFilters from './BedFilters';
import styles from './Bedslist.module.css';
import Loader from '../Loader/Loader';
import { useRouter, useSearchParams } from 'next/navigation';
import { Bed } from '../../types/beds';
import { setBedSnapshot } from '../../utils/bedSnapshotCache';
import { bedToHeaderSnapshot, type PatientHeaderSnapshot } from '../../utils/bedHeader';

const BedsList = () => {
	const router = useRouter();
	const searchParams = useSearchParams();
	const urlSector = searchParams.get('sector');
	const {
		beds,
		bedStates,
		sectors,
		serviciosMedicos,
		loading,
		error,
		filter,
		setFilter,
		sectorFilter,
		setSectorFilter,
		servicioFilter,
		setServicioFilter,
		searchTerm,
		setSearchTerm,
		tipoRecursoFilter,
		setTipoRecursoFilter,
		refreshBeds,
		autoRefresh,
		setAutoRefresh,
		refreshInterval,
		setRefreshInterval,
	} = useBedsManagement({
		enableAutoRefresh: true,
		refreshIntervalMs: 15_000,
		urlSector,
	});

	const [nursingModalOpen, setNursingModalOpen] = useState(false);
	const [labModalOpen, setLabModalOpen] = useState(false);
	const [egresoModalOpen, setEgresoModalOpen] = useState(false);
	const [cambiarCamaModalOpen, setCambiarCamaModalOpen] = useState(false);
	const [asignarCamaModalOpen, setAsignarCamaModalOpen] = useState(false);
	const [adjuntosModalOpen, setAdjuntosModalOpen] = useState(false);
	const [bedCambioEstado, setBedCambioEstado] = useState<Bed | null>(null);
	const { puede } = usePermiso();
	const puedeGestionarCamas = puede('INTERNACION.CAMAS.GESTIONAR');
	const [selectedBed, setSelectedBed] = useState<{
		numeroVisita: number;
		nombrePaciente: string;
		id: string;
		sector: string;
		header: PatientHeaderSnapshot | null;
		numeroCama?: string;
	} | null>(null);
	const [selectedSector, setSelectedSector] = useState<{
		id: string;
		valor: string;
		descripcion: string;
	} | null>(null);
	const [lastUpdateTime, setLastUpdateTime] = useState<number>(Date.now());
	const prevBedsSignatureRef = useRef<string | null>(null);

	useEffect(() => {
		const signature = JSON.stringify(
			(beds || []).map((b) => ({
				id: b.id,
				estado: b.estado,
				fechaIngreso: b.fechaIngreso,
				numeroVisita: b.numeroVisita,
			})),
		);
		if (prevBedsSignatureRef.current !== signature) {
			prevBedsSignatureRef.current = signature;
			setLastUpdateTime(Date.now());
		}
	}, [beds]);

	const handleRefreshBeds = () => {
		// Tras egreso/traslado/asignar: actualizar en silencio (sin Loader a pantalla completa).
		void refreshBeds({ silent: true });
		setLastUpdateTime(Date.now());
	};

	const pickSelected = (bed: Bed) => ({
		numeroVisita: bed.numeroVisita || bed.NumeroVisita || 0,
		nombrePaciente: bed.NombrePaciente || 'Paciente',
		id: bed.id || `${bed.sector}-${bed.numeroCama}`,
		sector: bed.sector,
		header: bedToHeaderSnapshot(bed),
		numeroCama: bed.numeroCama,
	});

	const handleNursingReport = (bed: Bed) => {
		if (!bed.numeroVisita || !bed.NombrePaciente) {
			console.warn('No hay datos suficientes para generar el parte de enfermería.');
			return;
		}
		setSelectedBed(pickSelected(bed));
		setNursingModalOpen(true);
	};

	const handleOpenAdjuntos = (bed: Bed) => {
		if (!bed.numeroVisita && !bed.NumeroVisita) {
			console.warn('No hay visita para abrir adjuntos.');
			return;
		}
		setSelectedBed(pickSelected(bed));
		setAdjuntosModalOpen(true);
	};

	const handleRecentIndications = (bedId: string) => {
		handleBedClick(bedId);
	};

	const handleChangeBed = (bedId: string, bedSector: string) => {
		const bed = beds.find((b) => b.id === bedId && b.sector === bedSector);
		const sectorInfo = sectors.find((sector) => sector.valor === bedSector);

		if (bed && bed.estado === 'ocupada' && bed.numeroVisita) {
			setSelectedBed(pickSelected(bed));
			setSelectedSector(sectorInfo || null);
			setCambiarCamaModalOpen(true);
		} else {
			console.warn('No se puede cambiar de cama a un paciente que no está ingresado');
		}
	};

	const handleChangeStatus = (bed: Bed) => {
		if (bed.estado === 'ocupada' || bed.numeroVisita || bed.tipoRecurso === 'insumos') return;
		setBedCambioEstado(bed);
	};

	const handleAssignPatient = (bed: Bed) => {
		if (bed.estado !== 'desocupada' || bed.tipoRecurso === 'insumos') return;

		setSelectedBed({
			numeroVisita: 0,
			nombrePaciente: '',
			id: bed.id,
			sector: bed.sector,
			header: null,
			numeroCama: bed.numeroCama,
		});
		setAsignarCamaModalOpen(true);
	};

	// Precarga el chunk de la ficha de cama en cuanto hay una cama ocupada en pantalla:
	// el click siguiente no espera la descarga del JS de /dashboard/beds/[id].
	const prefetchedRef = useRef(false);
	useEffect(() => {
		if (prefetchedRef.current) return;
		const ocupada = beds.find((bed) => bed.estado === 'ocupada');
		if (!ocupada) return;
		prefetchedRef.current = true;
		try {
			router.prefetch(`/dashboard/beds/${ocupada.id}`);
		} catch {
			/* prefetch es best-effort */
		}
	}, [beds, router]);

	const handleBedClick = (bedId: string, seccion?: string) => {
		const selected = beds.find((bed) => bed.id === bedId);
		if (selected && selected.estado === 'ocupada') {
			setBedSnapshot(selected);
			router.push(`/dashboard/beds/${bedId}${seccion ? `?seccion=${seccion}` : ''}`);
		}
	};

	const handleLabResults = (bedId: string) => {
		const bed = beds.find((item) => item.id === bedId);
		if (!bed || bed.estado !== 'ocupada' || !bed.numeroVisita) {
			console.warn('No hay datos suficientes para abrir resultados de laboratorio.');
			return;
		}
		setSelectedBed(pickSelected(bed));
		setLabModalOpen(true);
	};

	const handleDischarge = (bedId: string) => {
		const bed = beds.find((b) => b.id === bedId);
		if (bed && bed.estado === 'ocupada' && bed.numeroVisita) {
			setSelectedBed(pickSelected(bed));
			setEgresoModalOpen(true);
		} else {
			console.warn('No se puede iniciar el egreso para esta cama');
		}
	};

	return (
		<div className={styles.container}>
			<BedFilters
				placeHolder="Buscar por nombre, DNI, HC o admisión..."
				sectors={sectors}
				bedStates={bedStates}
				filter={filter}
				setFilter={setFilter}
				sectorFilter={sectorFilter}
				setSectorFilter={setSectorFilter}
				serviciosMedicos={(serviciosMedicos || []).filter(
					(s): s is string => typeof s === 'string',
				)}
				servicioFilter={servicioFilter}
				setServicioFilter={setServicioFilter}
				searchTerm={searchTerm}
				setSearchTerm={setSearchTerm}
				tipoRecursoFilter={tipoRecursoFilter}
				setTipoRecursoFilter={setTipoRecursoFilter}
				refreshBeds={handleRefreshBeds}
				autoRefresh={autoRefresh}
				setAutoRefresh={setAutoRefresh}
				refreshInterval={refreshInterval}
				setRefreshInterval={setRefreshInterval}
				lastUpdateTime={lastUpdateTime}
			/>
			{loading ? (
				<div style={{ position: 'relative', minHeight: '300px' }}>
					<Loader />
				</div>
			) : error ? (
				<div className={styles.errorState}>{error}</div>
			) : beds.length === 0 ? (
				<div className={styles.emptyState}>
					No se encontraron camas con los filtros seleccionados
				</div>
			) : (
				<div className={styles.bedsGrid}>
					{beds.map((bed) => (
						<BedCard
							key={bed.id}
							bed={bed}
							onNursingReport={handleNursingReport}
							onRecentIndications={() => handleRecentIndications(bed.id)}
							onOpenAdjuntos={() => handleOpenAdjuntos(bed)}
							onChangeBed={() => handleChangeBed(bed.id, bed.sector)}
							onBedClick={() => handleBedClick(bed.id)}
							onOpenSection={(id, seccion) => handleBedClick(id, seccion)}
							onLabResults={() => handleLabResults(bed.id)}
							onDischarge={() => handleDischarge(bed.id)}
							onAssignPatient={handleAssignPatient}
							onChangeStatus={puedeGestionarCamas ? handleChangeStatus : undefined}
						/>
					))}
				</div>
			)}
			{nursingModalOpen && selectedBed && (
				<NursingReportModal
					isOpen={nursingModalOpen}
					onClose={() => setNursingModalOpen(false)}
					numeroVisita={selectedBed.numeroVisita}
					nombrePaciente={selectedBed.nombrePaciente}
					header={selectedBed.header}
					bedSector={selectedBed.sector}
				/>
			)}

			{labModalOpen && selectedBed && (
				<LabResultsModal
					isOpen={labModalOpen}
					onClose={() => setLabModalOpen(false)}
					numeroVisita={selectedBed.numeroVisita}
					header={selectedBed.header}
				/>
			)}

			{egresoModalOpen && selectedBed && (
				<ModalEgresoPaciente
					isOpen={egresoModalOpen}
					onClose={() => setEgresoModalOpen(false)}
					onSuccess={handleRefreshBeds}
					numeroVisita={selectedBed.numeroVisita}
					bedId={selectedBed.numeroCama || selectedBed.id}
					bedSector={selectedBed.sector}
					header={selectedBed.header}
				/>
			)}

			{cambiarCamaModalOpen && selectedBed && (
				<ModalCambiarCama
					isOpen={cambiarCamaModalOpen}
					onClose={() => setCambiarCamaModalOpen(false)}
					onSuccess={handleRefreshBeds}
					numeroVisita={selectedBed.numeroVisita}
					bedId={selectedBed.numeroCama || selectedBed.id}
					bedSector={selectedBed.sector}
					sectorInfo={selectedSector}
					header={selectedBed.header}
				/>
			)}

			{adjuntosModalOpen && selectedBed?.numeroVisita ? (
				<AdjuntosModal
					numeroVisita={selectedBed.numeroVisita}
					isOpen={adjuntosModalOpen}
					onClose={() => setAdjuntosModalOpen(false)}
				/>
			) : null}

			{asignarCamaModalOpen && selectedBed && (
				<ModalAsignarCama
					isOpen={asignarCamaModalOpen}
					onClose={() => setAsignarCamaModalOpen(false)}
					onSuccess={handleRefreshBeds}
					bedId={selectedBed.id}
					bedSector={selectedBed.sector}
					numeroCama={selectedBed.numeroCama || selectedBed.id}
					clasePacienteDefault="I"
				/>
			)}

			{bedCambioEstado && (
				<ModalCambiarEstadoCama
					isOpen
					onClose={() => setBedCambioEstado(null)}
					onSuccess={handleRefreshBeds}
					bedId={bedCambioEstado.id}
					bedSector={bedCambioEstado.sector}
					numeroCama={bedCambioEstado.numeroCama}
					estadoActual={bedCambioEstado.valorEstadoOriginal || ''}
					estadoActualDescripcion={bedCambioEstado.estadoDescripcion}
					estados={bedStates}
				/>
			)}
		</div>
	);
};

export default BedsList;
