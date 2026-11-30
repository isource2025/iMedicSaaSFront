'use client';

import { useState, useMemo, useEffect } from 'react';
import { Adjunto } from '@/app/types/adjuntos';
import { adjuntosService } from '@/app/services/adjuntosService';
import AdjuntoFileViewer, { AdjuntoViewerState } from './AdjuntoFileViewer';
import ConfirmationModal from '../shared/ConfirmationModal';
import { usePermiso } from '@/app/hooks/usePermiso';
import {
  useUsuarioActual,
  esAdminClinico,
  esRegistroPropio,
} from '@/app/hooks/useUsuarioActual';
import { isImage, isVideo, isPdf, isOfficeDoc } from '@/app/utils/adjuntoFileTypes';
import { formatFechaHoraWall } from '@/app/utils/fechaHoraWall';
import { feedbackAdjuntoError } from '@/app/utils/adjuntoErrorMessage';
import EmptyState from '../shared/EmptyState';
import styles from './FileList.module.css';

type VistaAdjuntos = 'filas' | 'cuadros';

interface FileListProps {
  adjuntos: Adjunto[];
  onDelete?: (idAdjunto: number) => void;
  /** title + message para MessageModal (preferido). */
  onErrorFeedback?: (feedback: { title: string; message: string }) => void;
  /** @deprecated preferir onErrorFeedback */
  onError?: (message: string) => void;
  readOnly?: boolean;
  onSubirNuevo?: () => void;
  /** Ids cuyo archivo no está en el servidor / no se pudo verificar. */
  idsNoDisponibles?: ReadonlySet<number>;
  /** Si el archivo abrió/descargó bien, quitar falso “No disponible”. */
  onArchivoConfirmado?: (idAdjunto: number) => void;
}

function FileIcon({ tipoArchivo, nombreArchivo }: { tipoArchivo: string; nombreArchivo: string }) {
  if (tipoArchivo.includes('pdf')) {
    return (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
        <polyline points="14 2 14 8 20 8"/>
        <line x1="16" y1="13" x2="8" y2="13"/>
        <line x1="16" y1="17" x2="8" y2="17"/>
      </svg>
    );
  }
  if (tipoArchivo.includes('image')) {
    return (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
        <circle cx="8.5" cy="8.5" r="1.5"/>
        <polyline points="21 15 16 10 5 21"/>
      </svg>
    );
  }
  if (tipoArchivo.includes('dicom') || /\.dcm$/i.test(nombreArchivo)) {
    return (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
        <path d="M7 17h10"/>
        <path d="M7 13h6"/>
        <path d="M7 9h8"/>
      </svg>
    );
  }
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/>
      <polyline points="13 2 13 9 20 9"/>
    </svg>
  );
}

