# WCAG 2.1 AA Contrast Verification (`design/CONTRAST.md`)

Verified programmatically in Stage D against WCAG 2.1 thresholds:
- **Normal text:** >= 4.5:1
- **Large text & meaningful UI graphics:** >= 3.0:1

## 1. Dark Theme ("Soil")

| Foreground | Background | Ratio | Threshold | Status |
| --- | --- | --- | --- | --- |
| `--bone` (`#EDE6D5`) | `--soil-0` (`#0B0A09`) | 15.90:1 | 4.5:1 | Pass |
| `--bone` (`#EDE6D5`) | `--soil-1` (`#12100E`) | 15.26:1 | 4.5:1 | Pass |
| `--bone` (`#EDE6D5`) | `--soil-2` (`#1A1714`) | 14.35:1 | 4.5:1 | Pass |
| `--dust` (`#B3AB9A`) | `--soil-0` (`#0B0A09`) | 8.67:1 | 4.5:1 | Pass |
| `--dust` (`#B3AB9A`) | `--soil-1` (`#12100E`) | 8.32:1 | 4.5:1 | Pass |
| `--dust` (`#B3AB9A`) | `--soil-2` (`#1A1714`) | 7.83:1 | 4.5:1 | Pass |
| `--silt` (`#8A8373`) | `--soil-0` (`#0B0A09`) | 5.25:1 | 4.5:1 | Pass |
| `--silt` (`#8A8373`) | `--soil-1` (`#12100E`) | 5.04:1 | 4.5:1 | Pass |
| `--silt` (`#8A8373`) | `--soil-2` (`#1A1714`) | 4.74:1 | 4.5:1 | Pass |
| `--verdigris` (`#6FB8A4`) | `--soil-0` / `1` / `2` | 8.54 / 8.20 / 7.71:1 | 4.5:1 | Pass |
| `--ochre` (`#D49A3A`) | `--soil-0` / `1` / `2` | 7.99 / 7.67 / 7.21:1 | 4.5:1 | Pass |
| `--madder` (`#E5484D`) | `--soil-0` / `1` / `2` | 5.05 / 4.85 / 4.56:1 | 4.5:1 | Pass |

## 2. Light Theme ("Paper")

| Foreground | Background | Ratio | Threshold | Status |
| --- | --- | --- | --- | --- |
| `--ink` (`#14120F`) | `--paper-0` (`#EFE8D8`) | 15.32:1 | 4.5:1 | Pass |
| `--ink` (`#14120F`) | `--paper-1` (`#E6DDC9`) | 13.85:1 | 4.5:1 | Pass |
| `--ink-2` (`#4A453B`) | `--paper-0` (`#EFE8D8`) | 7.80:1 | 4.5:1 | Pass |
| `--ink-2` (`#4A453B`) | `--paper-1` (`#E6DDC9`) | 7.05:1 | 4.5:1 | Pass |
| `--verdigris-ink` (`#1F6B58`) | `--paper-0` / `1` | 5.21 / 4.71:1 | 4.5:1 | Pass |
| `--ochre-ink` (`#7D5008`) | `--paper-0` / `1` | 5.36 / 4.84:1 | 4.5:1 | Pass (adjusted from `#8A5A0C` which scored 4.38:1 on `--paper-1`) |
| `--madder-ink` (`#B3202B`) | `--paper-0` / `1` | 5.45 / 4.92:1 | 4.5:1 | Pass |

## 3. Primary Button Pair
- Soil primary button: `--soil-0` (`#0B0A09`) on `--bone` (`#EDE6D5`) = **15.90:1** (Pass).
- Paper primary button: `--paper-0` (`#EFE8D8`) on `--ink` (`#14120F`) = **15.32:1** (Pass).
