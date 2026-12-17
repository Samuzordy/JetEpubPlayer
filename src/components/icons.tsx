// Ícones SVG próprios (traço simples, herdam a cor do texto). Decorativos: o rótulo fica no botão.
import type { ReactNode } from 'react';

function Svg({ children, size = 24 }: { children: ReactNode; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

export const PlayIcon = ({ size = 28 }: { size?: number }) => (
  <Svg size={size}><path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none" /></Svg>
);
export const PauseIcon = ({ size = 28 }: { size?: number }) => (
  <Svg size={size}><rect x="6.5" y="5" width="3.6" height="14" rx="1" fill="currentColor" stroke="none" /><rect x="13.9" y="5" width="3.6" height="14" rx="1" fill="currentColor" stroke="none" /></Svg>
);
export const PrevIcon = () => <Svg><path d="M18 6v12L9 12z" fill="currentColor" stroke="none" /><path d="M6 6v12" /></Svg>;
export const NextIcon = () => <Svg><path d="M6 6v12l9-6z" fill="currentColor" stroke="none" /><path d="M18 6v12" /></Svg>;
export const StopIcon = () => <Svg size={20}><rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor" stroke="none" /></Svg>;
export const BackIcon = () => <Svg><path d="M4 12a8 8 0 1 0 2.4-5.7" /><path d="M4 4v4h4" /></Svg>;
export const ForwardIcon = () => <Svg><path d="M20 12a8 8 0 1 1-2.4-5.7" /><path d="M20 4v4h-4" /></Svg>;

/** Marca do app: livro aberto com ondas de som (a mesma do favicon). */
export const LogoMark = ({ size = 28 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
    <rect width="64" height="64" rx="14" fill="var(--logo-bg, #22313f)" />
    <path d="M14 20c6-2.5 12-2.5 18 1.5v24c-6-4-12-4-18-1.5z" fill="#f4efe6" />
    <path d="M50 20c-6-2.5-12-2.5-18 1.5v24c6-4 12-4 18-1.5z" fill="#e2d8c6" />
    <path d="M40 28.5a5 5 0 0 1 0 7M44 25.5a9.5 9.5 0 0 1 0 13" fill="none" stroke="#c8893a" strokeWidth="2.6" strokeLinecap="round" />
  </svg>
);
