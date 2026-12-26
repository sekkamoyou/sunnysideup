# Developing SunnySideUp

**English** · [한국어](development.ko.md) · [Back to the README](../README.md)

## Local setup

Use Node.js 24, npm and Git. Check out both repositories in the same parent directory so npm can resolve `file:../libyolk`.

```text
workspace/
├── libyolk/
└── sunnysideup/
```

```sh
git clone https://github.com/sekkamoyou/libyolk.git
git clone https://github.com/sekkamoyou/sunnysideup.git
git -C libyolk checkout --detach 2007faf30e80f51cc9705db8d8854048475b45d6
npm ci --prefix libyolk
npm run build --prefix libyolk
cd sunnysideup
npm ci
npm run dev
```

Open the local URL printed in the terminal. To test without a mouse, append `?virtual=1` to the URL. The header shows **Virtual device**. Applying and restoring settings affects only the simulated device.

## Project layout

| Path | Responsibility |
| --- | --- |
| `src/App.svelte` | Connection, tabs and preset actions |
| `src/components/MouseStage.svelte` | Device illustration and button selection |
| `src/components/PerformancePanel.svelte` | CPI, polling rate and LED |
| `src/components/ButtonsPanel.svelte` | Button assignments and switch settings |
| `src/components/SensorPanel.svelte` | Lift-off distance, Glass Mode and sensor angle |
| `src/lib/session-store.ts` | Physical and simulated device sessions and write permissions |
| `src/lib/driver-draft.ts` | Edited settings and change tracking |
| `src/lib/backup-store.ts` | Local preset and backup storage |
| `src/styles/app.css` | Dashboard layout and Neyuki styles |

## Checks and production build

```sh
npm run check
npm test
npm run build
npm run preview
```

The development server reads the `libyolk` source directly. The production build compiles `../libyolk` first, then uses the package’s public entry points. The static site is generated in `sunnysideup/dist/`.

## Performance checks

Run `npm run bench` to replay input with a full 64-entry journal in jsdom. Each sample delivers one report and flushes Svelte synchronously. Compare the same row across revisions with the same Node.js version. The virtual session benchmark includes connection, a verified settings change and disconnection. The benchmarks exclude browser layout, painting and USB latency.

## Hardware test

Connect an OP1 8K v2 running firmware V1.11 in a browser that supports WebHID and Web Locks.

1. Download the original configuration from **Presets → Device backups**.
2. Toggle **LED off on lift-off** and click **Apply to mouse**.
3. Open the device menu and select **Read again from mouse** to verify the new value.
4. Restore the original LED setting, apply it and read it back again.
