# Music subsystem implementation

The authoritative theory code is `js/lib/music/theory.js`; library content and SVG notation are already shared with Assistant. Preserve and extend these. Composition is distinct from the connected streaming player: it uses one Web Audio context, shared by the existing theory and sampled piano players.

1. Add a validated, versioned musical project model, commands/history, tick/tempo utilities, MIDI codec, shared audio graph, clock transport and offline WAV rendering. Test before editors.
2. Use Toolbox Files for owner-scoped drafts, separate media assets and portable project files. Reuse stable resource references, existing offline/online providers and conflict checks. No second authentication/database.
3. Add Beat Maker, Instruments, Composition Studio, Ear Training and Audio Analysis; extend the existing Theory Library with material handoffs. Share project state, editing commands and transport. Separate audio scheduling from lightweight playhead rendering.
4. Register validated music actions in the existing action runtime and derive Assistant declarations via a tool pack. Use explicit project identifiers and selected audio references, never implicit private file discovery.
5. Extend registry file kinds/associations and existing contextual menus. Rendered WAV goes through existing interop into Video Editor; no live-link promise or Video Editor rewrite.
6. Verify model/MIDI/theory/persistence/actions and actual offline audio output; run desktop/phone browser workflows, existing regressions and production build. Record limitations accurately, especially native codec and device MIDI/audio support.
