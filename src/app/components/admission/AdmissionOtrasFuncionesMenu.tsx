'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import styles from './AdmissionOtrasFuncionesMenu.module.css';
import type { InformeVisitaKind } from '@/app/utils/pdfInformesVisita';
import { INFORME_VISITA_TITULOS } from '@/app/utils/pdfInformesVisita';

const OPCIONES: InformeVisitaKind[] = ['estadistico', 'hospitalizacion', 'consentimiento'];

type Props = {
	numeroVisita: number;
	onSelect: (kind: InformeVisitaKind, numeroVisita: number) => void;
};

export default function AdmissionOtrasFuncionesMenu({ numeroVisita, onSelect }: Props) {
	const [abierto, setAbierto] = useState(false);
	const [mounted, setMounted] = useState(false);
	const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
	const triggerRef = useRef<HTMLButtonElement>(null);
	const menuRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		setMounted(true);
	}, []);

	useLayoutEffect(() => {
		if (!abierto || !triggerRef.current) {
			setCoords(null);
			return;
		}
		const place = () => {
			const rect = triggerRef.current!.getBoundingClientRect();
			const menuW = 220;
			const left = Math.min(
				Math.max(8, rect.right - menuW),
				window.innerWidth - menuW - 8,
			);
			setCoords({ top: rect.bottom + 4, left });
		};
		place();
		window.addEventListener('resize', place);
		window.addEventListener('scroll', place, true);
		return () => {
			window.removeEventListener('resize', place);
			window.removeEventListener('scroll', place, true);
		};
	}, [abierto]);

	useEffect(() => {
		if (!abierto) return;
		const onDoc = (e: MouseEvent) => {
			const t = e.target as Node | null;
			if (!t) return;
			if (triggerRef.current?.contains(t) || menuRef.current?.contains(t)) return;
			setAbierto(false);
		};
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') setAbierto(false);
		};
		document.addEventListener('mousedown', onDoc);
		document.addEventListener('keydown', onKey);
		return () => {
			document.removeEventListener('mousedown', onDoc);
			document.removeEventListener('keydown', onKey);
		};
	}, [abierto]);

	return (
		<div className={styles.wrap}>
			<button
				ref={triggerRef}
				type="button"
				className={`${styles.trigger} ${abierto ? styles.triggerOpen : ''}`}
				aria-expanded={abierto}
				aria-haspopup="menu"
				title="Otras funciones"
				onClick={() => setAbierto((v) => !v)}
			>
				Otras funciones
				<span className={styles.chevron} aria-hidden>
					▾
				</span>
			</button>
			{mounted && abierto && coords
				? createPortal(
						<div
							ref={menuRef}
							className={styles.menu}
							role="menu"
							aria-label="Otras funciones"
							style={{ top: coords.top, left: coords.left }}
						>
							{OPCIONES.map((kind) => (
								<button
									key={kind}
									type="button"
									role="menuitem"
									className={styles.item}
									onClick={() => {
										setAbierto(false);
										onSelect(kind, numeroVisita);
									}}
								>
									{INFORME_VISITA_TITULOS[kind]}
								</button>
							))}
						</div>,
						document.body,
					)
				: null}
		</div>
	);
}
