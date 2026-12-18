import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { motion, useReducedMotion, type Variants } from 'motion/react';
import type { GivensRotationStep, QrChecks } from '../api/types';
import {
  buildGivensStepMath,
  FINAL_WHITEBOARD_NARRATION,
  selectSpanishVoice,
  STROKES_PER_ROTATION,
  toSpokenSpanish,
  type WhiteboardStrokeIndex,
} from '../utils/givensNarration';
import { formatFullPrecision, formatMatrixNumber, isExactZero } from '../utils/matrix';
import { GivensGeometry } from './GivensGeometry';
import { GivensWhiteboard } from './GivensWhiteboard';
import { GivensZeroMap } from './GivensZeroMap';
import {
  CheckCircleIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronsLeftIcon,
  ChevronsRightIcon,
  PauseIcon,
  PlayIcon,
  ResetIcon,
  VolumeOffIcon,
  VolumeOnIcon,
} from './Icons';
import { InfoHint } from './InfoHint';

interface GivensStepperProps {
  rotations: GivensRotationStep[];
  initialMatrix: number[][];
  qMatrix: number[][];
  rMatrix: number[][];
  checks: QrChecks;
  decimals: 4 | 6;
  fastPlayTrigger?: number;
  guidedPlayTrigger?: number;
  /** Indica si la pestaña del paso a paso está visible; si se oculta, detiene la voz. */
  isActive?: boolean;
}

type SpeedMode = 'learn' | 'normal' | 'fast';

const SPEED_CONFIG: Record<SpeedMode, { label: string; ms: number; description: string }> = {
  learn: {
    label: 'Para aprender',
    ms: 4200,
    description: 'Pizarra detallada a ritmo pausado',
  },
  normal: {
    label: 'Normal',
    ms: 2200,
    description: 'Pizarra detallada a ritmo ágil',
  },
  fast: {
    label: 'Rápida',
    ms: 450,
    description: 'Cámara rápida sin pizarra detallada',
  },
};

const SPEED_OPTIONS: readonly SpeedMode[] = ['learn', 'normal', 'fast'];

type CellVariantState = 'normal' | 'pivot' | 'target' | 'annihilated' | 'final';

interface CellVariantContext {
  reducedMotion: boolean;
  belowDiagonalZero: boolean;
  pivotElement: boolean;
}

const CELL_VARIANTS: Variants = {
  normal: (ctx: CellVariantContext) => ({
    backgroundColor: ctx.belowDiagonalZero ? '#E6FFF9' : '#FFFFFF',
    borderColor: ctx.belowDiagonalZero ? '#66B5AC' : '#C3C6D5',
    color: ctx.belowDiagonalZero ? '#003732' : '#191B22',
    scale: 1,
    boxShadow: '0 0 0 0px rgba(0, 106, 97, 0)',
    transition: { duration: ctx.reducedMotion ? 0 : 0.16, ease: 'easeOut' as const },
  }),
  pivot: (ctx: CellVariantContext) => ({
    backgroundColor: ctx.pivotElement ? '#A8DEFF' : '#DDF3FF',
    borderColor: ctx.pivotElement ? '#006688' : '#00A9E0',
    color: '#003549',
    scale: 1,
    boxShadow: '0 0 0 0px rgba(0, 169, 224, 0)',
    transition: { duration: ctx.reducedMotion ? 0 : 0.16, ease: 'easeOut' as const },
  }),
  target: (ctx: CellVariantContext) => ({
    backgroundColor: '#FFE5D1',
    borderColor: '#C46A00',
    color: '#4D2600',
    scale: 1,
    boxShadow: '0 0 0 0px rgba(144, 77, 0, 0)',
    transition: { duration: ctx.reducedMotion ? 0 : 0.16, ease: 'easeOut' as const },
  }),
  annihilated: (ctx: CellVariantContext) =>
    ctx.reducedMotion
      ? {
          backgroundColor: '#B3FFF3',
          borderColor: '#006A61',
          color: '#003732',
          scale: 1,
          boxShadow: '0 0 0 0px rgba(0, 106, 97, 0)',
          transition: { duration: 0 },
        }
      : {
          backgroundColor: ['#B3FFF3', '#6CECD8', '#B3FFF3'],
          borderColor: '#006A61',
          color: '#003732',
          scale: [1, 1.07, 1],
          boxShadow: [
            '0 0 0 0px rgba(0, 106, 97, 0.4)',
            '0 0 0 7px rgba(0, 106, 97, 0)',
            '0 0 0 0px rgba(0, 106, 97, 0)',
          ],
          transition: { duration: 0.38, ease: 'easeOut' as const },
        },
  final: (ctx: CellVariantContext) => ({
    backgroundColor: ctx.belowDiagonalZero ? '#B3FFF3' : '#FFFFFF',
    borderColor: ctx.belowDiagonalZero ? '#006A61' : '#C3C6D5',
    color: ctx.belowDiagonalZero ? '#003732' : '#191B22',
    scale: 1,
    boxShadow: '0 0 0 0px rgba(0, 106, 97, 0)',
    transition: { duration: ctx.reducedMotion ? 0 : 0.22, ease: 'easeOut' as const },
  }),
};

