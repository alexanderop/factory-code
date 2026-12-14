const { contextBridge, ipcRenderer, webUtils } = require("electron");

// Markdown links are opened only after a real click in the main document.
window.addEventListener("click", (event) => {
  if (!event.isTrusted || !(event.target instanceof Element)) return;
  const link = event.target.closest("a[data-external]");

  if (!link) return;
  event.preventDefault();
  ipcRenderer.send("factory-code:external", link.href);
});

contextBridge.exposeInMainWorld("factoryCodeDesktop", {
  window: (kind, id) => ipcRenderer.invoke("factory-code:window", kind, id),
  mac: process.platform === "darwin",
  themes: () => ipcRenderer.invoke("factory-code:themes"),
  alertsSupported: () => ipcRenderer.invoke("factory-code:alerts-supported"),
  showAlert: (id, kind, title) =>
    ipcRenderer.invoke("factory-code:alert", id, kind, title),
  closeAlert: (id) => ipcRenderer.invoke("factory-code:close-alert", id),
  badge: (count) => ipcRenderer.invoke("factory-code:badge", count),
  onAlert: (open) => {
    const handler = (_event, id) => open(id);
    ipcRenderer.on("factory-code:open-alert", handler);

    return () => ipcRenderer.removeListener("factory-code:open-alert", handler);
  },
  externalFile: (target) =>
    ipcRenderer.invoke("factory-code:external-file", target),
  pick: (folder) => ipcRenderer.invoke("factory-code:pick", folder),
  droppedPath: (file) => webUtils.getPathForFile(file),
  editors: () => ipcRenderer.invoke("factory-code:editors"),
  open: (id, terminal, editor) =>
    ipcRenderer.invoke("factory-code:open", id, terminal, editor),
});
