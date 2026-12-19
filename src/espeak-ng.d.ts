declare module "@echogarden/espeak-ng-emscripten" {
  interface ESpeakNGWorker {
    set_voice(identifier: string): number;
    /** IPA with "_" between phonemes and one line per clause. */
    synthesize_ipa(text: string): { code: number; ipa: string };
  }
  interface ESpeakNGModule {
    eSpeakNGWorker: new () => ESpeakNGWorker;
  }
  /** Emscripten module factory; getPreloadedPackage supplies espeak-ng.data. */
  export default function init(options?: {
    getPreloadedPackage?: (name: string, size: number) => ArrayBuffer;
  }): Promise<ESpeakNGModule>;
}
