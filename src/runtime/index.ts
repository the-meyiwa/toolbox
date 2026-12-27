import type { ToolboxKernel } from '@kernel/kernel';
import { AppRuntime } from './lifecycle';

export function createRuntime(kernel: ToolboxKernel): AppRuntime {
  return new AppRuntime(kernel);
}

export * from './manifest';
export * from './permissions';
export {
  PACKAGE_FORMAT,
  computePackageIntegrity,
  serializeAppPackage,
  parseAppPackage,
  type ToolboxAppPackage,
} from './packaging';
export * from './app-signing';
export * from './app-registry';
export * from './marketplace';
export { createMadselkieStoreListings } from './store-catalog';
export * from './interop';
export * from './lifecycle';
export * from './system-manifests';
export * from './snapshot';
