import { useRef, type KeyboardEvent } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { CheckIcon, ChevronRightIcon } from './Icons';

/** Identificador de los 3 pasos del flujo guiado principal. */
export type WorkflowStepId = 'qr' | 'statistics' | 'trend';

/** Definición de estado de cada paso en la barra superior. */
export interface WorkflowStepItem {
  id: WorkflowStepId;
  number: 1 | 2 | 3;
  label: string;
  completed: boolean;
}

interface StepBarProps {
  steps: readonly WorkflowStepItem[];
  activeStep: WorkflowStepId;
  onSelectStep: (step: WorkflowStepId) => void;
}

/**
 * Barra accesible de 3 pasos numerados (Factorizar -> Estadísticas -> Tendencia)
 * con soporte de teclado y estado visual por paso (actual, completado, disponible).
 */
export function StepBar({ steps, activeStep, onSelectStep }: StepBarProps) {
  const reducedMotion = useReducedMotion();
  const buttonRefs = useRef<Partial<Record<WorkflowStepId, HTMLButtonElement | null>>>({});

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (index + 1) % steps.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + steps.length) % steps.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = steps.length - 1;
    }

    if (nextIndex !== null) {
      event.preventDefault();
      const target = steps[nextIndex].id;
      onSelectStep(target);
      buttonRefs.current[target]?.focus();
    }
  }

  return (
    <nav aria-label="Pasos del análisis" className="shrink-0">
      <ol className="flex w-full items-center justify-between gap-1 rounded-lg border border-outline-variant bg-surface-container-lowest p-1 shadow-card sm:inline-flex sm:w-auto sm:gap-1.5">
        {steps.map((step, index) => {
          const isCurrent = activeStep === step.id;
          const statusLabel = isCurrent
            ? 'paso actual'
            : step.completed
              ? 'completado'
              : 'disponible';

          return (
            <li key={step.id} className="flex flex-1 items-center sm:flex-initial">
              <button
                ref={(el) => {
                  buttonRefs.current[step.id] = el;
                }}
                type="button"
                aria-current={isCurrent ? 'step' : undefined}
                aria-label={`Paso ${step.number}: ${step.label} (${statusLabel})`}
                onClick={() => onSelectStep(step.id)}
                onKeyDown={(event) => handleKeyDown(event, index)}
                className={`relative flex w-full items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 font-label text-label-md transition-colors duration-150 sm:w-auto sm:gap-2 sm:px-3.5 cursor-pointer ${
                  isCurrent
                    ? 'text-on-primary'
                    : step.completed
                      ? 'text-on-surface hover:bg-surface-container-low'
                      : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
                }`}
              >
                {isCurrent && (
                  <motion.span
                    layoutId={reducedMotion ? undefined : 'workflow-step-pill'}
                    transition={
                      reducedMotion
                        ? { duration: 0 }
                        : { duration: 0.18, ease: [0.2, 0, 0, 1] }
                    }
                    className="absolute inset-0 rounded-md bg-primary shadow-card"
                  />
                )}

                <span className="relative z-10 inline-flex items-center gap-1.5 sm:gap-2">
                  <span
                    aria-hidden="true"
                    className={`font-mono-tabular inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold transition-colors duration-150 ${
                      isCurrent
                        ? 'bg-on-primary/20 text-on-primary'
                        : step.completed
                          ? 'bg-success-container text-on-success-container'
                          : 'bg-surface-container text-on-surface-variant'
                    }`}
                  >
                    {step.completed && !isCurrent ? (
                      <CheckIcon className="h-3 w-3" />
                    ) : (
                      step.number
                    )}
                  </span>
                  <span className="truncate">{step.label}</span>
                  {step.completed && isCurrent && (
                    <CheckIcon className="hidden h-3.5 w-3.5 shrink-0 text-on-primary/90 sm:inline" />
                  )}
                </span>
              </button>

              {index < steps.length - 1 && (
                <ChevronRightIcon
                  className="mx-0.5 hidden h-4 w-4 shrink-0 text-outline-variant sm:inline"
                />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
