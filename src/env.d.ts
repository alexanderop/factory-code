/// <reference types="vite/client" />
interface Window {
  factoryCodeDesktop?: {
    mac: boolean;
    window: (kind: string, id: string) => Promise<void>;
    themes: () => Promise<{
      packs: ReadonlyArray<Readonly<Record<string, string>>>;
      current: string;
    }>;
    alertsSupported: () => Promise<boolean>;
    showAlert: (id: string, kind: string, title: string) => Promise<void>;
    closeAlert: (id: string) => Promise<void>;
    badge: (count: number) => Promise<void>;
    onAlert: (open: (id: string) => void) => () => void;
    droppedPath: (file: File) => string;
    externalFile: (
      target: string,
    ) => Promise<{ name: string; bytes: Uint8Array } | null>;
    pick: (folder?: boolean) => Promise<string>;
    editors: () => Promise<string[]>;
    open: (id: string, terminal: boolean, editor?: string) => Promise<void>;
  };
}

interface VoiceInput {
  lang: string;
  start(): void;
  stop(): void;
  abort(): void;
  onresult:
    | ((event: {
        results: ArrayLike<ArrayLike<{ transcript: string }>>;
      }) => void)
    | null;
  onerror: (event: { error: string }) => void;
  onend: () => void;
}

interface Window {
  SpeechRecognition?: new () => VoiceInput;
  webkitSpeechRecognition?: new () => VoiceInput;
}