function cancelActiveSpeech() {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

/**
 * Recorrido didáctico y cámara rápida de las rotaciones de Givens.
 * En modos "Para aprender" y "Normal" muestra la pizarra manuscrita de 6 trazos,
 * geometría en movimiento, mapa de ceros y narración opcional en voz alta;
 * en "Rápida" muestra la cámara rápida compacta.
 */
export function GivensStepper({
  rotations,
  initialMatrix,
  qMatrix,
  rMatrix,
  checks,
  decimals,
  fastPlayTrigger = 0,
  guidedPlayTrigger = 0,
  isActive = true,
}: GivensStepperProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const [stepIndex, setStepIndex] = useState(0);
  const [strokeIndex, setStrokeIndex] = useState<WhiteboardStrokeIndex>(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isFinished, setIsFinished] = useState(false);
  const [speedMode, setSpeedMode] = useState<SpeedMode>('learn');
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [spanishVoice, setSpanishVoice] = useState<SpeechSynthesisVoice | null>(null);
  const speechAdvanceTimerRef = useRef<number | null>(null);

  const totalSteps = rotations.length;
  const isWhiteboardMode = speedMode !== 'fast';
  const speedMs = SPEED_CONFIG[speedMode].ms;

  const clearSpeechAdvanceTimer = useCallback(() => {
    if (speechAdvanceTimerRef.current !== null) {
      window.clearTimeout(speechAdvanceTimerRef.current);
      speechAdvanceTimerRef.current = null;
    }
  }, []);

  // Detecta voces en español disponibles en el navegador; si no hay, se oculta el interruptor.
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }

    const updateVoice = () => {
      const voices = window.speechSynthesis.getVoices();
      setSpanishVoice(selectSpanishVoice(voices));
    };

    updateVoice();
    window.speechSynthesis.addEventListener('voiceschanged', updateVoice);
    return () => {
      window.speechSynthesis.removeEventListener('voiceschanged', updateVoice);
      cancelActiveSpeech();
      clearSpeechAdvanceTimer();
    };
  }, [clearSpeechAdvanceTimer]);

  useEffect(() => {
    cancelActiveSpeech();
    clearSpeechAdvanceTimer();
    setStepIndex(0);
    setStrokeIndex(0);
    setIsPlaying(false);
    setIsFinished(false);
  }, [rotations, clearSpeechAdvanceTimer]);

  // Botón externo "Ver en cámara rápida".
  useEffect(() => {
    if (fastPlayTrigger === 0 || totalSteps === 0) return;
    cancelActiveSpeech();
    clearSpeechAdvanceTimer();
    setSpeedMode('fast');
    setStepIndex(0);
    setStrokeIndex(0);
    setIsFinished(false);
    setIsPlaying(true);
  }, [fastPlayTrigger, totalSteps, clearSpeechAdvanceTimer]);

  // Botón externo "Explicación paso a paso".
  useEffect(() => {
    if (guidedPlayTrigger === 0 || totalSteps === 0) return;
    cancelActiveSpeech();
    clearSpeechAdvanceTimer();
    setSpeedMode('learn');
    setStepIndex(0);
    setStrokeIndex(0);
    setIsFinished(false);
    setIsPlaying(true);
  }, [guidedPlayTrigger, totalSteps, clearSpeechAdvanceTimer]);

  const safeIndex = Math.min(stepIndex, Math.max(0, totalSteps - 1));
  const currentStep = totalSteps > 0 ? rotations[safeIndex] : null;
  const previousMatrix = safeIndex === 0 ? initialMatrix : rotations[safeIndex - 1]?.r ?? initialMatrix;

  const stepMath = useMemo(() => {
    if (!currentStep) return null;
    return buildGivensStepMath(currentStep, previousMatrix, safeIndex, totalSteps);
  }, [currentStep, previousMatrix, safeIndex, totalSteps]);

  const currentNarration = useMemo(() => {
    if (!stepMath) {
      return 'La matriz ya es triangular superior y no requirió rotaciones.';
    }
    if (isFinished) {
      return FINAL_WHITEBOARD_NARRATION;
    }
    if (!isWhiteboardMode) {
      return `Gira fila pivote F${stepMath.pivotRow + 1} y fila objetivo F${stepMath.targetRow + 1} para llevar ${stepMath.bText} a 0.`;
    }
    return stepMath.strokes[strokeIndex].narration;
  }, [stepMath, isFinished, isWhiteboardMode, strokeIndex]);

  const currentSpokenText = useMemo(() => {
    if (!stepMath) return '';
    if (isFinished) {
      return toSpokenSpanish(FINAL_WHITEBOARD_NARRATION);
    }
    if (!isWhiteboardMode) {
      return toSpokenSpanish(currentNarration);
    }
    return stepMath.strokes[strokeIndex].spokenText;
  }, [stepMath, isFinished, isWhiteboardMode, currentNarration, strokeIndex]);

  const advanceAutomatic = useCallback(() => {
    if (totalSteps === 0) return;

    if (!isWhiteboardMode) {
      setStepIndex((prev) => {
        if (prev >= totalSteps - 1) {
          setIsPlaying(false);
          setIsFinished(true);
          return prev;
        }
        return prev + 1;
      });
      return;
    }

    // En modo pizarra avanza trazo por trazo (0..5) y luego pasa a la siguiente rotación.
    if (strokeIndex < STROKES_PER_ROTATION - 1) {
      setStrokeIndex((prev) => Math.min(STROKES_PER_ROTATION - 1, prev + 1) as WhiteboardStrokeIndex);
      return;
    }

    if (safeIndex < totalSteps - 1) {
      setStepIndex((prev) => Math.min(totalSteps - 1, prev + 1));
      setStrokeIndex(0);
    } else {
      setIsPlaying(false);
      setIsFinished(true);
    }
  }, [totalSteps, isWhiteboardMode, strokeIndex, safeIndex]);

  // Avance automático por temporizador cuando la voz no está controlando el ritmo.
  const voiceDrivesCadence = voiceEnabled && spanishVoice !== null && isWhiteboardMode;

  useEffect(() => {
    if (!isPlaying || totalSteps === 0 || voiceDrivesCadence) return;

    const timer = window.setTimeout(() => {
      advanceAutomatic();
    }, speedMs);

    return () => {
      window.clearTimeout(timer);
    };
  }, [isPlaying, totalSteps, voiceDrivesCadence, speedMs, safeIndex, strokeIndex, advanceAutomatic]);

  // Si el usuario cambia a otra pestaña, silencia la voz y pausa para no narrar en segundo plano.
  useEffect(() => {
    if (isActive) return;
    cancelActiveSpeech();
    clearSpeechAdvanceTimer();
    setIsPlaying(false);
  }, [isActive, clearSpeechAdvanceTimer]);

  // Síntesis de voz en español: habla el trazo actual y, si está reproduciendo, espera a que termine.
  useEffect(() => {
    clearSpeechAdvanceTimer();
    if (!isActive || !voiceEnabled || !spanishVoice || totalSteps === 0 || !currentSpokenText) {
      cancelActiveSpeech();
      return;
    }
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }

    cancelActiveSpeech();
    const utterance = new SpeechSynthesisUtterance(currentSpokenText);
    utterance.voice = spanishVoice;
    utterance.lang = spanishVoice.lang;
    utterance.rate = speedMode === 'learn' ? 0.96 : 1.08;

    let handled = false;
    const scheduleNextIfPlaying = () => {
      if (handled || !isPlaying || isFinished || !isWhiteboardMode) return;
      handled = true;
      clearSpeechAdvanceTimer();
      speechAdvanceTimerRef.current = window.setTimeout(() => {
        speechAdvanceTimerRef.current = null;
        advanceAutomatic();
      }, 650);
    };

    utterance.onend = scheduleNextIfPlaying;
    utterance.onerror = scheduleNextIfPlaying;
    window.speechSynthesis.speak(utterance);

    // Respaldo de seguridad por si algún navegador omite el evento onend.
    if (isPlaying && !isFinished && isWhiteboardMode) {
      speechAdvanceTimerRef.current = window.setTimeout(() => {
        speechAdvanceTimerRef.current = null;
        if (!handled) {
          handled = true;
          advanceAutomatic();
        }
      }, Math.max(speedMs + 3500, 9000));
    }

    return () => {
      handled = true;
      clearSpeechAdvanceTimer();
      cancelActiveSpeech();
    };
  }, [
    isActive,
    voiceEnabled,
    spanishVoice,
    totalSteps,
    currentSpokenText,
    speedMode,
    isPlaying,
    isFinished,
    isWhiteboardMode,
    speedMs,
    advanceAutomatic,
    clearSpeechAdvanceTimer,
  ]);

  // Tecla Escape para saltar al resultado cuando está reproduciendo (respeta modales activos).
  useEffect(() => {
    if (!isPlaying || totalSteps === 0) return;

    const onWindowKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || document.querySelector('[role="alertdialog"]')) {
        return;
      }
      event.preventDefault();
      cancelActiveSpeech();
      clearSpeechAdvanceTimer();
      setIsPlaying(false);
      setStepIndex(totalSteps - 1);
      setStrokeIndex(5);
      setIsFinished(true);
    };

    window.addEventListener('keydown', onWindowKeyDown);
    return () => {
      window.removeEventListener('keydown', onWindowKeyDown);
    };
  }, [isPlaying, totalSteps, clearSpeechAdvanceTimer]);

  if (totalSteps === 0 || !currentStep || !stepMath) {
    return (
      <article
        aria-label="Paso a paso de rotaciones"
        className="flex flex-col gap-2 rounded-lg border border-outline-variant bg-surface-container-lowest p-5 shadow-card"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5">
            <h3 className="font-title text-title-md text-on-surface">Paso a paso</h3>
            <InfoHint
              topic="Paso a paso"
              text="Muestra cada rotación de Givens que convierte un número bajo la diagonal en 0 hasta obtener la matriz triangular R."
            />
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-success-container px-3 py-1 font-label text-label-sm text-on-success-container">
            <CheckCircleIcon className="h-3.5 w-3.5" />
            <span>0 rotaciones</span>
          </span>
        </div>
        <p className="font-body text-body-md text-on-surface-variant">
          La matriz ya es triangular superior y no requirió rotaciones para completarse.
        </p>
      </article>
    );
  }

  function stopPlayback() {
    cancelActiveSpeech();
    clearSpeechAdvanceTimer();
    setIsPlaying(false);
  }

  function goPrevRotation() {
    stopPlayback();
    if (isFinished) {
      setIsFinished(false);
      setStrokeIndex(0);
      return;
    }
    setStepIndex((prev) => Math.max(0, prev - 1));
    setStrokeIndex(0);
  }

  function goNextRotation() {
    stopPlayback();
    if (isFinished) return;
    if (safeIndex >= totalSteps - 1) {
      setStrokeIndex(5);
      setIsFinished(true);
      return;
    }
    setStepIndex((prev) => Math.min(totalSteps - 1, prev + 1));
    setStrokeIndex(0);
  }

  function goPrevStroke() {
    stopPlayback();
    if (!isWhiteboardMode) {
      goPrevRotation();
      return;
    }
    if (isFinished) {
      setIsFinished(false);
      setStepIndex(totalSteps - 1);
      setStrokeIndex(5);
      return;
    }
    if (strokeIndex > 0) {
      setStrokeIndex((prev) => Math.max(0, prev - 1) as WhiteboardStrokeIndex);
    } else if (safeIndex > 0) {
      setStepIndex((prev) => Math.max(0, prev - 1));
      setStrokeIndex(5);
    }
  }

  function goNextStroke() {
    stopPlayback();
    if (!isWhiteboardMode) {
      goNextRotation();
      return;
    }
    if (isFinished) return;
    if (strokeIndex < STROKES_PER_ROTATION - 1) {
      setStrokeIndex((prev) => Math.min(STROKES_PER_ROTATION - 1, prev + 1) as WhiteboardStrokeIndex);
    } else if (safeIndex < totalSteps - 1) {
      setStepIndex((prev) => Math.min(totalSteps - 1, prev + 1));
      setStrokeIndex(0);
    } else {
      setIsFinished(true);
    }
  }

  function handleSelectRotationFromMap(targetIdx: number) {
    stopPlayback();
    setIsFinished(false);
    setStepIndex(Math.max(0, Math.min(totalSteps - 1, targetIdx)));
    setStrokeIndex(0);
  }

  function handleSelectStroke(targetStroke: WhiteboardStrokeIndex) {
    stopPlayback();
    setIsFinished(false);
    setStrokeIndex(targetStroke);
  }

  function handleRestart() {
    stopPlayback();
    setIsFinished(false);
    setStepIndex(0);
    setStrokeIndex(0);
  }

  function handleSkipToResult() {
    stopPlayback();
    setStepIndex(totalSteps - 1);
    setStrokeIndex(5);
    setIsFinished(true);
  }

  function togglePlay() {
    if (isPlaying) {
      stopPlayback();
      return;
    }
    const atEnd =
      isFinished ||
      (!isWhiteboardMode && safeIndex >= totalSteps - 1) ||
      (isWhiteboardMode && safeIndex >= totalSteps - 1 && strokeIndex >= STROKES_PER_ROTATION - 1);

    if (atEnd) {
      setStepIndex(0);
      setStrokeIndex(0);
    }
    setIsFinished(false);
    setIsPlaying(true);
  }

  function handleSpeedChange(nextMode: SpeedMode) {
    cancelActiveSpeech();
    clearSpeechAdvanceTimer();
    setSpeedMode(nextMode);
    if (nextMode === 'fast') {
      setStrokeIndex(5);
    } else if (!isFinished && speedMode === 'fast') {
      setStrokeIndex(0);
    }
  }

  function handleToggleVoice() {
    if (voiceEnabled) {
      cancelActiveSpeech();
      clearSpeechAdvanceTimer();
      setVoiceEnabled(false);
    } else {
      setVoiceEnabled(true);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    const targetTag = (event.target as HTMLElement | null)?.tagName;
    if (targetTag === 'INPUT' || targetTag === 'SELECT' || targetTag === 'TEXTAREA') {
      return;
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      if (event.shiftKey) {
        goPrevRotation();
      } else {
        goPrevStroke();
      }
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      if (event.shiftKey) {
        goNextRotation();
      } else {
        goNextStroke();
      }
    } else if (event.key === 'Home') {
      event.preventDefault();
      handleRestart();
    } else if (event.key === 'End') {
      event.preventDefault();
      handleSkipToResult();
    } else if (event.key === ' ' && targetTag !== 'BUTTON') {
      event.preventDefault();
      togglePlay();
    }
  }

  const atVeryStart = safeIndex === 0 && (!isWhiteboardMode || strokeIndex === 0) && !isFinished;
  const previousValue = previousMatrix[currentStep.targetRow]?.[currentStep.column] ?? 0;

  // En pizarra la flecha gira a partir del trazo 4 (índice 3) y marca b -> 0 en trazos 5 y 6.
  const geometryRotated = isFinished || !isWhiteboardMode || strokeIndex >= 3;
  const geometryDropCheck = isFinished || !isWhiteboardMode || strokeIndex >= 4;

  return (
    <div
      role="group"
      aria-label="Paso a paso de rotaciones de Givens"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      className="flex flex-col gap-4 rounded-lg focus-visible:outline-2 focus-visible:outline-primary"
    >
      {/* 1. Mapa compacto de ceros bajo la diagonal y progreso */}
      <GivensZeroMap
        initialMatrix={initialMatrix}
        rotations={rotations}
        activeStepIndex={safeIndex}
        isFinished={isFinished}
        onSelectStep={handleSelectRotationFromMap}
        activeStroke={strokeIndex}
        showStrokeProgress={isWhiteboardMode}
      />

      {/* 2. Narración siempre visible + controles de reproducción, velocidad y voz */}
      <article className="flex flex-col gap-3 rounded-lg border border-outline-variant bg-surface-container-lowest p-4 shadow-card">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-label text-label-sm uppercase text-primary">
                {isFinished
                  ? 'Resumen'
                  : isWhiteboardMode
                    ? stepMath.strokes[strokeIndex].shortTitle
                    : `Rotación ${safeIndex + 1} de ${totalSteps}`}
              </span>
              <InfoHint
                topic="Paso a paso"
                text="Cada rotación de Givens gira dos filas para volver 0 un número bajo la diagonal, sin cambiar las longitudes."
                align="start"
              />
              {isFinished && (
                <span className="inline-flex items-center gap-1 rounded-full bg-success-container px-2.5 py-0.5 font-label text-label-sm text-on-success-container">
                  <CheckCircleIcon className="h-3.5 w-3.5 shrink-0" />
                  <span>Listo</span>
                </span>
              )}
            </div>

            <p
              aria-live="polite"
              aria-atomic="true"
              className="font-body text-body-md font-medium leading-snug text-on-surface"
            >
              {currentNarration}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Selector de velocidad: Para aprender, Normal, Rápida */}
            <div
              role="group"
              aria-label="Velocidad y modo del paso a paso"
              className="inline-flex flex-wrap items-center rounded-full border border-outline-variant bg-surface-container p-0.5"
            >
              {SPEED_OPTIONS.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => handleSpeedChange(mode)}
                  aria-pressed={speedMode === mode}
                  title={SPEED_CONFIG[mode].description}
                  className={`rounded-full px-2.5 py-1 font-label text-label-sm transition-colors duration-150 cursor-pointer ${
                    speedMode === mode
                      ? 'bg-primary text-on-primary shadow-card'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {SPEED_CONFIG[mode].label}
                </button>
              ))}
            </div>

            {/* Interruptor de narración en voz alta: solo visible si hay voz en español */}
            {spanishVoice !== null && (
              <button
                type="button"
                role="switch"
                aria-checked={voiceEnabled}
                onClick={handleToggleVoice}
                title={`Narrar en voz alta (${spanishVoice.lang})`}
                className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 py-1 font-label text-label-sm transition-colors duration-150 cursor-pointer ${
                  voiceEnabled
                    ? 'border-secondary bg-secondary-container text-on-secondary-container'
                    : 'border-outline-variant bg-surface-container-low text-on-surface-variant hover:border-primary hover:text-primary'
                }`}
              >
                {voiceEnabled ? (
                  <VolumeOnIcon className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <VolumeOffIcon className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>Narrar en voz alta</span>
              </button>
            )}
          </div>
        </div>

        {/* Botones de navegación (por trazo y por rotación) */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-outline-variant/70 pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {isWhiteboardMode && (
              <motion.button
                type="button"
                onClick={goPrevRotation}
                disabled={safeIndex === 0 && !isFinished}
                whileTap={reducedMotion ? undefined : { scale: 0.96 }}
                aria-label="Rotación anterior"
                title="Rotación anterior (Shift + Flecha izquierda)"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-outline-variant bg-surface-container-low text-on-surface transition-colors hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
              >
                <ChevronsLeftIcon className="h-4 w-4" />
              </motion.button>
            )}

            <motion.button
              type="button"
              onClick={goPrevStroke}
              disabled={atVeryStart}
              whileTap={reducedMotion ? undefined : { scale: 0.96 }}
              aria-label={isWhiteboardMode ? 'Trazo anterior' : 'Rotación anterior'}
              title={isWhiteboardMode ? 'Trazo anterior (Flecha izquierda)' : 'Rotación anterior'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-outline-variant bg-surface-container-low text-on-surface transition-colors hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeftIcon className="h-4 w-4" />
            </motion.button>

            <motion.button
              type="button"
              onClick={togglePlay}
              whileTap={reducedMotion ? undefined : { scale: 0.97 }}
              className="inline-flex min-h-9 min-w-[7rem] items-center justify-center gap-1.5 rounded-full bg-primary px-4 py-1.5 font-label text-label-md text-on-primary shadow-card transition-colors hover:bg-primary-container cursor-pointer"
            >
              {isPlaying ? (
                <>
                  <PauseIcon className="h-3.5 w-3.5" />
                  <span>Pausar</span>
                </>
              ) : (
                <>
                  <PlayIcon className="h-3.5 w-3.5" />
                  <span>{isFinished ? 'Repetir' : 'Reproducir'}</span>
                </>
              )}
            </motion.button>

            <motion.button
              type="button"
              onClick={goNextStroke}
              disabled={isFinished}
              whileTap={reducedMotion ? undefined : { scale: 0.96 }}
              aria-label={isWhiteboardMode ? 'Siguiente trazo' : 'Siguiente rotación'}
              title={isWhiteboardMode ? 'Siguiente trazo (Flecha derecha)' : 'Siguiente rotación'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-outline-variant bg-surface-container-low text-on-surface transition-colors hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              <ChevronRightIcon className="h-4 w-4" />
            </motion.button>

            {isWhiteboardMode && (
              <motion.button
                type="button"
                onClick={goNextRotation}
                disabled={isFinished}
                whileTap={reducedMotion ? undefined : { scale: 0.96 }}
                aria-label="Siguiente rotación"
                title="Siguiente rotación (Shift + Flecha derecha)"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-outline-variant bg-surface-container-low text-on-surface transition-colors hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
              >
                <ChevronsRightIcon className="h-4 w-4" />
              </motion.button>
            )}

            <motion.button
              type="button"
              onClick={handleRestart}
              disabled={atVeryStart && !isPlaying}
              whileTap={reducedMotion ? undefined : { scale: 0.96 }}
              aria-label="Reiniciar recorrido"
              title="Reiniciar al principio"
              className="inline-flex h-9 items-center justify-center gap-1 rounded-full border border-outline-variant bg-surface-container-low px-3 font-label text-label-sm text-on-surface transition-colors hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              <ResetIcon className="h-3.5 w-3.5" />
              <span>Reiniciar</span>
            </motion.button>

            {(isPlaying || !isFinished) && (
              <button
                type="button"
                onClick={handleSkipToResult}
                className="inline-flex h-9 items-center justify-center rounded-full border border-outline-variant bg-surface-container-lowest px-3 font-label text-label-sm text-primary transition-colors hover:border-primary hover:bg-surface-container-low cursor-pointer"
              >
                Ver resultado
              </button>
            )}
          </div>

          <span className="font-body text-body-sm text-on-surface-variant">
            {isPlaying
              ? 'Esc para ver resultado'
              : isWhiteboardMode
                ? 'Flechas: trazo · Shift+Flechas: rotación'
                : 'Flechas o Espacio para controlar'}
          </span>
        </div>
      </article>

      {/* 3. Área principal: Pizarra (o tabla rápida en modo Rápida) + Geometría en movimiento */}
      <div className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-12 lg:grid-cols-1 xl:grid-cols-12">
        <div className="md:col-span-7 lg:col-span-1 xl:col-span-7">
          {isWhiteboardMode ? (
            <GivensWhiteboard
              stepMath={stepMath}
              activeStroke={strokeIndex}
              isFinished={isFinished}
              initialMatrix={initialMatrix}
              qMatrix={qMatrix}
              rMatrix={rMatrix}
              checks={checks}
              decimals={decimals}
              onSelectStroke={handleSelectStroke}
            />
          ) : (
            /* Cámara rápida compacta sin pizarra detallada */
            <article className="flex h-full flex-col justify-between gap-4 rounded-lg border border-outline-variant bg-surface-container-lowest p-4 shadow-card sm:p-5">
              <header className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-title text-title-md text-on-surface">
                    {isFinished
                      ? 'Matriz R final'
                      : `Rotación ${safeIndex + 1} de ${totalSteps} · Columna ${currentStep.column + 1}`}
                  </h3>
                  {isFinished && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-success-container px-2.5 py-0.5 font-label text-label-sm text-on-success-container">
                      <CheckCircleIcon className="h-3.5 w-3.5" />
                      <span>Listo</span>
                    </span>
                  )}
                </div>
                <span className="font-body text-body-sm text-on-surface-variant">
                  Cámara rápida
                </span>
              </header>

              <div className="overflow-x-auto rounded-md border border-outline-variant bg-surface-container-low p-3">
                <table
                  className="w-full border-separate border-spacing-1.5"
                  aria-label={
                    isFinished
                      ? 'Matriz R final'
                      : `Matriz R en la rotación ${safeIndex + 1} de ${totalSteps}`
                  }
                >
                  <thead>
                    <tr>
                      <th
                        scope="col"
                        className="px-1.5 py-1 text-left font-label text-label-sm text-on-surface-variant"
                      >
                        Fila
                      </th>
                      {(currentStep.r[0] ?? []).map((_, colIdx) => (
                        <th
                          key={`col-h-${colIdx}`}
                          scope="col"
                          className={`font-mono-tabular px-2 py-1 text-right text-mono-sm ${
                            !isFinished && colIdx === currentStep.column
                              ? 'font-semibold text-primary'
                              : 'text-on-surface-variant'
                          }`}
                        >
                          C{colIdx + 1}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {currentStep.r.map((row, rowIdx) => {
                      const isPivot = !isFinished && rowIdx === currentStep.pivotRow;
                      const isTarget = !isFinished && rowIdx === currentStep.targetRow;

                      return (
                        <tr key={`step-r-${rowIdx}`}>
                          <th scope="row" className="whitespace-nowrap pr-1 text-left">
                            <span
                              className={`font-mono-tabular inline-flex items-center gap-1 rounded-sm px-2 py-1 text-mono-sm ${
                                isPivot
                                  ? 'bg-secondary-container font-semibold text-on-secondary-container'
                                  : isTarget
                                    ? 'bg-warning-container font-semibold text-on-warning-container'
                                    : 'text-on-surface-variant'
                              }`}
                            >
                              F{rowIdx + 1}
                              {isPivot && <span>P</span>}
                              {isTarget && <span>T</span>}
                            </span>
                          </th>

                          {row.map((cell, colIdx) => {
                            const isAnnihilated =
                              !isFinished &&
                              rowIdx === currentStep.targetRow &&
                              colIdx === currentStep.column;
                            const isPivotElement =
                              !isFinished &&
                              rowIdx === currentStep.pivotRow &&
                              colIdx === currentStep.column;
                            const isBelowDiagonalZero = rowIdx > colIdx && isExactZero(cell);

                            let cellState: CellVariantState = 'normal';
                            if (isFinished) {
                              cellState = 'final';
                            } else if (isAnnihilated) {
                              cellState = 'annihilated';
                            } else if (isPivot) {
                              cellState = 'pivot';
                            } else if (isTarget) {
                              cellState = 'target';
                            }

                            const variantCtx: CellVariantContext = {
                              reducedMotion,
                              belowDiagonalZero: isBelowDiagonalZero,
                              pivotElement: isPivotElement,
                            };

                            return (
                              <td key={`step-c-${rowIdx}-${colIdx}`} className="p-0">
                                <motion.div
                                  key={`cell-${rowIdx}-${colIdx}`}
                                  variants={CELL_VARIANTS}
                                  initial="normal"
                                  animate={cellState}
                                  custom={variantCtx}
                                  title={`R[${rowIdx + 1}, ${colIdx + 1}] = ${formatFullPrecision(cell)}`}
                                  className={`font-mono-tabular relative min-w-[4.25rem] overflow-hidden rounded-sm border px-2.5 py-2 text-right text-mono-sm ${
                                    isAnnihilated ||
                                    isPivotElement ||
                                    (isFinished && isBelowDiagonalZero)
                                      ? 'font-semibold'
                                      : ''
                                  }`}
                                >
                                  {isAnnihilated ? (
                                    <div className="relative flex items-center justify-end">
                                      {!reducedMotion && (
                                        <motion.span
                                          key={`prev-${safeIndex}-${rowIdx}-${colIdx}`}
                                          aria-hidden="true"
                                          initial={{ opacity: 0.95, scale: 1, y: 0 }}
                                          animate={{ opacity: 0, scale: 0.65, y: -7 }}
                                          transition={{ duration: 0.34, ease: 'easeOut' }}
                                          className="pointer-events-none absolute right-0 text-warning line-through"
                                        >
                                          {formatMatrixNumber(previousValue, decimals)}
                                        </motion.span>
                                      )}
                                      <motion.span
                                        key={`zero-${safeIndex}-${rowIdx}-${colIdx}`}
                                        initial={
                                          reducedMotion
                                            ? { opacity: 0 }
                                            : { opacity: 0, scale: 0.65, y: 5 }
                                        }
                                        animate={
                                          reducedMotion
                                            ? { opacity: 1 }
                                            : { opacity: 1, scale: 1, y: 0 }
                                        }
                                        transition={
                                          reducedMotion
                                            ? { duration: 0.1 }
                                            : { duration: 0.28, delay: 0.1, ease: 'easeOut' }
                                        }
                                        className="font-semibold text-on-success-container"
                                      >
                                        0
                                      </motion.span>
                                    </div>
                                  ) : (
                                    formatMatrixNumber(cell, decimals)
                                  )}
                                </motion.div>
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <footer className="flex flex-wrap items-center gap-4 font-body text-body-sm text-on-surface-variant">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="h-3 w-3 rounded-full border border-accent-cyan bg-secondary-container"
                  />
                  Fila pivote (cian)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="h-3 w-3 rounded-full border border-warning bg-warning-container"
                  />
                  Fila objetivo (ámbar)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="h-3 w-3 rounded-full border border-success bg-success-container"
                  />
                  Anulado a 0
                </span>
              </footer>
            </article>
          )}
        </div>

        <div className="md:col-span-5 lg:col-span-1 xl:col-span-5">
          <GivensGeometry
            a={stepMath.a}
            b={stepMath.b}
            c={stepMath.c}
            s={stepMath.s}
            radius={stepMath.radius}
            thetaRad={stepMath.thetaRad}
            thetaDeg={stepMath.thetaDeg}
            pivotRow={stepMath.pivotRow}
            targetRow={stepMath.targetRow}
            column={stepMath.column}
            stepIndex={safeIndex}
            rotated={geometryRotated}
            showDropCheck={geometryDropCheck}
            isFinished={isFinished}
          />
        </div>
      </div>
    </div>
  );
}
