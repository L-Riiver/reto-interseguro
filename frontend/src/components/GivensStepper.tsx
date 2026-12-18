import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import type { GivensRotationStep, QrChecks } from '../api/types';
import {
  buildGivensStepMath,
  FINAL_WHITEBOARD_NARRATION,
  selectSpanishVoice,
  STROKES_PER_ROTATION,
  toSpokenSpanish,
  type WhiteboardStrokeIndex,
} from '../utils/givensNarration';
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
  guidedPlayTrigger?: number;
  /** Indica si la vista del paso a paso está visible; si se oculta, detiene la voz. */
  isActive?: boolean;
}

type SpeedMode = 'learn' | 'normal';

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
};

const SPEED_OPTIONS: readonly SpeedMode[] = ['learn', 'normal'];

function cancelActiveSpeech() {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

/**
 * Recorrido didáctico de las rotaciones de Givens en pizarra manuscrita de 6 trazos,
 * geometría en movimiento, mapa de ceros y narración opcional en voz alta.
 */
export function GivensStepper({
  rotations,
  initialMatrix,
  qMatrix,
  rMatrix,
  checks,
  decimals,
  guidedPlayTrigger = 0,
  isActive = true,
}: GivensStepperProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const [stepIndex, setStepIndex] = useState(0);
  const [strokeIndex, setStrokeIndex] = useState<WhiteboardStrokeIndex>(0);
  const [isPlaying, setIsPlaying] = useState(false);
  // Pausa pedida por el usuario: ni la voz ni la pizarra siguen hasta reanudar o navegar.
  const [isPaused, setIsPaused] = useState(false);
  const [isFinished, setIsFinished] = useState(false);
  const [speedMode, setSpeedMode] = useState<SpeedMode>('learn');
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [spanishVoice, setSpanishVoice] = useState<SpeechSynthesisVoice | null>(null);
  const speechAdvanceTimerRef = useRef<number | null>(null);

  const totalSteps = rotations.length;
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
    setIsPaused(false);
    setIsFinished(false);
  }, [rotations, clearSpeechAdvanceTimer]);

  // Botón externo "Ver explicación paso a paso".
  useEffect(() => {
    if (guidedPlayTrigger === 0 || totalSteps === 0) return;
    cancelActiveSpeech();
    clearSpeechAdvanceTimer();
    setSpeedMode('learn');
    setStepIndex(0);
    setStrokeIndex(0);
    setIsFinished(false);
    setIsPaused(false);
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
    return stepMath.strokes[strokeIndex].narration;
  }, [stepMath, isFinished, strokeIndex]);

  const currentSpokenText = useMemo(() => {
    if (!stepMath) return '';
    if (isFinished) {
      return toSpokenSpanish(FINAL_WHITEBOARD_NARRATION);
    }
    return stepMath.strokes[strokeIndex].spokenText;
  }, [stepMath, isFinished, strokeIndex]);

  const advanceAutomatic = useCallback(() => {
    if (totalSteps === 0) return;

    // Avanza trazo por trazo (0..5) y luego pasa a la siguiente rotación.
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
  }, [totalSteps, strokeIndex, safeIndex]);

  // Avance automático por temporizador cuando la voz no está controlando el ritmo.
  const voiceDrivesCadence = voiceEnabled && spanishVoice !== null;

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
  // En pausa calla: este efecto se repite al cambiar isPlaying y, sin el control, releería la frase.
  useEffect(() => {
    clearSpeechAdvanceTimer();
    if (
      !isActive ||
      isPaused ||
      !voiceEnabled ||
      !spanishVoice ||
      totalSteps === 0 ||
      !currentSpokenText
    ) {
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
      if (handled || !isPlaying || isFinished) return;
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
    if (isPlaying && !isFinished) {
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
    isPaused,
    voiceEnabled,
    spanishVoice,
    totalSteps,
    currentSpokenText,
    speedMode,
    isPlaying,
    isFinished,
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
    setIsPaused(false);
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
      setIsPaused(true);
      return;
    }
    const atEnd =
      isFinished ||
      (safeIndex >= totalSteps - 1 && strokeIndex >= STROKES_PER_ROTATION - 1);

    if (atEnd) {
      setStepIndex(0);
      setStrokeIndex(0);
    }
    setIsFinished(false);
    setIsPaused(false);
    setIsPlaying(true);
  }

  function handleSpeedChange(nextMode: SpeedMode) {
    cancelActiveSpeech();
    clearSpeechAdvanceTimer();
    setSpeedMode(nextMode);
  }

  function handleToggleVoice() {
    if (voiceEnabled) {
      cancelActiveSpeech();
      clearSpeechAdvanceTimer();
      setVoiceEnabled(false);
    } else {
      setIsPaused(false);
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

  const atVeryStart = safeIndex === 0 && strokeIndex === 0 && !isFinished;

  // La flecha gira a partir del trazo 4 (índice 3) y marca b -> 0 en trazos 5 y 6.
  const geometryRotated = isFinished || strokeIndex >= 3;
  const geometryDropCheck = isFinished || strokeIndex >= 4;

  return (
    <div
      role="group"
      aria-label="Paso a paso de rotaciones de Givens"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      className="flex flex-col gap-3 rounded-lg focus-visible:outline-2 focus-visible:outline-primary"
    >
      {/* 1. Mapa compacto de ceros bajo la diagonal y progreso */}
      <GivensZeroMap
        initialMatrix={initialMatrix}
        rotations={rotations}
        activeStepIndex={safeIndex}
        isFinished={isFinished}
        onSelectStep={handleSelectRotationFromMap}
        activeStroke={strokeIndex}
        showStrokeProgress
      />

      {/* 2. Narración siempre visible + controles de reproducción, velocidad y voz */}
      <article className="flex flex-col gap-2.5 rounded-lg border border-outline-variant bg-surface-container-lowest p-3.5 shadow-card">
        <div className="flex flex-wrap items-start justify-between gap-2.5">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-label text-label-sm uppercase text-primary">
                {isFinished ? 'Resumen' : stepMath.strokes[strokeIndex].shortTitle}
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
            {/* Selector de velocidad: Para aprender, Normal */}
            <div
              role="group"
              aria-label="Velocidad del paso a paso"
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
                <span>Voz</span>
              </button>
            )}
          </div>
        </div>

        {/* Botones de navegación (por trazo y por rotación) */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-outline-variant/70 pt-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <motion.button
              type="button"
              onClick={goPrevRotation}
              disabled={safeIndex === 0 && !isFinished}
              whileTap={reducedMotion ? undefined : { scale: 0.96 }}
              aria-label="Rotación anterior"
              title="Rotación anterior (Shift + Flecha izquierda)"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-outline-variant bg-surface-container-low text-on-surface transition-colors hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              <ChevronsLeftIcon className="h-4 w-4" />
            </motion.button>

            <motion.button
              type="button"
              onClick={goPrevStroke}
              disabled={atVeryStart}
              whileTap={reducedMotion ? undefined : { scale: 0.96 }}
              aria-label="Trazo anterior"
              title="Trazo anterior (Flecha izquierda)"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-outline-variant bg-surface-container-low text-on-surface transition-colors hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeftIcon className="h-4 w-4" />
            </motion.button>

            <motion.button
              type="button"
              onClick={togglePlay}
              whileTap={reducedMotion ? undefined : { scale: 0.97 }}
              className="inline-flex min-h-8 min-w-[6.5rem] items-center justify-center gap-1.5 rounded-full bg-primary px-3.5 py-1 font-label text-label-md text-on-primary shadow-card transition-colors hover:bg-primary-container cursor-pointer"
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
              aria-label="Siguiente trazo"
              title="Siguiente trazo (Flecha derecha)"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-outline-variant bg-surface-container-low text-on-surface transition-colors hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              <ChevronRightIcon className="h-4 w-4" />
            </motion.button>

            <motion.button
              type="button"
              onClick={goNextRotation}
              disabled={isFinished}
              whileTap={reducedMotion ? undefined : { scale: 0.96 }}
              aria-label="Siguiente rotación"
              title="Siguiente rotación (Shift + Flecha derecha)"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-outline-variant bg-surface-container-low text-on-surface transition-colors hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              <ChevronsRightIcon className="h-4 w-4" />
            </motion.button>

            <motion.button
              type="button"
              onClick={handleRestart}
              disabled={atVeryStart && !isPlaying}
              whileTap={reducedMotion ? undefined : { scale: 0.96 }}
              aria-label="Reiniciar recorrido"
              title="Reiniciar al principio"
              className="inline-flex h-8 items-center justify-center gap-1 rounded-full border border-outline-variant bg-surface-container-low px-2.5 font-label text-label-sm text-on-surface transition-colors hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              <ResetIcon className="h-3.5 w-3.5" />
              <span>Reiniciar</span>
            </motion.button>

            {(isPlaying || !isFinished) && (
              <button
                type="button"
                onClick={handleSkipToResult}
                className="inline-flex h-8 items-center justify-center rounded-full border border-outline-variant bg-surface-container-lowest px-2.5 font-label text-label-sm text-primary transition-colors hover:border-primary hover:bg-surface-container-low cursor-pointer"
              >
                Ver resumen
              </button>
            )}
          </div>

          <span className="font-body text-body-sm text-on-surface-variant">
            {isPlaying ? 'Esc para ir al final' : 'Flechas: trazo · Shift+Flechas: rotación'}
          </span>
        </div>
      </article>

      {/* 3. Área principal: Pizarra + Geometría en movimiento */}
      <div className="grid grid-cols-1 items-stretch gap-3 md:grid-cols-12 lg:grid-cols-1 xl:grid-cols-12">
        <div className="md:col-span-7 lg:col-span-1 xl:col-span-7">
          <GivensWhiteboard
            stepMath={stepMath}
            activeStroke={strokeIndex}
            isFinished={isFinished}
            isPaused={isPaused}
            initialMatrix={initialMatrix}
            qMatrix={qMatrix}
            rMatrix={rMatrix}
            checks={checks}
            decimals={decimals}
            onSelectStroke={handleSelectStroke}
          />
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
