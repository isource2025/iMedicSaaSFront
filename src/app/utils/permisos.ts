/**
 * Matriz de permisos por rol — Fase 2.
 *
 * MODELO JERÁRQUICO: MODULO → SUBMODULO → ACCION
 * Códigos de permiso: 'MODULO.SUBMODULO.ACCION'
 *
 * IMPORTANTE: este archivo es la copia "frontend" de
 * `iMedicWSBack/src/utils/permisos.js`. Mantener ambos en sync.
 *
 * Roles definidos en imRoles (IDs fijos):
 *   1 = ADMIN (administrador del sistema),
 *   2 = MEDICO, 3 = ENFERMERO,
 *   4 = ADMINISTRATIVO (ver todo; gestiona pacientes; sin escritura clínica),
 *   5 = SUPER_ADMIN, 6 = CARGA_HC, 7 = PANEL_DATOS
 *
 * Un usuario puede tener varios roles: los permisos efectivos son la unión
 * de las plantillas (el login envía la lista en `permisos`).
 */

// ============================================================================
// Acciones canónicas
// ============================================================================
export const ACCIONES = {
	VER: 'VER',
	CREAR: 'CREAR',
	EDITAR: 'EDITAR',
	ELIMINAR: 'ELIMINAR',
	GESTIONAR: 'GESTIONAR',
	TRASLADAR: 'TRASLADAR',
	APLICAR: 'APLICAR',
	EXPORTAR: 'EXPORTAR',
	IMPRIMIR: 'IMPRIMIR',
	EDITAR_AJENOS: 'EDITAR_AJENOS',
	CERRAR: 'CERRAR',
	LLEGADA: 'LLEGADA',
	MARCAR_VISTO: 'MARCAR_VISTO',
	VER_TODOS: 'VER_TODOS',
	SOLO_PROPIA: 'SOLO_PROPIA',
	/** Solo admisiones de internación (I/H): reasignar imVisita.IDPACIENTE. */
	CAMBIAR_PACIENTE_INTERNACION: 'CAMBIAR_PACIENTE_INTERNACION',
} as const;

export type Accion = (typeof ACCIONES)[keyof typeof ACCIONES];

const CRUD: ReadonlyArray<Accion> = [ACCIONES.VER, ACCIONES.CREAR, ACCIONES.EDITAR, ACCIONES.ELIMINAR];

/** Agrupación visual/lógica dentro de Internación (matriz y plantillas). */
export type GrupoInternacion = 'operativa' | 'medica' | 'enfermeria' | 'documentacion';

export interface SubmoduloDef {
	id: string;
	label: string;
	path?: string;
	acciones: ReadonlyArray<Accion>;
	/** Solo Internación: operativa | médica | enfermería | documentación. */
	grupo?: GrupoInternacion;
}

export interface ModuloDef {
	id: string;
	label: string;
	path?: string;
	submodulos: ReadonlyArray<SubmoduloDef>;
}

export const ETIQUETA_GRUPO_INTERNACION: Record<GrupoInternacion, string> = {
	operativa: 'Operativa (camas / movimientos)',
	medica: 'Gestión médica',
	enfermeria: 'Gestión enfermería',
	documentacion: 'Documentación',
};

export type RolNombre = 'ADMIN' | 'MEDICO' | 'ENFERMERO' | 'ADMINISTRATIVO' | 'SUPER_ADMIN' | 'CARGA_HC' | 'PANEL_DATOS';

