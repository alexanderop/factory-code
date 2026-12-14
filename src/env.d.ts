/// <reference types="vite/client" />
interface Window {
  factoryCodeDesktop?: {
    mac: boolean;
    alertsSupported: () => Promise<boolean>;
    showAlert: (id: string, kind: string, title: string) => Promise<void>;
    closeAlert: (id: string) => Promise<void>;
    badge: (count: number) => Promise<void>;
    onAlert: (open: (id: string) => void) => () => void;
    droppedPath: (file: File) => string;
    pick: (folder?: boolean) => Promise<string>;
    open: (id: string, terminal: boolean) => Promise<void>;
  };
}
