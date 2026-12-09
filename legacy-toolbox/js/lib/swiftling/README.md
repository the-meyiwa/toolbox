# Swiftling (vendored)

Swift for learners in the browser: Swift's own error messages and real execution, no server.
Source: https://github.com/thatcrazydave/swiftling at commit `ba219b5070c458302a81b8a31792d9676b457b04`
(MIT; the parser is msf, see `NOTICE`). `src/` and `dist/` are copied unchanged.

To update, copy `src/` and `dist/` from a newer commit, update the commit above, and run
`npm test` (tests/unit/swift-runtime.test.js runs real programs through it).

Toolbox uses it from `js/lib/playground/swift-runtime.js`, inside a worker
(`js/lib/playground/swiftling-worker.js`) so a runaway program can be stopped.