// ============================================================================
// Estructura de módulos (alineada con el sidebar)
// ============================================================================
export const MODULOS: ReadonlyArray<ModuloDef> = [
	{
		id: 'DASHBOARD',
		label: 'Inicio',
		path: '/dashboard',
		// Panel de control con métricas de la clínica. Solo está en la plantilla
		// ADMIN: para habilitárselo a otro rol, agregarle 'DASHBOARD.INICIO.VER'.
		submodulos: [
			{ id: 'INICIO', label: 'Inicio', path: '/dashboard', acciones: [ACCIONES.VER] },
		],
	},
	{
		id: 'TURNOS',
		label: 'Turnos',
		submodulos: [
			{
				id: 'AGENDA',
				label: 'Agenda',
				path: '/dashboard/turnos/agenda',
				acciones: [
					...CRUD,
					ACCIONES.LLEGADA,
					ACCIONES.CERRAR,
					ACCIONES.SOLO_PROPIA,
					ACCIONES.GESTIONAR,
				],
			},
			{ id: 'ADMIN',         label: 'Gestión de turnos', path: '/dashboard/turnos/admin',         acciones: [...CRUD, ACCIONES.GESTIONAR] },
			{ id: 'EXCEPCIONES',   label: 'Excepciones',       path: '/dashboard/turnos/excepciones',   acciones: [...CRUD] },
			{ id: 'CONFIGURACION', label: 'Configuración',     path: '/dashboard/turnos/configuracion', acciones: [ACCIONES.VER, ACCIONES.EDITAR, ACCIONES.GESTIONAR] },
			{ id: 'TABLA',         label: 'Tabla de Turnos',   path: '/dashboard/turnos/tabla',         acciones: [ACCIONES.VER, ACCIONES.EXPORTAR] },
			{ id: 'CONVERSACIONES', label: 'Conversaciones WhatsApp', path: '/dashboard/turnos/chats', acciones: [ACCIONES.VER] },
		],
	},
	{
		id: 'ADMISION',
		label: 'Admisión',
		submodulos: [
			{ id: 'PACIENTES', label: 'Pacientes',           path: '/dashboard/patients',         acciones: [...CRUD] },
			{ id: 'BUSQUEDA',  label: 'Consulta general de admisiones',   path: '/dashboard/admission/search', acciones: [ACCIONES.VER] },
			{
				id: 'NUEVA',
				label: 'Nueva Admisión',
				path: '/dashboard/admission/new',
				acciones: [ACCIONES.CREAR, ACCIONES.CAMBIAR_PACIENTE_INTERNACION],
			},
			{ id: 'TABLA',     label: 'Tabla de Admisiones', path: '/dashboard/admission/tables', acciones: [ACCIONES.VER, ACCIONES.EXPORTAR] },
		],
	},
	{
		id: 'INTERNACION',
		label: 'Internación',
		submodulos: [
			// —— Operativa ——
			{ id: 'CAMAS',       label: 'Gestión de Camas',     path: '/dashboard/beds',        acciones: [...CRUD, ACCIONES.GESTIONAR], grupo: 'operativa' },
			{ id: 'TABLA',       label: 'Tabla de Internación', path: '/dashboard/beds/tables', acciones: [ACCIONES.VER, ACCIONES.EXPORTAR], grupo: 'operativa' },
			// TRASLADAR = cambio/intercambio/asignación de cama.
			// GESTIONAR = egreso completo + editar último movimiento + trasladar.
			{ id: 'MOVIMIENTOS', label: 'Movimientos / traslados', acciones: [ACCIONES.VER, ACCIONES.TRASLADAR, ACCIONES.GESTIONAR], grupo: 'operativa' },

			// —— Gestión médica (sidebar) ——
			{ id: 'HISTORIA_CLINICA', label: 'Historia clínica',     acciones: [...CRUD], grupo: 'medica' },
			{ id: 'INDICACIONES',     label: 'Indicaciones médicas', acciones: [...CRUD, ACCIONES.APLICAR, ACCIONES.MARCAR_VISTO], grupo: 'medica' },
			{ id: 'EVOLUCIONES',      label: 'Evoluciones médicas',  acciones: [...CRUD], grupo: 'medica' },
			{ id: 'INTERCONSULTAS',   label: 'Interconsultas',       acciones: [...CRUD, ACCIONES.VER_TODOS], grupo: 'medica' },
			{ id: 'ESTUDIOS',         label: 'Pedidos de estudios (bandeja / responder)', acciones: [...CRUD, ACCIONES.VER_TODOS], grupo: 'medica' },
			{ id: 'PROTOCOLOS',       label: 'Protocolos',           acciones: [...CRUD], grupo: 'medica' },
			{ id: 'PROCEDIMIENTOS',   label: 'Procedimientos',       acciones: [...CRUD], grupo: 'medica' },
			{ id: 'EPICRISIS',        label: 'Epicrisis',            acciones: [...CRUD, ACCIONES.IMPRIMIR], grupo: 'medica' },
			// Historial de cambios de la HC. Solo lectura; reservado a ADMIN (excluido de ADMINISTRATIVO).
			{ id: 'AUDITORIA_HC',     label: 'Auditoría de historia clínica', acciones: [ACCIONES.VER], grupo: 'medica' },
			{ id: 'REGISTROS',        label: 'Modificar registros de otro profesional', acciones: [ACCIONES.EDITAR_AJENOS], grupo: 'medica' },

			// —— Gestión enfermería (sidebar) ——
			{ id: 'EVOLUCION_ENFERMERIA', label: 'Evolución de enfermería',    acciones: [...CRUD], grupo: 'enfermeria' },
			{ id: 'SIGNOS_VITALES',       label: 'Controles / signos vitales', acciones: [...CRUD], grupo: 'enfermeria' },
			{ id: 'MEDICACION',           label: 'Medicación suministrada',    acciones: [...CRUD], grupo: 'enfermeria' },
			{ id: 'DIETA',                label: 'Dietas',                     acciones: [...CRUD], grupo: 'enfermeria' },
			{ id: 'BALANCE_HIDRICO',      label: 'Balance hídrico',            acciones: [...CRUD], grupo: 'enfermeria' },
			{ id: 'INSUMOS',              label: 'Insumos',                    acciones: [...CRUD], grupo: 'enfermeria' },
			// Override de autoría solo en secciones de enfermería (no habilita editar lo médico).
			{ id: 'REGISTROS_ENFERMERIA', label: 'Modificar registros de otro profesional', acciones: [ACCIONES.EDITAR_AJENOS], grupo: 'enfermeria' },

			// —— Documentación ——
			{ id: 'ADJUNTOS', label: 'Adjuntos', acciones: [...CRUD], grupo: 'documentacion' },
		],
	},
	{
		id: 'FACTURACION',
		label: 'Facturación',
		submodulos: [
			{ id: 'CONVENIOS',     label: 'Convenios',     path: '/dashboard/billing/convenios',     acciones: [...CRUD] },
			{ id: 'RENDICIONES',   label: 'Rendiciones',   path: '/dashboard/billing/rendiciones',   acciones: [...CRUD, ACCIONES.EXPORTAR, ACCIONES.GESTIONAR] },
			{ id: 'LIQUIDACIONES', label: 'Liquidaciones', path: '/dashboard/billing/liquidaciones', acciones: [...CRUD, ACCIONES.GESTIONAR] },
			{ id: 'PRACTICAS',     label: 'Prácticas',                                                acciones: [...CRUD] },
			{ id: 'TABLA',         label: 'Tabla de Facturación', path: '/dashboard/billing/tables', acciones: [ACCIONES.VER, ACCIONES.EXPORTAR] },
		],
	},
	{
		id: 'ALMACEN',
		label: 'Almacén',
		submodulos: [
			{ id: 'PRODUCTOS', label: 'Productos', path: '/dashboard/almacen/productos', acciones: [...CRUD, ACCIONES.EXPORTAR] },
			{ id: 'REMITOS',   label: 'Remitos',   path: '/dashboard/almacen/remitos',   acciones: [...CRUD] },
			// GESTIONAR = ajustes de cantidad (comprobante AJU + Stock_Mov).
			{ id: 'STOCK', label: 'Stock', path: '/dashboard/almacen/stock', acciones: [...CRUD, ACCIONES.GESTIONAR, ACCIONES.EXPORTAR] },
			{
				id: 'PROVEEDORES',
				label: 'Proveedores',
				path: '/dashboard/almacen/proveedores',
				acciones: [...CRUD, ACCIONES.EXPORTAR],
			},
			// Circuito imAlmacén (solicitudes → órdenes → actas).
			{ id: 'ARTICULOS',   label: 'Artículos',             acciones: [ACCIONES.VER, ACCIONES.CREAR, ACCIONES.EDITAR] },
			{ id: 'MOVIMIENTOS', label: 'Movimientos',           acciones: [ACCIONES.VER] },
			{ id: 'CONFIG',      label: 'Configuración almacén', acciones: [ACCIONES.VER, ACCIONES.EDITAR] },
			{ id: 'SOLICITUDES', label: 'Solicitudes de provisión', acciones: [ACCIONES.VER, ACCIONES.CREAR, ACCIONES.EDITAR, ACCIONES.GESTIONAR] },
			{ id: 'ORDENES',     label: 'Órdenes de provisión',  acciones: [ACCIONES.VER, ACCIONES.CREAR] },
			{ id: 'ACTAS',       label: 'Actas de recepción',    acciones: [ACCIONES.VER, ACCIONES.CREAR] },
		],
	},
	{
		id: 'REPORTES',
		label: 'Reportes',
		submodulos: [
			{ id: 'ESTADISTICAS', label: 'Estadísticas', path: '/dashboard/reports/estadisticas', acciones: [ACCIONES.VER, ACCIONES.EXPORTAR] },
			{ id: 'FACTURACION',  label: 'Facturación',  path: '/dashboard/reports/facturacion',  acciones: [ACCIONES.VER, ACCIONES.EXPORTAR] },
			{ id: 'OCUPACION',    label: 'Ocupación',    path: '/dashboard/reports/ocupacion',    acciones: [ACCIONES.VER, ACCIONES.EXPORTAR] },
		],
	},
	{
		id: 'CONFIGURACION',
		label: 'Configuración',
		submodulos: [
			{ id: 'PERSONAL', label: 'Personal', path: '/dashboard/personal', acciones: [...CRUD, ACCIONES.GESTIONAR] },
			// Matriz de permisos: sólo ADMIN y SUPER_ADMIN (plantillas generadas).
			{ id: 'ROLES', label: 'Matriz de permisos', path: '/dashboard/configuracion/permisos', acciones: [...CRUD] },
			{ id: 'INSTITUCION', label: 'Institución', path: '/dashboard/configuracion/institucion', acciones: [ACCIONES.VER, ACCIONES.EDITAR] },
			{ id: 'OPCGRD', label: 'Opciones de grilla', acciones: [...CRUD] },
		],
	},
	{
		id: 'ASISTENTE',
		label: 'Asistente',
		submodulos: [
			{ id: 'SQL', label: 'Consultas SQL de solo lectura', acciones: [ACCIONES.VER] },
		],
	},
	{
		id: 'PLATAFORMA',
		label: 'Plataforma',
		submodulos: [
			{ id: 'PANEL', label: 'Panel', path: '/dashboard/super-admin', acciones: [ACCIONES.VER] },
			{ id: 'EMPRESAS', label: 'Empresas', path: '/dashboard/super-admin/empresas', acciones: [...CRUD, ACCIONES.GESTIONAR] },
			{ id: 'USUARIOS', label: 'Usuarios', path: '/dashboard/super-admin/usuarios', acciones: [ACCIONES.VER, ACCIONES.GESTIONAR] },
			{ id: 'ONBOARDING', label: 'Alta de empresa', path: '/dashboard/super-admin/alta', acciones: [ACCIONES.VER, ACCIONES.GESTIONAR] },
			{ id: 'COBRANZA', label: 'Cobranza', path: '/dashboard/super-admin/cobranza', acciones: [ACCIONES.VER, ACCIONES.GESTIONAR, ACCIONES.EXPORTAR] },
			{ id: 'CONFIG', label: 'Configuración', path: '/dashboard/super-admin/configuracion', acciones: [ACCIONES.VER, ACCIONES.GESTIONAR] },
			{ id: 'SEGURIDAD', label: 'Seguridad', path: '/dashboard/super-admin/seguridad', acciones: [ACCIONES.VER, ACCIONES.GESTIONAR] },
			{ id: 'ANALITICA', label: 'Analítica', path: '/dashboard/super-admin/analitica', acciones: [ACCIONES.VER, ACCIONES.EXPORTAR] },
			{ id: 'CHATS_IA', label: 'Chats IA', path: '/dashboard/super-admin/chats-ia', acciones: [ACCIONES.VER] },
		],
	},
	{
		id: 'USUARIO',
		label: 'Mi Perfil',
		submodulos: [
			{ id: 'PERFIL',     label: 'Mi Perfil',     path: '/dashboard/profile', acciones: [ACCIONES.VER] },
			{ id: 'PRODUCCION', label: 'Mi Producción',                              acciones: [ACCIONES.VER, ACCIONES.EXPORTAR] },
		],
	},
] as const;

