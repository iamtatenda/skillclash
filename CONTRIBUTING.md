# Contributing to skillclash

Thanks for your interest in contributing!

## Development Setup

```bash
git clone https://github.com/iamtatenda/skillclash
cd skillclash
npm install        # there are no dependencies; this validates the lockfile
npm run lint       # zero-dependency + syntax check over every source file
npm test
```

## Running the CLI Locally

The fixtures in `fixtures/` are deliberately dirty — they are what the tests and
CI assert against. The standard skill directories (`--root` alone) do not include
`fixtures/`, so pass it with `--dir`:

```bash
# Run against the fixtures
node src/index.js check --root . --dir fixtures

# Equivalent, using the npm script
npm run selfcheck

# Run against a directory of real skills
node src/index.js check --root . --dir ./my-skills

# Test specific detectors
node src/index.js collisions --root . --dir fixtures --threshold 0.3
node src/index.js tokens --root . --dir fixtures --token-budget 100
node src/index.js security --root . --dir fixtures
node src/index.js compat --root . --dir fixtures
node src/index.js matrix --root . --dir fixtures
```

Note the exit codes: against the fixtures a full `check` exits **1** (they
contain deliberate critical findings), and against a directory with no skill
files it exits **2** — that is the contract, not a crash.

## Adding Tests

Tests are in `test/` using Node's built-in test runner (`node --test`) — there is
no test framework dependency.

```bash
npm test
# or a single file
node --test test/cli.test.js
```

`test/cli.test.js` spawns the real binary and asserts on process exit codes, so
changes to the exit-code contract will fail there first.

## Adding New Detectors

1. Create `src/detect/your-detector.js` exporting `detectYourThing(skills, options)`
2. Import and call it in `src/index.js` in `runCheck()`
3. Add a rule description in `src/report/sarif.js` (`RULE_DESCRIPTIONS`) so the
   SARIF output carries a human-readable name
4. Add tests in `test/detectors.test.js`
5. Update README with new detector documentation

Findings should carry `path`, `line`, `message`, `severity`, and a `suggestion`
that names the actual fix. A finding without a line number annotates line 1 in
GitHub, which points the reader at the wrong place.

## Code Style

- ESM modules only (`import`/`export`)
- Zero external dependencies — Node built-ins only. `npm run lint` enforces this
  by scanning every import in `src/` and `scripts/`
- Async/await for all I/O
- JSDoc comments for exported functions
- Run `npm run lint && npm test` before committing

## Releasing

Tag a version to trigger the release workflow:

```bash
git tag v0.2.0
git push origin v0.2.0
```

This runs the tests, publishes to npm (requires the `NPM_TOKEN` secret), and
creates a GitHub Release with the packed tarball.
