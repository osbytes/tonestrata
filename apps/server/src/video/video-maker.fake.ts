import type { VideoMaker } from './video-maker.ts';

export class FakeVideoMaker implements VideoMaker {
  installed = true;
  made = 0;

  async available(): Promise<boolean> {
    return this.installed;
  }

  async still(): Promise<Uint8Array> {
    this.made++;
    // An MP4 begins with the length and name of its first box.
    return Uint8Array.from([0, 0, 0, 8, ...new TextEncoder().encode('ftyp')]);
  }
}
