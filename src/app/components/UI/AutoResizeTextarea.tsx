'use client';

import {
	forwardRef,
	useCallback,
	useEffect,
	useImperativeHandle,
	useRef,
	type TextareaHTMLAttributes,
} from 'react';
import styles from './AutoResizeTextarea.module.css';

export type AutoResizeTextareaProps = Omit<
	TextareaHTMLAttributes<HTMLTextAreaElement>,
	'rows'
> & {
	/** Altura mínima en px (default 72). */
	minHeight?: number;
	/** Variante compacta (min ~38px). */
	compact?: boolean;
};

const AutoResizeTextarea = forwardRef<HTMLTextAreaElement, AutoResizeTextareaProps>(
	function AutoResizeTextarea(
		{ minHeight, compact = false, className, value, onChange, style, ...rest },
		ref,
	) {
		const innerRef = useRef<HTMLTextAreaElement>(null);
		useImperativeHandle(ref, () => innerRef.current as HTMLTextAreaElement);

		const minPx = minHeight ?? (compact ? 38 : 72);

		const sync = useCallback(() => {
			const el = innerRef.current;
			if (!el) return;
			el.style.height = 'auto';
			el.style.height = `${Math.max(el.scrollHeight, minPx)}px`;
		}, [minPx]);

		useEffect(() => {
			sync();
		}, [value, sync]);

		useEffect(() => {
			const el = innerRef.current;
			if (!el) return;
			const ro =
				typeof ResizeObserver !== 'undefined'
					? new ResizeObserver(() => {
							requestAnimationFrame(sync);
						})
					: null;
			ro?.observe(el);
			window.addEventListener('resize', sync);
			return () => {
				ro?.disconnect();
				window.removeEventListener('resize', sync);
			};
		}, [sync]);

		return (
			<textarea
				{...rest}
				ref={innerRef}
				value={value}
				rows={1}
				className={`${styles.textarea} ${compact ? styles.compact : ''} ${className ?? ''}`}
				style={{ minHeight: minPx, ...style }}
				onChange={(e) => {
					onChange?.(e);
					requestAnimationFrame(sync);
				}}
			/>
		);
	},
);

export default AutoResizeTextarea;
