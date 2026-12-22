import { contextBridge, ipcRenderer, webFrame } from 'electron'
import { IPC } from '../shared/ipc'
import type { RendererApi } from '../shared/types'

const api: RendererApi = {
  getContent: () => ipcRenderer.invoke(IPC.getContent),
  getLanguage: () => ipcRenderer.invoke(IPC.getLanguage),
  setLanguage: (language) => ipcRenderer.invoke(IPC.setLanguage, language),
  spell: {
    misspelled: (word) => webFrame.isWordMisspelled(word),
    suggestions: (word) => webFrame.getWordSuggestions(word)
  },
  chat: (request) => ipcRenderer.invoke(IPC.chat, request),
  cancelChat: () => ipcRenderer.invoke(IPC.cancelChat),
  onSceneMoving: (listener) => {
    const heard = (_event: unknown, where: string) => listener(where)
    ipcRenderer.on(IPC.chatMoving, heard)
    return () => ipcRenderer.removeListener(IPC.chatMoving, heard)
  },
  summarize: (request) => ipcRenderer.invoke(IPC.summarize, request),
  generateEvents: (request) => ipcRenderer.invoke(IPC.generateEvents, request),
  planOuting: (request) => ipcRenderer.invoke(IPC.planOuting, request),
  pickCourses: (request) => ipcRenderer.invoke(IPC.pickCourses, request),
  banter: (request) => ipcRenderer.invoke(IPC.banter, request),
  momentLines: (request) => ipcRenderer.invoke(IPC.momentLines, request),
  courier: (request) => ipcRenderer.invoke(IPC.courier, request),
  feed: (request) => ipcRenderer.invoke(IPC.feed, request),
  feedPicture: (request) => ipcRenderer.invoke(IPC.feedPicture, request),
  news: (request) => ipcRenderer.invoke(IPC.news, request),
  newsPicture: (request) => ipcRenderer.invoke(IPC.newsPicture, request),
  happening: (request) => ipcRenderer.invoke(IPC.happening, request),
  scenePhoto: (request) => ipcRenderer.invoke(IPC.scenePhoto, request),
  selfie: (request) => ipcRenderer.invoke(IPC.selfie, request),
  getSettings: () => ipcRenderer.invoke(IPC.getSettings),
  saveSettings: (update) => ipcRenderer.invoke(IPC.saveSettings, update),
  testConnection: (profileId) => ipcRenderer.invoke(IPC.testConnection, profileId),
  listModels: (request) => ipcRenderer.invoke(IPC.listModels, request),
  listSaves: () => ipcRenderer.invoke(IPC.listSaves),
  saveGame: (request) => ipcRenderer.invoke(IPC.saveGame, request),
  loadGame: (slotId) => ipcRenderer.invoke(IPC.loadGame, slotId),
  deleteSave: (slotId) => ipcRenderer.invoke(IPC.deleteSave, slotId),
  renameSave: (request) => ipcRenderer.invoke(IPC.renameSave, request),
  achievements: {
    list: () => ipcRenderer.invoke(IPC.achievementsList),
    unlock: (ids) => ipcRenderer.invoke(IPC.achievementsUnlock, ids)
  },
  editor: {
    info: () => ipcRenderer.invoke(IPC.editorInfo),
    saveLoveInterest: (loveInterest) => ipcRenderer.invoke(IPC.editorSaveLoveInterest, loveInterest),
    deleteLoveInterest: (id) => ipcRenderer.invoke(IPC.editorDeleteLoveInterest, id),
    draftLoveInterest: (idea) => ipcRenderer.invoke(IPC.editorDraftLoveInterest, idea),
    readCard: () => ipcRenderer.invoke(IPC.editorReadCard),
    fromCard: (request) => ipcRenderer.invoke(IPC.editorFromCard, request),
    saveMajor: (request) => ipcRenderer.invoke(IPC.editorSaveMajor, request),
    deleteMajor: (code) => ipcRenderer.invoke(IPC.editorDeleteMajor, code),
    draftMajor: (idea) => ipcRenderer.invoke(IPC.editorDraftMajor, idea),
    saveTrait: (trait) => ipcRenderer.invoke(IPC.editorSaveTrait, trait),
    deleteTrait: (id) => ipcRenderer.invoke(IPC.editorDeleteTrait, id),
    saveLook: (change) => ipcRenderer.invoke(IPC.editorSaveLook, change),
    saveStandardLook: (change) => ipcRenderer.invoke(IPC.editorSaveStandardLook, change),
    deleteLook: (which) => ipcRenderer.invoke(IPC.editorDeleteLook, which),
    saveGroup: (group) => ipcRenderer.invoke(IPC.editorSaveGroup, group),
    deleteGroup: (id) => ipcRenderer.invoke(IPC.editorDeleteGroup, id),
    saveCatalogue: (catalogue) => ipcRenderer.invoke(IPC.editorSaveCatalogue, catalogue),
    saveLocation: (location) => ipcRenderer.invoke(IPC.editorSaveLocation, location),
    deleteLocation: (id) => ipcRenderer.invoke(IPC.editorDeleteLocation, id),
    saveJob: (job) => ipcRenderer.invoke(IPC.editorSaveJob, job),
    deleteJob: (id) => ipcRenderer.invoke(IPC.editorDeleteJob, id),
    saveSociety: (society) => ipcRenderer.invoke(IPC.editorSaveSociety, society),
    deleteSociety: (id) => ipcRenderer.invoke(IPC.editorDeleteSociety, id),
    savePlayer: (newGame) => ipcRenderer.invoke(IPC.editorSavePlayer, newGame),
    resetPlayer: () => ipcRenderer.invoke(IPC.editorResetPlayer),
    importAsset: (request) => ipcRenderer.invoke(IPC.editorImportAsset, request),
    exportPack: (selection) => ipcRenderer.invoke(IPC.editorExportPack, selection),
    openPack: () => ipcRenderer.invoke(IPC.editorOpenPack),
    installPack: () => ipcRenderer.invoke(IPC.editorInstallPack),
    openPackForCard: () => ipcRenderer.invoke(IPC.editorOpenPackForCard),
    writeCard: (cover) => ipcRenderer.invoke(IPC.editorWriteCard, cover),
    readPicture: (path) => ipcRenderer.invoke(IPC.editorReadPicture, path),
    saveOptimized: (picture) => ipcRenderer.invoke(IPC.editorSaveOptimized, picture),
    openFolder: () => ipcRenderer.invoke(IPC.editorOpenFolder)
  },
  comfy: {
    getSettings: () => ipcRenderer.invoke(IPC.comfyGetSettings),
    saveSettings: (settings) => ipcRenderer.invoke(IPC.comfySaveSettings, settings),
    test: (baseUrl) => ipcRenderer.invoke(IPC.comfyTest, baseUrl),
    workflows: () => ipcRenderer.invoke(IPC.comfyWorkflows),
    bundle: () => ipcRenderer.invoke(IPC.comfyBundle),
    checkBundle: () => ipcRenderer.invoke(IPC.comfyBundleCheck),
    downloads: () => ipcRenderer.invoke(IPC.comfyDownloads),
    chooseModelsDir: () => ipcRenderer.invoke(IPC.comfyChooseModelsDir),
    setCivitaiKey: (key) => ipcRenderer.invoke(IPC.comfySetCivitaiKey, key),
    downloadModel: (file) => ipcRenderer.invoke(IPC.comfyDownloadModel, file),
    cancelDownload: () => ipcRenderer.invoke(IPC.comfyCancelDownload),
    onDownloadProgress: (listener) => {
      const heard = (_event: unknown, progress: Parameters<typeof listener>[0]) => listener(progress)
      ipcRenderer.on(IPC.comfyDownloadProgress, heard)
      return () => ipcRenderer.removeListener(IPC.comfyDownloadProgress, heard)
    },
    generate: (request) => ipcRenderer.invoke(IPC.comfyGenerate, request),
    generateVideo: (request) => ipcRenderer.invoke(IPC.comfyGenerateVideo, request),
    cancel: () => ipcRenderer.invoke(IPC.comfyCancel)
  },
  community: {
    status: () => ipcRenderer.invoke(IPC.communityStatus),
    signIn: () => ipcRenderer.invoke(IPC.communitySignIn),
    cancelSignIn: () => ipcRenderer.invoke(IPC.communityCancelSignIn),
    signOut: () => ipcRenderer.invoke(IPC.communitySignOut),
    list: (query) => ipcRenderer.invoke(IPC.communityList, query),
    get: (id) => ipcRenderer.invoke(IPC.communityGet, id),
    mine: () => ipcRenderer.invoke(IPC.communityMine),
    pickCard: (last) => ipcRenderer.invoke(IPC.communityPickCard, last),
    publish: (text) => ipcRenderer.invoke(IPC.communityPublish, text),
    update: (request) => ipcRenderer.invoke(IPC.communityUpdate, request),
    remove: (request) => ipcRenderer.invoke(IPC.communityRemove, request),
    rate: (request) => ipcRenderer.invoke(IPC.communityRate, request),
    report: (request) => ipcRenderer.invoke(IPC.communityReport, request),
    reported: () => ipcRenderer.invoke(IPC.communityReported),
    restore: (id) => ipcRenderer.invoke(IPC.communityRestore, id),
    ban: (userId) => ipcRenderer.invoke(IPC.communityBan, userId),
    download: (id) => ipcRenderer.invoke(IPC.communityDownload, id),
    cancelDownload: () => ipcRenderer.invoke(IPC.communityCancelDownload),
    onDownloadProgress: (listener) => {
      const heard = (_event: unknown, progress: Parameters<typeof listener>[0]) => listener(progress)
      ipcRenderer.on(IPC.communityDownloadProgress, heard)
      return () => ipcRenderer.removeListener(IPC.communityDownloadProgress, heard)
    }
  }
}

contextBridge.exposeInMainWorld('api', api)
