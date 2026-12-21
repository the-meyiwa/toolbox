export { installAuthBridge } from './auth-bridge';
export { installSettingsBridge } from './settings-bridge';
export { installFilesystemBridge, legacyPathToVfs, vfsPathToLegacy } from './fs-bridge';
export {
  installLegacyRuntimeBridges,
  parseLegacyRouteHash,
  subscribeLegacyNavigation,
  type LegacyNavRequest,
} from './shell-bridge';
export {
  buildLegacyMindAndPersonaContext,
  executeLegacyAssistantTool,
  getLegacyAssistantToolDefinitions,
  isLegacyConfirmationTool,
  mountLegacyToolResult,
  resetLoadedLegacyToolGroups,
  tryLegacyInstantAnswer,
} from './assistant-bridge';
