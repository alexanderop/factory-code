/// <reference types="vite/client" />
interface Window {
  factoryCodeDesktop?: {
    mac: boolean;
    pick: () => Promise<string>;
    open: (id: string, terminal: boolean) => Promise<void>;
  };
}