function _todas(modId: string, subId: string): string[] {
	const mod = MODULOS.find((m) => m.id === modId);
	if (!mod) return [];
	const sub = mod.submodulos.find((s) => s.id === subId);
	if (!sub) return [];
	return sub.acciones.map((a) => `${modId}.${subId}.${a}`);
}

/** Solo VER en los submódulos del módulo que lo exponen, menos los excluidos. */
function _soloVer(modId: string, excluir: string[] = []): string[] {
	const mod = MODULOS.find((m) => m.id === modId);
	if (!mod) return [];
	return mod.submodulos
		.filter((s) => s.acciones.includes(ACCIONES.VER) && !excluir.includes(s.id))
		.map((s) => `${modId}.${s.id}.${ACCIONES.VER}`);
}

/** Solo VER de un grupo de Internación (médica / enfermería / …). */
function _soloVerGrupo(grupo: GrupoInternacion, excluir: string[] = []): string[] {
	const mod = MODULOS.find((m) => m.id === 'INTERNACION');
	if (!mod) return [];
	return mod.submodulos
		.filter(
			(s) =>
				s.grupo === grupo &&
				s.acciones.includes(ACCIONES.VER) &&
				!excluir.includes(s.id),
		)
		.map((s) => `INTERNACION.${s.id}.${ACCIONES.VER}`);
}

