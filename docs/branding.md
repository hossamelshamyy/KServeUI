# Branding and trademarks

## Placeholders

The files in `web/public/brand/` are placeholders:

| File           | Used in                    |
| -------------- | -------------------------- |
| `logo.svg`     | Light theme                |
| `logo-dark.svg`| Dark theme                 |
| `favicon.svg`  | Browser tab icon           |

`BrandMark` (`web/src/design-system/BrandMark.tsx`) is the only component that
references them. Replace the files, keep their names, and update `NOTICE` if
the new mark is not original work.

## Rules

- **Do not use the KServe logo** or any KServe project artwork. KServe is a
  project of LF Projects, LLC; its marks are not ours to use.
- Do not name the project in a way that suggests it is an official KServe
  deliverable. The descriptive name "KServe UI" is used with a clear notice
  (see the README) that the project is independent and not affiliated with,
  endorsed by or sponsored by KServe, CNCF or LF Projects, LLC.
- Colour tokens come from the KServe documentation site stylesheet. They are
  values (hex colours and layout metrics), not logos, and the documentation
  site itself is open source.
- New images and icons must be original or have a compatible licence recorded
  in `NOTICE`.

## Palette

The interface uses the tokens in `web/src/design-system/tokens.css`. Do not
hard-code colour values in components; add a token if one is missing.
