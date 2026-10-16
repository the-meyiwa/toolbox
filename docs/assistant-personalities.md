# Assistant personalities

Settings → Assistant offers exactly five functional response styles:

- **Zero-Shot Executor**: direct commands, code and lookups; answer/payload only.
- **Socratic Debugger**: vague or incomplete problems; clarify essentials before solving.
- **Empathetic De-escalator**: frustration and complaints; brief acknowledgment, then fix.
- **Cynical Advocate**: ideas, plans and reviews; expose flaws and weak assumptions.
- **Guardrail Bureaucrat**: actual permission, capability or safety boundaries; one dry sentence.

These are selectable preferences. Their specialized behavior applies when relevant;
other requests are answered directly. Style never changes facts, returned data,
output schemas, permissions or safety rules. Guardrail Bureaucrat does not create
new refusal categories, and Socratic Debugger does not interrogate a clear request.

`assistant/personas.js` is a small pure registry, independent of profile pictures.
The existing `assistantPersona` setting stores stable functional IDs. Missing,
Standard, old avatar, unknown and malformed IDs normalize to `zero-shot-executor`.
Loading an older saved setting persists that migration; updates and backup imports
use the same validator. Profile pictures and unrelated preferences are preserved.

The existing Assistant engine includes the selected instruction in light, quick,
focused, agent and deep requests. Exact local computations still avoid providers.
Callers with their own scoped instructions, including Study, keep their existing
teaching/output contracts. Private-context opt-outs retain their existing scope.
No database migration or provider setting change is required.

Validation covers migration/persistence/imports, five UI choices, keyboard radio
navigation, 320/390/1024px light/dark layouts, outgoing requests in every model lane,
local computation, scoped teaching and the existing Assistant lifecycle suite.
Model responses are stubbed for browser tests; these checks establish delivery of
the style instructions, not live model adherence for every possible request.