/** Códigos VER de Gestión médica (sin auditoría salvo que se pida). */
export function verGestionMedica(excluir: string[] = ['AUDITORIA_HC']): string[] {
	return _soloVerGrupo('medica', excluir);
}

/** Códigos VER de Gestión enfermería. */
export function verGestionEnfermeria(): string[] {
	return _soloVerGrupo('enfermeria');
}

// ============================================================================
// Plantillas por rol
// ============================================================================
export const PLANTILLAS: Record<RolNombre, ReadonlyArray<string>> = {
	ADMIN: MODULOS.filter((m) => m.id !== 'PLATAFORMA').flatMap((m) =>
		m.submodulos.flatMap((s) => s.acciones.map((a) => `${m.id}.${s.id}.${a}`)),
	),

	SUPER_ADMIN: MODULOS.flatMap((m) =>
		m.submodulos.flatMap((s) => s.acciones.map((a) => `${m.id}.${s.id}.${a}`)),
	),

	MEDICO: [
		// Agenda propia
		'TURNOS.AGENDA.VER',
		'TURNOS.AGENDA.CREAR',
		'TURNOS.AGENDA.EDITAR',
		'TURNOS.AGENDA.ELIMINAR',
		'TURNOS.AGENDA.LLEGADA',
		'TURNOS.AGENDA.CERRAR',
		'TURNOS.AGENDA.SOLO_PROPIA',
		'TURNOS.EXCEPCIONES.VER',
		'TURNOS.EXCEPCIONES.CREAR',
		'TURNOS.EXCEPCIONES.EDITAR',
		'TURNOS.EXCEPCIONES.ELIMINAR',
		'TURNOS.CONFIGURACION.VER',
		'TURNOS.TABLA.VER',

		'ADMISION.PACIENTES.VER',
		'ADMISION.PACIENTES.CREAR',
		'ADMISION.PACIENTES.EDITAR',
		'ADMISION.BUSQUEDA.VER',
		'ADMISION.TABLA.VER',

		'INTERNACION.CAMAS.VER',
		'INTERNACION.CAMAS.GESTIONAR',
		'INTERNACION.TABLA.VER',
		..._todas('INTERNACION', 'HISTORIA_CLINICA'),
		// Médico: crea, edita y elimina indicaciones, pero NO las aplica (eso es enfermería)
		'INTERNACION.INDICACIONES.VER',
		'INTERNACION.INDICACIONES.CREAR',
		'INTERNACION.INDICACIONES.EDITAR',
		'INTERNACION.INDICACIONES.ELIMINAR',
		..._todas('INTERNACION', 'EVOLUCIONES'),
		'INTERNACION.INTERCONSULTAS.VER',
		'INTERNACION.INTERCONSULTAS.CREAR',
		'INTERNACION.INTERCONSULTAS.EDITAR',
		'INTERNACION.INTERCONSULTAS.ELIMINAR',
		'INTERNACION.ESTUDIOS.VER',
		'INTERNACION.ESTUDIOS.CREAR',
		'INTERNACION.ESTUDIOS.EDITAR',
		'INTERNACION.ESTUDIOS.ELIMINAR',
		..._todas('INTERNACION', 'PROTOCOLOS'),
		..._todas('INTERNACION', 'PROCEDIMIENTOS'),
		..._todas('INTERNACION', 'EPICRISIS'),
		'INTERNACION.MOVIMIENTOS.VER',
		'INTERNACION.MOVIMIENTOS.TRASLADAR',
		'INTERNACION.MOVIMIENTOS.GESTIONAR',
		'INTERNACION.EVOLUCION_ENFERMERIA.VER',
		'INTERNACION.SIGNOS_VITALES.VER',
		'INTERNACION.MEDICACION.VER',
		'INTERNACION.DIETA.VER',
		'INTERNACION.BALANCE_HIDRICO.VER',
		'INTERNACION.INSUMOS.VER',
		'INTERNACION.ADJUNTOS.VER',
		'INTERNACION.ADJUNTOS.CREAR',
		'INTERNACION.ADJUNTOS.EDITAR',
		'INTERNACION.ADJUNTOS.ELIMINAR',

		'FACTURACION.PRACTICAS.VER',
		'FACTURACION.PRACTICAS.CREAR',

		'REPORTES.ESTADISTICAS.VER',
		'REPORTES.OCUPACION.VER',

		'USUARIO.PERFIL.VER',
		'USUARIO.PRODUCCION.VER',
		'USUARIO.PRODUCCION.EXPORTAR',

		'ASISTENTE.SQL.VER',
	],

	ENFERMERO: [
		'ADMISION.PACIENTES.VER',
		'ADMISION.BUSQUEDA.VER',

		'INTERNACION.CAMAS.VER',
		'INTERNACION.CAMAS.GESTIONAR',
		'INTERNACION.HISTORIA_CLINICA.VER',
		'INTERNACION.INDICACIONES.VER',
		'INTERNACION.INDICACIONES.APLICAR',
		'INTERNACION.INDICACIONES.MARCAR_VISTO',
		'INTERNACION.EVOLUCIONES.VER',
		'INTERNACION.INTERCONSULTAS.VER',
		'INTERNACION.ESTUDIOS.VER',
		'INTERNACION.PROTOCOLOS.VER',
		'INTERNACION.PROCEDIMIENTOS.VER',
		'INTERNACION.EPICRISIS.VER',
		'INTERNACION.MOVIMIENTOS.VER',
		'INTERNACION.MOVIMIENTOS.TRASLADAR',
		..._todas('INTERNACION', 'EVOLUCION_ENFERMERIA'),
		..._todas('INTERNACION', 'SIGNOS_VITALES'),
		..._todas('INTERNACION', 'MEDICACION'),
		..._todas('INTERNACION', 'DIETA'),
		..._todas('INTERNACION', 'BALANCE_HIDRICO'),
		..._todas('INTERNACION', 'INSUMOS'),
		'INTERNACION.ADJUNTOS.VER',
		'INTERNACION.ADJUNTOS.CREAR',
		'INTERNACION.ADJUNTOS.EDITAR',
		'INTERNACION.ADJUNTOS.ELIMINAR',

		'REPORTES.OCUPACION.VER',

		'USUARIO.PERFIL.VER',
	],

	/**
	 * ADMINISTRATIVO — ve todo (incl. clínica), gestiona pacientes/admisiones/camas/agenda.
	 * Internación: VER operativa + médica + enfermería + documentación (sin escritura clínica).
	 * Distinto de ADMIN.
	 */
	ADMINISTRATIVO: [
		..._soloVer('TURNOS'),
		..._soloVer('ADMISION'),
		..._soloVerGrupo('operativa'),
		...verGestionMedica(['AUDITORIA_HC']),
		...verGestionEnfermeria(),
		..._soloVerGrupo('documentacion'),
		..._soloVer('FACTURACION'),
		// Almacén operativo: catálogo y remitos (sin escritura clínica).
		..._todas('ALMACEN', 'PRODUCTOS'),
		..._todas('ALMACEN', 'REMITOS'),
		'ALMACEN.STOCK.VER',
		'ALMACEN.STOCK.EXPORTAR',
		'ALMACEN.PROVEEDORES.VER',
		'ALMACEN.PROVEEDORES.EXPORTAR',
		// Reportes → Facturación (producción del hospital) muestra montos por
		// profesional y cobertura: queda reservado a ADMIN.
		..._soloVer('REPORTES', ['FACTURACION']),
		'CONFIGURACION.PERSONAL.VER',

		// Gestión de pacientes / admisión
		..._todas('ADMISION', 'PACIENTES'),
		'ADMISION.NUEVA.CREAR',
		'ADMISION.NUEVA.CAMBIAR_PACIENTE_INTERNACION',
		'ADMISION.TABLA.EXPORTAR',

		// Flujo de internación (cama / traslado), no clínica
		'INTERNACION.CAMAS.CREAR',
		'INTERNACION.CAMAS.EDITAR',
		'INTERNACION.CAMAS.ELIMINAR',
		'INTERNACION.CAMAS.GESTIONAR',
		'INTERNACION.MOVIMIENTOS.TRASLADAR',
		'INTERNACION.MOVIMIENTOS.GESTIONAR',
		'INTERNACION.TABLA.EXPORTAR',

		// Agenda de turnos (citas del paciente)
		'TURNOS.AGENDA.CREAR',
		'TURNOS.AGENDA.EDITAR',
		'TURNOS.AGENDA.ELIMINAR',
		'TURNOS.AGENDA.LLEGADA',
		'TURNOS.AGENDA.CERRAR',
		'TURNOS.AGENDA.GESTIONAR',
		'TURNOS.CONVERSACIONES.VER',
		'TURNOS.TABLA.EXPORTAR',

		// Importar el Excel de liquidación de la obra social: es tarea
		// administrativa, aunque el resto de Facturación sea solo lectura.
		'FACTURACION.LIQUIDACIONES.GESTIONAR',

		'USUARIO.PERFIL.VER',
	],

	/** Código interno: CARGA_HC — "Carga de adjunto". Bandeja de estudios para adjuntar resultados. */
	CARGA_HC: [
		'ADMISION.PACIENTES.VER',
		'ADMISION.BUSQUEDA.VER',
		'ADMISION.TABLA.VER',

		'INTERNACION.CAMAS.VER',
		'INTERNACION.CAMAS.GESTIONAR',
		'INTERNACION.ESTUDIOS.VER',
		'INTERNACION.ESTUDIOS.CREAR',
		'INTERNACION.ADJUNTOS.VER',
		'INTERNACION.ADJUNTOS.CREAR',
		'INTERNACION.ADJUNTOS.EDITAR',
		'INTERNACION.ADJUNTOS.ELIMINAR',

		'USUARIO.PERFIL.VER',
	],

	/** Código interno: PANEL_DATOS — "Panel de datos". Solo panel de control; sumable a otro rol. */
	PANEL_DATOS: [
		'DASHBOARD.INICIO.VER',
		'USUARIO.PERFIL.VER',
	],
};

