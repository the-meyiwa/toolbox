/** Canonical Toolbox Music Engine public contract. Positions use 480 PPQ ticks. */
export type Instrument = 'piano' | 'electric-piano' | 'organ' | 'bass' | 'pad' | 'lead' | 'kick' | 'snare' | 'clap' | 'hat' | 'percussion' | 'sample';
export interface ResourceReference { kind: 'file' | 'recent'; owner: string; id?: string; path?: string; storage?: 'online' | 'offline'; version?: string }
export interface Note { id: string; pitch: number; tick: number; duration: number; velocity: number; probability: number; channel?: number }
export interface Clip { id: string; name: string; start: number; length: number; notes: Note[]; assetId?: string; offset?: number; rate?: number }
export interface MidiEvent { type: 'controller' | 'program' | 'pitch-bend'; tick: number; channel: number; value: number; controller?: number }
export interface Effect { type: 'gain' | 'pan' | 'eq' | 'compressor' | 'filter' | 'delay' | 'reverb' | 'distortion' | 'limiter' | 'analyser'; enabled?: boolean; value?: number; frequency?: number; gain?: number; mix?: number; time?: number; drive?: number; threshold?: number; ratio?: number; feedback?: number; q?: number }
export interface Track { id: string; name: string; kind: 'midi' | 'audio'; instrument: Instrument; channel: number; volume: number; pan: number; mute: boolean; solo: boolean; clips: Clip[]; events: MidiEvent[]; effects: Effect[]; automation: {tick: number; parameter: 'volume' | 'pan'; value: number}[]; sampleAssetId?: string; sampleRoot?: number; settings?: { attack?: number; release?: number; cutoff?: number; waveform?: OscillatorType; kit?: 'studio' | 'soft' } }
export interface Project { format: 'toolbox.music'; version: 2; ppq: 480; id: string; name: string; revision: number; createdAt: number; updatedAt: number; tracks: Track[]; assets: { id: string; name: string; duration: number; source: ResourceReference; localSource?: ResourceReference }[]; tempoMap: { tick: number; bpm: number }[]; meters: { tick: number; numerator: number; denominator: number }[]; loop: { enabled: boolean; start: number; end: number }; master: { volume: number }; swing: number; metadata: Record<string, unknown> }
export type Command =
  | { type: 'track.add'; track: Track }
  | { type: 'track.remove'; trackId: string }
  | { type: 'track.update'; trackId: string; patch: Partial<Omit<Track, 'id' | 'clips' | 'kind'>> }
  | { type: 'clip.add'; trackId: string; clip: Clip }
  | { type: 'clip.update'; trackId: string; clipId: string; patch: Partial<Pick<Clip, 'name' | 'start' | 'length' | 'offset' | 'rate'>> }
  | { type: 'clip.remove'; trackId: string; clipId: string }
  | { type: 'clip.duplicate'; trackId: string; clipId: string; start?: number }
  | { type: 'clip.split'; trackId: string; clipId: string; tick: number }
  | { type: 'clip.trim'; trackId: string; clipId: string; from: number; to: number }
  | { type: 'notes.insert'; trackId: string; clipId: string; notes: Partial<Note>[] }
  | { type: 'notes.update'; trackId: string; clipId: string; noteId: string; patch: Partial<Pick<Note, 'tick' | 'pitch' | 'duration' | 'velocity' | 'probability'>> }
  | { type: 'notes.remove'; trackId: string; clipId: string; noteIds: string[] }
  | { type: 'notes.transform'; trackId: string; clipId: string; noteIds?: string[]; semitones?: number; grid?: number }
  | { type: 'tempo'; bpm?: number; map?: Project['tempoMap'] }
  | { type: 'meter'; numerator?: number; denominator?: number; map?: Project['meters'] }
  | { type: 'project.update'; patch: Partial<Pick<Project, 'name' | 'swing' | 'loop' | 'master' | 'metadata'>> }
  | { type: 'asset.add'; asset: Project['assets'][number] }
  | { type: 'asset.update'; assetId: string; patch: Partial<Omit<Project['assets'][number], 'id'>> };
export const PPQ: 480;
export const VERSION: 2;
export function newProject(options?: { name?: string; bpm?: number; meter?: [number, number] }): Project;
export function makeTrack(options?: Partial<Pick<Track, 'name' | 'kind' | 'instrument' | 'channel'>>): Track;
export function makeClip(options?: Partial<Pick<Clip, 'name' | 'start' | 'length' | 'assetId' | 'offset' | 'rate'>> & { notes?: Partial<Note>[] }): Clip;
export function validateProject(input: unknown): Project;
export function migrateProject(input: unknown): Project;
export function parseProject(input: string): Project;
export function serializeProject(project: Project): string;
export function applyCommand(project: Project, command: Command): Project;
export function projectEnd(project: Project): number;
export function tickSeconds(tick: number, map: Project['tempoMap']): number;
export function secondsTick(seconds: number, map: Project['tempoMap']): number;
export function quantize(tick: number, grid?: number): number;
export function musicalPosition(project: Project, tick: number): { bar: number; beat: number; beatTicks: number; meter: Project['meters'][number] };
export class History { constructor(project: Project, limit?: number); project: Project; apply(command: Command): Project; applyMany(commands: Command[]): Project; undo(): Project; redo(): Project }
export class MusicError extends Error { constructor(code: string, message: string); code: string }
export interface AudioOptions { pitch?: number; velocity?: number; instrument?: Instrument; when?: number; duration?: number; buffer?: AudioBuffer; offset?: number; rate?: number; live?: boolean; settings?: Track['settings']; kit?: 'studio' | 'soft'; midiEvents?: (MidiEvent & { when: number })[] }
export interface Voice { gain: GainNode; sources: (AudioBufferSourceNode | OscillatorNode)[]; stop(at?: number): void }
export interface MusicResult { success: boolean; code?: string; message?: string; projectId?: string; revision?: number; artifactRef?: ResourceReference }
export class AudioCore { context: AudioContext | null; getContext(): AudioContext; resume(): Promise<AudioContext>; play(options?: AudioOptions, destination?: AudioNode): Voice; noteOff(voice: Voice): void; decode(blob: Blob, options?: { signal?: AbortSignal }): Promise<AudioBuffer>; allOff(): void; setSustain(on: boolean): void; latency(): { base: number | null; output: number | null; sampleRate: number } }
export function audioCore(): AudioCore;
export class Transport { constructor(core?: AudioCore); state: 'playing' | 'paused' | 'stopped'; error?: Error | null; tick: number; position(): number; play(project: Project, options?: { buffers?: Map<string, AudioBuffer>; from?: number; metronome?: boolean; countIn?: number }): Promise<void>; pause(): void; stop(reset?: boolean): void; seek(tick: number): Promise<void>; dispose(): void; subscribe(callback: (state: string) => void): () => void }
export function importMidi(bytes: ArrayBuffer | Uint8Array, options?: { name?: string }): Project;
export function exportMidi(project: Project): Blob;
export function renderProject(project: Project, options?: { buffers?: Map<string, AudioBuffer>; sampleRate?: 44100 | 48000; bitDepth?: 16 | 24; channels?: 1 | 2; tail?: number; signal?: AbortSignal; onProgress?: (fraction: number) => void }): Promise<{ blob: Blob; duration: number; sampleRate: number; channels: number; peak: number; clippingPrevented: boolean }>;
export function encodeWav(channels: Float32Array[], sampleRate?: number, options?: { bitDepth?: 16 | 24 }): Blob;
