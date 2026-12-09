export interface ResourceProfile {
  id: 'basic' | 'standard' | 'advanced';
  label: string;
  cpu: number;
  memoryGb: number;
  diskGb: number;
  description: string;
}
export interface EnvironmentTemplate {
  id: 'general' | 'node' | 'python' | 'web';
  label: string;
  description: string;
}
export function listProfiles(): ResourceProfile[];
export function listTemplates(): EnvironmentTemplate[];
export function resolveProfile(id?: string): ResourceProfile | null;
export function resolveTemplate(id?: string): EnvironmentTemplate | null;
export function readLimits(env?: Record<string, string | undefined>): Record<string, number>;
