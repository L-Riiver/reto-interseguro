import { useId, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  formatConditionEstimate,
  type DiagnosisLevel,
  type MatrixDiagnosis,
} from '../utils/diagnostics';
import {
  AlertTriangleIcon,
  CheckCircleIcon,
  ChevronDownIcon,
  InfoCircleIcon,
} from './Icons';

interface MatrixDiagnosticsProps {
  diagnosis: MatrixDiagnosis;
  /** Consejo adicional opcional (por ejemplo, recomendaciones para un ajuste polinomial). */
  advice?: string;
}

/** Metadatos visuales y etiqueta corta para cada nivel de diagnóstico. */
export interface DiagnosisLevelMeta {
  container: string;
  badge: string;
  chipButton: string;
  iconBg: string;
  label: string;
  Icon: typeof CheckCircleIcon;
}

/** Estilos y etiquetas cortas compartidos para chips y tarjetas de diagnóstico. */
export const DIAGNOSIS_LEVEL_META: Record<DiagnosisLevel, DiagnosisLevelMeta> = {
  ok: {
    container: 'border-success/35 bg-surface-container-lowest',
    badge: 'bg-success-container text-on-success-container',
    chipButton:
      'border-success/35 bg-success-container/75 text-on-success-container hover:bg-success-container',
    iconBg: 'bg-success-container text-success',
    label: 'Estable',
    Icon: CheckCircleIcon,
  },
  attention: {
    container: 'border-warning/40 bg-surface-container-lowest',
    badge: 'bg-warning-container text-on-warning-container',
    chipButton:
      'border-warning/40 bg-warning-container/80 text-on-warning-container hover:bg-warning-container',
    iconBg: 'bg-warning-container text-warning',
    label: 'Atención',
    Icon: AlertTriangleIcon,
  },
  critical: {
    container: 'border-error/35 bg-surface-container-lowest',
    badge: 'bg-error-container text-on-error-container',
    chipButton:
      'border-error/35 bg-error-container/85 text-on-error-container hover:bg-error-container',
    iconBg: 'bg-error-container text-error',
    label: 'Crítico',
    Icon: AlertTriangleIcon,
  },
};

/**
 * Tarjeta compacta con diagnóstico en lenguaje claro de una matriz a partir de su
 * factorización QR: rango efectivo, sensibilidad aproximada y alertas accionables.
 */
export function MatrixDiagnostics({ diagnosis, advice }: MatrixDiagnosticsProps) {
  const reducedMotion = useReducedMotion();
  const [helpOpen, setHelpOpen] = useState(false);
  const helpId = useId();

  const style = DIAGNOSIS_LEVEL_META[diagnosis.level];
  const StatusIcon = style.Icon;
  const conditionText = formatConditionEstimate(diagnosis.conditionEstimate);

  return (
    <article
      aria-label="Diagnóstico de la matriz"
      className={`flex flex-col gap-2.5 rounded-lg border p-3.5 shadow-card sm:p-4 ${style.container}`}
    >
      <header className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md ${style.iconBg}`}
          >
            <StatusIcon className="h-4 w-4" />
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-title text-title-md text-on-surface">
              Diagnóstico de la matriz
            </h3>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-label text-label-sm ${style.badge}`}
            >
              <StatusIcon className="h-3.5 w-3.5 shrink-0" />
              <span>{style.label}</span>
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setHelpOpen((prev) => !prev)}
          aria-expanded={helpOpen}
          aria-controls={helpId}
          className="inline-flex min-h-8 items-center gap-1 rounded-full border border-outline-variant bg-surface-container-low px-3 py-1 font-label text-label-sm text-primary transition-colors duration-150 hover:border-primary hover:bg-surface-container cursor-pointer"
        >
          <InfoCircleIcon className="h-3.5 w-3.5 shrink-0" />
          <span>¿Qué significa?</span>
          <ChevronDownIcon
            className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${
              helpOpen ? 'rotate-180' : ''
            }`}
          />
        </button>
      </header>

      {/* Indicadores compactos de rango y sensibilidad aproximada */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono-tabular inline-flex items-center gap-1.5 rounded-full bg-surface-container px-3 py-1 text-mono-sm text-on-surface">
          Rango {diagnosis.rank} de {diagnosis.minDim}
        </span>
        <span
          title="Estimación basada en la relación entre el mayor y el menor valor de la diagonal de R (cota inferior del número de condición)."
          className="font-mono-tabular inline-flex items-center gap-1.5 rounded-full bg-surface-container px-3 py-1 text-mono-sm text-on-surface"
        >
          <span className="font-sans text-body-sm text-on-surface-variant">
            Sensibilidad (aprox.):
          </span>
          <strong className="font-semibold text-on-surface">{conditionText}</strong>
        </span>
      </div>

      {/* Mensajes en lenguaje humano */}
      <ul className="flex flex-col gap-1.5 font-body text-body-md text-on-surface">
        {diagnosis.messages.map((message, index) => (
          <li key={index} className="flex items-start gap-2">
            <span
              aria-hidden="true"
              className={`mt-2 h-1.5 w-1.5 shrink-0 rounded-full ${
                diagnosis.level === 'ok'
                  ? 'bg-success'
                  : diagnosis.level === 'attention'
                    ? 'bg-warning'
                    : 'bg-error'
              }`}
            />
            <span>{message}</span>
          </li>
        ))}
      </ul>

      {advice && (
        <p className="rounded-md border border-outline-variant bg-surface-container-low px-3 py-2 font-body text-body-sm text-on-surface-variant">
          {advice}
        </p>
      )}

      <AnimatePresence initial={false}>
        {helpOpen && (
          <motion.div
            id={helpId}
            key="diagnostics-help"
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
            animate={reducedMotion ? { opacity: 1 } : { opacity: 1, height: 'auto' }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
            transition={reducedMotion ? { duration: 0 } : { duration: 0.16, ease: 'easeOut' }}
            className="overflow-hidden"
          >
            <div className="rounded-md border border-outline-variant bg-surface-container-low p-3 font-body text-body-sm text-on-surface-variant">
              <p>
                El <strong>rango</strong> indica cuántas columnas aportan información nueva y no
                repetida. La <strong>sensibilidad</strong> (estimada con la diagonal de R) muestra
                cuánto puede amplificarse un pequeño error de entrada: valores bajos implican
                resultados más confiables.
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </article>
  );
}
