# Contributing to skillclash

Thanks for your interest in contributing!

## Development Setup

```bash
git clone https://github.com/iamtatenda/skillclash
cd skillclash
npm install
npm test
```

## Running the CLI Locally

```bash
# Run against fixtures
node src/index.js check --root fixtures

# Run against current directory
node src/index.js check --root .

# Test specific detectors
node src/index.js collisions --root fixtures --threshold 0.3
node src/index.js tokens --root fixtures --token-budget 100
node src/index.js security --root fixtures
node src/index.js compat --root fixtures
node src/index.js matrix --root fixtures
```

## Adding Tests

Tests are in `test/` using Node's built-in test runner (`node --test`).

```bash
npm test
# or
node --test test/**/*.test.js
```

## Adding New Detectors

1. Create `src/detect/your-detector.js` exporting `detectYourThing(skills, options)`
2. Import and call it in `src/index.js` in `runCheck()`
3. Add tests in `test/detectors.test.js`
4. Update README with new detector documentation

## Code Style

- ESM modules only (`import`/`export`)
- Zero external dependencies (Node built-ins only)
- Async/await for all I/O
- JSDoc comments for exported functions
- Run `npm test` before committing

## Releasing

Tag a version to trigger the release workflow:

```bash
git tag v0.2.0
git push origin v0.2.0
```

This publishes to npm and creates a GitHub Release.