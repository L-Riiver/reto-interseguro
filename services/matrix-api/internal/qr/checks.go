package qr

import (
	"math"

	"matrix-api/internal/matrix"
)

// Checks mide qué tan buena es la factorización. Se devuelve en la respuesta
// para que cualquiera compruebe el resultado sin recalcularlo.
type Checks struct {
	// ReconstructionError es ||Q·R - A||F / max(1, ||A||F).
	ReconstructionError float64
	// OrthogonalityError es ||Qᵀ·Q - I||F.
	OrthogonalityError float64
}

// Verify calcula los Checks de una factorización de a.
func Verify(a matrix.Matrix, result Result) Checks {
	reconstruction := result.Q.Mul(result.R).FrobeniusDistance(a) / math.Max(1, a.FrobeniusNorm())

	qtq := result.Q.Transpose().Mul(result.Q)
	orthogonality := qtq.FrobeniusDistance(matrix.Identity(qtq.Rows))

	return Checks{ReconstructionError: reconstruction, OrthogonalityError: orthogonality}
}
