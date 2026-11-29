# Motion

Brio, the mascot, and the short films that use it. Brio is built in code from the same shapes as the logo
(`src/Brio3D.tsx`), so its colours are exactly the product's and every part can move. Rendered with
[Remotion](https://www.remotion.dev) and three.js.

```bash
npm install
npm run render                  # everything, into ../apps/web/public
npm run render -- how-it-works  # one of them
npm run studio                  # preview and scrub in the browser
```

It needs a local Chrome (set `CHROME_PATH` if it is somewhere unusual), and `ffmpeg` on the path for the
greeting on the start page. This folder is not part of the app's
build: the rendered files are committed, so nobody needs it to run BidBrief.

| Output | What | Used on |
|---|---|---|
| `img/brio/brio-{idle,thinking,search,done}.png` | Brio's four states | Brio's page and the ways into it |
| `img/brio/brio-hello.webp` | Brio waving, see-through background | The start page |
| `video/brio-loop.mp4` | Eight seconds of Brio at work | The first page, for brands |
| `video/how-it-works.mp4` | Four steps of the product, four seconds each | The first page |

`how-it-works` shows an example: its figures agree with the pricing rules in `packages/domain`. The page marks
each step by the film's time, so a step must stay four seconds long (`apps/web/src/app/pages/public/how-film.ts`).

Remotion has its own licence: free for individuals and small teams, paid for larger companies. Check it before
using this folder at work.
