/** Turns a picture and a sound into something chat apps play. */
export interface VideoMaker {
  /** Whether it can work here at all. */
  available(): Promise<boolean>;
  /** An MP4 that shows `picture` (PNG) while `sound` (WAV) plays. */
  still(picture: Uint8Array, sound: Uint8Array, seconds: number): Promise<Uint8Array>;
}
