# Changelog

## 0.4.0 · Unreleased

- Choose a transparent header, expanding tabs, right rail or title rail in Appearance. The original sidebar remains the default. Added comparison and daily report shortcuts.
- Detail and comparison charts retry failed reads when the underlying data version is unchanged. Earlier samples remain visible with an error until recovery. Superseded requests are cancelled.
- Added the standard-library `MetricWriter`, explicit plugin API version 1, and per-run main metric and direction settings. Existing saved choices take precedence.
- Added bilingual integration tutorials, isolated browser checks, Apache-2.0 license files, packaged third-party notices and release checksums.

Existing configuration files can retain the default plugin list and metric settings. No database migration is required for these changes.