function AdjuntoThumb({
  adjunto,
  onArchivoConfirmado,
}: {
  adjunto: Adjunto;
  onArchivoConfirmado?: (idAdjunto: number) => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [docHtml, setDocHtml] = useState<string | null>(null);
  const mime = adjunto.TipoArchivo || '';
  const name = adjunto.NombreArchivo;
  const image = isImage(name, mime);
  const pdf = isPdf(name, mime);
  const office = isOfficeDoc(name, mime);
  const previewable = image || pdf || office;

  useEffect(() => {
    if (!previewable) return;
    let cancelled = false;
    let created: string | null = null;
    void adjuntosService
      .cargarBlobAdjunto(adjunto.IdAdjunto)
      .then(async ({ blob, blobUrl }) => {
        if (cancelled) {
          adjuntosService.revocarBlobUrl(blobUrl);
          return;
        }
        onArchivoConfirmado?.(adjunto.IdAdjunto);
        if (office) {
          try {
            const mammoth = await import('mammoth');
            const { value } = await mammoth.convertToHtml({
              arrayBuffer: await blob.arrayBuffer(),
            });
            if (cancelled) return;
            setDocHtml(value || null);
          } catch {
            if (!cancelled) setDocHtml(null);
          }
          adjuntosService.revocarBlobUrl(blobUrl);
          return;
        }
        if (pdf) {
          try {
            const { renderPdfFirstPageDataUrl } = await import('@/app/utils/pdfJs');
            const dataUrl = await renderPdfFirstPageDataUrl(blob, 360);
            adjuntosService.revocarBlobUrl(blobUrl);
            if (cancelled) return;
            if (dataUrl) setUrl(dataUrl);
            return;
          } catch {
            adjuntosService.revocarBlobUrl(blobUrl);
            if (!cancelled) setUrl(null);
            return;
          }
        }
        created = blobUrl;
        setUrl(blobUrl);
      })
      .catch(() => {
        if (!cancelled) {
          setUrl(null);
          setDocHtml(null);
        }
      });
    return () => {
      cancelled = true;
      adjuntosService.revocarBlobUrl(created);
    };
  }, [adjunto.IdAdjunto, previewable, office, pdf, onArchivoConfirmado]);

  if (url && (image || pdf)) {
    return <img src={url} alt="" className={styles.thumbImg} />;
  }

  if (docHtml) {
    return (
      <span className={styles.thumbDocWrap}>
        <span className={styles.thumbDocHtml} dangerouslySetInnerHTML={{ __html: docHtml }} />
      </span>
    );
  }

  return (
    <span className={styles.thumbFallback}>
      <FileIcon tipoArchivo={adjunto.TipoArchivo} nombreArchivo={adjunto.NombreArchivo} />
      {isVideo(name, mime) ? <span className={styles.thumbKind}>Video</span> : null}
      {pdf ? <span className={styles.thumbKind}>PDF</span> : null}
      {office ? <span className={styles.thumbKind}>DOC</span> : null}
    </span>
  );
}

export default function FileList({
  adjuntos,
  onDelete,
  onErrorFeedback,
  onError,
  readOnly = false,
  onSubirNuevo,
  idsNoDisponibles,
  onArchivoConfirmado,
}: FileListProps) {
  const [accionId, setAccionId] = useState<number | null>(null);
  const [viewer, setViewer] = useState<AdjuntoViewerState | null>(null);
  const [viewerLoading, setViewerLoading] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<number | null>(null);
  const [vista, setVista] = useState<VistaAdjuntos>('cuadros');
  const [tipoFiltro, setTipoFiltro] = useState<string>('__todos__');
  const usuarioActual = useUsuarioActual();
  const { puede } = usePermiso();

  const reportError = (err: unknown) => {
    const fb = feedbackAdjuntoError(err);
    if (onErrorFeedback) onErrorFeedback(fb);
    else onError?.(fb.message);
  };

  const puedeIntentarEliminar =
    !readOnly &&
    !!onDelete &&
    (puede('INTERNACION.ADJUNTOS.ELIMINAR') || puede('INTERNACION.ADJUNTOS.CREAR'));

  const puedeEliminarAdjunto = (adjunto: Adjunto): boolean => {
    if (!puedeIntentarEliminar) return false;
    if (esAdminClinico()) return true;
    return (
      esRegistroPropio(
        {
          IdOperador: adjunto.IdOperador ?? adjunto.CargadoPor,
          CargadoPor: adjunto.CargadoPor,
        },
        usuarioActual,
      ) === true
    );
  };

  const handleView = async (adjunto: Adjunto) => {
    if (accionId != null || viewerLoading) return;
    setAccionId(adjunto.IdAdjunto);
    setViewerLoading(true);
    try {
      const { blob, blobUrl } = await adjuntosService.cargarBlobAdjunto(adjunto.IdAdjunto);
      onArchivoConfirmado?.(adjunto.IdAdjunto);
      setViewer({
        blobUrl,
        fileName: adjunto.NombreArchivo,
        mimeType: blob.type || adjunto.TipoArchivo || '',
      });
    } catch (err) {
      console.error('Error al visualizar adjunto:', err);
      reportError(err);
    } finally {
      setViewerLoading(false);
      setAccionId(null);
    }
  };

  const closeViewer = () => {
    adjuntosService.revocarBlobUrl(viewer?.blobUrl);
    setViewer(null);
  };

  const handleDownload = async (adjunto: Adjunto) => {
    if (accionId != null) return;
    setAccionId(adjunto.IdAdjunto);
    try {
      await adjuntosService.descargarArchivo(adjunto.IdAdjunto, adjunto.NombreArchivo);
      onArchivoConfirmado?.(adjunto.IdAdjunto);
    } catch (err) {
      console.error('Error al descargar adjunto:', err);
      reportError(err);
    } finally {
      setAccionId(null);
    }
  };

  const confirmDelete = () => {
    if (pendingDeleteId != null && onDelete) {
      onDelete(pendingDeleteId);
    }
    setPendingDeleteId(null);
  };

  const formatearFecha = (fecha: string | Date | null | undefined): string =>
    formatFechaHoraWall(fecha);

  const adjuntosAgrupados = useMemo(() => {
    const grupos: { [key: string]: Adjunto[] } = {};
    adjuntos.forEach((adjunto) => {
      const tipo = adjunto.TipoImagenNombre || 'Sin categoría';
      if (!grupos[tipo]) grupos[tipo] = [];
      grupos[tipo].push(adjunto);
    });
    return Object.entries(grupos)
      .map(([nombre, items]) => ({ nombre, adjuntos: items, cantidad: items.length }))
      .sort((a, b) => b.cantidad - a.cantidad);
  }, [adjuntos]);

  const visibles = useMemo(() => {
    if (tipoFiltro === '__todos__') return adjuntos;
    return adjuntos.filter((a) => (a.TipoImagenNombre || 'Sin categoría') === tipoFiltro);
  }, [adjuntos, tipoFiltro]);

  const tipoSeleccionado = adjuntosAgrupados.find((g) => g.nombre === tipoFiltro);

  const renderActions = (adjunto: Adjunto) => (
    <div className={styles.fileActions}>
      <button
        type="button"
        onClick={() => handleView(adjunto)}
        className={styles.viewButton}
        title="Visualizar"
        disabled={accionId === adjunto.IdAdjunto}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
          <circle cx="12" cy="12" r="3"/>
        </svg>
      </button>
      <button
        type="button"
        onClick={() => handleDownload(adjunto)}
        className={styles.downloadButton}
        title="Descargar"
        disabled={accionId === adjunto.IdAdjunto}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
          <polyline points="7 10 12 15 17 10"/>
          <line x1="12" y1="15" x2="12" y2="3"/>
        </svg>
      </button>
      {puedeEliminarAdjunto(adjunto) && (
        <button
          type="button"
          onClick={() => setPendingDeleteId(adjunto.IdAdjunto)}
          className={styles.deleteButton}
          title="Eliminar"
          disabled={accionId === adjunto.IdAdjunto}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="3 6 5 6 21 6"/>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
          </svg>
        </button>
      )}
    </div>
  );

  const subirBtn = onSubirNuevo ? (
    <button type="button" className={styles.subirBtn} onClick={onSubirNuevo}>
      + Subir nuevo
    </button>
  ) : null;

  if (adjuntos.length === 0) {
    return (
      <div className={styles.shell}>
        <section className={styles.panel}>
          <div className={styles.toolbar}>
            <div className={styles.toolbarLead}>
              <h4 className={styles.title}>Archivos de la internación</h4>
              <p className={styles.subtitle}>Todavía no hay documentos cargados.</p>
            </div>
            {subirBtn}
          </div>
          <div className={styles.canvas}>
            <EmptyState
              variant="adjuntos"
              text="Sin archivos adjuntos"
              description="Subí un archivo o importá una serie DICOM."
            />
          </div>
        </section>
      </div>
    );
  }

  return (
    <>
      <AdjuntoFileViewer viewer={viewer} loading={viewerLoading} onClose={closeViewer} />
      <div className={styles.shell}>
        <section className={styles.panel}>
          <div className={styles.toolbar}>
            <div className={styles.toolbarLead}>
              <h4 className={styles.title}>Archivos de la internación</h4>
              <p className={styles.subtitle}>
                {visibles.length} de {adjuntos.length}
                {tipoFiltro === '__todos__'
                  ? ' · todos los tipos'
                  : ` · ${tipoSeleccionado?.nombre || tipoFiltro}`}
              </p>
            </div>
            <div className={styles.headerActions}>
              <label className={styles.selectWrap}>
                <span className={styles.selectLabel}>Tipo</span>
                <select
                  className={styles.tipoSelect}
                  value={tipoFiltro}
                  onChange={(e) => setTipoFiltro(e.target.value)}
                >
                  <option value="__todos__">Todos ({adjuntos.length})</option>
                  {adjuntosAgrupados.map((g) => (
                    <option key={g.nombre} value={g.nombre}>
                      {g.nombre} ({g.cantidad})
                    </option>
                  ))}
                </select>
              </label>
              <div className={styles.vistaToggle} role="group" aria-label="Formato de lista">
                <button
                  type="button"
                  className={vista === 'filas' ? styles.vistaBtnActive : styles.vistaBtn}
                  onClick={() => setVista('filas')}
                >
                  Filas
                </button>
                <button
                  type="button"
                  className={vista === 'cuadros' ? styles.vistaBtnActive : styles.vistaBtn}
                  onClick={() => setVista('cuadros')}
                >
                  Miniaturas
                </button>
              </div>
              {subirBtn}
            </div>
          </div>

          <div className={styles.canvas}>
            {visibles.length === 0 ? (
              <EmptyState
                variant="adjuntos"
                text="Sin archivos en este tipo"
                description="Elegí otro tipo de estudio en el selector."
              />
            ) : vista === 'filas' ? (
              <ul className={styles.fileList}>
                {visibles.map((adjunto) => {
                  const noDisponible = idsNoDisponibles?.has(adjunto.IdAdjunto);
                  return (
                  <li
                    key={adjunto.IdAdjunto}
                    className={`${styles.fileItem} ${noDisponible ? styles.fileItemBroken : ''}`}
                  >
                    <div className={styles.fileIcon}>
                      <FileIcon tipoArchivo={adjunto.TipoArchivo} nombreArchivo={adjunto.NombreArchivo} />
                    </div>
                    <div className={styles.fileInfo}>
                      <div
                        className={styles.fileName}
                        onClick={() => handleView(adjunto)}
                        title={noDisponible ? 'Archivo no disponible en el servidor' : 'Click para visualizar'}
                      >
                        {adjunto.NombreArchivo}
                        {noDisponible ? (
                          <span className={styles.brokenBadge}>No disponible</span>
                        ) : null}
                      </div>
                      <div className={styles.fileMetadata}>
                        <span>{adjunto.TipoImagenNombre || 'Sin categoría'}</span>
                        <span className={styles.separator}>•</span>
                        <span>{adjuntosService.formatearTamanio(adjunto.TamanioBytes)}</span>
                        <span className={styles.separator}>•</span>
                        <span>{formatearFecha(adjunto.FechaCarga)}</span>
                        {adjunto.NombreUsuario?.trim() ? (
                          <>
                            <span className={styles.separator}>•</span>
                            <span title={`Subido por ${adjunto.NombreUsuario}`}>
                              Subido por {adjunto.NombreUsuario.trim()}
                            </span>
                          </>
                        ) : null}
                      </div>
                    </div>
                    {renderActions(adjunto)}
                  </li>
                  );
                })}
              </ul>
            ) : (
              <div className={styles.thumbGrid}>
                {visibles.map((adjunto) => {
                  const fecha = formatearFecha(adjunto.FechaCarga);
                  const noDisponible = idsNoDisponibles?.has(adjunto.IdAdjunto);
                  return (
                    <article
                      key={adjunto.IdAdjunto}
                      className={`${styles.thumbCard} ${noDisponible ? styles.thumbCardBroken : ''}`}
                    >
                      <div
                        className={styles.thumbHit}
                        onClick={() => handleView(adjunto)}
                        title={
                          noDisponible
                            ? 'Archivo no disponible en el servidor'
                            : adjunto.NombreArchivo
                        }
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            void handleView(adjunto);
                          }
                        }}
                      >
                        <AdjuntoThumb
                          adjunto={adjunto}
                          onArchivoConfirmado={onArchivoConfirmado}
                        />
                        {noDisponible ? (
                          <span className={styles.brokenOverlay}>No disponible</span>
                        ) : null}
                      </div>
                      <div className={styles.thumbName} title={adjunto.NombreArchivo}>
                        {adjunto.NombreArchivo}
                      </div>
                      <div className={styles.thumbMeta}>
                        {adjunto.TipoImagenNombre || 'Sin categoría'}
                      </div>
                      {fecha ? (
                        <div className={styles.thumbFecha} title={fecha}>
                          {fecha}
                        </div>
                      ) : null}
                      {adjunto.NombreUsuario?.trim() ? (
                        <div
                          className={styles.thumbAutor}
                          title={`Subido por ${adjunto.NombreUsuario}`}
                        >
                          Subido por {adjunto.NombreUsuario.trim()}
                        </div>
                      ) : null}
                      {renderActions(adjunto)}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>
      <ConfirmationModal
        isOpen={pendingDeleteId != null}
        title="Eliminar adjunto"
        message="¿Está seguro de eliminar este archivo?"
        confirmText="Eliminar"
        cancelText="Cancelar"
        onClose={() => setPendingDeleteId(null)}
        onConfirm={confirmDelete}
      />
    </>
  );
}
