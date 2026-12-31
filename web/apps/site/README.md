# Site

The public landing page and docs. It is separate from the panel: nothing here
is built into the panel's binary or image.

```bash
pnpm --filter site dev    # http://localhost:5174
make site                 # static files in web/apps/site/dist
make site SITE_BASE=/BotMother/   # served from a path, as on GitHub Pages
```

- `src/lib/pages.ts` lists every docs page and its sections. The sidebar,
  contents, search, previous and next links and prerendering all read it. To
  add a page, list it there, write it in `src/docs`, and add its route in
  `App.tsx`.
- `scripts/prerender.mjs` writes one HTML file per page, so the site reads
  without JavaScript.
- `src/components` has the parts CaratUI does not: the code block, the docs
  frame and the footer. Everything else comes from `@workspace/ui`.
