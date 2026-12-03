/**
 * Últimos errores de la API que vio el usuario, para que el asistente pueda
 * diagnosticar «me da error» sin pedirle que lo copie. Solo en memoria.
 */

export type ErrorApiReciente = {
  metodo: string;
  path: string;
  status: number;
  mensaje: string;
  haceSeg: number;
};

type Registro = Omit<ErrorApiReciente, "haceSeg"> & { t: number };

/** Pedido sin respuesta del servidor: lo escucha el detector de bugs (`utils/reporteErrores`). */
export const EVENTO_ERROR_RED = "imedic:error-red";

/** Toast de error en pantalla (fallo de UI no cubierto por la API). */
export const EVENTO_ERROR_UI = "imedic:error-ui";

/** Tras el 2º corte de red en la sesión: avisar al usuario que la conexión es inestable. */
export const EVENTO_CONEXION_INESTABLE = "imedic:conexion-inestable";

const MSG_CONEXION_INESTABLE =
  "Tu conexión a internet no es estable. Revisá la red o el Wi‑Fi e intentá de nuevo en unos segundos.";

/** Avisa al detector de bugs un error que el front mostró al usuario. */
export function avisarErrorUi(mensaje: string) {
  const texto = String(mensaje || "").replace(/\s+/g, " ").trim();
  if (!texto || typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(EVENTO_ERROR_UI, { detail: { mensaje: texto } }));
}

let cortesRedSesion = 0;
let avisoConexionMostrado = false;

/** Cuenta fallos de red; al segundo dispara el aviso de conexión inestable (una vez por sesión). */
export function registrarCorteRedParaAvisoUsuario() {
  if (typeof window === "undefined" || avisoConexionMostrado) return;
  cortesRedSesion += 1;
  if (cortesRedSesion < 2) return;
  avisoConexionMostrado = true;
  window.dispatchEvent(
    new CustomEvent(EVENTO_CONEXION_INESTABLE, { detail: { mensaje: MSG_CONEXION_INESTABLE } }),
  );
}

/** Solo tests. */
export function _resetAvisoConexionParaTests() {
  cortesRedSesion = 0;
  avisoConexionMostrado = false;
}

const MAX = 5;
const VENTANA_MS = 15 * 60 * 1000;
/** Ventana para no reenviar al bugbot un toast que ya cubrió el backend o el error de red. */
const TOAST_API_MS = 8 * 1000;
const buffer: Registro[] = [];
let ultimoErrorApiAt = 0;

/** Sin host ni query, con los ids como :id (no viaja un DNI o una visita en el path). */
function pathLimpio(url: string): string {
  let p = String(url || "");
  try {
    p = new URL(p, "http://x").pathname;
  } catch {
    p = p.split("?")[0];
  }
  return p.replace(/\/\d+(?=\/|$)/g, "/:id").slice(0, 120);
}

export function registrarErrorApi(e: {
  metodo?: string;
  url?: string;
  status?: number;
  mensaje?: string;
}) {
  const path = pathLimpio(e.url || "");
  if (!path) return;
  if (!e.status && !path.includes("/errores-cliente") && typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(EVENTO_ERROR_RED, { detail: { metodo: e.metodo, path, mensaje: e.mensaje } }),
    );
  }
  if (path.includes("/asistente")) return;
  ultimoErrorApiAt = Date.now();
  buffer.push({
    metodo: String(e.metodo || "GET").toUpperCase().slice(0, 6),
    path,
    status: Number(e.status) || 0,
    mensaje: String(e.mensaje || "").replace(/\s+/g, " ").trim().slice(0, 200),
    t: ultimoErrorApiAt,
  });
  if (buffer.length > MAX) buffer.splice(0, buffer.length - MAX);
}

/**
 * True si hubo un fallo de API recién (el toast.error que sigue no debe
 * duplicar al bugbot: el backend o el listener de red ya lo mandaron).
 */
export function huboErrorApiReciente(ventanaMs = TOAST_API_MS): boolean {
  return ultimoErrorApiAt > 0 && Date.now() - ultimoErrorApiAt < ventanaMs;
}

export function erroresRecientes(): ErrorApiReciente[] {
  const ahora = Date.now();
  return buffer
    .filter((r) => ahora - r.t < VENTANA_MS)
    .reverse()
    .map(({ t, ...r }) => ({ ...r, haceSeg: Math.round((ahora - t) / 1000) }));
}
