# SunnySideUp changelog

<!-- Add changes under Unreleased. At release, move them to a new "## [version] - YYYY-MM-DD" section below it, newest first. -->

## [Unreleased]

## [0.1.1] - 2026-12-26

### Security

- Preset imports and backup verification reject files larger than 16 MiB before reading them.

### Fixed

- Preset saves, imports and deletions use the latest stored list and preserve unreadable entries. On browsers with Web Locks, concurrent changes from different tabs are serialized.
- A pending deletion is cancelled if the selected preset changes before confirmation.
- Diagnostic bundles now report the version of libyolk used to build the app.

### Performance

- Live CPI and polling rate updates refresh the readout without recalculating unchanged settings.
- Diagnostics renders the packet journal and field map only when their tabs are visible.
- Virtual devices skip hardware wait times while retaining write verification. WebHID timing is unchanged.

#### Chrome measurements (2026-12-26)

These local measurements include changes in both SunnySideUp and libyolk. The baseline used SunnySideUp `b1da643` and libyolk `c8f7e21`.

| Operation | Before | After | Speedup |
| --- | ---: | ---: | ---: |
| Initial dashboard mount | 28.4 ms | 23.3 ms | 1.2× |
| Journal-only input, diagnostics closed | 3.094 ms | 0.0157 ms | 197× |
| Polling rate update, diagnostics closed | 3.035 ms | 0.0294 ms | 103× |
| Polling rate update, packet journal visible | 4.545 ms | 1.422 ms | 3.2× |

The table shows medians from three runs per revision in headless Chrome 159 with a simulated OP1 8K v2. With 64 journal entries already loaded, each input test measured nine batches of 51 reports after warm-up, including synchronous Svelte updates and layout for each report but excluding painting and USB communication.

### Added

- `npm run bench` runs the [dashboard benchmarks](docs/development.md#performance-checks) in jsdom, measuring input processing and virtual session operations without browser layout.
