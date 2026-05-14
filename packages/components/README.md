# @livemdx/components

LiveMDX default component workspace — a pre-configured `node_modules` with commonly used UI and utility libraries.

## What it is

This package provides a ready-to-use dependency workspace that the LiveMDX daemon resolves as the default `cwd` for MDX compilation. It allows AI-generated MDX content to `import` from popular libraries without manual installation.

## Included dependencies

- **antd** — React UI component library
- **echarts** — Charting and visualization library
- **lodash** — JavaScript utility library

## Adding more packages

```bash
npx livemdx add <package-name>
```

This installs additional packages into this workspace so they are available in MDX imports.

## Listing installed packages

```bash
npx livemdx ls
```