// ============================================================================
// Helpers
// ============================================================================

function nombreRol(rol: { nombre?: string } | string | null | undefined): RolNombre | null {
	if (!rol) return null;
	const n = typeof rol === 'string' ? rol : rol.nombre || '';
	const up = String(n).trim().toUpperCase();
	if (
		up === 'ADMIN' ||
		up === 'MEDICO' ||
		up === 'ENFERMERO' ||
		up === 'ADMINISTRATIVO' ||
		up === 'SUPER_ADMIN' ||
		up === 'CARGA_HC' ||
		up === 'PANEL_DATOS'
	) {
		return up as RolNombre;
	}
	return null;
}

/** Rótulos visibles de roles de sistema (código interno → etiqueta). */
const ETIQUETA_ROL_SISTEMA: Record<string, string> = {
	MEDICO: 'Médico',
	ENFERMERO: 'Enfermería',
	ADMINISTRATIVO: 'Administrativo',
	CARGA_HC: 'Carga de adjunto',
	PANEL_DATOS: 'Panel de datos',
};

/** Etiqueta de catálogo (Personal / Super Admin / Matriz de permisos). */
export function etiquetaRol(
	rol: { nombre?: string; descripcion?: string } | string | null | undefined,
): string {
	if (!rol) return '';
	const nombre = typeof rol === 'string' ? rol : String(rol.nombre || '');
	const descripcion = typeof rol === 'string' ? '' : String(rol.descripcion || '').trim();
	const normalizar = (s: string) =>
		String(s || '')
			.trim()
			.toUpperCase()
			.replace(/\s+/g, '_');
	const clave = normalizar(nombre);
	if (clave && ETIQUETA_ROL_SISTEMA[clave]) return ETIQUETA_ROL_SISTEMA[clave];

	const esCargaHc = (s: string) => {
		const n = normalizar(s);
		return n === 'CARGA_HC' || n === 'CARGAHC';
	};
	const esPanelDatos = (s: string) => {
		const n = normalizar(s);
		return n === 'PANEL_DATOS' || n === 'PANELDATOS';
	};
	if (esCargaHc(nombre) || esCargaHc(descripcion) || /^carga\s*hc$/i.test(nombre) || /^carga\s*hc$/i.test(descripcion)) {
		return ETIQUETA_ROL_SISTEMA.CARGA_HC;
	}
	if (
		esPanelDatos(nombre) ||
		esPanelDatos(descripcion) ||
		/^panel\s*de\s*datos$/i.test(nombre) ||
		/^panel\s*de\s*datos$/i.test(descripcion)
	) {
		return ETIQUETA_ROL_SISTEMA.PANEL_DATOS;
	}
	if (/^enfermer[ií]a$/i.test(descripcion) || /^enfermero$/i.test(descripcion)) {
		return ETIQUETA_ROL_SISTEMA.ENFERMERO;
	}
	if (/^m[eé]dico$/i.test(descripcion)) {
		return ETIQUETA_ROL_SISTEMA.MEDICO;
	}
	return descripcion || nombre.trim();
}

