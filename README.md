<p align="center">
  <img src="public/favicon.svg" width="96" height="96" alt="SunnySideUp">
</p>

<h1 align="center">SunnySideUp</h1>

**English** · [한국어](README.ko.md) · [Changelog](CHANGELOG.md)

An unofficial open-source web driver for Endgame Gear mice.

[Open SunnySideUp](https://yolk.kanyuki.kr/) · [Buttons](docs/images/en/buttons.png) · [Sensor](docs/images/en/sensor.png) · [Run locally](docs/development.md)

![SunnySideUp showing CPI and polling rate settings for an OP1 8K v2](docs/images/en/dashboard.png)

## Supported devices

| Model | Connection | Supported firmware |
| --- | --- | --- |
| Endgame Gear OP1 8K v2 | Wired USB | V1.11 |

## Apply settings

SunnySideUp uses Korean when your browser’s primary language is Korean and English for all other languages. Reload the page after changing your browser language.

1. Plug in your mouse and open SunnySideUp in a desktop browser that supports WebHID and Web Locks.
2. Click **Connect device** below the mouse and select your mouse in the browser’s device picker.
3. Change a setting and click **Apply to mouse**.

## Settings

| Tab | Controls |
| --- | --- |
| Performance | Up to four CPI slots, independent X/Y values, polling rate and lift-off LED |
| Buttons | Button assignments, keyboard shortcuts and switch modes |
| Sensor | Lift-off distance, Glass Mode, sensor angle and tracking options |

Glass Mode locks the polling rate to the value read from your mouse.

## Presets and backups

| Task | Steps |
| --- | --- |
| Save a preset | Select **Presets → Save current settings** and enter a name. |
| Apply a preset | Click **Load** next to the preset, then **Apply to mouse**. |
| Transfer a preset to another browser | Select **Export** in the preset menu, then **Import JSON** in the other browser. |

Your browser stores presets and automatic device backups in site data. Before clearing site data, export your presets and download your backups from **Presets → Device backups**.

## Troubleshooting

Open **Diagnostics** in the device menu to compare snapshots or export a diagnostics bundle. When reporting a problem, include your browser, operating system, firmware version and steps to reproduce it. Review diagnostic files and backups before sharing them publicly. They can contain button assignments and raw device data.

## License

[Mozilla Public License 2.0 (MPL-2.0)](LICENSE) · [Third-party notices](public/THIRD-PARTY-LICENSES.txt)
