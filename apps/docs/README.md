# Zay Docs (`@zay/docs`)

Developer documentation site for ZayJS built with Next.js 15 and Fumadocs.

## What It Contains

`@zay/docs` hosts the ZayJS architecture guides, plugin documentation, API reference, and SDK tutorials. Pages are MDX files under `content/docs/`, compiled with `fumadocs-mdx`, and share brand components from `@zay/ui`.

The site covers core commerce concepts, workflows, Remote Query, plugins, and deployment.

## Features

- Static MDX pages pre-rendered with `fumadocs-mdx` and the Next.js 15 App Router.
- Full-text search through Fumadocs, with the index generated at build time.
- Examples rendered with `@zay/ui` and `@tabler-react`.
- Independent deployment, configured in `vercel.json`.

## Development

```bash
# Start docs dev server (port 3001)
pnpm --filter @zay/docs dev

# Generate MDX types and build
pnpm --filter @zay/docs build

# Start production server
pnpm --filter @zay/docs start

# Verify docs (links, package names, stability policy), then type-check
pnpm --filter @zay/docs typecheck
```

## Related Modules

- [Root README](../../README.md)
- [`@zay/ui`](../../packages/ui/README.md)
- [`@zay/core`](../../packages/core/README.md)