/**
 * Lista de permisos efectivos del usuario.
 *
 * Si `permisosUsuario` viene del servidor (array, aunque vacío), es la fuente
 * de verdad: ya incluye unión de roles + grants − denies. No se re-mezcla la
 * plantilla local (si no, un DENY del servidor reaparecería en el cliente).
 *
 * Sin lista del servidor (`null`/`undefined`), se usa la plantilla hardcoded
 * del nombre de rol (compat / pantallas que sólo conocen el rol).
 */
export function permisosDeRol(
	rol: { nombre?: string } | string | null | undefined,
	permisosUsuario?: ReadonlyArray<string> | null,
): ReadonlyArray<string> {
	if (Array.isArray(permisosUsuario)) {
		return [...permisosUsuario];
	}
	const n = nombreRol(rol);
	return n ? [...PLANTILLAS[n]] : [];
}

/** ¿Tiene el rol/permisos el código indicado? Acepta verificación parcial. */
export function tienePermiso(
	rol: { nombre?: string } | string | null | undefined,
	codigo: string,
	permisosUsuario?: ReadonlyArray<string> | null,
): boolean {
	if (!codigo) return false;
	const lista = permisosDeRol(rol, permisosUsuario);
	const c = String(codigo);
	if (lista.includes(c)) return true;
	const dots = (c.match(/\./g) || []).length;
	if (dots < 2) {
		const prefijo = c + '.';
		return lista.some((p) => p.startsWith(prefijo));
	}
	return false;
}

