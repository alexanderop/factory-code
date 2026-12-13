const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("factoryCodeDesktop", {
  mac: process.platform === "darwin",
  pick: () => ipcRenderer.invoke("factory-code:pick"),
  open: (id, terminal) => ipcRenderer.invoke("factory-code:open", id, terminal),
});
