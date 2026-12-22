/**
 * Octave-band centres shared by noise layers, the master EQ and calibration. Kept apart from scene.ts so the
 * audio thread does not load the schema library.
 */
export const BAND_HZ = [31, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;