export function tieneAccesoAModulo(
	rol: { nombre?: string } | string | null | undefined,
	idModulo: string,
	permisosUsuario?: ReadonlyArray<string> | null,
): boolean {
	const prefijo = `${String(idModulo).toUpperCase()}.`;
	return permisosDeRol(rol, permisosUsuario).some((p) => p.startsWith(prefijo));
}

export function tieneAccesoASubmodulo(
	rol: { nombre?: string } | string | null | undefined,
	idModulo: string,
	idSubmodulo: string,
	permisosUsuario?: ReadonlyArray<string> | null,
): boolean {
	const prefijo = `${String(idModulo).toUpperCase()}.${String(idSubmodulo).toUpperCase()}.`;
	return permisosDeRol(rol, permisosUsuario).some((p) => p.startsWith(prefijo));
}

/**
 * Inbox WhatsApp (Conversaciones): permiso dedicado TURNOS.CONVERSACIONES.VER.
 * @deprecated Preferí `puede('TURNOS.CONVERSACIONES.VER')` / usePermiso.
 */
export function rolTieneAccesoConversaciones(
	_nombreRol?: string | null,
	permisosUsuario?: ReadonlyArray<string> | null,
): boolean {
	if (Array.isArray(permisosUsuario)) {
		return permisosUsuario.includes('TURNOS.CONVERSACIONES.VER');
	}
	return false;
}

/** Árbol MODULOS filtrado a lo que el rol/permisos pueden ver. */
export function modulosVisibles(
	rol: { nombre?: string } | string | null | undefined,
	permisosUsuario?: ReadonlyArray<string> | null,
): ModuloDef[] {
	const permisos = new Set(permisosDeRol(rol, permisosUsuario));
	const out: ModuloDef[] = [];
	for (const m of MODULOS) {
		const subs = m.submodulos.filter((s) =>
			s.acciones.some((a) => permisos.has(`${m.id}.${s.id}.${a}`)),
		);
		if (subs.length) out.push({ ...m, submodulos: subs });
	}
	return out;
}
