import { contextBridge, ipcRenderer } from "electron";
import { channels, type PreloadApi } from "../shared/api.js";

async function invoke(channel: string, ...args: unknown[]): Promise<unknown> {
  const reply: unknown = await ipcRenderer.invoke(channel, ...args);
  return reply;
}

function listen<T>(channel: string, listener: (value: T) => void): () => void {
  const forward = (_event: unknown, value: T): void => listener(value);
  ipcRenderer.on(channel, forward);
  return () => {
    ipcRenderer.removeListener(channel, forward);
  };
}

const api: PreloadApi = {
  agentRegistration: (action) => invoke(channels.agentRegistration, action),
  fileActionsReady: (ready) => invoke(channels.fileActionsReady, ready),
  respondToLeave: (id, choice) => invoke(channels.respondToLeave, id, choice),
  onLeaveProject: (listener) => listen(channels.leaveProject, listener),
  onUnsavedCharacters: (listener) => listen(channels.unsavedCharacters, listener),
  onFileAction: (listener) => listen(channels.fileAction, listener),
  onFileProblem: (listener) => listen(channels.fileProblem, listener),
  copyDirection: (code) => invoke(channels.copyDirection, code),
  app: () => invoke(channels.app),
  projectState: () => invoke(channels.projectState),
  openProject: (directory) => invoke(channels.openProject, directory),
  createProject: (kind) => invoke(channels.createProject, kind),
  call: (method, params) => invoke(channels.call, method, params),
  sessionReady: () => invoke(channels.sessionReady),
  sessionPublish: (update) => invoke(channels.sessionPublish, update),
  sessionRespond: (response) => invoke(channels.sessionRespond, response),
  captureViewport: (requestId, longEdge, bounds) =>
    invoke(channels.captureViewport, requestId, longEdge, bounds),
  onSessionEvent: (listener) => listen(channels.sessionEvent, listener),
  onSessionRequest: (listener) => listen(channels.sessionRequest, listener),
  onTorsoStudy(listener) {
    const notify = () => listener();
    ipcRenderer.on(channels.torsoStudy, notify);
    return () => {
      ipcRenderer.removeListener(channels.torsoStudy, notify);
    };
  },
  onCommit(listener) {
    const forward = (_event: unknown, notice: unknown): void => listener(notice);
    ipcRenderer.on(channels.commit, forward);
    return () => {
      ipcRenderer.removeListener(channels.commit, forward);
    };
  },
  onArt(listener) {
    const forward = (_event: unknown, notice: unknown): void => listener(notice);
    ipcRenderer.on(channels.art, forward);
    return () => {
      ipcRenderer.removeListener(channels.art, forward);
    };
  },
  onSteer(listener) {
    const forward = (_event: unknown, notice: unknown): void => listener(notice);
    ipcRenderer.on(channels.steer, forward);
    return () => {
      ipcRenderer.removeListener(channels.steer, forward);
    };
  },
  library: () => invoke(channels.library),
  bundledImage: (digest) => invoke(channels.bundledImage, digest),
  referenceModels: () => invoke(channels.referenceModels),
  referenceModel: (id) => invoke(channels.referenceModel, id),
  humanPack: (file) => invoke(channels.humanPack, file),
  readLibrary: (id) => invoke(channels.readLibrary, id),
  openGlb: () => invoke(channels.openGlb),
  saveExport: (request) => invoke(channels.saveExport, request),
  revealExport: (id) => invoke(channels.revealExport, id),
  saveInspection: (request) => invoke(channels.saveInspection, request),
  saveCharacter: (documentId) => invoke(channels.saveCharacter, documentId),
  openCharacter: (donor) => invoke(channels.openCharacter, donor),
  pickCharacterFile: () => invoke(channels.pickCharacterFile),
  importCharacterFile: (ticket) => invoke(channels.importCharacterFile, ticket),
  update: (action) => invoke(channels.update, action),
  onUpdate(listener) {
    const forward = (_event: unknown, status: unknown): void => listener(status);
    ipcRenderer.on(channels.updateStatus, forward);
    return () => {
      ipcRenderer.removeListener(channels.updateStatus, forward);
    };
  },
};

contextBridge.exposeInMainWorld("workshop", api);
